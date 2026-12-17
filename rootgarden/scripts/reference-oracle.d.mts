import type { TraceQuery } from '../src/core/query.ts';

export interface ReferenceTrace {
  id: string;
  run: boolean;
  startMs: number;
}
export function referenceTraces(jsonLines: string): ReferenceTrace[];
export function referenceAttributes(traces: ReferenceTrace[]): Array<[key: string, values: string[]]>;
export function referenceSignals(logLines: string | undefined, metricLines: string | undefined): { logs: Array<{ span: string | null; body: string }>; exemplars: Array<string | null> };
export function referenceOutcome(traces: ReferenceTrace[], target: string): Set<string>;
export function referenceQuery(
  traces: ReferenceTrace[],
  query: TraceQuery,
  key?: { targetOutcome: string | null; affected: string[] },
): string[];
