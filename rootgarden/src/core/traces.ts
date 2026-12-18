/**
 * Reads OTLP/JSON Lines into sorted flows and runs of shared state, waterfall spans, and bidirectional span links
 * (RG-010, RG-011, bundle-format.md §4, tabular.md §1–§2). The bytes come in pieces and the traces go out one at a time
 * (RG-004): the text of the file is never held as a whole, and a waterfall is built only when its trace is opened.
 */

import { CheckError } from '../../../rootproof/src/core/archive.ts';
import { JsonReader } from './json-reader.ts';
import { LineReader } from './line-reader.ts';
import { findStringAttr, parseAttributes, type OtlpAttribute } from './otlp-values.ts';
import type { SpanAttribute, SpanBackLink, SpanEvent, SpanLink, TraceRecord, TraceSpan, TraceSummary } from './types.ts';

interface OtlpEvent {
  name?: string;
  timeUnixNano?: string | number;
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
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  attributes?: OtlpAttribute[];
  events?: OtlpEvent[];
  links?: OtlpLink[];
  status?: { code?: number | string; message?: string };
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
  /**
   * A file from somewhere else, which may be written in other ways than a bundle's: one value over many lines, a list of
   * requests, a byte order mark, times as numbers and codes by name.
   */
  anyLayout?: boolean;
}

const BUNDLE_TRACES: TracesSource = {
  label: 'traces.otlp.json',
  refuse: (why) => new CheckError('invalid_bundle', why),
};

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
  /** How many traces there are. They are numbered by their place in the list: by the start of their root, then by id. */
  length: number;
  /** The place of a trace, or undefined when the file does not hold it. */
  placeOf(traceId: string): number | undefined;
  /** The row of one trace, without its spans. */
  row(at: number): TraceSummary;
  /** The spans of one trace as they were read, for the index. */
  spans(at: number): readonly IndexedSpan[];
  hasSpan(traceId: string, spanId: string): boolean;
  /** The start of the first flow in nanoseconds, where the clock of the page is 0; null when there is no trace. */
  zero: bigint | null;
  /** The places of the other traces that one trace links to. */
  reads(at: number): number[];
  /** One trace with its waterfall, built now. */
  record(at: number): TraceRecord;
}

/** What the index reads of a span. */
export type IndexedSpan = Pick<RawSpan, 'spanId' | 'name' | 'component' | 'service' | 'attributes'>;

/** Takes the bytes of a file of traces in pieces, and parses each line when it is whole. */
export class TraceCollector {
  private readonly source: TracesSource;
  private readonly lines: LineReader | JsonReader;
  private readonly byTrace = new Map<string, RawSpan[]>();
  private spanCount = 0;
  /** Takes the requests that hold logs or metrics, which a collector may write to the same file. */
  private readonly other: (req: object, lineNo: number) => void;

