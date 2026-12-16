/**
 * Reads OTLP/JSON Lines into sorted flows and runs of shared state, waterfall spans, and bidirectional span links
 * (RG-010, RG-011, bundle-format.md §4, tabular.md §1–§2). The bytes come in pieces and the traces go out one at a time
 * (RG-004): neither the text of the file nor the finished traces are ever held as a whole here.
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { LineReader } from './line-reader.ts';
import type { SpanAttribute, SpanBackLink, SpanEvent, SpanLink, TraceRecord, TraceSpan } from './types.ts';

interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values?: OtlpAnyValue[] };
  kvlistValue?: { values?: OtlpAttribute[] };
  bytesValue?: string;
}

interface OtlpAttribute {
  key: string;
  value?: OtlpAnyValue;
}

interface OtlpEvent {
  name?: string;
  timeUnixNano?: string;
  attributes?: OtlpAttribute[];
}

interface OtlpLink {
  traceId?: string;
  spanId?: string;
  attributes?: OtlpAttribute[];
}

interface OtlpSpan {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name?: string;
  startTimeUnixNano?: string;
  endTimeUnixNano?: string;
  attributes?: OtlpAttribute[];
  events?: OtlpEvent[];
  links?: OtlpLink[];
  status?: { code?: number; message?: string };
}

interface OtlpRequest {
  resourceSpans?: Array<{
    resource?: { attributes?: OtlpAttribute[] };
    scopeSpans?: Array<{ spans?: OtlpSpan[] }>;
  }>;
}

interface RawSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  service: string;
  component: string;
  start: bigint;
  end: bigint;
  startNano: string;
  endNano: string;
  statusCode: 0 | 1 | 2;
  statusMessage: string;
  attributes: SpanAttribute[];
  events: Array<{ name: string; time: bigint; timeNano: string; attributes: SpanAttribute[] }>;
  links: Array<{ traceId: string; spanId: string; attributes: SpanAttribute[] }>;
}

/** How the reader names the file, and the error it throws when the file is not what it says. */
export interface TracesSource {
  label: string;
  refuse: (why: string) => Error;
}

const BUNDLE_TRACES: TracesSource = {
  label: 'traces.otlp.json',
  refuse: (why) => new CheckError('invalid_bundle', why),
};

function formatAnyValue(val: OtlpAnyValue | undefined): { value: string; kind: SpanAttribute['kind'] } | null {
  if (!val) return null;
  if (val.stringValue !== undefined) return { value: String(val.stringValue), kind: 'string' };
  if (val.boolValue !== undefined) return { value: val.boolValue ? 'true' : 'false', kind: 'boolean' };
  if (val.intValue !== undefined) return { value: String(val.intValue), kind: 'number' };
  if (val.doubleValue !== undefined) {
    return Number.isFinite(val.doubleValue) ? { value: String(val.doubleValue), kind: 'number' } : null;
  }
  if (val.bytesValue !== undefined) return { value: String(val.bytesValue), kind: 'string' };
  if (val.arrayValue !== undefined) {
    const items = (val.arrayValue.values ?? []).map((item) => formatAnyValue(item)?.value ?? 'null');
    return { value: `[${items.join(', ')}]`, kind: 'complex' };
  }
  if (val.kvlistValue !== undefined) {
    const pairs = (val.kvlistValue.values ?? []).map((kv) => `${kv.key}: ${formatAnyValue(kv.value)?.value ?? 'null'}`);
    return { value: `{${pairs.join(', ')}}`, kind: 'complex' };
  }
  return null;
}

function parseAttributes(list: OtlpAttribute[] | undefined): SpanAttribute[] {
  if (!list || list.length === 0) return [];
  const out: SpanAttribute[] = [];
  for (const item of list) {
    if (!item || typeof item.key !== 'string') continue;
    const formatted = formatAnyValue(item.value);
    if (formatted) out.push({ key: item.key, value: formatted.value, kind: formatted.kind });
  }
  return out;
}

function findStringAttr(attrs: readonly SpanAttribute[], key: string): string | null {
  for (const attr of attrs) {
    if (attr.key === key && attr.kind === 'string' && attr.value !== '') return attr.value;
  }
  return null;
}

export function componentOf(attrs: readonly SpanAttribute[], service: string): string {
  const tool = findStringAttr(attrs, 'gen_ai.tool.name');
  if (tool) return `tool:${tool}`;
  const agent = findStringAttr(attrs, 'gen_ai.agent.name');
  if (agent) return `agent:${agent}`;
  return service !== '' ? service : 'unknown';
}

