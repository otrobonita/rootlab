/**
 * The tabular projection (../schema/tabular.md 0.2): the traces of one bundle as a table of variables per flow, the outcome
 * and a graph, so that every library that reads a table reads the same one. It reads the telemetry and the name of the
 * outcome, and nothing of the answer key.
 */

import { readSpans, type Span } from './otlp.ts';
import { normaliseName } from './scorer.ts';

export const TABULAR_VERSION = '0.2';
/** A string attribute with more values than this over the bundle gives no column. */
const MAX_VALUES = 16;

export interface Column {
  name: string;
  component: string;
  kind: 'numeric' | 'binary';
  /** One value per flow; null where it was not seen. */
  values: Array<number | null>;
}

export interface Tabular {
  tabular_version: '0.2';
  bundle_id: string;
  target_outcome: string;
  /** The component the outcome is read from, or null when no span carries the attribute of the outcome. */
  outcome_component: string | null;
  flows: number;
  /** The start of each row, in whole milliseconds after the start of the first row (tabular.md section 2). */
  start_ms: number[];
  y: Array<0 | 1 | null>;
  columns: Column[];
  otel_dag: { edges: Array<{ cause: string; effect: string; count: number }> };
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byTime = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The time of a span that no direct child of it takes, in nanoseconds. Children that overlap count once. */
export function ownTime(span: Span, children: readonly Span[]): bigint {
  const parts = children
    .map((c) => ({ start: c.start > span.start ? c.start : span.start, end: c.end < span.end ? c.end : span.end }))
    .filter((p) => p.end > p.start)
    .sort((a, b) => byTime(a.start, b.start));
  let covered = 0n;
  let upTo = span.start;
  for (const p of parts) {
    const from = p.start > upTo ? p.start : upTo;
    if (p.end > from) {
      covered += p.end - from;
      upTo = p.end;
    }
  }
  const own = span.end - span.start - covered;
  return own > 0n ? own : 0n;
}

/** Whether an attribute may become a column, by its name. */
const nameAllowed = (key: string): boolean =>
  !key.endsWith('.id') && !key.includes('trace_id') && !key.includes('span_id') && !key.startsWith('rootplant.');

const isHex = (value: string): boolean => /^[0-9a-f]{16,64}$/i.test(value);

/** One trace: its spans, and the direct children of each span. */
interface Trace {
  spans: Span[];
  children: Map<string, Span[]>;
}

/** What one component did in one flow and the runs it links to. */
interface Seen {
  own: bigint;
  error: boolean;
  numbers: Map<string, number>;
  strings: Map<string, Set<string>>;
}

/** Keeps the edges that close no cycle, the most frequent first, then by cause and effect. */
export function acyclic(counts: Map<string, Map<string, number>>): Tabular['otel_dag']['edges'] {
  const all = [...counts].flatMap(([cause, effects]) => [...effects].map(([effect, count]) => ({ cause, effect, count })));
  const order = (a: { cause: string; effect: string }, b: { cause: string; effect: string }) => byText(a.cause, b.cause) || byText(a.effect, b.effect);
  all.sort((a, b) => b.count - a.count || order(a, b));
  const next = new Map<string, string[]>();
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set([from]);
    const open = [from];
    while (open.length > 0) {
      const at = open.pop()!;
      if (at === to) return true;
      for (const n of next.get(at) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          open.push(n);
        }
      }
    }
    return false;
  };
  const kept = [];
  for (const edge of all) {
    if (reaches(edge.effect, edge.cause)) continue;
    push(next, edge.cause, edge.effect);
    kept.push(edge);
  }
  return kept.sort(order);
}

