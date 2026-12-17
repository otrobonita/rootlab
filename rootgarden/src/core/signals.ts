/**
 * The logs and metrics of an open file (RG-013). They are read in the worker after the traces have shown, a piece at a time, so
 * that the page is answered in between. The records stay in the worker: a trace takes those of its spans with it when it is
 * opened, and the page asks for those under no span a part at a time.
 */

import { LineReader } from './line-reader.ts';
import { findStringAttr, formatAnyValue, parseAttributes, type OtlpAnyValue, type OtlpAttribute } from './otlp-values.ts';
import type { TracesSource } from './traces.ts';
import type { Exemplar, LogRecord, MetricPoint, MetricView, SignalsSummary, TraceRecord } from './types.ts';

type Nano = string | number | undefined;

interface Resource {
  resource?: { attributes?: OtlpAttribute[] };
}
interface OtlpLogRecord {
  timeUnixNano?: Nano;
  observedTimeUnixNano?: Nano;
  severityNumber?: number;
  severityText?: string;
  eventName?: string;
  body?: OtlpAnyValue;
  attributes?: OtlpAttribute[];
  traceId?: string;
  spanId?: string;
}
interface OtlpPoint {
  attributes?: OtlpAttribute[];
  startTimeUnixNano?: Nano;
  timeUnixNano?: Nano;
  asDouble?: number;
  asInt?: string | number;
  count?: string | number;
  sum?: number;
  min?: number;
  max?: number;
  bucketCounts?: Array<string | number>;
  explicitBounds?: number[];
  scale?: number;
  zeroCount?: string | number;
  positive?: { offset?: number; bucketCounts?: Array<string | number> };
  negative?: { offset?: number; bucketCounts?: Array<string | number> };
  quantileValues?: Array<{ quantile?: number; value?: number }>;
  exemplars?: Array<{ timeUnixNano?: Nano; asDouble?: number; asInt?: string | number; traceId?: string; spanId?: string }>;
}
interface OtlpMetric {
  name?: string;
  unit?: string;
  description?: string;
  gauge?: { dataPoints?: OtlpPoint[] };
  sum?: { dataPoints?: OtlpPoint[] };
  histogram?: { dataPoints?: OtlpPoint[] };
  exponentialHistogram?: { dataPoints?: OtlpPoint[] };
  summary?: { dataPoints?: OtlpPoint[] };
}
interface OtlpSignals {
  resourceLogs?: Array<Resource & { scopeLogs?: Array<{ logRecords?: OtlpLogRecord[] }> }>;
  resourceMetrics?: Array<Resource & { scopeMetrics?: Array<{ metrics?: OtlpMetric[] }> }>;
}

const KINDS = [
  ['gauge', 'gauge'],
  ['sum', 'sum'],
  ['histogram', 'histogram'],
  ['exponentialHistogram', 'exponential histogram'],
  ['summary', 'summary'],
] as const;

/** What the traces say, for the signals to be tied to them. */
export interface SpanIndex {
  hasSpan(traceId: string, spanId: string): boolean;
  zero: bigint | null;
}

interface HeldLog extends Omit<LogRecord, 'ms' | 'offsetMs' | 'apart'> {
  time: bigint | null;
}

const ERROR = 17;
const textOr = (v: unknown, other: string): string => (typeof v === 'string' && v !== '' ? v : other);
const idOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' && !/^0+$/.test(v) ? v : null);
const numberOr = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** A time in nanoseconds; 0 is how OpenTelemetry writes that there is none. */
function timeOf(...values: Nano[]): bigint | null {
  for (const v of values) if ((typeof v === 'string' && /^\d+$/.test(v)) || (typeof v === 'number' && Number.isSafeInteger(v) && v > 0)) if (BigInt(v) > 0n) return BigInt(v);
  return null;
}
const serviceOf = (r: Resource): string => findStringAttr(parseAttributes(r.resource?.attributes), 'service.name') ?? 'unknown';
const byTime = (a: HeldLog, b: HeldLog): number => (a.time === null || b.time === null ? 0 : a.time < b.time ? -1 : a.time > b.time ? 1 : 0);
const spanKey = (traceId: string, spanId: string): string => `${traceId}:${spanId}`;
const msFrom = (zero: bigint | null, time: bigint | null): number | null => (zero === null || time === null ? null : Number(time - zero) / 1e6);

/** Takes the requests of a file one by one, and holds what they say. */
export class SignalStore {
  private readonly bySpan = new Map<string, HeldLog[]>();
  private readonly noSpan: HeldLog[] = [];
  private readonly metrics: Array<{ service: string; metric: OtlpMetric }> = [];
  private records = 0;
  private errors = 0;
  private first: bigint | null = null;
  private hasLogs = false;
  private hasMetrics = false;
  private spans: SpanIndex = { hasSpan: () => false, zero: null };
  /** The records under no span, in the order of time, once `tie` has told which they are. */
  private apart: Array<{ log: HeldLog; why: NonNullable<LogRecord['apart']> }> = [];

