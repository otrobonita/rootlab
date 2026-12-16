/**
 * `generate` and `validate` (specs/cli-spec.md, sections 4.4 and 4.6). Both call the core as the worker does: the generator,
 * the validator and the zip builder are the page's own (RP-CLI-001, RP-CLI-002).
 */

import { createBundleZip } from '../core/bundle.ts';
import { parseIsoDurationMs } from '../core/duration.ts';
import { bundleFileName, generateBundle } from '../core/generator.ts';
import { sha256Hex } from '../core/hash.ts';
import { TRACE_FORMATS, addTraceExports, type TraceFormatId } from '../core/trace-formats.ts';
import type { Bundle, Scenario, ValidationFinding, ValidationReport } from '../core/types.ts';
import { validateBundle, validateZipBytes } from '../core/validator.ts';
import { COMMON_FLAGS, CliError, commaList, oneOf, parseFlags, type FlagTable } from './args.ts';
import { baseName, joinPath, type CliIo, type Done, type OutputFile } from './io.ts';
import validateIndexSchema from './generated/bundle-index-schema.validate.js';
import { SCENARIO_FLAGS, scenarioFromFlags } from './scenario-flags.ts';

export const GENERATE_FLAGS: FlagTable = {
  ...SCENARIO_FLAGS,
  out: { kind: 'string', value: '<folder>', help: 'Folder to write the bundle to. Made if it is missing. Needed.' },
  unpack: { kind: 'boolean', help: 'Also write the files of the bundle to a folder beside the zip.' },
  twin: { kind: 'boolean', help: 'Add the twin: the same window without the fault (RP-GEN-050).' },
  formats: { kind: 'string', value: '<f,f|all>', help: `Also write the traces as: ${TRACE_FORMATS.map((f) => f.id).join(', ')}.` },
  'keep-invalid': { kind: 'boolean', help: 'Write the bundle although it fails validation. The exit code is still 1.' },
  force: { kind: 'boolean', help: 'Write over a bundle that is already there.' },
  ...COMMON_FLAGS,
};

export const VALIDATE_FLAGS: FlagTable = {
  level: { kind: 'string', value: '<1|2>', help: 'Check up to this level: 1 is OTLP validity, 2 (default) adds the compatibility profile.' },
  'show-key': { kind: 'boolean', help: 'Also show what the checks say of the answer key and the scenario. That gives parts of the answer away.' },
  ...COMMON_FLAGS,
};

/** The moment the window ends: a manifest never carries the clock, so the same input gives the same zip (RP-CLI-021). */
export function generatedAt(scenario: Scenario): string {
  return new Date(Date.parse(scenario.time_anchor) + parseIsoDurationMs(scenario.size.window)).toISOString();
}

/** A warning when the version cannot name a commit: every manifest carries it (RP-CLI-006, RP-CLI-008). */
export function versionNote(version: string): string[] {
  if (version === 'unversioned') return ['warning: no version could be read from Git, so the bundle says "unversioned" and cannot be traced to a commit.'];
  if (version.endsWith('-dirty')) return [`warning: this checkout has uncommitted changes, so the bundle says "${version}" and differs from one made at the commit.`];
  return [];
}

interface FindingRow {
  level: string;
  rule: string;
  severity: string;
  file: string;
  pointer: string;
  message: string;
}

const findingRows = (findings: ValidationFinding[]): FindingRow[] =>
  findings.map((f) => ({ level: f.profile, rule: f.ruleId, severity: f.severity, file: f.location.file, pointer: f.location.pointer, message: f.message }));
const count = (rows: FindingRow[], severity: string): number => rows.filter((r) => r.severity === severity).length;
const findingLines = (rows: FindingRow[]): string[] => rows.map((r) => `  ${r.severity} ${r.rule} ${r.file}${r.pointer === '/' ? '' : ` ${r.pointer}`}: ${r.message}`);
const size = (bytes: number): string => (bytes < 1e6 ? `${(bytes / 1e3).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`);

