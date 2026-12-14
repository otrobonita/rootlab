/**
 * The scorer: schema/scoring.md 0.2 applied to a folder of bundles and a folder of answers (SC-001..006, spec §5). Where
 * this file and scoring.md differ, scoring.md holds and this file is a mistake.
 *
 * Pure: it reads the bytes it is given and returns the scorecard. It reads no file, starts no process and opens no
 * connection, so the command and a browser run the same code (SC-005, SC-008).
 */

import { parse as parseYaml } from 'yaml';
import { CheckError, checkBundle, checkIndex, type ArchiveLimits, type CheckedBundle } from './archive.ts';
import { canonicalJson } from './canonical-json.ts';
import { scorecardMarkdown } from './markdown.ts';
import { sha256Hex } from './sha256.ts';
import type {
  Answer,
  FirstSuspect,
  GroundTruth,
  IndexEntry,
  Named,
  NegativeFigures,
  Row,
  Scorecard,
  SplitFigures,
  Validators,
  WithCauseFigures,
} from './types.ts';
import { r4, share } from './wilson.ts';

export type ScoreErrorCode =
  | 'invalid_archive'
  | 'invalid_bundle'
  | 'invalid_answer'
  | 'invalid_scorecard'
  | 'duplicate_answer'
  | 'mixed_tools'
  | 'validation_failed';

/** Scoring was refused: exit code 1, and nothing is written. `subject` is a file, left out of anything held-out prints. */
export class ScoreError extends Error {
  readonly code: ScoreErrorCode;
  readonly subject: string | null;

  constructor(code: ScoreErrorCode, message: string, subject: string | null = null) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}

export type SetKind = 'public' | 'private' | 'held-out';

export interface NamedBytes {
  /** The name of the file: an archive in the folder of bundles, or an answer file or archive entry. */
  name: string;
  bytes: Uint8Array;
}

export interface ScoreInput {
  /** Every `.zip` of the folder of bundles. */
  bundles: NamedBytes[];
  /** The text of `index.json`, when the folder has one. */
  indexText: string | null;
  /** Every answer file. */
  answers: NamedBytes[];
  set: string | null;
  kind: SetKind;
  /** Fault types the tool was not built or tuned on; not with a held-out set. */
  unseen: string[] | null;
  scorerVersion: string;
  validators: Validators;
  limits: ArchiveLimits;
}

export interface ScoreResult {
  scorecard: Scorecard;
  /** `scorecard.json`: RFC 8785, ended by one line feed. */
  json: string;
  /** `scorecard.md`, with line feeds only. */
  markdown: string;
}

const decoder = new TextDecoder('utf-8');

/** A name as scoring.md section 3 compares it: trimmed, lower case, `-` written as `_`. */
export function normaliseName(raw: string): string {
  return raw.trim().toLowerCase().replace(/-/g, '_');
}

type NameSet = 'cause' | 'cause_service' | 'path' | 'decoy';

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

/** What scoring needs of one bundle, once it has passed its checks. */
interface Case {
  file: string;
  bundleId: string;
  key: GroundTruth;
  withCause: boolean;
  arm: string | null;
  template: string;
  faultType: string;
  pathLength: string;
  size: string;
  noise: 'clean' | 'noisy';
}

/** One bundle's result. */
interface Scored {
  row: Row;
  status: 'found' | 'nothing_found' | 'error';
}

function figures(results: Array<{ c: Case; s: Scored }>): SplitFigures {
  const withCause = results.filter((r) => r.c.withCause);
  const n = withCause.length;
  const count = (test: (s: Scored) => boolean) => withCause.filter((r) => test(r.s)).length;
  const mrr = (key: 'rank' | 'service_rank') =>
    n === 0 ? null : r4(withCause.reduce((sum, r) => sum + (r.s.row[key] === null ? 0 : 1 / r.s.row[key]!), 0) / n);
  const within = (key: 'rank' | 'service_rank', top: number) => count((s) => s.row[key] !== null && s.row[key]! <= top);
  const cause: WithCauseFigures = {
    n,
    ac_at_1: share(within('rank', 1), n),
    ac_at_3: share(within('rank', 3), n),
    mrr: mrr('rank'),
    service_ac_at_1: share(within('service_rank', 1), n),
    service_ac_at_3: share(within('service_rank', 3), n),
    service_mrr: mrr('service_rank'),
    on_the_path: share(count((s) => s.row.first_suspect === 'path'), n),
    misled: share(count((s) => s.row.first_suspect === 'decoy'), n),
    other: share(count((s) => s.status === 'found' && s.row.first_suspect === 'other'), n),
    nothing_found: share(count((s) => s.status === 'nothing_found'), n),
    error: share(count((s) => s.status === 'error'), n),
  };
  const negative = (group: Array<{ c: Case; s: Scored }>): NegativeFigures => ({
    n: group.length,
    false_alarms: share(group.filter((r) => r.s.status === 'found').length, group.length),
    error: share(group.filter((r) => r.s.status === 'error').length, group.length),
  });
  const negatives = results.filter((r) => !r.c.withCause);
  const arms = [...new Set(negatives.map((r) => r.c.arm ?? 'inert'))].sort();
  return {
    with_cause: cause,
    negative_controls: {
      all: negative(negatives),
      by_arm: Object.fromEntries(arms.map((arm) => [arm, negative(negatives.filter((r) => (r.c.arm ?? 'inert') === arm))])),
    },
  };
}

