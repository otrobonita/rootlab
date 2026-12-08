/**
 * Trace formats besides OTLP (RP-OUT-008, RP-OUT-009): Zipkin v2 JSON, Jaeger JSON and Chrome Trace Event JSON.
 *
 * The OTLP files stay the reference. Each conversion reads the spans of `traces.otlp.json` and keeps `traceId`, `spanId`
 * and `parentSpanId` exactly as they are, so `ground-truth.json` names the same spans in every format. The output is
 * deterministic: the same traces give the same bytes. A format with no place for something drops it (span links in
 * Zipkin and Chrome; logs and metrics everywhere).
 */

import { sha256Hex, utf8Bytes } from './hash.ts';
import type {
  Bundle,
  BundleManifest,
  ExportTraceServiceRequest,
  OtlpAnyValue,
  OtlpKeyValue,
  OtlpSpan,
} from './types.ts';

export type TraceFormatId = 'zipkin' | 'jaeger' | 'chrome';

export interface TraceFormat {
  id: TraceFormatId;
  /** The choice as the user reads it */
  label: string;
  /** The `format` that manifest.json gives the file */
  manifestFormat: string;
  /** What the format is for, in one line */
  use: string;
}

export const TRACE_FORMATS: readonly TraceFormat[] = [
  { id: 'zipkin', label: 'Zipkin v2', manifestFormat: 'zipkin-v2-json', use: 'A JSON array of spans, for Zipkin and its importers' },
  { id: 'jaeger', label: 'Jaeger', manifestFormat: 'jaeger-json-v1', use: 'What the Jaeger UI exports and imports' },
  { id: 'chrome', label: 'Chrome Trace Event', manifestFormat: 'chrome-trace-event-json', use: 'Opens in chrome://tracing, Perfetto and Speedscope' },
];

/** One span with the service that made it */
interface FlatSpan {
  span: OtlpSpan;
  service: string;
}

/** Reads the OTLP/JSON Lines of a telemetry file: one ExportTraceServiceRequest on each line, in file order. */
export function readSpans(tracesJsonl: string): FlatSpan[] {
  const out: FlatSpan[] = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const request = JSON.parse(line) as ExportTraceServiceRequest;
    for (const rs of request.resourceSpans ?? []) {
      const service = stringAttr(rs.resource?.attributes ?? [], 'service.name') ?? 'unknown';
      for (const ss of rs.scopeSpans ?? []) {
        for (const span of ss.spans ?? []) out.push({ span, service });
      }
    }
  }
  return out;
}

function stringAttr(attrs: OtlpKeyValue[], key: string): string | undefined {
  return attrs.find((a) => a.key === key)?.value.stringValue;
}

/** Whole microseconds, rounded down (RP-OUT-009) */
const micros = (nano: string): number => Number(BigInt(nano) / 1000n);

/** A span lasts at least one microsecond (RP-OUT-009) */
function durationMicros(span: OtlpSpan): number {
  const d = Number((BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1000n);
  return d < 1 ? 1 : d;
}

type Plain = string | number | boolean;

/** An OTLP value as a plain one. A whole number beyond what a double holds stays a string. */
function plain(v: OtlpAnyValue): Plain {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.boolValue !== undefined) return v.boolValue;
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.intValue !== undefined) {
    const n = Number(v.intValue);
    return Number.isSafeInteger(n) ? n : v.intValue;
  }
  if (v.arrayValue) return JSON.stringify(v.arrayValue.values.map(plain));
  return '';
}

const SPAN_KIND: Record<number, string> = { 2: 'SERVER', 3: 'CLIENT', 4: 'PRODUCER', 5: 'CONSUMER' };

const isError = (span: OtlpSpan): boolean => span.status?.code === 2;

// ---------------------------------------------------------------------------------------------------------------
// Zipkin v2
// ---------------------------------------------------------------------------------------------------------------

export function toZipkin(spans: FlatSpan[]): string {
  const out = spans.map(({ span, service }) => {
    const tags: Record<string, string> = {};
    for (const a of span.attributes ?? []) tags[a.key] = String(plain(a.value));
    if (span.status?.code !== undefined) tags['otel.status_code'] = isError(span) ? 'ERROR' : span.status.code === 1 ? 'OK' : 'UNSET';
    if (isError(span)) tags.error = span.status.message || 'error';
    const z: Record<string, unknown> = { traceId: span.traceId, id: span.spanId };
    if (span.parentSpanId) z.parentId = span.parentSpanId;
    if (SPAN_KIND[span.kind]) z.kind = SPAN_KIND[span.kind];
    z.name = span.name;
    z.timestamp = micros(span.startTimeUnixNano);
    z.duration = durationMicros(span);
    z.localEndpoint = { serviceName: service };
    if (span.events?.length) z.annotations = span.events.map((e) => ({ timestamp: micros(e.timeUnixNano), value: e.name }));
    z.tags = tags;
    return z;
  });
  return JSON.stringify(out) + '\n';
}