const KEY_FAILS = 'The answer key or the scenario does not pass its checks. --show-key says why, and gives parts of the answer away.';

/**
 * The findings without what they say of the answer key (RP-CLI-041). Its errors become one, in the same words whatever is
 * wrong, since a broken bundle has to fail. Its warnings are left out: that they are there, and how many, tells that there is
 * a cause. `validate` says so in the same words, whether there were any or not.
 */
function withoutKey(findings: ValidationFinding[]): ValidationFinding[] {
  const rest = findings.filter((f) => !f.ofKey);
  const broken = findings.find((f) => f.ofKey && f.severity === 'error');
  if (!broken) return rest;
  return [...rest, { ruleId: 'L2-001', profile: 'L2', profileVersion: '0.1', severity: 'error', location: { file: 'ground-truth.json', pointer: '/' }, message: KEY_FAILS }];
}

const statusOf = (rows: FindingRow[], level: string): 'pass' | 'warn' | 'fail' => {
  const at = rows.filter((r) => r.level === level);
  return count(at, 'error') > 0 ? 'fail' : count(at, 'warning') > 0 ? 'warn' : 'pass';
};

/**
 * One bundle from a scenario, as the page makes it: generated, validated, then with the chosen trace formats added. The
 * version is written into the manifest, so a bundle says which Rootplant made it (RP-CLI-008).
 */
export function makeBundle(scenario: Scenario, version: string, options: { twin?: boolean; formats?: readonly TraceFormatId[] } = {}): { bundle: Bundle; report: ValidationReport } {
  const plain = generateBundle(scenario, scenario.seed, version, { generatedAt: generatedAt(scenario), rootplantVersion: version, includeTwin: Boolean(options.twin) });
  return { bundle: addTraceExports(plain, options.formats ?? []), report: validateBundle(plain) };
}

/** What a caller needs to know about a bundle. Every count is the manifest's or the answer key's; none is computed here (RP-CLI-026). */
export function bundleSummary(bundle: Bundle, zip: Uint8Array, findings: FindingRow[]) {
  const counts = bundle.manifest.counts;
  return {
    file: bundle.bundleName,
    sha256: sha256Hex(zip),
    bytes: zip.length,
    name: bundle.scenario.name,
    template: bundle.scenario.template,
    fault: bundle.scenario.fault.type,
    origin: bundle.scenario.fault.origin,
    seed: bundle.scenario.seed,
    rootplant_version: bundle.manifest.rootplant_version,
    generated_at: bundle.manifest.generated_at,
    flow_traces: counts.flow_traces,
    sync_traces: counts.sync_traces,
    spans: counts.total_spans,
    affected_traces: bundle.groundTruth.affected_trace_ids.length,
    inert: Boolean(bundle.groundTruth.inert),
    target_outcome: bundle.groundTruth.target_outcome,
    files: Object.keys(bundle.files).sort(),
    validation: { errors: count(findings, 'error'), warnings: count(findings, 'warning'), findings },
  };
}

