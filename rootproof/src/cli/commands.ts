/**
 * The `rootproof` command (specs/rootproof-spec.md §7). A shell around the core: it reads the files the flags name, calls
 * the core and says what to print and write. It holds no scoring of its own.
 *
 * `runCli` is pure. It gets the arguments and a way to read files, and returns what to print, what to write and the exit
 * code. `bin/shell.mjs` is the only place that touches the file system, the streams and the process. It starts no process
 * and opens no socket (PRF-SEC-005).
 */

import { BLIND_VERSION, BlindError, prepareBlind, type Projection } from '../core/blind.ts';
import { baselineAnswer, BASELINE_NAME } from '../core/baseline.ts';
import { canonicalJson } from '../core/canonical-json.ts';
import { CheckError, CLI_LIMITS, readArchive } from '../core/archive.ts';
import { compare, COMPARED, CompareError } from '../core/compare.ts';
import { inspect, inspectionText } from '../core/inspect.ts';
import { score, ScoreError, type NamedBytes, type SetKind } from '../core/scorer.ts';
import type { Tabular } from '../core/tabular.ts';
import type { Validator, Validators } from '../core/types.ts';
import { shareText } from '../core/markdown.ts';
import validateAnswer from './generated/answer-schema.validate.js';
import validateComparison from './generated/comparison-schema.validate.js';
import validateIndex from './generated/bundle-index-schema.validate.js';
import validateGroundTruth from './generated/ground-truth-schema.validate.js';
import validateScorecard from './generated/scorecard-schema.validate.js';
import validateTabular from './generated/tabular-schema.validate.js';
import { banner } from './banner.ts';
import { CliError, COMMON_FLAGS, commaList, helpText, oneOf, parseFlags, required, type ExitCode, type FlagTable } from './args.ts';

export const VALIDATORS: Validators = {
  answer: validateAnswer,
  scorecard: validateScorecard,
  comparison: validateComparison,
  groundTruth: validateGroundTruth,
  bundleIndex: validateIndex,
  tabular: validateTabular,
};

export interface CliIo {
  /** The version of this checkout or of the built file. */
  version: string;
  /**
   * The bytes of a file. Throws a `CliError` (`not_found` or `unreadable`) when it cannot be had, with the path as its subject
   * and not in its message: on a held-out set the name of a bundle can name its fault (SC-006).
   */
  readBytes: (path: string) => Uint8Array;
  exists: (path: string) => boolean;
  /** The names in a folder, or null when the path is not a folder. */
  listFolder: (path: string) => string[] | null;
  /** Show where an unforeseen error came from (ROOTPROOF_DEBUG). */
  debug?: boolean;
  /** Whether standard output is a terminal that takes colour; left out for a pipe, `NO_COLOR` and `--json`. */
  color?: 'truecolor' | '256';
}

export interface OutputFile {
  path: string;
  content: string | Uint8Array;
}

export interface CliOutput {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
  /** Files to write, each whole or not at all (CLI-042), only once every check has passed. */
  files: OutputFile[];
  /** Files to remove after the writing: what an earlier run left under `--out` that this one does not write (`--force`). */
  remove: string[];
  /** Folders to remove after that, each only when it is empty by then. */
  removeEmpty: string[];
}

interface Done {
  plain: string;
  json: Record<string, unknown>;
  files?: OutputFile[];
  remove?: string[];
  removeEmpty?: string[];
  /** The input was read and the work failed (exit 1); the result is still printed, since it says what failed. */
  failure?: { code: 'validation_failed'; message: string };
}

interface Verb {
  about: string;
  usage: string;
  example: string;
  flags: FlagTable;
  run: (argv: readonly string[], io: CliIo) => Done;
}

const decoder = new TextDecoder('utf-8');
/** A path under a folder, with `/`, which every operating system takes (CLI-024). */
const joinPath = (folder: string, name: string): string => `${folder.replace(/[\\/]+$/, '')}/${name}`;