  get empty(): boolean {
    return !this.hasLogs && !this.hasMetrics;
  }

  take(request: object): void {
    const { resourceLogs, resourceMetrics } = request as OtlpSignals;
    if (resourceLogs) {
      this.hasLogs = true;
      for (const rl of resourceLogs) {
        const service = serviceOf(rl);
        for (const scope of rl.scopeLogs ?? []) for (const log of scope.logRecords ?? []) this.takeLog(service, log);
      }
    }
    if (resourceMetrics) {
      this.hasMetrics = true;
      for (const rm of resourceMetrics) {
        const service = serviceOf(rm);
        for (const scope of rm.scopeMetrics ?? []) for (const metric of scope.metrics ?? []) this.metrics.push({ service, metric });
      }
    }
  }

  private takeLog(service: string, log: OtlpLogRecord): void {
    const held: HeldLog = {
      time: timeOf(log.timeUnixNano, log.observedTimeUnixNano),
      severity: typeof log.severityNumber === 'number' ? log.severityNumber : 0,
      severityText: textOr(log.severityText, ''),
      event: textOr(log.eventName, '') || null,
      body: formatAnyValue(log.body)?.value ?? '',
      attributes: parseAttributes(log.attributes),
      service,
      traceId: idOf(log.traceId),
      spanId: idOf(log.spanId),
    };
    this.records += 1;
    if (held.severity >= ERROR) this.errors += 1;
    if (held.time !== null && (this.first === null || held.time < this.first)) this.first = held.time;
    if (held.traceId === null || held.spanId === null) {
      this.noSpan.push(held);
      return;
    }
    const key = spanKey(held.traceId, held.spanId);
    const list = this.bySpan.get(key);
    if (list) list.push(held);
    else this.bySpan.set(key, [held]);
  }

  /** This store with what another one holds: logs and metrics come in a file each. */
  join(other: SignalStore): this {
    for (const list of other.bySpan.values()) {
      const key = spanKey(list[0]!.traceId!, list[0]!.spanId!);
      this.bySpan.set(key, [...(this.bySpan.get(key) ?? []), ...list]);
    }
    for (const log of other.noSpan) this.noSpan.push(log);
    for (const metric of other.metrics) this.metrics.push(metric);
    this.records += other.records;
    this.errors += other.errors;
    if (other.first !== null && (this.first === null || other.first < this.first)) this.first = other.first;
    this.hasLogs ||= other.hasLogs;
    this.hasMetrics ||= other.hasMetrics;
    return this;
  }

  /** Ties the records and the exemplars to the traces, when everything has been read. */
  tie(spans: SpanIndex): SignalsSummary {
    this.spans = spans;
    const lost: HeldLog[] = [];
    for (const list of this.bySpan.values()) {
      list.sort(byTime);
      const { traceId, spanId } = list[0]!;
      if (!spans.hasSpan(traceId!, spanId!)) for (const log of list) lost.push(log);
    }
    this.apart = [...this.noSpan.map((log) => ({ log, why: 'no span' as const })), ...lost.map((log) => ({ log, why: 'span not there' as const }))].sort((a, b) => byTime(a.log, b.log));
    return {
      logs: this.hasLogs
        ? { records: this.records, underSpans: this.records - this.apart.length, withoutSpan: this.noSpan.length, lost: lost.length, errors: this.errors }
        : null,
      metrics: this.hasMetrics ? this.metricViews() : null,
      problems: [],
    };
  }

  private get zero(): bigint | null {
    return this.spans.zero ?? this.first;
  }

  private shown(log: HeldLog, spanStart: bigint | null): LogRecord {
    const { time, ...rest } = log;
    return { ...rest, ms: msFrom(this.zero, time), offsetMs: msFrom(spanStart, time) };
  }

  /** A trace with the records of each of its spans. */
  withLogs(trace: TraceRecord): TraceRecord {
    if (!this.hasLogs) return trace;
    return {
      ...trace,
      spans: trace.spans.map((s) => ({ ...s, logs: (this.bySpan.get(spanKey(s.traceId, s.spanId)) ?? []).map((log) => this.shown(log, BigInt(s.startNano))) })),
    };
  }

  /** A part of the records that are under no span, and how many there are. */
  logsApart(from: number, count: number): { total: number; records: LogRecord[] } {
    return { total: this.apart.length, records: this.apart.slice(from, from + count).map(({ log, why }) => ({ ...this.shown(log, null), apart: why })) };
  }