export function generateCommand(argv: readonly string[], io: CliIo): Done {
  const { positionals, flags } = parseFlags(argv, GENERATE_FLAGS);
  if (positionals.length > 0) throw new CliError('usage', `"generate" takes flags only; got "${positionals[0]}".`);
  const out = flags.out as string | undefined;
  if (out === undefined) throw new CliError('usage', '--out <folder> is needed: the folder to write the bundle to.');
  const chosen = flags.formats as string | undefined;
  const all = TRACE_FORMATS.map((f) => f.id);
  const formats = chosen === undefined ? [] : chosen === 'all' ? all : commaList('formats', chosen).map((f) => oneOf('trace format', f, all));
  const inputNotes: string[] = [];
  const scenario = scenarioFromFlags(flags, { ...io, note: (m) => inputNotes.push(`warning: ${m}`) });

  // nothing is written over, and that is known before any work (CLI-041)
  const zipName = bundleFileName(scenario, io.version);
  const folderName = zipName.replace(/\.zip$/, '');
  for (const target of [joinPath(out, zipName), ...(flags.unpack ? [joinPath(out, folderName)] : [])]) {
    if (!flags.force && io.exists(target)) throw new CliError('exists', `${target} exists. Give --force to write over it.`);
  }

  const { bundle, report } = makeBundle(scenario, io.version, { twin: Boolean(flags.twin), formats });
  const zip = createBundleZip(bundle);
  const findings = findingRows(report.findings);
  const summary = bundleSummary(bundle, zip, findings);
  const failed = summary.validation.errors > 0;
  const files: OutputFile[] = [{ path: joinPath(out, zipName), content: zip }];
  if (flags.unpack) for (const name of summary.files) files.push({ path: joinPath(joinPath(out, folderName), name), content: bundle.files[name] });
  const written = !failed || Boolean(flags['keep-invalid']);

  const plain = [
    written ? joinPath(out, zipName) : `${zipName} (not written)`,
    `  sha256 ${summary.sha256}`,
    `  ${size(summary.bytes)}, ${summary.flow_traces} flow traces, ${summary.sync_traces} sync traces, ${summary.spans} spans`,
    `  ${summary.template} / ${summary.fault} from ${summary.origin}, seed ${summary.seed}, Rootplant ${summary.rootplant_version}`,
    summary.inert ? `  inert: the planted change had no measured effect on ${summary.target_outcome}` : `  ${summary.affected_traces} affected traces, outcome ${summary.target_outcome}`,
    `  validation: ${summary.validation.errors} errors, ${summary.validation.warnings} warnings`,
    ...findingLines(findings),
    '',
  ].join('\n');
  return {
    plain,
    json: { bundle: { ...summary, written, scenario: bundle.scenario } },
    files: written ? files : [],
    notes: [...inputNotes, ...versionNote(io.version)],
    ...(failed ? { failure: { code: 'invalid_bundle' as const, message: `${zipName} does not pass validation: ${summary.validation.errors} errors.${written ? '' : ' Nothing was written.'}` } } : {}),
  };
}

interface IndexProblem {
  file: string;
  problem: string;
}

/**
 * A bundle folder against its index (cli-spec section 4.6): the index holds to its schema, every bundle it names is there
 * with the bytes it says, and no bundle is there that it does not name.
 */
function checkIndex(folder: string, names: string[], io: CliIo, showKey: boolean): { zips: string[]; problems: IndexProblem[]; index: { version?: string; bundles: number; skipped: number } | null } {
  const zipsThere = names.filter((n) => n.endsWith('.zip')).sort();
  const at = (problem: string, file = 'index.json'): IndexProblem => ({ file, problem });
  if (!names.includes('index.json')) return { zips: zipsThere, problems: [at('The folder has no index.json: it is not a bundle folder, or the run that made it did not finish.')], index: null };
  let index: unknown;
  try {
    index = JSON.parse(io.readFile(joinPath(folder, 'index.json')));
  } catch (err) {
    if (err instanceof CliError) throw err;
    return { zips: zipsThere, problems: [at(showKey ? `index.json is not JSON: ${(err as Error).message}` : 'index.json is not JSON.')], index: null };
  }
  const major = typeof (index as { index_version?: unknown })?.index_version === 'string' ? (index as { index_version: string }).index_version.split('.')[0] : null;
  if (major !== null && major !== '1') return { zips: zipsThere, problems: [at(`index.json has index_version ${(index as { index_version: string }).index_version}, which this version does not read (CLI-053).`)], index: null };
  if (!validateIndexSchema(index)) {
    const errors = validateIndexSchema.errors ?? [];
    return { zips: zipsThere, problems: errors.slice(0, 5).map((e) => at(`${e.instancePath || '/'} ${e.message ?? 'does not hold to the schema'}`)), index: null };
  }
  const entries = (index as { version: string; bundles: Array<{ file: string; sha256: string; bytes: number }>; skipped: unknown[] }).bundles;
  const problems: IndexProblem[] = [];
  for (const entry of entries) {
    if (!zipsThere.includes(entry.file)) {
      problems.push(at('The index names this bundle and it is not in the folder.', entry.file));
      continue;
    }
    const bytes = io.readBytes(joinPath(folder, entry.file));
    if (bytes.length !== entry.bytes || sha256Hex(bytes) !== entry.sha256) problems.push(at('The bundle is not the bytes the index says.', entry.file));
  }
  for (const zip of zipsThere) if (!entries.some((e) => e.file === zip)) problems.push(at('The bundle is in the folder and not in the index.', zip));
  return { zips: zipsThere, problems, index: { version: (index as { version: string }).version, bundles: entries.length, skipped: (index as { skipped: unknown[] }).skipped.length } };
}