/** The edges one flow shows, each once: `cause` then `effect`. */
function edgesOf(traces: readonly Trace[], spanAt: (traceId: string, spanId: string) => Span | undefined): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>();
  const add = (cause: string, effect: string) => {
    if (cause === effect) return;
    edges.set(cause, (edges.get(cause) ?? new Set()).add(effect));
  };
  const flow = traces[0]!;
  for (const trace of traces) {
    for (const span of trace.spans) {
      const children = trace.children.get(span.spanId) ?? [];
      // the first end and the last start of each component say whether any of its spans ends before any of another's starts
      const firstEnd = new Map<string, bigint>();
      const lastStart = new Map<string, bigint>();
      for (const c of children) {
        add(c.component, span.component);
        const end = firstEnd.get(c.component);
        if (end === undefined || c.end < end) firstEnd.set(c.component, c.end);
        const start = lastStart.get(c.component);
        if (start === undefined || c.start > start) lastStart.set(c.component, c.start);
      }
      for (const [earlier, end] of firstEnd) for (const [later, start] of lastStart) if (end <= start) add(earlier, later);
    }
  }
  for (const span of flow.spans) {
    for (const link of span.links) {
      const run = link.traceId === span.traceId ? undefined : spanAt(link.traceId, link.spanId);
      if (run) add(run.component, span.component);
    }
  }
  return edges;
}

/** The table of one bundle. Throws when the traces are not JSON Lines of OTLP. */
export function tabular(input: { bundleId: string; targetOutcome: string; traces: string }): Tabular {
  const traces = new Map<string, Trace>();
  const spanIndex = new Map<string, Span>();
  const spans = readSpans(input.traces);
  for (const s of spans) {
    let trace = traces.get(s.traceId);
    if (!trace) traces.set(s.traceId, (trace = { spans: [], children: new Map() }));
    trace.spans.push(s);
    if (s.parentSpanId !== null) push(trace.children, s.parentSpanId, s);
    spanIndex.set(`${s.traceId}/${s.spanId}`, s);
  }
  const spanAt = (traceId: string, spanId: string) => spanIndex.get(`${traceId}/${spanId}`);

  // a trace that a span of another trace links to is a run of shared state; every other trace is a flow
  const runs = new Set<string>();
  for (const s of spans) for (const l of s.links) if (l.traceId !== s.traceId && spanAt(l.traceId, l.spanId)) runs.add(l.traceId);
  const flows = [...traces]
    .filter(([id]) => !runs.has(id))
    .map(([id, trace]) => {
      const inTrace = new Set(trace.spans.map((s) => s.spanId));
      const roots = trace.spans.filter((s) => s.parentSpanId === null || !inTrace.has(s.parentSpanId));
      const start = (roots.length > 0 ? roots : trace.spans).map((s) => s.start).reduce((a, b) => (b < a ? b : a));
      const linked = new Set(trace.spans.flatMap((s) => s.links.map((l) => l.traceId)).filter((t) => t !== id && runs.has(t)));
      return { id, start, traces: [trace, ...[...linked].sort(byText).map((t) => traces.get(t)!)] };
    })
    .sort((a, b) => byTime(a.start, b.start) || byText(a.id, b.id));

  const rows: Array<Map<string, Seen>> = [];
  const counts = new Map<string, Map<string, number>>();
  for (const flow of flows) {
    const row = new Map<string, Seen>();
    for (const trace of flow.traces) {
      for (const s of trace.spans) {
        let seen = row.get(s.component);
        if (!seen) row.set(s.component, (seen = { own: 0n, error: false, numbers: new Map(), strings: new Map() }));
        seen.own += ownTime(s, trace.children.get(s.spanId) ?? []);
        seen.error ||= s.error;
        for (const [key, value] of s.attributes) {
          if (typeof value === 'string') seen.strings.set(key, (seen.strings.get(key) ?? new Set()).add(value));
          else seen.numbers.set(key, (seen.numbers.get(key) ?? 0) + Number(value));
        }
      }
    }
    rows.push(row);
    for (const [cause, effects] of edgesOf(flow.traces, spanAt)) {
      const to = counts.get(cause) ?? new Map<string, number>();
      counts.set(cause, to);
      for (const effect of effects) to.set(effect, (to.get(effect) ?? 0) + 1);
    }
  }

  const outcome = findOutcome(input.targetOutcome, rows);
  const columns: Column[] = [];
  const components = [...new Set(rows.flatMap((r) => [...r.keys()]))];
  for (const component of components) {
    const cells = rows.map((r) => r.get(component));
    const add = (suffix: string, kind: Column['kind'], value: (seen: Seen) => number | null, absent: number | null = null) =>
      columns.push({ name: `${component}.${suffix}`, component, kind, values: cells.map((c) => (c ? value(c) : absent)) });
    add('own_duration_ms', 'numeric', (c) => Number(c.own) / 1e6);
    add('error', 'binary', (c) => (c.error ? 1 : 0));
    add('present', 'binary', () => 1, 0);
    const allowed = (key: string) => nameAllowed(key) && !(component === outcome?.component && key === outcome.attribute);
    for (const key of new Set(cells.flatMap((c) => [...(c?.numbers.keys() ?? [])]))) {
      if (allowed(key)) add(key, 'numeric', (c) => c.numbers.get(key) ?? null);
    }
    for (const key of new Set(cells.flatMap((c) => [...(c?.strings.keys() ?? [])]))) {
      if (!allowed(key)) continue;
      const values = new Set(cells.flatMap((c) => [...(c?.strings.get(key) ?? [])]).filter((v) => !isHex(v)));
      if (values.size > MAX_VALUES) continue;
      for (const value of values) {
        add(`${key}=${value}`, 'binary', (c) => {
          const set = c.strings.get(key);
          return set ? (set.has(value) ? 1 : 0) : null;
        });
      }
    }
  }
  columns.sort((a, b) => byText(a.name, b.name));

  return {
    tabular_version: TABULAR_VERSION,
    bundle_id: input.bundleId,
    target_outcome: input.targetOutcome,
    outcome_component: outcome?.component ?? null,
    flows: flows.length,
    start_ms: flows.map((f) => Number((f.start - flows[0]!.start) / 1_000_000n)),
    y: rows.map((r) => (outcome ? outcome.read(r.get(outcome.component)) : null)),
    columns,
    otel_dag: { edges: acyclic(counts) },
  };
}