function nanoDiffMs(later: bigint, earlier: bigint): number {
  const diff = later - earlier;
  return Number(diff) / 1e6;
}

/** What a file of traces holds, once its last line has been read. */
export interface CollectedTraces {
  flowCount: number;
  sharedRunCount: number;
  spanCount: number;
  /** Every trace by its start, each built when it is asked for. It can be gone through once. */
  records(): Generator<TraceRecord, void, undefined>;
}

/** Takes the bytes of a file of traces in pieces, and parses each line when it is whole. */
export class TraceCollector {
  private readonly source: TracesSource;
  private readonly lines: LineReader;
  private readonly byTrace = new Map<string, RawSpan[]>();
  private spanCount = 0;
  /** What a file without spans holds instead, to say so: `resourceLogs` or `resourceMetrics`. */
  private otherSignal: 'logs' | 'metrics' | null = null;

  constructor(source: TracesSource = BUNDLE_TRACES) {
    this.source = source;
    this.lines = new LineReader(
      (text, lineNo) => this.readLine(text, lineNo),
      (why) => source.refuse(`${source.label} ${why}`),
    );
  }

  push(bytes: Uint8Array): void {
    this.lines.push(bytes);
  }

  /** Reads the last line and ties the spans together. Which traces are shared state is known only now. */
  finish(): CollectedTraces {
    this.lines.end();
    return linkTraces(this.byTrace, this.spanCount);
  }

  /** Why a file that was read to its end holds no traces, or null when it does. */
  get nothingFound(): string | null {
    if (this.spanCount > 0) return null;
    return this.otherSignal === null
      ? `${this.source.label} holds no spans, so it is not an OTLP/JSON file of traces`
      : `${this.source.label} holds ${this.otherSignal} and no spans; Rootgarden opens loose files of traces only`;
  }

  private nano(raw: string | undefined, field: string): bigint {
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
      throw this.source.refuse(`invalid ${field} timestamp in ${this.source.label}`);
    }
    return BigInt(raw);
  }

  private readLine(line: string, lineNo: number): void {
    const { label, refuse } = this.source;
    let req: OtlpRequest;
    try {
      req = JSON.parse(line) as OtlpRequest;
    } catch {
      throw refuse(`${label} line ${lineNo} is not valid JSON: OTLP/JSON Lines has one request per line`);
    }
    try {
      this.readRequest(req, lineNo);
    } catch (err) {
      // a list that is no list, or an item that is null: the line is JSON, but not OTLP
      if (err instanceof TypeError) throw refuse(`${label} line ${lineNo} is not an OTLP request`);
      throw err;
    }
  }

  private readRequest(req: OtlpRequest, lineNo: number): void {
    const { label, refuse } = this.source;
    if ('resourceLogs' in req) this.otherSignal = 'logs';
    else if ('resourceMetrics' in req) this.otherSignal = 'metrics';
    for (const rs of req.resourceSpans ?? []) {
      const resAttrs = parseAttributes(rs.resource?.attributes);
      const service = findStringAttr(resAttrs, 'service.name') ?? 'unknown';
      for (const scope of rs.scopeSpans ?? []) {
        for (const s of scope.spans ?? []) {
          if (typeof s.traceId !== 'string' || s.traceId === '' || typeof s.spanId !== 'string' || s.spanId === '') {
            throw refuse(`${label} line ${lineNo} has a span without traceId or spanId`);
          }
          const start = this.nano(s.startTimeUnixNano, 'startTimeUnixNano');
          const end = this.nano(s.endTimeUnixNano, 'endTimeUnixNano');
          const attrs = parseAttributes(s.attributes);
          const codeNum = s.status?.code;
          const statusCode: 0 | 1 | 2 = codeNum === 1 ? 1 : codeNum === 2 ? 2 : 0;
          const events = (s.events ?? []).map((ev) => {
            const timeNano = typeof ev.timeUnixNano === 'string' && /^\d+$/.test(ev.timeUnixNano) ? ev.timeUnixNano : s.startTimeUnixNano!;
            return {
              name: typeof ev.name === 'string' && ev.name !== '' ? ev.name : 'event',
              time: BigInt(timeNano),
              timeNano,
              attributes: parseAttributes(ev.attributes),
            };
          });
          const links = (s.links ?? [])
            .filter((lnk): lnk is { traceId: string; spanId: string; attributes?: OtlpAttribute[] } =>
              typeof lnk.traceId === 'string' && lnk.traceId !== '' && typeof lnk.spanId === 'string' && lnk.spanId !== '',
            )
            .map((lnk) => ({
              traceId: lnk.traceId,
              spanId: lnk.spanId,
              attributes: parseAttributes(lnk.attributes),
            }));

          const raw: RawSpan = {
            traceId: s.traceId,
            spanId: s.spanId,
            parentSpanId: typeof s.parentSpanId === 'string' && s.parentSpanId !== '' ? s.parentSpanId : null,
            name: typeof s.name === 'string' && s.name !== '' ? s.name : s.spanId,
            service,
            component: componentOf(attrs, service),
            start,
            end: end >= start ? end : start,
            startNano: s.startTimeUnixNano!,
            endNano: s.endTimeUnixNano!,
            statusCode,
            statusMessage: typeof s.status?.message === 'string' ? s.status.message : '',
            attributes: attrs,
            events,
            links,
          };
          let bucket = this.byTrace.get(raw.traceId);
          if (!bucket) {
            bucket = [];
            this.byTrace.set(raw.traceId, bucket);
          }
          bucket.push(raw);
          this.spanCount += 1;
        }
      }
    }
  }
}