// ---------------------------------------------------------------------------------------------------------------
// Jaeger JSON
// ---------------------------------------------------------------------------------------------------------------

function jaegerTag(key: string, v: Plain): { key: string; type: string; value: Plain } {
  if (typeof v === 'boolean') return { key, type: 'bool', value: v };
  if (typeof v === 'number') return { key, type: Number.isInteger(v) ? 'int64' : 'float64', value: v };
  return { key, type: 'string', value: v };
}

export function toJaeger(spans: FlatSpan[]): string {
  const traceOrder: string[] = [];
  const byTrace = new Map<string, FlatSpan[]>();
  for (const s of spans) {
    const list = byTrace.get(s.span.traceId);
    if (list) list.push(s);
    else {
      byTrace.set(s.span.traceId, [s]);
      traceOrder.push(s.span.traceId);
    }
  }
  const data = traceOrder.map((traceID) => {
    const processIds = new Map<string, string>();
    const processes: Record<string, { serviceName: string; tags: never[] }> = {};
    const idOf = (service: string): string => {
      let id = processIds.get(service);
      if (!id) {
        id = `p${processIds.size + 1}`;
        processIds.set(service, id);
        processes[id] = { serviceName: service, tags: [] };
      }
      return id;
    };
    const out = (byTrace.get(traceID) ?? []).map(({ span, service }) => {
      const references: Array<{ refType: string; traceID: string; spanID: string }> = [];
      if (span.parentSpanId) references.push({ refType: 'CHILD_OF', traceID, spanID: span.parentSpanId });
      for (const l of span.links ?? []) references.push({ refType: 'FOLLOWS_FROM', traceID: l.traceId, spanID: l.spanId });
      const tags = (span.attributes ?? []).map((a) => jaegerTag(a.key, plain(a.value)));
      if (SPAN_KIND[span.kind]) tags.push(jaegerTag('span.kind', SPAN_KIND[span.kind].toLowerCase()));
      if (isError(span)) {
        tags.push(jaegerTag('error', true));
        if (span.status.message) tags.push(jaegerTag('otel.status_description', span.status.message));
      }
      const logs = (span.events ?? []).map((e) => ({
        timestamp: micros(e.timeUnixNano),
        fields: [jaegerTag('event', e.name), ...(e.attributes ?? []).map((a) => jaegerTag(a.key, plain(a.value)))],
      }));
      return {
        traceID,
        spanID: span.spanId,
        operationName: span.name,
        references,
        startTime: micros(span.startTimeUnixNano),
        duration: durationMicros(span),
        tags,
        logs,
        processID: idOf(service),
        warnings: null,
      };
    });
    return { traceID, spans: out, processes, warnings: null };
  });
  return JSON.stringify({ data }) + '\n';
}

// ---------------------------------------------------------------------------------------------------------------
// Chrome Trace Event
// ---------------------------------------------------------------------------------------------------------------

interface Timed {
  start: number;
  end: number;
  index: number;
}

/**
 * Puts spans in lanes, so that in each lane the spans nest or follow each other: that is what a viewer of complete
 * events needs. A span starts the earliest lane in which it fits inside the span that is open there, or after it.
 * Parents come before their children when they start together. Returns the lane of each span, by its index.
 */
export function packLanes(items: Timed[]): number[] {
  const lanes: number[][] = [];
  const out: number[] = new Array<number>(items.length).fill(0);
  const order = [...items].sort((a, b) => a.start - b.start || b.end - a.end || a.index - b.index);
  for (const it of order) {
    let placed = -1;
    for (let l = 0; l < lanes.length && placed < 0; l++) {
      const open = lanes[l];
      while (open.length && open[open.length - 1] <= it.start) open.pop();
      if (!open.length || it.end <= open[open.length - 1]) placed = l;
    }
    if (placed < 0) {
      lanes.push([]);
      placed = lanes.length - 1;
    }
    lanes[placed].push(it.end);
    out[it.index] = placed;
  }
  return out;
}