/** A component as it is compared with the one in `target_outcome`: scoring.md section 3, with or without its kind. */
const bareName = (name: string): string => normaliseName(name).replace(/^(tool|agent):/, '');

/**
 * Where the outcome is read. `target_outcome` is `<component>.<attribute>=<value>` or `<attribute>=<value>`; the component
 * matches by the name rules of scoring.md. Of several that match, the one seen in most flows, then the first by name.
 */
function findOutcome(
  target: string,
  rows: ReadonlyArray<Map<string, Seen>>,
): { component: string; attribute: string; read: (seen: Seen | undefined) => 0 | 1 | null } | null {
  const at = target.indexOf('=');
  if (at < 1) return null;
  const left = target.slice(0, at);
  const wanted = target.slice(at + 1);
  const found = new Map<string, { component: string; attribute: string; flows: number; named: boolean }>();
  for (const row of rows) {
    for (const [component, seen] of row) {
      for (const attribute of new Set([...seen.strings.keys(), ...seen.numbers.keys()])) {
        const named = left.endsWith(`.${attribute}`) && bareName(left.slice(0, -attribute.length - 1)) === bareName(component);
        if (!named && left !== attribute) continue;
        const key = JSON.stringify([component, attribute]);
        const hit = found.get(key) ?? { component, attribute, flows: 0, named };
        hit.flows += 1;
        found.set(key, hit);
      }
    }
  }
  const best = [...found.values()].sort(
    (a, b) => Number(b.named) - Number(a.named) || b.flows - a.flows || byText(a.component, b.component) || byText(a.attribute, b.attribute),
  )[0];
  if (!best) return null;
  return {
    component: best.component,
    attribute: best.attribute,
    read: (seen) => {
      const strings = seen?.strings.get(best.attribute);
      if (strings) return strings.has(wanted) ? 1 : 0;
      const number = seen?.numbers.get(best.attribute);
      if (number === undefined) return null;
      const value = wanted === 'true' ? 1 : wanted === 'false' ? 0 : Number(wanted);
      return number === value ? 1 : 0;
    },
  };
}