const OUT = { out: { kind: 'string', value: '<dir>', help: 'The folder to write into; nothing is written anywhere else.' } } as const;
const FORCE = { force: { kind: 'boolean', help: 'Write over the files of an earlier run.' } } as const;

/** Refuses to write over files of an earlier run without --force (CLI-041). */
function guardOut(io: CliIo, paths: string[], force: boolean): void {
  if (force) return;
  const there = paths.filter((p) => io.exists(p));
  if (there.length > 0) throw new CliError('exists', `${there[0]} exists. Give --force to write over it.`);
}

/** The archives of a folder of bundles and its index.json, or one archive. */
function readBundles(io: CliIo, path: string): { bundles: NamedBytes[]; indexText: string | null } {
  const names = io.listFolder(path);
  if (names === null) {
    if (!io.exists(path)) throw new CliError('not_found', `${path} does not exist.`);
    if (!/\.zip$/i.test(path)) throw new CliError('usage', `${path} is neither a folder of bundles nor a .zip.`);
    const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop()!;
    return { bundles: [{ name, bytes: io.readBytes(path) }], indexText: null };
  }
  const zips = names.filter((n) => /\.zip$/i.test(n)).sort();
  if (zips.length === 0) throw new CliError('not_found', `${path} holds no .zip bundle.`);
  return {
    bundles: zips.map((name) => ({ name, bytes: io.readBytes(joinPath(path, name)) })),
    indexText: names.includes('index.json') ? decoder.decode(io.readBytes(joinPath(path, 'index.json'))) : null,
  };
}

/** The tables of a blind folder, each checked before it is used. Nothing but the blind folder is read (SC-007). */
function readTables(io: CliIo, blind: string): Tabular[] {
  const parse = (path: string): unknown => {
    try {
      return JSON.parse(decoder.decode(io.readBytes(path)));
    } catch (err) {
      if (err instanceof CliError) throw err;
      throw new CliError('validation_failed', 'It is not JSON.', { subject: path });
    }
  };
  const indexPath = joinPath(blind, 'blind-index.json');
  if (!io.exists(indexPath)) throw new CliError('not_found', `${blind} is not a blind folder: it has no blind-index.json. Make one with "rootproof prepare".`);
  const index = parse(indexPath) as { blind_version?: unknown; projection?: unknown; cases?: unknown } | null;
  if (index?.blind_version !== BLIND_VERSION || !Array.isArray(index.cases)) {
    throw new CliError('validation_failed', `It is not a blind index of version ${BLIND_VERSION}.`, { subject: indexPath });
  }
  if (index.projection === 'otlp') throw new CliError('usage', `${blind} holds no tables. Prepare it with --projection tabular or both.`);
  return index.cases.map((c: { bundle_id?: unknown; target_outcome?: unknown } | null) => {
    if (typeof c?.bundle_id !== 'string' || !/^[0-9a-f]{12}$/.test(c.bundle_id)) {
      throw new CliError('validation_failed', 'A case has no bundle_id of 12 hexadecimal digits.', { subject: indexPath });
    }
    const path = joinPath(blind, `cases/${c.bundle_id}/tabular.json`);
    const value = parse(path);
    if (!VALIDATORS.tabular(value)) {
      const first = VALIDATORS.tabular.errors?.[0];
      throw new CliError('validation_failed', `It is not valid against tabular.schema.json: ${first?.instancePath || '/'} ${first?.message ?? ''}.`, { subject: path });
    }
    const table = value as Tabular;
    if (table.bundle_id !== c.bundle_id || table.target_outcome !== c.target_outcome) {
      throw new CliError('validation_failed', 'Its bundle_id or target_outcome is not that of blind-index.json.', { subject: path });
    }
    if (table.y.length !== table.flows || table.columns.some((column) => column.values.length !== table.flows)) {
      throw new CliError('validation_failed', 'A column does not have one value per flow.', { subject: path });
    }
    return table;
  });
}