export function validateCommand(argv: readonly string[], io: CliIo): Done {
  const { positionals, flags } = parseFlags(argv, VALIDATE_FLAGS);
  if (positionals.length === 0) throw new CliError('usage', 'Give the zip of a bundle, several, or a bundle folder.');
  const level = oneOf('level', (flags.level as string | undefined) ?? '2', ['1', '2'] as const);
  const showKey = flags['show-key'] === true;
  const folderNames = positionals.length === 1 ? io.listFolder(positionals[0]) : null;
  if (positionals.length > 1 && positionals.some((p) => io.listFolder(p) !== null)) throw new CliError('usage', 'Give one bundle folder, or zips, not both.');
  const folder = folderNames ? checkIndex(positionals[0], folderNames, io, showKey) : null;
  const paths = folder ? folder.zips.map((zip) => joinPath(positionals[0], zip)) : positionals;
  const bundles = paths.map((path) => {
    const bytes = io.readBytes(path);
    const report = validateZipBytes(bytes);
    const told = showKey ? report.findings : withoutKey(report.findings);
    const findings = findingRows(told.filter((f) => level === '2' || f.profile === 'L1'));
    const errors = count(findings, 'error');
    return {
      file: baseName(path),
      sha256: sha256Hex(bytes),
      bytes: bytes.length,
      valid: errors === 0,
      level_1: statusOf(findings, 'L1'),
      ...(level === '2' ? { level_2: statusOf(findings, 'L2') } : {}),
      errors,
      warnings: count(findings, 'warning'),
      findings,
    };
  });
  const bad = bundles.filter((b) => !b.valid);
  const problems = folder?.problems ?? [];
  const plain = [
    ...bundles.flatMap((b) => [`${b.file}  ${b.valid ? 'valid' : 'NOT VALID'}  level 1 ${b.level_1}${b.level_2 ? `, level 2 ${b.level_2}` : ''}  ${b.errors} errors, ${b.warnings} warnings`, ...findingLines(b.findings)]),
    ...(folder ? [`index.json  ${problems.length === 0 ? `agrees with the ${bundles.length} bundles in the folder` : 'DOES NOT AGREE with the folder'}`, ...problems.map((p) => `  ${p.file}: ${p.problem}`)] : []),
    ...(level === '2' && !showKey ? ['Warnings about the answer key are left out, if there are any. --show-key shows them.'] : []),
    '',
  ].join('\n');
  const wrong = [...bad.map((b) => b.file), ...(problems.length ? ['index.json'] : [])];
  return {
    plain,
    json: { level: Number(level), answer_key: showKey ? 'shown' : 'hidden', ...(folder ? { index: { ...folder.index, agrees: problems.length === 0, problems } } : {}), bundles },
    ...(wrong.length ? { failure: { code: 'invalid_bundle' as const, message: `${wrong.length > 4 ? `${wrong.length} files do` : `${wrong.join(', ')} ${wrong.length === 1 ? 'does' : 'do'}`} not pass validation.` } } : {}),
  };
}
