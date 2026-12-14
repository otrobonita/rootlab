/**
 * Computes fast lookup tables from `GroundTruth` ONLY when the answer key is turned on (RG-014).
 */

import type {
  GroundTruth,
  GroundTruthAffectedTrace,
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
  affectedByTrace: Map<string, GroundTruthAffectedTrace>;
  bySpanKey: Map<string, SpanKeyAnnotations>;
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
  const affectedTraceSet = new Set(gt.affected_trace_ids);
  const causeTraceId = gt.root_cause ? gt.root_cause.traceId : null;
  const decoyTraceSet = new Set<string>();
  const affectedByTrace = new Map<string, GroundTruthAffectedTrace>();
  const bySpanKey = new Map<string, SpanKeyAnnotations>();

  if (gt.root_cause) {
    const key = `${gt.root_cause.traceId}:${gt.root_cause.spanId}`;
    ensureEntry(bySpanKey, key).rootCause = gt.root_cause;
  }

  for (const hop of gt.chain) {
    ensureEntry(bySpanKey, `${hop.traceId}:${hop.spanId}`).hops.push(hop);
  }

  for (const sym of gt.symptoms) {
    ensureEntry(bySpanKey, `${sym.traceId}:${sym.spanId}`).symptoms.push(sym);
  }

  for (const decoy of gt.decoys) {
    decoyTraceSet.add(decoy.traceId);
    ensureEntry(bySpanKey, `${decoy.traceId}:${decoy.spanId}`).decoys.push(decoy);
  }

  for (const aff of gt.affected_traces ?? []) {
    affectedByTrace.set(aff.traceId, aff);
    ensureEntry(bySpanKey, `${aff.traceId}:${aff.origin_span_id}`).affectedOrigin = true;
    aff.hop_span_ids.forEach((spanId, idx) => {
      const target = ensureEntry(bySpanKey, `${aff.traceId}:${spanId}`);
      if (target.affectedHopIndex === null) target.affectedHopIndex = idx + 1;
    });
    ensureEntry(bySpanKey, `${aff.traceId}:${aff.symptom_span_id}`).affectedSymptom = true;
  }

  return {
    groundTruth: gt,
    affectedTraceSet,
    causeTraceId,
    decoyTraceSet,
    affectedByTrace,
    bySpanKey,
  };
}