/** The answer files of a folder, or of a .zip read under the archive limits. */
function readAnswers(io: CliIo, path: string): NamedBytes[] {
  const names = io.listFolder(path);
  if (names !== null) return names.filter((n) => /\.json$/i.test(n)).sort().map((name) => ({ name, bytes: io.readBytes(joinPath(path, name)) }));
  if (!io.exists(path)) throw new CliError('not_found', `${path} does not exist.`);
  if (!/\.zip$/i.test(path)) throw new CliError('usage', `${path} is neither a folder of answers nor a .zip.`);
  return readArchive(io.readBytes(path), CLI_LIMITS, path)
    .filter((e) => /\.json$/i.test(e.name))
    .map((e) => ({ name: e.name, bytes: e.bytes }));
}

const METRICS: Array<{ name: string; over: string; about: string }> = [
  { name: 'ac_at_1', over: 'with cause', about: 'The origin is the first suspect.' },
  { name: 'ac_at_3', over: 'with cause', about: 'The origin is among the first three suspects.' },
  { name: 'mrr', over: 'with cause', about: 'The mean of 1 / rank of the origin; 0 where it is not named.' },
  { name: 'service_ac_at_1', over: 'with cause', about: "The origin or its service is the first suspect." },
  { name: 'service_ac_at_3', over: 'with cause', about: "The origin or its service is among the first three suspects." },
  { name: 'service_mrr', over: 'with cause', about: 'MRR by the origin or its service.' },
  { name: 'on_the_path', over: 'with cause', about: 'The first suspect is a step, agent or service on the path of harm.' },
  { name: 'misled', over: 'with cause', about: 'The first suspect is a decoy.' },
  { name: 'other', over: 'with cause', about: 'The first suspect is none of the above.' },
  { name: 'nothing_found', over: 'with cause', about: 'The tool answered that it found nothing.' },
  { name: 'error', over: 'with cause', about: 'No valid answer: missing, not valid, or status error.' },
  { name: 'false_alarms', over: 'negative controls', about: 'A suspect named where nothing was planted.' },
  { name: 'error', over: 'negative controls', about: 'No valid answer on a negative control.' },
];
const SPLITS: Array<{ name: string; about: string }> = [
  { name: 'by_template', about: 'The template of the bundle.' },
  { name: 'by_fault_type', about: 'The fault planted; none for negative controls.' },
  { name: 'by_path_length', about: 'Hops from the origin to the outcome; none for negative controls.' },
  { name: 'by_size', about: 'Flow traces in the bundle.' },
  { name: 'by_noise', about: 'Noisy when any realism setting is above 0, else clean.' },
  { name: 'by_unseen', about: 'Seen or unseen fault types, when --unseen is given.' },
];

const BASELINES: Array<{ name: string; about: string }> = [
  { name: BASELINE_NAME, about: "Names the components whose variables move with the outcome, by Spearman's rank correlation; knows no graph and no cause." },
];

