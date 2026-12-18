/**
 * The open test case beside its twin, the same one without the fault (RG-024, bundle-format.md section 1). The two have the
 * same trace and span ids, so each step is laid beside itself and only what differs is told. It is a part of the answer key:
 * it stays in the worker until the key shows.
 */

import { plainField, plainName, plainValue } from './plain-cause.ts';
import type { TraceIndex } from './trace-index.ts';
import { collectTraces } from './traces.ts';
import type { Change, Comparison, GroundTruth, TraceRecord, TraceSpan } from './types.ts';

/** Steps that the story of one trace lists; the rest are marked on their spans. */
const STORY = 12;
/** A longer value is cut: the whole of it stands with the span. */
const LONG = 160;

const short = (value: string): string => (value.length > LONG ? `${value.slice(0, LONG - 1)}…` : plainValue(value));
const status = (span: TraceSpan): string => (span.statusCode === 2 ? 'error' : 'OK');
const NOT_THERE = 'not there';

const events = (span: TraceSpan): string[] => span.events.map((event) => `${event.name} ${event.attributes.map((a) => `${a.key}=${a.value}`).join(' ')}`.trim());

/** What differs between a step and itself without the fault. When it started is left out: it moves with the steps before. */
function changesOf(was: TraceSpan, without: TraceSpan | undefined): Change[] {
  if (!without) return [{ field: 'this step', was: 'happened', without: NOT_THERE }];
  const changes: Change[] = [];
  const before = new Map(without.attributes.map((a) => [a.key, a.value]));
  for (const { key, value } of was.attributes) {
    const other = before.get(key);
    before.delete(key);
    if (other !== value) changes.push({ field: plainField(key), was: short(value), without: other === undefined ? NOT_THERE : short(other) });
  }
  for (const [key, value] of before) changes.push({ field: plainField(key), was: NOT_THERE, without: short(value) });
  if ((was.statusCode === 2) !== (without.statusCode === 2)) changes.push({ field: 'status', was: status(was), without: status(without) });
  if (Math.abs(was.durationMs - without.durationMs) >= 1) changes.push({ field: 'duration (ms)', was: plainValue(Math.round(was.durationMs)), without: plainValue(Math.round(without.durationMs)) });
  const [mine, theirs] = [events(was), events(without)];
  for (const event of mine.filter((e) => !theirs.includes(e))) changes.push({ field: 'event', was: short(event), without: NOT_THERE });
  for (const event of theirs.filter((e) => !mine.includes(e))) changes.push({ field: 'event', was: NOT_THERE, without: short(event) });
  return changes;
}

export class Twin {
  private readonly twin;

  /** `bytes` is `twin/traces.otlp.json` of the bundle. */
  constructor(bytes: Uint8Array) {
    this.twin = collectTraces(bytes);
  }

  private record(traceId: string): TraceRecord | null {
    const at = this.twin.placeOf(traceId);
    return at === undefined ? null : this.twin.record(at);
  }

  /** The changes of the steps of one trace, by span id; a step that is the same has none. */
  changes(trace: TraceRecord): Map<string, Change[]> {
    const other = new Map(this.record(trace.traceId)?.spans.map((span) => [span.spanId, span]));
    const found = new Map<string, Change[]>();
    for (const span of trace.spans) {
      const changes = changesOf(span, other.get(span.spanId));
      if (changes.length > 0) found.set(span.spanId, changes);
    }
    return found;
  }

  /**
   * How far the fault reached, and the story of one trace: the root cause, and then what changed in a trace that ended
   * wrong, in the order in which the steps were done.
   */
  compare(index: TraceIndex, key: GroundTruth): Comparison {
    let traces = 0;
    const rows = index.rows(0, index.length);
    for (const { traceId } of rows) if (this.changes(index.trace(traceId)!).size > 0) traces += 1;

    const cause = key.root_cause;
    const told = cause && key.affected_trace_ids.includes(cause.traceId) ? cause.traceId : (key.affected_trace_ids[0] ?? cause?.traceId);
    const stepsOf = (traceId: string | undefined) => {
      const trace = traceId === undefined ? null : index.trace(traceId);
      if (!trace) return [];
      const found = this.changes(trace);
      // a step ends after those that it called, so the order of the ends is the order in which the values were made
      const ended = [...trace.spans].sort((a, b) => (BigInt(a.endNano) < BigInt(b.endNano) ? -1 : BigInt(a.endNano) > BigInt(b.endNano) ? 1 : 0));
      return ended.filter((span) => found.has(span.spanId)).map((span) => ({ traceId: trace.traceId, spanId: span.spanId, who: plainName(span.component), changes: found.get(span.spanId)! }));
    };
    const story = stepsOf(told);
    const first = stepsOf(cause?.traceId).find((step) => step.spanId === cause?.spanId);
    const steps = first ? [first, ...story.filter((step) => step.spanId !== first.spanId || step.traceId !== first.traceId)] : story;
    return { traces, of: rows.length, steps: steps.slice(0, STORY), more: Math.max(0, steps.length - STORY) };
  }
}
