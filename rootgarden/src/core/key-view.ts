/**
 * What the page gets of the answer key, and only while the key is turned on (RG-014): a view of it, and the marks on the spans
 * of the one trace that is open. The whole key can be a megabyte, and stays in the worker.
 */

import type { Change, Comparison, GroundTruth, KeyView, SpanMarks } from './types.ts';

/** Symptoms that the key panel lists; the rest are marked on their spans. */
const SYMPTOMS = 8;

function ensureEntry(map: Map<string, SpanMarks>, key: string): SpanMarks {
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
      changes: [],
    };
    map.set(key, entry);
  }
  return entry;
}

export function keyViewOf(gt: GroundTruth, causeSilent: boolean, compare: Comparison | null = null): KeyView {
  const decoys = new Map<string, KeyView['decoys'][number]>();
  // the key lists a decoy once per span that shows it
  for (const decoy of gt.decoys) {
    const group = JSON.stringify([decoy.decoy_id, decoy.service ?? null]);
    const held = decoys.get(group);
    if (held) held.spans += 1;
    else decoys.set(group, { decoy, spans: 1 });
  }
  const { scenario_name, target_outcome, fault_type, path_length, root_cause, chain, inert } = gt;
  return {
    scenario_name,
    target_outcome,
    fault_type,
    path_length,
    root_cause,
    chain,
    inert,
    decoys: [...decoys.values()],
    decoySpans: gt.decoys.length,
    symptoms: gt.symptoms.slice(0, SYMPTOMS),
    symptomCount: gt.symptoms.length,
    affectedTraceIds: gt.affected_trace_ids,
    decoyTraceIds: [...new Set(gt.decoys.map((d) => d.traceId))],
    causeSilent,
    compare,
  };
}

/** What the key says of the spans of one trace, by span id, with what differs from the twin when there is one. */
export function marksOf(gt: GroundTruth, traceId: string, changes: ReadonlyMap<string, Change[]> = new Map()): Map<string, SpanMarks> {
  const marks = new Map<string, SpanMarks>();
  for (const [spanId, found] of changes) ensureEntry(marks, spanId).changes = found;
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