const VERBS: Record<string, Verb> = {
  list: {
    about: 'Lists what a scorecard holds. Kinds: metrics, splits, baselines.',
    usage: 'rootproof list <metrics|splits|baselines> [--json]',
    example: 'rootproof list metrics',
    flags: { ...COMMON_FLAGS },
    run: (argv) => {
      const { positionals } = parseFlags(argv, VERBS.list!.flags);
      if (positionals.length !== 1) throw new CliError('usage', 'Give one kind: metrics, splits, baselines.');
      const kind = oneOf('kind', positionals[0]!, ['metrics', 'splits', 'baselines'] as const);
      if (kind === 'metrics') {
        return { plain: METRICS.map((m) => `${m.name.padEnd(16)}${m.over.padEnd(19)}${m.about}\n`).join(''), json: { kind, items: METRICS } };
      }
      if (kind === 'splits') return { plain: SPLITS.map((s) => `${s.name.padEnd(16)}${s.about}\n`).join(''), json: { kind, items: SPLITS } };
      return { plain: BASELINES.map((b) => `${b.name}  ${b.about}\n`).join(''), json: { kind, items: BASELINES } };
    },
  },
  prepare: {
    about: 'Checks bundles and writes the blind folder a tool under test reads: the telemetry, as files and as a table, and the outcome.',
    usage: 'rootproof prepare --bundles <folder or .zip> --out <dir> [--projection <p>] [--held-out] [--allow-annotated] [--force] [--json]',
    example: 'rootproof prepare --bundles set1 --out blind1',
    flags: {
      bundles: { kind: 'string', value: '<folder or .zip>', help: 'The bundles, with their index.json when there is one.' },
      projection: { kind: 'string', value: '<otlp|tabular|both>', help: 'What each case holds: the telemetry files, the table of tabular.md, or both; both unless given.' },
      'held-out': { kind: 'boolean', help: 'Mark the folder as of a held-out set.' },
      'allow-annotated': { kind: 'boolean', help: 'Prepare annotated bundles too, whose telemetry may name the cause.' },
      ...OUT,
      ...FORCE,
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.prepare!.flags);
      if (positionals.length > 0) throw new CliError('usage', `"prepare" takes flags only; got "${positionals[0]}".`);
      const bundlesPath = required(flags, 'bundles', 'prepare');
      const out = required(flags, 'out', 'prepare');
      const projection = oneOf('projection', (flags.projection as string | undefined) ?? 'both', ['otlp', 'tabular', 'both'] as const);
      const force = flags.force === true;
      const earlier = io.listFolder(out);
      if (earlier !== null && earlier.length > 0 && !force) throw new CliError('exists', `${out} is not empty. Give --force to write over it.`);
      const { bundles, indexText } = readBundles(io, bundlesPath);
      const folder = prepareBlind({
        bundles,
        indexText,
        projection: projection as Projection,
        heldOut: flags['held-out'] === true,
        allowAnnotated: flags['allow-annotated'] === true,
        validators: VALIDATORS,
        limits: CLI_LIMITS,
      });
      const files = folder.files.map((f) => ({ path: joinPath(out, f.path), content: f.content }));
      // what an earlier run left in cases/ and this one does not write goes, so the folder is this set and nothing more
      const keep = new Set(files.map((f) => f.path));
      const remove: string[] = [];
      const removeEmpty: string[] = [];
      const now = new Set(folder.index.cases.map((c) => c.bundle_id));
      for (const id of io.listFolder(joinPath(out, 'cases')) ?? []) {
        const caseFolder = joinPath(joinPath(out, 'cases'), id);
        const names = io.listFolder(caseFolder);
        if (names === null) continue;
        for (const name of names) {
          const path = joinPath(caseFolder, name);
          // a folder inside a case is none of ours
          if (!keep.has(path) && io.listFolder(path) === null) remove.push(path);
        }
        if (!now.has(id)) removeEmpty.push(caseFolder);
      }
      const n = folder.index.cases.length;
      return {
        plain: `Prepared ${n} ${n === 1 ? 'case' : 'cases'} in ${out}${folder.index.annotated ? ' (annotated: not a fair test)' : ''}.\n`,
        json: { out, cases: n, projection, annotated: folder.index.annotated, held_out: folder.index.held_out },
        files,
        remove,
        removeEmpty,
      };
    },
  },
  baseline: {
    about: 'Answers every case of a blind folder with the reference baseline, the yardstick for other scores.',
    usage: 'rootproof baseline --blind <dir> --out <dir> [--force] [--json]',
    example: 'rootproof baseline --blind blind1 --out answers-baseline',
    flags: {
      blind: { kind: 'string', value: '<dir>', help: 'A blind folder that holds the tables (prepare --projection tabular or both).' },
      ...OUT,
      ...FORCE,
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.baseline!.flags);
      if (positionals.length > 0) throw new CliError('usage', `"baseline" takes flags only; got "${positionals[0]}".`);
      const blind = required(flags, 'blind', 'baseline');
      const out = required(flags, 'out', 'baseline');
      const answers = readTables(io, blind).map((table) => baselineAnswer(table, io.version));
      const files = answers.map((a) => ({ path: joinPath(out, `${a.bundle_id}.answer.json`), content: `${canonicalJson(a)}\n` }));
      guardOut(io, files.map((f) => f.path), flags.force === true);
      const found = answers.filter((a) => a.status === 'found').length;
      return {
        plain: `Answered ${answers.length} ${answers.length === 1 ? 'case' : 'cases'} in ${out}: ${found} found, ${answers.length - found} nothing found.\n`,
        json: { out, cases: answers.length, found, nothing_found: answers.length - found },
        files,
      };
    },
  },
  score: {
    about: 'Scores answers against bundles by scoring.md and writes scorecard.json and scorecard.md.',
    usage: 'rootproof score --bundles <dir> --answers <folder or .zip> --out <dir> [--set <name>] [--kind <kind>] [--unseen <f,f>] [--force] [--json]',
    example: 'rootproof score --bundles set1 --answers answers1 --set set1 --out card1',
    flags: {
      bundles: { kind: 'string', value: '<dir>', help: 'The bundles, with their index.json when there is one.' },
      answers: { kind: 'string', value: '<folder or .zip>', help: 'One answer file per bundle.' },
      set: { kind: 'string', value: '<name>', help: 'The name of the set, written in the scorecard.' },
      kind: { kind: 'string', value: '<public|private|held-out>', help: 'The kind of set; public unless given.' },
      'held-out': { kind: 'boolean', help: 'The same as --kind held-out: totals only, and nothing printed names a bundle.' },
      unseen: { kind: 'string', value: '<fault,...>', help: 'Fault types the tool was not built or tuned on; not with a held-out set.' },
      ...OUT,
      ...FORCE,
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.score!.flags);
      if (positionals.length > 0) throw new CliError('usage', `"score" takes flags only; got "${positionals[0]}".`);
      const bundlesPath = required(flags, 'bundles', 'score');
      const answersPath = required(flags, 'answers', 'score');
      const out = required(flags, 'out', 'score');
      let kind = oneOf('kind', (flags.kind as string | undefined) ?? 'public', ['public', 'private', 'held-out'] as const) as SetKind;
      if (flags['held-out'] === true) {
        if (flags.kind !== undefined && kind !== 'held-out') throw new CliError('usage', `--held-out and --kind ${kind} say different things.`);
        kind = 'held-out';
      }
      if (kind === 'held-out' && flags.unseen !== undefined) {
        throw new CliError('usage', 'A held-out set takes no --unseen: the split would tell which faults the set holds.');
      }
      const targets = [joinPath(out, 'scorecard.json'), joinPath(out, 'scorecard.md')];
      guardOut(io, targets, flags.force === true);
      const { bundles, indexText } = readBundles(io, bundlesPath);
      const result = score({
        bundles,
        indexText,
        answers: readAnswers(io, answersPath),
        set: (flags.set as string | undefined) ?? null,
        kind,
        unseen: flags.unseen === undefined ? null : commaList('unseen', flags.unseen as string),
        scorerVersion: io.version,
        validators: VALIDATORS,
        limits: CLI_LIMITS,
      });
      const card = result.scorecard;
      const w = card.totals.with_cause;
      const neg = card.totals.negative_controls.all;
      const lines = [
        `Scored ${card.bundles_provenance.bundle_count} bundles of ${card.tool.name} ${card.tool.version}: ${w.n} with a cause, ${neg.n} negative controls.`,
        `AC@1         ${shareText(w.ac_at_1)}`,
        `AC@3         ${shareText(w.ac_at_3)}`,
        `Misled       ${shareText(w.misled)}`,
        `False alarms ${shareText(neg.false_alarms)}`,
        ...(card.issues && card.issues.missing_answers.length + card.issues.invalid_answers.length > 0
          ? [`${card.issues.missing_answers.length} missing and ${card.issues.invalid_answers.length} invalid answers are scored as error; see scorecard.md.`]
          : []),
        `Wrote ${targets.join(' and ')}.`,
      ];
      return {
        plain: `${lines.join('\n')}\n`,
        json: { out, files: targets, scorecard: card },
        files: [
          { path: targets[0]!, content: result.json },
          { path: targets[1]!, content: result.markdown },
        ],
      };
    },
  },
  compare: {
    about: 'Compares scorecards of one set: tools whose intervals overlap share a tier, with no rank.',
    usage: 'rootproof compare --scorecards <a,b,...> --out <dir> [--force] [--json]',
    example: 'rootproof compare --scorecards card1/scorecard.json,card2/scorecard.json --out compared',
    flags: {
      scorecards: { kind: 'string', value: '<a,b,...>', help: 'Two or more scorecard.json files, or folders that hold one.' },
      ...OUT,
      ...FORCE,
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.compare!.flags);
      if (positionals.length > 0) throw new CliError('usage', `"compare" takes flags only; got "${positionals[0]}".`);
      const paths = commaList('scorecards', required(flags, 'scorecards', 'compare'));
      const out = required(flags, 'out', 'compare');
      const targets = [joinPath(out, 'comparison.json'), joinPath(out, 'comparison.md')];
      guardOut(io, targets, flags.force === true);
      const inputs = paths.map((p) => {
        const file = io.listFolder(p) !== null ? joinPath(p, 'scorecard.json') : p;
        let value: unknown;
        try {
          value = JSON.parse(decoder.decode(io.readBytes(file)));
        } catch (err) {
          if (err instanceof CliError) throw err;
          throw new CliError('invalid_scorecard', 'It is not JSON.', { subject: file });
        }
        return { file, value };
      });
      const result = compare(inputs, VALIDATORS);
      const c = result.comparison;
      const tierLine = (key: (typeof COMPARED)[number]) =>
        `${key.title.padEnd(14)}${c.figures[key.key].tiers.map((t) => t.labels.join(', ') + (t.overlapping ? ' (overlapping)' : '')).join('  >  ') || 'no figure'}`;
      return {
        plain: `${[`Compared ${c.scorecards.length} scorecards; tiers from the better end:`, ...COMPARED.slice(0, 2).map(tierLine), tierLine(COMPARED[5]), tierLine(COMPARED[8]), `Wrote ${targets.join(' and ')}.`].join('\n')}\n`,
        json: { out, files: targets, comparison: c },
        files: [
          { path: targets[0]!, content: result.json },
          { path: targets[1]!, content: result.markdown },
        ],
      };
    },
  },
  inspect: {
    about: 'Shows one bundle beside one answer: what was planted, and how the scoring rules read each suspect. It reads the answer key; it writes nothing.',
    usage: 'rootproof inspect --bundle <file.zip> [--answer <file or folder>] [--json]',
    example: 'rootproof inspect --bundle set1/rootplant-credit-clipped_answer-400-3042-08f065abe28d.zip --answer answers1',
    flags: {
      bundle: { kind: 'string', value: '<file.zip>', help: 'One bundle archive.' },
      answer: { kind: 'string', value: '<file or folder>', help: 'An answer to it, or a folder of answers that holds one with its bundle_id.' },
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.inspect!.flags);
      if (positionals.length > 0) throw new CliError('usage', `"inspect" takes flags only; got "${positionals[0]}".`);
      const file = required(flags, 'bundle', 'inspect');
      if (io.listFolder(file) !== null) throw new CliError('usage', `${file} is a folder. Give one bundle .zip with --bundle.`);
      const answerPath = flags.answer as string | undefined;
      const parse = (path: string): unknown => {
        try {
          return JSON.parse(decoder.decode(io.readBytes(path)));
        } catch (err) {
          if (err instanceof CliError) throw err;
          throw new CliError('invalid_answer', 'It is not JSON.', { subject: path });
        }
      };
      const answerFor = (bundleId: string): { file: string; value: unknown } | null => {
        if (answerPath === undefined) return null;
        const names = io.listFolder(answerPath);
        if (names === null) return { file: answerPath, value: parse(answerPath) };
        // the name rootproof baseline and the adapters write first, then any .json in the folder that answers this bundle
        const named = `${bundleId}.answer.json`;
        if (names.includes(named)) return { file: joinPath(answerPath, named), value: parse(joinPath(answerPath, named)) };
        for (const name of names.filter((n) => /\.json$/i.test(n)).sort()) {
          let value: unknown;
          try {
            value = JSON.parse(decoder.decode(io.readBytes(joinPath(answerPath, name))));
          } catch {
            continue;
          }
          if (typeof value === 'object' && value !== null && (value as { bundle_id?: unknown }).bundle_id === bundleId) {
            return { file: joinPath(answerPath, name), value };
          }
        }
        throw new CliError('not_found', `${answerPath} holds no answer to bundle ${bundleId}.`);
      };
      const result = inspect({
        file,
        bytes: io.readBytes(file),
        answer: answerFor,
        validators: { groundTruth: VALIDATORS.groundTruth, answer: VALIDATORS.answer },
        limits: CLI_LIMITS,
      });
      return { plain: inspectionText(result), json: { inspection: result } };
    },
  },
  validate: {
    about: 'Validates an answer, a folder of answers, a scorecard or a comparison against its schema.',
    usage: 'rootproof validate <path> [--kind <answer|scorecard|comparison|auto>] [--json]',
    example: 'rootproof validate answers1',
    flags: {
      kind: { kind: 'string', value: '<answer|scorecard|comparison|auto>', help: 'What the files are; auto tells by scorecard_version or comparison_version.' },
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.validate!.flags);
      if (positionals.length !== 1) throw new CliError('usage', 'Give one path: a file or a folder of answers.');
      const path = positionals[0]!;
      const kind = oneOf('kind', (flags.kind as string | undefined) ?? 'auto', ['answer', 'scorecard', 'comparison', 'auto'] as const);
      const names = io.listFolder(path);
      const files =
        names === null ? [path] : names.filter((n) => /\.json$/i.test(n)).sort().map((n) => joinPath(path, n));
      if (names === null && !io.exists(path)) throw new CliError('not_found', `${path} does not exist.`);
      if (files.length === 0) throw new CliError('not_found', `${path} holds no .json file.`);
      const results = files.map((file) => {
        let value: unknown;
        try {
          value = JSON.parse(decoder.decode(io.readBytes(file)));
        } catch (err) {
          if (err instanceof CliError) throw err;
          return { file, kind: kind === 'auto' ? 'answer' : kind, valid: false, pointer: '', rule: 'json', message: 'not JSON' };
        }
        const has = (key: string) => typeof value === 'object' && value !== null && key in value;
        const found: 'answer' | 'scorecard' | 'comparison' =
          kind !== 'auto' ? kind : has('scorecard_version') ? 'scorecard' : has('comparison_version') ? 'comparison' : 'answer';
        const validator: Validator = VALIDATORS[found];
        if (validator(value)) return { file, kind: found, valid: true };
        const first = validator.errors?.[0];
        return {
          file,
          kind: found,
          valid: false,
          pointer: first?.instancePath || '/',
          rule: first?.keyword ?? 'schema',
          message: first?.message ?? 'not valid',
        };
      });
      const bad = results.filter((r) => !r.valid);
      const plain = results.map((r) => (r.valid ? `valid    ${r.file}\n` : `invalid  ${r.file}  ${r.pointer} ${r.rule}: ${r.message}\n`)).join('');
      const done: Done = { plain, json: { files: results } };
      if (bad.length > 0) {
        const b = bad[0]!;
        done.failure = { code: 'validation_failed', message: `${bad.length} of ${results.length} not valid; the first is ${b.file} at ${b.pointer} (${b.rule}).` };
      }
      return done;
    },
  },
};