const PIECE = 1024 * 1024;

/** Every trace of a file whose bytes are all here. */
export function parseTracesOtlp(bytes: Uint8Array): TraceRecord[] {
  return [...collectTraces(bytes).records()];
}

/** The same, with the traces left to build. */
export function collectTraces(bytes: Uint8Array): CollectedTraces {
  const collector = new TraceCollector();
  for (let at = 0; at < bytes.length; at += PIECE) collector.push(bytes.subarray(at, at + PIECE));
  return collector.finish();
}

function linkTraces(byTrace: ReadonlyMap<string, RawSpan[]>, spanCount: number): CollectedTraces {
  // Index all spans by traceId:spanId and determine shared-state traces (a trace linked to from another trace).
  const spanLookup = new Map<string, RawSpan>();
  const sharedTraces = new Set<string>();
  for (const [traceId, spans] of byTrace.entries()) {
    for (const sp of spans) {
      spanLookup.set(`${traceId}:${sp.spanId}`, sp);
    }
  }
  for (const [traceId, spans] of byTrace.entries()) {
    for (const sp of spans) {
      for (const lnk of sp.links) {
        if (lnk.traceId !== traceId && spanLookup.has(`${lnk.traceId}:${lnk.spanId}`)) {
          sharedTraces.add(lnk.traceId);
        }
      }
    }
  }

  // Collect back-links for every target span so a reader can jump from shared state back to flows (RG-011).
  const backLinksByTarget = new Map<string, SpanBackLink[]>();
  for (const [traceId, spans] of byTrace.entries()) {
    const fromTraceKind: 'flow' | 'shared' = sharedTraces.has(traceId) ? 'shared' : 'flow';
    for (const sp of spans) {
      for (const lnk of sp.links) {
        const key = `${lnk.traceId}:${lnk.spanId}`;
        if (!spanLookup.has(key)) continue;
        let list = backLinksByTarget.get(key);
        if (!list) {
          list = [];
          backLinksByTarget.set(key, list);
        }
        list.push({
          fromTraceId: traceId,
          fromSpanId: sp.spanId,
          fromTraceKind,
          fromService: sp.service,
          fromSpanName: sp.name,
        });
      }
    }
  }

  // Compute global earliest start time across all traces.
  let globalMinStart: bigint | null = null;
  for (const spans of byTrace.values()) {
    for (const sp of spans) {
      if (globalMinStart === null || sp.start < globalMinStart) globalMinStart = sp.start;
    }
  }
  const bundleStart = globalMinStart ?? 0n;

  // The order of the list: by the start of the first root, then by id.
  const order = [...byTrace].map(([traceId, spans]) => ({ traceId, spans, rootStart: rootStartOf(spans) }));
  order.sort((a, b) =>
    a.rootStart < b.rootStart ? -1 : a.rootStart > b.rootStart ? 1 : a.traceId.localeCompare(b.traceId),
  );

  // Build the ordered waterfall of one trace.
  const build = (traceId: string, rawSpans: readonly RawSpan[]): TraceRecord => {
    const idsInTrace = new Set(rawSpans.map((s) => s.spanId));
    const sortedByStart = [...rawSpans].sort((a, b) =>
      a.start < b.start ? -1 : a.start > b.start ? 1 : a.spanId.localeCompare(b.spanId),
    );

    const roots: RawSpan[] = [];
    const childrenOf = new Map<string, RawSpan[]>();
    for (const sp of sortedByStart) {
      if (!sp.parentSpanId || !idsInTrace.has(sp.parentSpanId) || sp.parentSpanId === sp.spanId) {
        roots.push(sp);
      } else {
        let kids = childrenOf.get(sp.parentSpanId);
        if (!kids) {
          kids = [];
          childrenOf.set(sp.parentSpanId, kids);
        }
        kids.push(sp);
      }
    }

    let traceStart = sortedByStart[0]!.start;
    let traceEnd = sortedByStart[0]!.end;
    for (const sp of sortedByStart) {
      if (sp.start < traceStart) traceStart = sp.start;
      if (sp.end > traceEnd) traceEnd = sp.end;
    }
    const primaryRoot = roots[0] ?? sortedByStart[0]!;

    // Pre-order DFS traversal with cycle guard so even malformed parent cycles never loop.
    const ordered: Array<{ raw: RawSpan; depth: number }> = [];
    const visited = new Set<string>();
    const visit = (node: RawSpan, depth: number) => {
      if (visited.has(node.spanId)) return;
      visited.add(node.spanId);
      ordered.push({ raw: node, depth });
      for (const child of childrenOf.get(node.spanId) ?? []) {
        visit(child, depth + 1);
      }
    };
    for (const root of roots) visit(root, 0);
    for (const leftover of sortedByStart) {
      if (!visited.has(leftover.spanId)) visit(leftover, 0);
    }

    let errorCount = 0;
    let outgoingLinkCount = 0;
    let incomingLinkCount = 0;

    const traceSpans: TraceSpan[] = ordered.map(({ raw, depth }) => {
      if (raw.statusCode === 2) errorCount++;
      const links: SpanLink[] = raw.links.map((lnk) => {
        const target = spanLookup.get(`${lnk.traceId}:${lnk.spanId}`);
        const targetKind: SpanLink['targetKind'] = !target
          ? 'missing'
          : sharedTraces.has(lnk.traceId)
            ? 'shared'
            : 'flow';
        return {
          traceId: lnk.traceId,
          spanId: lnk.spanId,
          attributes: lnk.attributes,
          targetExists: Boolean(target),
          targetKind,
          targetService: target?.service ?? null,
          targetSpanName: target?.name ?? null,
        };
      });
      const backLinks = backLinksByTarget.get(`${traceId}:${raw.spanId}`) ?? [];
      outgoingLinkCount += links.length;
      incomingLinkCount += backLinks.length;

      const events: SpanEvent[] = raw.events.map((ev) => ({
        name: ev.name,
        timeNano: ev.timeNano,
        offsetMs: Math.max(0, nanoDiffMs(ev.time, raw.start)),
        attributes: ev.attributes,
      }));

      return {
        traceId: raw.traceId,
        spanId: raw.spanId,
        parentSpanId: raw.parentSpanId,
        depth,
        name: raw.name,
        service: raw.service,
        component: raw.component,
        startNano: raw.startNano,
        endNano: raw.endNano,
        startOffsetMs: Math.max(0, nanoDiffMs(raw.start, traceStart)),
        durationMs: Math.max(0, nanoDiffMs(raw.end, raw.start)),
        statusCode: raw.statusCode,
        statusMessage: raw.statusMessage,
        attributes: raw.attributes,
        events,
        links,
        backLinks,
      };
    });

    return {
      traceId,
      kind: sharedTraces.has(traceId) ? 'shared' : 'flow',
      rootSpanName: primaryRoot.name,
      rootService: primaryRoot.service,
      rootComponent: primaryRoot.component,
      startNano: traceStart.toString(),
      endNano: traceEnd.toString(),
      bundleOffsetMs: Math.max(0, nanoDiffMs(traceStart, bundleStart)),
      durationMs: Math.max(0, nanoDiffMs(traceEnd, traceStart)),
      spanCount: traceSpans.length,
      errorCount,
      outgoingLinkCount,
      incomingLinkCount,
      spans: traceSpans,
    };
  };

  return {
    flowCount: byTrace.size - sharedTraces.size,
    sharedRunCount: sharedTraces.size,
    spanCount,
    *records() {
      for (const { traceId, spans } of order) yield build(traceId, spans);
    },
  };
}

/** The start of the first span without a parent in its trace, or of the first span when every one has a parent. */
function rootStartOf(spans: readonly RawSpan[]): bigint {
  const ids = new Set(spans.map((s) => s.spanId));
  const isRoot = (s: RawSpan) => !s.parentSpanId || !ids.has(s.parentSpanId) || s.parentSpanId === s.spanId;
  const roots = spans.filter(isRoot);
  return (roots.length > 0 ? roots : spans).reduce((first, s) => (s.start < first ? s.start : first), (roots[0] ?? spans[0]!).start);
}
