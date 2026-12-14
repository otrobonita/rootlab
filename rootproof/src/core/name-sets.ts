/**
 * How a name of an answer reads against an answer key (../schema/scoring.md sections 3 and 4). It is a file of its own, with
 * no import but types, so that the scorer, `rootproof inspect` and Rootgarden class a suspect with the same code.
 */

import type { Answer, FirstSuspect, GroundTruth } from './types.ts';

/** A name as scoring.md section 3 compares it: trimmed, lower case, `-` written as `_`. */
export function normaliseName(raw: string): string {
  return raw.trim().toLowerCase().replace(/-/g, '_');
}

export type NameSet = 'cause' | 'cause_service' | 'path' | 'decoy';

/** The sets of names of an answer key with a cause, each name in the first set that holds it (scoring.md section 3). */
export function nameSets(key: GroundTruth): Map<string, NameSet> {
  const sets = new Map<string, NameSet>();
  const add = (set: NameSet, raw: string | undefined) => {
    if (typeof raw !== 'string' || raw.trim() === '') return;
    const name = normaliseName(raw);
    if (!sets.has(name)) sets.set(name, set);
  };
  const origin = key.root_cause?.origin;
  add('cause', origin);
  if (typeof origin === 'string' && origin.includes(':')) add('cause', origin.slice(origin.indexOf(':') + 1));
  add('cause_service', key.root_cause?.service);
  for (const hop of key.chain) {
    add('path', hop.agent);
    add('path', hop.step);
    add('path', hop.service);
  }
  for (const decoy of key.decoys) {
    add('decoy', decoy.service);
    add('decoy', decoy.decoy_id);
  }
  return sets;
}

/**
 * The set of one suspect's name (scoring.md section 3). The whole name first; a name in no set, with a colon, by the part after
 * its first colon, which may be in the cause service, path or decoy set but not the cause set: the cause is matched by its own
 * kind or by its bare name only.
 */
export function nameSet(sets: Map<string, NameSet>, component: string): NameSet | 'other' {
  const name = normaliseName(component);
  const whole = sets.get(name);
  if (whole !== undefined) return whole;
  const colon = name.indexOf(':');
  if (colon < 0) return 'other';
  const bare = sets.get(name.slice(colon + 1));
  return bare === undefined || bare === 'cause' ? 'other' : bare;
}

/** Rank, service rank and first suspect of one answer to a bundle with a cause (scoring.md section 4). */
export function rankAnswer(
  sets: Map<string, NameSet>,
  answer: Pick<Answer, 'status' | 'suspects'> | null,
): { rank: number | null; service_rank: number | null; first_suspect: FirstSuspect } {
  if (answer === null || answer.status === 'error') return { rank: null, service_rank: null, first_suspect: 'error' };
  if (answer.status === 'nothing_found') return { rank: null, service_rank: null, first_suspect: 'nothing_found' };
  const classes = answer.suspects.map((s) => nameSet(sets, s.component));
  const rank = classes.indexOf('cause');
  const serviceRank = classes.findIndex((c) => c === 'cause' || c === 'cause_service');
  return {
    rank: rank < 0 ? null : rank + 1,
    service_rank: serviceRank < 0 ? null : serviceRank + 1,
    first_suspect: classes[0] ?? 'other',
  };
}
