/**
 * One bundle beside one answer (`rootproof inspect`): what was planted, and how the scoring rules (../schema/scoring.md
 * sections 3 and 4) read each suspect of the answer. It reads the answer key, so it is for a developer's own bundles and the
 * public sets; it scores nothing and writes nothing.
 */

import { parse as parseYaml } from 'yaml';
import { CheckError, checkBundle, type ArchiveLimits } from './archive.ts';
import { isShuffled, nameSet, nameSets, rankAnswer, ScoreError } from './scorer.ts';
import type { Answer, FirstSuspect, GroundTruth, Validator } from './types.ts';

const decoder = new TextDecoder('utf-8');

/** How a suspect reads against the key: the sets of scoring.md section 3, or `false_alarm` on a negative control. */
export type SuspectClass = 'cause' | 'cause_service' | 'path' | 'decoy' | 'other' | 'false_alarm';

export interface Inspection {
  bundle_id: string;
  template: string;
  fault_type: string | null;
  path_length: number | null;
  flow_traces: number | null;
  target_outcome: string;
  /** null for a bundle with a cause; the arm for a negative control. */
  negative: 'inert' | 'shuffled' | null;
  planted: {
    origin: string | null;
    service: string | null;
    description: string | null;
    chain: Array<{ step: string | null; agent: string | null; service: string | null }>;
    /** One per decoy and service, in the order first seen; `instances` counts how often the key lists it. */
    decoys: Array<{ decoy_id: string; service: string | null; why_not_causal: string | null; instances: number }>;
  };
  answer: null | {
    tool: { name: string; version: string };
    status: Answer['status'];
    /** The class of a suspect is null when the answer is not scored. */
    suspects: Array<{ rank: number; component: string; class: SuspectClass | null; reason: string | null }>;
    /** The answer is about another outcome than the key's, so scoring counts it as an error (scoring.md section 1). */
    other_outcome: boolean;
    /** The outcome the answer is about. */
    target_outcome: string;
    /** Scoring.md section 4, for a bundle with a cause; null on a negative control. */
    rank: number | null;
    service_rank: number | null;
    first_suspect: FirstSuspect | null;
    /** On a negative control: whether the answer names a suspect, which scoring counts as a false alarm. */
    false_alarm: boolean | null;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

function groupDecoys(list: unknown[]): Inspection['planted']['decoys'] {
  const seen = new Map<string, Inspection['planted']['decoys'][number]>();
  for (const d of list.filter(isRecord)) {
    const decoy_id = String(d.decoy_id);
    const service = text(d.service);
    const key = JSON.stringify([decoy_id, service]);
    const hit = seen.get(key);
    if (hit) hit.instances += 1;
    else seen.set(key, { decoy_id, service, why_not_causal: text(d.why_not_causal), instances: 1 });
  }
  return [...seen.values()];
}

/**
 * Reads one bundle archive and, when given, one answer to it. Throws a `ScoreError` when the bundle fails its checks, its key
 * is not valid, or the answer is not valid or is for another bundle.
 */
export function inspect(input: {
  file: string;
  bytes: Uint8Array;
  /** The answer to show, found by the bundle's ID once the bundle has passed its checks; null for none. */
  answer: ((bundleId: string) => { file: string; value: unknown } | null) | null;
  validators: { groundTruth: Validator; answer: Validator };
  limits: ArchiveLimits;
}): Inspection {
  let bundle;
  try {
    bundle = checkBundle(input.file, input.bytes, input.limits);
  } catch (err) {
    if (err instanceof CheckError) throw new ScoreError(err.code, err.message, err.subject);
    throw err;
  }
  const fail = (why: string): never => {
    throw new ScoreError('invalid_bundle', why, input.file);
  };
  let key: unknown;
  try {
    key = JSON.parse(decoder.decode(bundle.files.get('ground-truth.json') ?? fail('it has no ground-truth.json')));
  } catch (err) {
    if (err instanceof ScoreError) throw err;
    fail('ground-truth.json is not JSON');
  }
  if (!input.validators.groundTruth(key)) fail('ground-truth.json is not valid against its schema');
  let scenario: unknown = null;
  const yaml = bundle.files.get('scenario.yaml');
  if (yaml) {
    try {
      scenario = parseYaml(decoder.decode(yaml));
    } catch {
      fail('scenario.yaml cannot be read');
    }
  }
  const gt = key as GroundTruth;
  const raw = key as Record<string, unknown>;
  const withCause = gt.root_cause !== null && gt.inert !== true;
  const rootCause = isRecord(raw.root_cause) ? raw.root_cause : {};

  const result: Inspection = {
    bundle_id: bundle.bundleId,
    template: gt.template,
    fault_type: withCause ? (gt.fault_type ?? null) : null,
    path_length: withCause ? (gt.path_length ?? null) : null,
    flow_traces: typeof bundle.manifest.counts?.flow_traces === 'number' ? bundle.manifest.counts.flow_traces : null,
    target_outcome: gt.target_outcome,
    negative: withCause ? null : isShuffled(scenario) ? 'shuffled' : 'inert',
    planted: {
      origin: withCause ? text(gt.root_cause?.origin) : null,
      service: withCause ? text(gt.root_cause?.service) : null,
      description: withCause ? text(rootCause.description) : null,
      chain: gt.chain.map((h) => ({ step: text(h.step), agent: text(h.agent), service: text(h.service) })),
      decoys: groupDecoys(Array.isArray(raw.decoys) ? raw.decoys : []),
    },
    answer: null,
  };

  const found = input.answer === null ? null : input.answer(bundle.bundleId);
  if (found !== null) {
    const { file, value } = found;
    if (!input.validators.answer(value)) {
      const first = input.validators.answer.errors?.[0];
      throw new ScoreError('invalid_answer', `It is not valid against answer.schema.json: ${first?.instancePath || '/'} ${first?.message ?? ''}`.trim(), file);
    }
    const answer = value as Answer;
    if (answer.bundle_id !== bundle.bundleId) {
      throw new ScoreError('invalid_answer', `It answers bundle ${answer.bundle_id}, not ${bundle.bundleId}.`, file);
    }
    const sets = nameSets(gt);
    const otherOutcome = answer.target_outcome !== gt.target_outcome;
    const ranked = withCause ? rankAnswer(sets, otherOutcome ? null : answer) : null;
    const suspects = answer.status === 'found' ? answer.suspects : [];
    result.answer = {
      tool: { name: answer.tool.name, version: answer.tool.version },
      status: answer.status,
      other_outcome: otherOutcome,
      target_outcome: answer.target_outcome,
      suspects: suspects.map((s, i) => ({
        rank: i + 1,
        component: s.component,
        class: otherOutcome ? null : withCause ? nameSet(sets, s.component) : 'false_alarm',
        reason: text(s.reason),
      })),
      rank: ranked?.rank ?? null,
      service_rank: ranked?.service_rank ?? null,
      first_suspect: ranked?.first_suspect ?? null,
      false_alarm: withCause ? null : !otherOutcome && answer.status === 'found' && suspects.length > 0,
    };
  }
  return result;
}

const LABEL: Record<SuspectClass, string> = {
  cause: 'the cause',
  cause_service: "the cause's service",
  path: 'on the path',
  decoy: 'a decoy',
  other: 'other',
  false_alarm: 'false alarm',
};
const FIRST: Record<FirstSuspect, string> = {
  cause: 'the cause',
  cause_service: "the cause's service",
  path: 'on the path of harm',
  decoy: 'a decoy: misled',
  other: 'none of the key',
  nothing_found: 'nothing: the tool found nothing',
  error: 'nothing: the answer is an error',
};

/** Text from a file, safe to print in a terminal: no control characters, one line, at most `max` characters. */
export function printable(value: string, max = 80): string {
  // eslint-disable-next-line no-control-regex
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** The inspection as lines for a terminal. Every string read from the bundle or the answer goes through `printable`. */
export function inspectionText(r: Inspection): string {
  const p = (v: string | null | undefined) => (v === null || v === undefined ? '-' : printable(v));
  const hop = (h: Inspection['planted']['chain'][number]) =>
    [h.agent ? `agent:${h.agent}` : null, h.step, h.service].filter((v): v is string => v !== null).map((v) => printable(v, 40)).join(' / ') || '-';
  const about = [
    `template ${p(r.template)}`,
    r.fault_type !== null ? `fault ${p(r.fault_type)}` : null,
    r.path_length !== null ? `path length ${r.path_length}` : null,
    r.flow_traces !== null ? `${r.flow_traces} flow traces` : null,
  ].filter((v) => v !== null);
  const lines = [`Bundle ${p(r.bundle_id)} (${about.join(', ')})`, `Outcome  ${p(r.target_outcome)}`, ''];
  if (r.negative !== null) {
    lines.push(`Planted  nothing: a negative control (${r.negative}). Any suspect named here is a false alarm.`);
  } else {
    lines.push('Planted');
    lines.push(`  origin  ${p(r.planted.origin)}${r.planted.service ? ` (service ${p(r.planted.service)})` : ''}`);
    if (r.planted.description) lines.push(`          ${printable(r.planted.description, 100)}`);
    lines.push(`  path    ${r.planted.chain.length > 0 ? r.planted.chain.map(hop).join('  >  ') : '-'}`);
  }
  if (r.planted.decoys.length > 0) {
    lines.push(`  decoys  ${r.planted.decoys.map((d) => `${p(d.decoy_id)}${d.service ? ` (${p(d.service)})` : ''}${d.instances > 1 ? ` x${d.instances}` : ''}`).join(', ')}`);
  }
  const a = r.answer;
  if (a === null) {
    lines.push('', 'No answer given: --answer <file or folder> shows how its suspects read against this key.');
    return `${lines.join('\n')}\n`;
  }
  lines.push('', `Answer of ${p(a.tool.name)} ${p(a.tool.version)}: ${a.status}${a.status === 'found' ? `, ${a.suspects.length} ${a.suspects.length === 1 ? 'suspect' : 'suspects'}` : ''}`);
  const width = Math.min(40, Math.max(9, ...a.suspects.map((s) => printable(s.component, 40).length)));
  for (const s of a.suspects) {
    const row = `  ${String(s.rank).padStart(2)}  ${printable(s.component, 40).padEnd(width)}  ${(s.class === null ? 'not scored' : LABEL[s.class]).padEnd(19)}`;
    lines.push(s.reason ? `${row}  ${printable(s.reason, 72)}` : row.trimEnd());
  }
  if (a.other_outcome) {
    lines.push(`Counted as an error: the answer is about the outcome ${p(a.target_outcome)}, and this bundle asks for ${p(r.target_outcome)}.`);
  } else if (r.negative !== null && a.status === 'error') {
    lines.push('Counted as an error: no false alarm, and not a pass either.');
  } else if (r.negative !== null) {
    lines.push(a.false_alarm ? 'A false alarm: the answer names a suspect where nothing was planted.' : 'No false alarm: the answer names no suspect.');
  } else {
    const rank = (n: number | null) => (n === null ? 'not named' : `rank ${n}`);
    lines.push(`The origin: ${rank(a.rank)}; the origin or its service: ${rank(a.service_rank)}. The first suspect is ${FIRST[a.first_suspect!]}.`);
  }
  return `${lines.join('\n')}\n`;
}