  constructor(source: TracesSource = BUNDLE_TRACES, other: (req: object, lineNo: number) => void = () => {}) {
    this.source = source;
    this.other = other;
    this.lines = new (source.anyLayout ? JsonReader : LineReader)(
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

  private nano(given: string | number | undefined, field: string): bigint {
    const raw = this.source.anyLayout && Number.isInteger(given) ? BigInt(given as number).toString() : given;
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
      throw this.source.refuse(`invalid ${field} timestamp in ${this.source.label}`);
    }
    return BigInt(raw);
  }

  private readLine(line: string, lineNo: number): void {
    const { label, refuse } = this.source;
    let req: OtlpRequest | OtlpRequest[];
    try {
      req = JSON.parse(line) as OtlpRequest | OtlpRequest[];
    } catch {
      throw refuse(this.source.anyLayout ? `${label} is not valid JSON: part ${lineNo} of it cannot be read` : `${label} line ${lineNo} is not valid JSON: OTLP/JSON Lines has one request per line`);
    }
    try {
      for (const one of this.source.anyLayout && Array.isArray(req) ? req : [req as OtlpRequest]) this.readRequest(one, lineNo);
    } catch (err) {
      // a list that is no list, or an item that is null: the line is JSON, but not OTLP
      if (err instanceof TypeError) throw refuse(`${label} line ${lineNo} is not an OTLP request`);
      throw err;
    }
  }

  private readRequest(req: OtlpRequest, lineNo: number): void {
    const { label, refuse } = this.source;
    if ('resourceLogs' in req || 'resourceMetrics' in req) this.other(req, lineNo);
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
          const named = this.source.anyLayout ? codeNum : null;
          const statusCode: 0 | 1 | 2 = codeNum === 1 || named === 'STATUS_CODE_OK' ? 1 : codeNum === 2 || named === 'STATUS_CODE_ERROR' ? 2 : 0;
          const events = (s.events ?? []).map((ev) => {
            const given = String(ev.timeUnixNano);
            const timeNano = /^\d+$/.test(given) ? given : start.toString();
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
            startNano: start.toString(),
            endNano: end.toString(),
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

/** Spans that link to one span, as many as the page lists. */
const MAX_BACK_LINKS = 25;

const PIECE = 1024 * 1024;

/** Every trace of a file whose bytes are all here. */
export function parseTracesOtlp(bytes: Uint8Array): TraceRecord[] {
  const traces = collectTraces(bytes);
  return Array.from({ length: traces.length }, (_, at) => traces.record(at));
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

  // The order of the list: by the start of the first root, then by id.
  const order = [...byTrace].map(([traceId, spans]) => ({ traceId, spans, rootStart: rootStartOf(spans) }));
  order.sort((a, b) =>
    a.rootStart < b.rootStart ? -1 : a.rootStart > b.rootStart ? 1 : a.traceId.localeCompare(b.traceId),
  );

  // The clock starts with the first flow, as `start_ms` of tabular.md section 2 does
  const firstFlow = (order.find((t) => !sharedTraces.has(t.traceId)) ?? order[0])?.rootStart ?? 0n;

  // The ordered waterfall of one trace.
  const build = (traceId: string, rawSpans: readonly RawSpan[]): TraceSpan[] => {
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

    const traceStart = sortedByStart[0]!.start;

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

    return ordered.map(({ raw, depth }) => {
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
      const back = backLinksByTarget.get(`${traceId}:${raw.spanId}`) ?? [];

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
        // a run can be read by every flow of the file, and the page lists the first of them
        backLinks: back.slice(0, MAX_BACK_LINKS),
        backLinkCount: back.length,
      };
    });
  };

  // The row of one trace: the same figures as its waterfall gives, without building it.
  const summarise = (traceId: string, all: readonly RawSpan[], rootStart: bigint): TraceSummary => {
    const ids = new Set<string>();
    const spans = all.filter((s) => !ids.has(s.spanId) && ids.add(s.spanId));
    let root: RawSpan | null = null;
    let start = spans[0]!.start;
    let end = spans[0]!.end;
    let errorCount = 0;
    let outgoingLinkCount = 0;
    let incomingLinkCount = 0;
    for (const sp of spans) {
      if (sp.start < start) start = sp.start;
      if (sp.end > end) end = sp.end;
      if (sp.statusCode === 2) errorCount++;
      outgoingLinkCount += sp.links.length;
      incomingLinkCount += backLinksByTarget.get(`${traceId}:${sp.spanId}`)?.length ?? 0;
      const isFirst = sp.start === rootStart && (root === null || sp.spanId.localeCompare(root.spanId) < 0);
      if (isFirst && (isRoot(sp, ids) || !spans.some((s) => isRoot(s, ids)))) root = sp;
    }
    return {
      traceId,
      kind: sharedTraces.has(traceId) ? 'shared' : 'flow',
      rootSpanName: root!.name,
      rootService: root!.service,
      rootComponent: root!.component,
      startNano: start.toString(),
      endNano: end.toString(),
      startMs: wholeMs(rootStart - firstFlow),
      durationMs: Math.max(0, nanoDiffMs(end, start)),
      spanCount: spans.length,
      errorCount,
      outgoingLinkCount,
      incomingLinkCount,
    };
  };

  const places = new Map(order.map((t, at) => [t.traceId, at]));
  const row = (at: number) => summarise(order[at]!.traceId, order[at]!.spans, order[at]!.rootStart);
  return {
    flowCount: byTrace.size - sharedTraces.size,
    sharedRunCount: sharedTraces.size,
    spanCount,
    length: order.length,
    placeOf: (traceId) => places.get(traceId),
    row,
    hasSpan: (traceId, spanId) => spanLookup.has(`${traceId}:${spanId}`),
    zero: order.length > 0 ? firstFlow : null,
    spans: (at) => order[at]!.spans,
    reads: (at) => {
      const { traceId, spans } = order[at]!;
      const links = spans.flatMap((s) => s.links).filter((l) => l.traceId !== traceId && spanLookup.has(`${l.traceId}:${l.spanId}`));
      return [...new Set(links.map((l) => places.get(l.traceId)!))];
    },
    record: (at) => ({ ...row(at), spans: build(order[at]!.traceId, order[at]!.spans) }),
  };
}

/** Whole milliseconds, rounded down, also below 0. */
export function wholeMs(nanos: bigint): number {
  const ms = nanos / 1_000_000n;
  return Number(ms * 1_000_000n > nanos ? ms - 1n : ms);
}

const isRoot = (s: RawSpan, ids: ReadonlySet<string>): boolean =>
  !s.parentSpanId || !ids.has(s.parentSpanId) || s.parentSpanId === s.spanId;

/** The start of the first span without a parent in its trace, or of the first span when every one has a parent. */
function rootStartOf(spans: readonly RawSpan[]): bigint {
  const ids = new Set(spans.map((s) => s.spanId));
  const roots = spans.filter((s) => isRoot(s, ids));
  return (roots.length > 0 ? roots : spans).reduce((first, s) => (s.start < first ? s.start : first), (roots[0] ?? spans[0]!).start);
}