export const VERB_NAMES = Object.keys(VERBS);

function topHelp(): string {
  const width = Math.max(...VERB_NAMES.map((v) => v.length));
  return [
    'Usage: rootproof <command> [arguments] [flags]',
    '',
    'Scores root-cause answers against Rootplant bundles by public rules, and compares scorecards without ranking noise.',
    '',
    'Commands:',
    ...Object.entries(VERBS).map(([name, verb]) => `  ${name.padEnd(width)}  ${verb.about}`),
    '',
    'rootproof <command> --help says more. rootproof --version prints the version.',
    '',
  ].join('\n');
}

/** A core error as the command's error, with the file it concerns kept apart. */
function fromCore(err: unknown): CliError | null {
  if (err instanceof ScoreError || err instanceof BlindError || err instanceof CompareError || err instanceof CheckError) {
    return new CliError(err.code, err.message, err.subject === null ? {} : { subject: err.subject });
  }
  return null;
}

/** Runs one command line. Never throws: an error becomes a line on standard error and an exit code (CLI-032). */
export function runCli(argv: readonly string[], io: CliIo): CliOutput {
  const json = argv.includes('--json');
  const quiet = argv.includes('--quiet');
  // a held-out run prints no file name: the names of bundles can name their faults (PRF-ACC-006)
  const heldOut = argv.includes('--held-out') || argv.some((a, i) => (a === '--kind' && argv[i + 1] === 'held-out') || a === '--kind=held-out');
  const [first, ...rest] = argv;
  const command = first !== undefined && Object.hasOwn(VERBS, first) ? first : null;
  const document = (body: Record<string, unknown>): string => `${JSON.stringify({ tool: 'rootproof', version: io.version, command, ...body }, null, 2)}\n`;
  const none = { files: [], remove: [], removeEmpty: [] };
  try {
    if (first === '--version' && rest.length === 0) return { exitCode: 0, stdout: `${io.version}\n`, stderr: '', ...none };
    if ((first === '--help' || first === '-h') && rest.length === 0) {
      return { exitCode: 0, stdout: (io.color ? banner(io.version, io.color) : '') + topHelp(), stderr: '', ...none };
    }
    if (first === undefined && io.color) return { exitCode: 0, stdout: banner(io.version, io.color) + topHelp(), stderr: '', ...none };
    if (first === undefined) throw new CliError('usage', 'No command given. Run "rootproof --help".');
    if (!command) throw new CliError('usage', `Unknown command "${first}". Commands: ${VERB_NAMES.join(', ')}.`);
    const verb = VERBS[command]!;
    if (rest.includes('--help') || rest.includes('-h')) {
      return { exitCode: 0, stdout: helpText(verb.usage, verb.about, verb.flags, verb.example), stderr: '', ...none };
    }
    const done = verb.run(rest, io);
    if (done.failure) {
      return {
        exitCode: 1,
        stdout: json ? document({ ok: false, error: done.failure, ...done.json }) : done.plain,
        stderr: `rootproof: ${done.failure.message}\n`,
        ...none,
      };
    }
    return {
      exitCode: 0,
      stdout: json ? document({ ok: true, ...done.json }) : quiet ? '' : done.plain,
      stderr: '',
      files: done.files ?? [],
      remove: done.remove ?? [],
      removeEmpty: done.removeEmpty ?? [],
    };
  } catch (err) {
    // what an unforeseen error says may hold a name too
    const unforeseen = () => (heldOut ? 'Something failed that was not foreseen. What it says is left out on a held-out set.' : err instanceof Error ? err.message : String(err));
    const error = err instanceof CliError ? err : (fromCore(err) ?? new CliError('internal', unforeseen()));
    const detail = heldOut ? {} : error.detail;
    const where = detail.subject ? `${detail.subject}: ` : '';
    return {
      exitCode: error.exitCode,
      stdout: json ? document({ ok: false, error: { code: error.code, message: error.message, ...detail } }) : '',
      stderr: `rootproof: ${where}${error.message}\n${io.debug && !heldOut && err instanceof Error && err.stack ? `${err.stack}\n` : ''}`,
      ...none,
    };
  }
}