/** The values of a split, sorted: by number for path length and size, by text for the rest (scoring.md section 7). */
function sortKeys(keys: string[], numeric: boolean): string[] {
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  if (!numeric) return [...keys].sort(byText);
  const num = (k: string) => (/^\d+$/.test(k) ? Number(k) : Number.POSITIVE_INFINITY);
  return [...keys].sort((a, b) => num(a) - num(b) || byText(a, b));
}

function split(results: Array<{ c: Case; s: Scored }>, keyOf: (c: Case) => string, numeric = false) {
  const keys = sortKeys([...new Set(results.map((r) => keyOf(r.c)))], numeric);
  return Object.fromEntries(keys.map((k) => [k, figures(results.filter((r) => keyOf(r.c) === k))]));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A negative control whose outcome was moved at random among the flows: `causal_model.shuffle` of its scenario. */
export function isShuffled(scenario: unknown): boolean {
  return isRecord(scenario) && isRecord(scenario.causal_model) && scenario.causal_model.shuffle === true;
}

/** Whether any number under the scenario's `realism` is above 0 (scoring.md section 6). */
function isNoisy(scenario: unknown): boolean {
  if (!isRecord(scenario) || !isRecord(scenario.realism)) return false;
  return Object.values(scenario.realism).some((v) => typeof v === 'number' && v > 0);
}

/** Scores answers against bundles by scoring.md 0.2. Throws a `ScoreError` when it must refuse. */
export function score(input: ScoreInput): ScoreResult {
  const heldOut = input.kind === 'held-out';
  if (heldOut && input.unseen !== null) {
    throw new ScoreError('validation_failed', 'A held-out set takes no list of unseen fault types.');
  }

  // 1. Bundles first (SC-003): every archive against its manifest, and the folder against index.json, before an answer
  // key is read and before anything is written
  const sorted = [...input.bundles].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (sorted.length === 0) throw new ScoreError('invalid_bundle', 'The folder holds no bundle.');
  let index: { args: string[]; version: string; entries: Map<string, IndexEntry> } | null = null;
  const checked: CheckedBundle[] = [];
  try {
    if (input.indexText !== null) {
      const result = checkIndex(input.indexText, new Map(sorted.map((b) => [b.name, b.bytes])), input.validators.bundleIndex);
      index = { args: result.index.args, version: result.index.index_version, entries: result.entries };
    }
    for (const b of sorted) checked.push(checkBundle(b.name, b.bytes, input.limits));
  } catch (err) {
    if (err instanceof CheckError) throw new ScoreError(err.code, err.message, err.subject);
    throw err;
  }
  const byId = new Map<string, CheckedBundle>();
  for (const b of checked) {
    if (byId.has(b.bundleId)) throw new ScoreError('invalid_bundle', 'Two bundles have the same bundle_id.', b.file);
    byId.set(b.bundleId, b);
  }

  // Only now the answer keys, and the scenarios for their noise
  const cases = new Map<string, Case>();
  for (const b of checked) {
    const fail = (why: string): never => {
      throw new ScoreError('invalid_bundle', why, b.file);
    };
    let key: unknown;
    try {
      key = JSON.parse(decoder.decode(b.files.get('ground-truth.json') ?? fail('it has no ground-truth.json')));
    } catch (err) {
      if (err instanceof ScoreError) throw err;
      fail('ground-truth.json is not JSON');
    }
    if (!input.validators.groundTruth(key)) fail('ground-truth.json is not valid against its schema');
    let scenario: unknown;
    try {
      scenario = parseYaml(decoder.decode(b.files.get('scenario.yaml') ?? fail('it has no scenario.yaml')));
    } catch (err) {
      if (err instanceof ScoreError) throw err;
      fail('scenario.yaml cannot be read');
    }
    const gt = key as GroundTruth;
    const withCause = gt.root_cause !== null && gt.inert !== true;
    const entry = index?.entries.get(b.file);
    const arm = withCause ? null : entry ? (entry.negative === false ? 'inert' : entry.negative) : isShuffled(scenario) ? 'shuffled' : 'inert';
    const size = entry?.traces ?? b.manifest.counts?.flow_traces;
    cases.set(b.bundleId, {
      file: b.file,
      bundleId: b.bundleId,
      key: gt,
      withCause,
      arm,
      template: gt.template,
      faultType: withCause ? (gt.fault_type ?? 'unknown') : 'none',
      pathLength: withCause ? String(gt.path_length ?? 'unknown') : 'none',
      size: typeof size === 'number' ? String(size) : 'unknown',
      noise: isNoisy(scenario) ? 'noisy' : 'clean',
    });
  }

  if (heldOut && input.set !== null) {
    const name = normaliseName(input.set);
    const faults = new Set([...cases.values()].map((c) => c.key.fault_type).filter((f): f is string => typeof f === 'string'));
    if ([...faults].some((f) => name.includes(normaliseName(f)))) {
      throw new ScoreError('validation_failed', 'The name of a held-out set must not name a fault, and this one does.');
    }
  }

  // 2. Answers (scoring.md section 1)
  const answersSorted = [...input.answers].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const parsed: Array<{ file: string; value: unknown; ok: boolean }> = answersSorted.map((a) => {
    try {
      return { file: a.name, value: JSON.parse(decoder.decode(a.bytes)), ok: true };
    } catch {
      return { file: a.name, value: null, ok: false };
    }
  });
  const seen = new Map<string, string>();
  for (const p of parsed) {
    if (!isRecord(p.value) || typeof p.value.bundle_id !== 'string') continue;
    const earlier = seen.get(p.value.bundle_id);
    if (earlier !== undefined) {
      throw new ScoreError(
        'duplicate_answer',
        heldOut ? 'Two answer files carry the same bundle_id.' : `${earlier} and ${p.file} carry the same bundle_id ${p.value.bundle_id}.`,
        heldOut ? null : p.file,
      );
    }
    seen.set(p.value.bundle_id, p.file);
  }

  const invalid: Array<{ file: string; bundle_id: string | null; reason: string }> = [];
  const ignored: string[] = [];
  const valid = new Map<string, { file: string; answer: Answer }>();
  for (const p of parsed) {
    const bundleId = isRecord(p.value) && typeof p.value.bundle_id === 'string' ? p.value.bundle_id : null;
    if (!p.ok) {
      invalid.push({ file: p.file, bundle_id: null, reason: 'not JSON' });
      continue;
    }
    if (!input.validators.answer(p.value)) {
      const first = input.validators.answer.errors?.[0];
      const reason = first ? `${first.instancePath || '/'} ${first.message ?? first.keyword}` : 'not valid against answer.schema.json';
      invalid.push({ file: p.file, bundle_id: bundleId, reason: `not valid against answer.schema.json: ${reason}` });
      continue;
    }
    const a = p.value as Answer;
    if (a.answer_version !== '0.1') {
      invalid.push({ file: p.file, bundle_id: bundleId, reason: `answer_version ${a.answer_version} is not known` });
      continue;
    }
    if (!cases.has(a.bundle_id)) {
      ignored.push(p.file);
      continue;
    }
    valid.set(a.bundle_id, { file: p.file, answer: a });
  }

  // One tool, run one way: one (tool.name, tool.version) and one (adapter.name, adapter.version), no adapter being one more
  const pairs = (pick: (a: Answer) => string) => [...new Set([...valid.values()].map((v) => pick(v.answer)))].sort();
  const tools = pairs((a) => `${a.tool.name} ${a.tool.version}`);
  const adapters = pairs((a) => (a.adapter ? `${a.adapter.name} ${a.adapter.version}` : 'no adapter'));
  if (tools.length > 1) throw new ScoreError('mixed_tools', `The answers come from more than one tool: ${tools.join(', ')}.`);
  if (adapters.length > 1) throw new ScoreError('mixed_tools', `The answers come through more than one adapter: ${adapters.join(', ')}.`);
  if (valid.size === 0) throw new ScoreError('invalid_answer', 'No valid answer is for a bundle of the folder, so there is no tool to name.');
  // the tool and the adapter as the first answer names them, by bundle_id, so that the order of the files does not matter
  const first = [...valid.values()].sort((a, b) => (a.answer.bundle_id < b.answer.bundle_id ? -1 : 1))[0]!.answer;

  // A valid answer whose target_outcome differs from the answer key's is an error, and listed
  for (const [bundleId, v] of [...valid]) {
    const c = cases.get(bundleId)!;
    if (v.answer.target_outcome !== c.key.target_outcome) {
      invalid.push({ file: v.file, bundle_id: bundleId, reason: 'target_outcome differs from the answer key' });
      valid.delete(bundleId);
    }
  }

  // 3 and 4. Each bundle: its rank, service rank and first suspect
  const results: Array<{ c: Case; s: Scored }> = [];
  const missing: string[] = [];
  const answeredOrInvalid = new Set(invalid.map((i) => i.bundle_id).filter((id): id is string => id !== null));
  for (const c of [...cases.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.bundleId < b.bundleId ? -1 : 1))) {
    const v = valid.get(c.bundleId) ?? null;
    if (v === null && !answeredOrInvalid.has(c.bundleId)) missing.push(c.file);
    const answer = v?.answer ?? null;
    const status = answer?.status ?? 'error';
    let ranked: Pick<Row, 'rank' | 'service_rank' | 'first_suspect'>;
    if (c.withCause) ranked = rankAnswer(nameSets(c.key), answer);
    else ranked = { rank: null, service_rank: null, first_suspect: status === 'found' ? 'other' : status };
    results.push({
      c,
      s: {
        status,
        row: {
          file: c.file,
          bundle_id: c.bundleId,
          kind: c.withCause ? 'with_cause' : 'negative_control',
          negative_arm: c.arm,
          ...ranked,
        },
      },
    });
  }

  // 5 to 7. The figures, the splits and the scorecard
  const named = (n: { name: string; version: string; settings?: Record<string, unknown> }): Named =>
    n.settings === undefined ? { name: n.name, version: n.version } : { name: n.name, version: n.version, settings: n.settings };
  const setHash = sha256Hex(
    checked
      .map((b) => `${b.bundleId}:${b.manifestSha256}\n`)
      .sort()
      .join(''),
  );
  const generatorVersions = [
    ...new Set(checked.map((b) => b.manifest.generator_version ?? b.manifest.rootplant_version).filter((v): v is string => typeof v === 'string')),
  ].sort();
  const unseen = input.unseen === null ? null : [...new Set(input.unseen)].sort();

  const scorecard: Scorecard = {
    scorecard_version: '0.1',
    scoring_version: '0.3',
    answer_version: '0.1',
    tool: named(first.tool),
    adapter: first.adapter ? named(first.adapter) : null,
    scorer: { name: 'rootproof', version: input.scorerVersion },
    bundles_provenance: {
      bundle_count: checked.length,
      bundles_sha256: setHash,
      generator_versions: generatorVersions,
      index_version: index?.version ?? null,
      ...(heldOut ? {} : { index_args: index?.args ?? null }),
    },
    dataset: { name: input.set, kind: input.kind, fair_test_assumed: true },
    totals: figures(results),
  };
  if (!heldOut) {
    const splits: Record<string, Record<string, SplitFigures>> = {
      by_template: split(results, (c) => c.template),
      by_fault_type: split(results, (c) => c.faultType),
      by_path_length: split(results, (c) => c.pathLength, true),
      by_size: split(results, (c) => c.size, true),
      by_noise: split(results, (c) => c.noise),
    };
    if (unseen !== null) {
      splits.by_unseen = split(results, (c) => (!c.withCause ? 'none' : unseen.includes(c.faultType) ? 'unseen' : 'seen'));
    }
    const byFile = (a: { file: string }, b: { file: string }) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
    scorecard.unseen_faults = unseen;
    scorecard.splits = splits;
    scorecard.issues = {
      missing_answers: missing,
      invalid_answers: invalid.sort((a, b) => byFile(a, b) || ((a.bundle_id ?? '') < (b.bundle_id ?? '') ? -1 : 1)),
      ignored_extra_answers: ignored.sort(),
    };
    scorecard.rows = results.map((r) => r.s.row);
  }

  if (!input.validators.scorecard(scorecard)) {
    const firstError = input.validators.scorecard.errors?.[0];
    throw new ScoreError(
      'invalid_scorecard',
      `The scorecard is not valid against scorecard.schema.json${firstError ? ` at ${firstError.instancePath || '/'}: ${firstError.message ?? firstError.keyword}` : ''}. This is a fault of the scorer.`,
    );
  }
  return { scorecard, json: `${canonicalJson(scorecard)}\n`, markdown: scorecardMarkdown(scorecard) };
}