export function toChromeTrace(spans: FlatSpan[]): string {
  const events: Array<Record<string, unknown>> = [];
  const pids = new Map<string, number>();
  let nextTid = 1;
  // a thread for each lane of each trace of each service, in order of first appearance
  const groups = new Map<string, number[]>();
  const groupOrder: string[] = [];
  spans.forEach(({ span, service }, index) => {
    if (!pids.has(service)) {
      pids.set(service, pids.size + 1);
      events.push({ name: 'process_name', ph: 'M', pid: pids.get(service), tid: 0, args: { name: service } });
    }
    const key = `${service}\u0000${span.traceId}`;
    const list = groups.get(key);
    if (list) list.push(index);
    else {
      groups.set(key, [index]);
      groupOrder.push(key);
    }
  });
  const tidOf = new Map<string, number>();
  const spanLane = new Array<{ pid: number; tid: number }>(spans.length);
  for (const key of groupOrder) {
    const indexes = groups.get(key) ?? [];
    const items = indexes.map((index, i) => ({
      start: micros(spans[index].span.startTimeUnixNano),
      end: micros(spans[index].span.startTimeUnixNano) + durationMicros(spans[index].span),
      index: i,
    }));
    const lanes = packLanes(items);
    const pid = pids.get(spans[indexes[0]].service) ?? 0;
    indexes.forEach((index, i) => {
      const laneKey = `${key}\u0000${lanes[i]}`;
      let tid = tidOf.get(laneKey);
      if (tid === undefined) {
        tid = nextTid++;
        tidOf.set(laneKey, tid);
        const trace = spans[index].span.traceId.slice(0, 8);
        events.push({ name: 'thread_name', ph: 'M', pid, tid, args: { name: lanes[i] === 0 ? `trace ${trace}` : `trace ${trace} (lane ${lanes[i] + 1})` } });
      }
      spanLane[index] = { pid, tid };
    });
  }
  spans.forEach(({ span }, index) => {
    const { pid, tid } = spanLane[index];
    const args: Record<string, unknown> = { traceId: span.traceId, spanId: span.spanId };
    if (span.parentSpanId) args.parentSpanId = span.parentSpanId;
    for (const a of span.attributes ?? []) args[a.key] = plain(a.value);
    if (isError(span)) args.error = span.status.message || 'error';
    events.push({ name: span.name, cat: 'otel', ph: 'X', ts: micros(span.startTimeUnixNano), dur: durationMicros(span), pid, tid, args });
    for (const e of span.events ?? []) {
      events.push({ name: e.name, cat: 'otel.event', ph: 'i', s: 't', ts: micros(e.timeUnixNano), pid, tid, args: { spanId: span.spanId } });
    }
  });
  return JSON.stringify({ traceEvents: events, displayTimeUnit: 'ms' }) + '\n';
}

// ---------------------------------------------------------------------------------------------------------------
// In a bundle (RP-OUT-008)
// ---------------------------------------------------------------------------------------------------------------

export function convertTraces(tracesJsonl: string, id: TraceFormatId): string {
  const spans = readSpans(tracesJsonl);
  if (id === 'zipkin') return toZipkin(spans);
  if (id === 'jaeger') return toJaeger(spans);
  return toChromeTrace(spans);
}

/**
 * The bundle with the chosen formats added under `exports/`, and listed in manifest.json with their SHA-256 (RP-OUT-003).
 * Nothing else in it changes, so the OTLP files and the answer key are the same bytes. With no format chosen the bundle
 * is returned as it is.
 */
export function addTraceExports(bundle: Bundle, ids: readonly TraceFormatId[]): Bundle {
  const chosen = TRACE_FORMATS.filter((f) => ids.includes(f.id));
  if (chosen.length === 0) return bundle;
  const files: Record<string, string> = { ...bundle.files };
  const manifest: BundleManifest = structuredClone(bundle.manifest);
  for (const source of ['traces.otlp.json', 'twin/traces.otlp.json']) {
    const jsonl = bundle.files[source];
    if (jsonl === undefined) continue;
    const spans = readSpans(jsonl);
    for (const format of chosen) {
      const name = `exports/${source.startsWith('twin/') ? 'twin/' : ''}traces.${format.id}.json`;
      const content = format.id === 'zipkin' ? toZipkin(spans) : format.id === 'jaeger' ? toJaeger(spans) : toChromeTrace(spans);
      files[name] = content;
      const bytes = utf8Bytes(content);
      manifest.files[name] = { sha256: sha256Hex(bytes), bytes: bytes.length, format: format.manifestFormat };
    }
  }
  files['manifest.json'] = JSON.stringify(manifest, null, 2) + '\n';
  return { ...bundle, files, manifest };
}