  private metricViews(): MetricView[] {
    // a metric is one by its service, name and kind: a collector writes its points in many requests
    const views = new Map<string, MetricView>();
    for (const { service, metric } of this.metrics) {
      for (const [field, kind] of KINDS) {
        const points = metric[field]?.dataPoints;
        if (!points) continue;
        const name = textOr(metric.name, 'no name');
        const key = JSON.stringify([service, name, kind]);
        let view = views.get(key);
        if (!view) views.set(key, (view = { name, service, unit: textOr(metric.unit, ''), description: textOr(metric.description, ''), kind, points: [] }));
        for (const p of points) view.points.push(this.point(p));
      }
    }
    const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return [...views.values()].sort((a, b) => byText(a.name, b.name) || byText(a.service, b.service));
  }

  private point(p: OtlpPoint): MetricPoint {
    const number = (asInt: string | number | undefined, asDouble: number | undefined): string | null =>
      // a whole number stays the text it came as: a double cannot hold every one
      asInt !== undefined ? String(asInt) : asDouble !== undefined ? String(asDouble) : null;
    const ms = (t: Nano) => msFrom(this.zero, timeOf(t));
    return {
      attributes: parseAttributes(p.attributes),
      startMs: ms(p.startTimeUnixNano),
      endMs: ms(p.timeUnixNano),
      value: number(p.asInt, p.asDouble),
      count: p.count === undefined ? null : String(p.count),
      sum: numberOr(p.sum),
      min: numberOr(p.min),
      max: numberOr(p.max),
      buckets: buckets(p),
      quantiles: (p.quantileValues ?? []).map((q) => ({ quantile: q.quantile ?? 0, value: q.value ?? 0 })),
      exemplars: (p.exemplars ?? []).map((e): Exemplar => {
        const traceId = idOf(e.traceId);
        const spanId = idOf(e.spanId);
        return { value: number(e.asInt, e.asDouble) ?? 'no value', ms: ms(e.timeUnixNano), traceId, spanId, found: traceId !== null && spanId !== null && this.spans.hasSpan(traceId, spanId) };
      }),
    };
  }
}

function buckets(p: OtlpPoint): MetricPoint['buckets'] {
  if (p.bucketCounts) {
    const bounds = p.explicitBounds ?? [];
    return p.bucketCounts.map((count, i) => ({ from: i === 0 ? null : (bounds[i - 1] ?? null), to: bounds[i] ?? null, count: Number(count) }));
  }
  if (p.scale === undefined && !p.positive && !p.negative) return [];
  // an exponential histogram: bucket i goes from base^(offset + i) to base^(offset + i + 1), with base = 2^(2^-scale)
  const base = 2 ** (2 ** -(p.scale ?? 0));
  const side = (b: OtlpPoint['positive']) => (b?.bucketCounts ?? []).map((count, i) => ({ from: base ** ((b!.offset ?? 0) + i), to: base ** ((b!.offset ?? 0) + i + 1), count: Number(count) }));
  const zero = Number(p.zeroCount ?? 0);
  return [
    ...side(p.negative).reverse().map(({ from, to, count }) => ({ from: -to, to: -from, count })),
    ...(zero > 0 ? [{ from: 0, to: 0, count: zero }] : []),
    ...side(p.positive),
  ];
}

/** Bytes read at one time: a few milliseconds of work, since what the reader of the page asks waits for one piece. */
const PIECE = 64 * 1024;

/** Reads one file of logs or metrics into the store. `turn` lets others have their turn between two pieces. */
export async function readSignals(bytes: Uint8Array, source: TracesSource, store: SignalStore, turn: () => Promise<void>): Promise<void> {
  const { label, refuse } = source;
  const lines = new LineReader(
    (text, lineNo) => takeLine(text, lineNo, source, store),
    (why) => refuse(`${label} ${why}`),
  );
  for (let at = 0; at < bytes.length; at += PIECE) {
    lines.push(bytes.subarray(at, at + PIECE));
    await turn();
  }
  lines.end();
}

function takeLine(text: string, lineNo: number, { label, refuse }: TracesSource, store: SignalStore): void {
  let request: unknown;
  try {
    request = JSON.parse(text);
  } catch {
    throw refuse(`${label} line ${lineNo} is not valid JSON: OTLP/JSON Lines has one request per line`);
  }
  takeRequest(request as object, lineNo, { label, refuse }, store);
}

/** Takes one request, and refuses it by its number when it is JSON but not OTLP. */
export function takeRequest(request: object, lineNo: number, { label, refuse }: TracesSource, store: SignalStore): void {
  try {
    if (typeof request !== 'object' || request === null) throw new TypeError('no object');
    store.take(request);
  } catch (err) {
    if (err instanceof TypeError || err instanceof SyntaxError) throw refuse(`${label} line ${lineNo} is not an OTLP request of logs or metrics`);
    throw err;
  }
}
