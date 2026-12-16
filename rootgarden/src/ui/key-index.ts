/**
 * Computes fast lookup tables from `GroundTruth` ONLY when the answer key is turned on (RG-014).
 */

import type {
  GroundTruth,
  GroundTruthDecoy,
  GroundTruthHop,
  GroundTruthRootCause,
  GroundTruthSymptom,
} from '../core/types.ts';

export interface SpanKeyAnnotations {
  rootCause: GroundTruthRootCause | null;
  hops: GroundTruthHop[];
  symptoms: GroundTruthSymptom[];
  decoys: GroundTruthDecoy[];
  affectedOrigin: boolean;
  affectedHopIndex: number | null;
  affectedSymptom: boolean;
}

export interface KeyIndex {
  groundTruth: GroundTruth;
  affectedTraceSet: Set<string>;
  causeTraceId: string | null;
  decoyTraceSet: Set<string>;
  /** What the key says of the spans of one trace, by span id: worked out for the trace that shows, and kept for it. */
  marksOf(traceId: string): ReadonlyMap<string, SpanKeyAnnotations>;
}

function ensureEntry(map: Map<string, SpanKeyAnnotations>, key: string): SpanKeyAnnotations {
  let entry = map.get(key);
  if (!entry) {
    entry = {
      rootCause: null,
      hops: [],
      symptoms: [],
      decoys: [],
      affectedOrigin: false,
      affectedHopIndex: null,
      affectedSymptom: false,
    };
    map.set(key, entry);
  }
  return entry;
}

export function buildKeyIndex(gt: GroundTruth): KeyIndex {
  let last: { traceId: string; marks: Map<string, SpanKeyAnnotations> } | null = null;
  return {
    groundTruth: gt,
    affectedTraceSet: new Set(gt.affected_trace_ids),
    causeTraceId: gt.root_cause ? gt.root_cause.traceId : null,
    decoyTraceSet: new Set(gt.decoys.map((d) => d.traceId)),
    marksOf(traceId) {
      if (last?.traceId !== traceId) last = { traceId, marks: marksOf(gt, traceId) };
      return last.marks;
    },
  };
}

function marksOf(gt: GroundTruth, traceId: string): Map<string, SpanKeyAnnotations> {
  const marks = new Map<string, SpanKeyAnnotations>();
  const here = (item: { traceId: string }) => item.traceId === traceId;
  if (gt.root_cause && here(gt.root_cause)) ensureEntry(marks, gt.root_cause.spanId).rootCause = gt.root_cause;
  for (const hop of gt.chain.filter(here)) ensureEntry(marks, hop.spanId).hops.push(hop);
  for (const sym of gt.symptoms.filter(here)) ensureEntry(marks, sym.spanId).symptoms.push(sym);
  for (const decoy of gt.decoys.filter(here)) ensureEntry(marks, decoy.spanId).decoys.push(decoy);
  for (const aff of (gt.affected_traces ?? []).filter(here)) {
    ensureEntry(marks, aff.origin_span_id).affectedOrigin = true;
    aff.hop_span_ids.forEach((spanId, idx) => {
      const target = ensureEntry(marks, spanId);
      if (target.affectedHopIndex === null) target.affectedHopIndex = idx + 1;
    });
    ensureEntry(marks, aff.symptom_span_id).affectedSymptom = true;
  }
  return marks;
}
