/**
 * `suite`: a bundle folder (specs/cli-spec.md, section 4.5; specs/cli-conventions.md, section 6). Every combination of the
 * templates, fault types, seeds and sizes given, the negative controls when asked for, and an `index.json` beside them.
 * Each bundle is made by `makeBundle`, as `generate` makes one.
 */

import { createBundleZip } from '../core/bundle.ts';
import { bundleFileName } from '../core/generator.ts';
import { causalModelForFault } from '../core/fault-catalogue.ts';
import { Xoshiro128StarStar } from '../core/prng.ts';
import { validateScenario } from '../core/scenario.ts';
import { INSTALLED_TEMPLATES, mustGetTemplate } from '../core/templates.ts';
import { SUITE_ARMS } from '../core/test-suite.ts';
import type { CausalModel, FaultType, Scenario, TemplateId } from '../core/types.ts';
import { COMMON_FLAGS, CliError, commaList, oneOf, parseFlags, wholeNumber, type FlagTable, type ParsedArgs } from './args.ts';
import { bundleSummary, makeBundle, versionNote } from './bundles.ts';
import { joinPath, type CliIo, type Done, type OutputFile } from './io.ts';
import { SCENARIO_FLAGS, scenarioFromFlags } from './scenario-flags.ts';

export const INDEX_VERSION = '1.0';
export const INDEX_FILE = 'index.json';

export type NegativeArm = 'inert' | 'shuffled';

/** The negative controls of a test suite (RP-TST-002), by the arm's own name. */
export const NEGATIVE_ARMS = SUITE_ARMS.filter((arm) => arm.negative).map((arm) => arm.negative as NegativeArm);

/**
 * A negative control of any world: the same model with the planted change made harmless.
 * `shuffled` breaks every link between variables. `inert` cuts what leads on from the node the fault acts on, so the change
 * is planted and reaches nothing. Whether the bundle then came out inert is read from its answer key, not assumed.
 */
const NEGATIVE_MODEL: Record<NegativeArm, (model: CausalModel) => void> = {
  shuffled: (model) => {
    model.shuffle = true;
  },
  inert: (model) => {
    model.edges = model.edges.filter((edge) => edge.cause !== model.fault.node);
  },
};

// the matrix sets these, so they are not flags of a suite
const { template: _t, preset: _p, scenario: _s, fault: _f, seed: _sd, traces: _tr, name: _n, ...SHARED_FLAGS } = SCENARIO_FLAGS;

export const SUITE_FLAGS: FlagTable = {
  templates: { kind: 'string', value: '<t,t>', help: 'Templates. Needed. See "list templates".' },
  faults: { kind: 'string', value: '<f,f|all|none>', help: 'Fault types, all of each template, or none (negative controls only). Needed.' },
  seeds: { kind: 'string', value: '<n,n>', help: 'Seeds. Needed.' },
  sizes: { kind: 'string', value: '<n,n>', help: 'Numbers of flow traces. Needed.' },
  negatives: { kind: 'string', value: '<arm,arm>', help: `Negative controls to add per template, seed and size: ${NEGATIVE_ARMS.join(', ')}.` },
  'negative-fault': { kind: 'string', value: '<type>', help: 'The fault type whose world the negative controls are made from (default: the default fault of each template).' },
  'negative-seeds': { kind: 'string', value: '<n,n>', help: 'Seeds of the negative controls (default: the same as --seeds).' },
  names: { kind: 'string', value: '<plain|opaque>', help: 'File names that tell the fault (plain, default) or tell nothing (opaque).' },
  'names-seed': { kind: 'string', value: '<n>', help: 'Seed of the order of opaque names (default 0).' },
  ...SHARED_FLAGS,
  out: { kind: 'string', value: '<folder>', help: 'Folder to write the bundles and index.json to. Needed, and empty or missing.' },
  plan: { kind: 'boolean', help: 'Print what would be made and write nothing.' },
  strict: { kind: 'boolean', help: 'Exit 1 when a combination is skipped.' },
  force: { kind: 'boolean', help: 'Write into a folder that is not empty.' },
  ...COMMON_FLAGS,
};

interface Combination {
  template: TemplateId;
  fault: FaultType | null;
  negative: false | NegativeArm;
  seed: number;
  traces: number;
}

interface Planned extends Combination {
  scenario: Scenario;
}

export interface Skipped extends Combination {
  reason: string;
}

export interface IndexEntry extends Combination {
  file: string;
  sha256: string;
  bytes: number;
  flow_traces: number;
  sync_traces: number;
  spans: number;
  origin: string;
  path_length: number;
  affected_traces: number;
  inert: boolean;
  target_outcome: string;
}

export interface BundleIndex {
  index_version: string;
  tool: 'rootplant';
  version: string;
  args: string[];
  bundles: IndexEntry[];
  skipped: Skipped[];
}

const needed = (flags: ParsedArgs['flags'], name: string): string => {
  const value = flags[name] as string | undefined;
  if (value === undefined) throw new CliError('usage', `--${name} is needed.`);
  return value;
};
const numbers = (flag: string, value: string, min: number, max: number): number[] => {
  const out = commaList(flag, value).map((v) => wholeNumber(flag, v, min, max));
  if (new Set(out).size !== out.length) throw new CliError('usage', `--${flag} names a value twice in "${value}".`);
  return out;
};
const combinationOf = ({ template, fault, negative, seed, traces }: Combination): Combination => ({ template, fault, negative, seed, traces });

/** The arguments that decide the content: without where it is written and how it is printed, so they are the same for the same folder. */
function contentArgs(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const [flag] = argv[i].split('=');
    if (['--force', '--json', '--quiet', '--plan', '--strict'].includes(flag)) continue;
    if (flag === '--out') {
      if (!argv[i].includes('=')) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}

/**
 * Every combination asked for, as a scenario or as a skip with its reason. Nothing is generated here, so a mistake in the
 * command line stops the run before any work, and `--plan` costs nothing (RP-CLI-035, RP-CLI-036).
 */
function plan(flags: ParsedArgs['flags'], io: CliIo): { planned: Planned[]; skipped: Skipped[] } {
  const installed = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
  const templates = [...new Set(commaList('templates', needed(flags, 'templates')).map((t) => oneOf('template', t, installed)))];
  const seeds = numbers('seeds', needed(flags, 'seeds'), 0, 4294967295);
  const sizes = numbers('sizes', needed(flags, 'sizes'), 1, 10_000_000);
  const faultsFlag = needed(flags, 'faults');
  const everyFault = [...new Set(templates.flatMap((t) => Object.keys(mustGetTemplate(t).faults) as FaultType[]))];
  // a fault type no chosen template has is a mistake; one that only some have is a skip
  const named = faultsFlag === 'all' || faultsFlag === 'none' ? [] : [...new Set(commaList('faults', faultsFlag).map((f) => oneOf('fault type', f, everyFault, 'rootplant list faults')))];
  const arms = flags.negatives === undefined ? [] : [...new Set(commaList('negatives', flags.negatives as string).map((a) => oneOf('negative control', a, NEGATIVE_ARMS)))];
  if (arms.length === 0 && (flags['negative-fault'] !== undefined || flags['negative-seeds'] !== undefined)) {
    throw new CliError('usage', '--negative-fault and --negative-seeds need --negatives.');
  }
  const negativeFault = flags['negative-fault'] === undefined ? undefined : oneOf('fault type', flags['negative-fault'] as string, everyFault, 'rootplant list faults');
  const negativeSeeds = flags['negative-seeds'] === undefined ? seeds : numbers('negative-seeds', flags['negative-seeds'] as string, 0, 4294967295);
  if (faultsFlag === 'none' && arms.length === 0) throw new CliError('usage', '--faults none makes nothing without --negatives.');

  const shared: ParsedArgs['flags'] = {};
  for (const name of Object.keys(SHARED_FLAGS)) if (flags[name] !== undefined) shared[name] = flags[name];

  const planned: Planned[] = [];
  const skipped: Skipped[] = [];
  /** A scenario of the matrix. A scenario that does not hold is a skip; any other error is a mistake in the command line. */
  const scenarioOf = (c: Combination, type: FaultType, name: string): Scenario | null => {
    try {
      return scenarioFromFlags({ ...shared, template: c.template, fault: type, seed: String(c.seed), traces: String(c.traces), name }, io);
    } catch (err) {
      if (err instanceof CliError && err.code === 'invalid_scenario') {
        skipped.push({ ...c, reason: err.message });
        return null;
      }
      throw err;
    }
  };

  for (const template of templates) {
    const offered = Object.keys(mustGetTemplate(template).faults) as FaultType[];
    for (const fault of faultsFlag === 'all' ? offered : named) {
      for (const seed of seeds) {
        for (const traces of sizes) {
          const c: Combination = { template, fault, negative: false, seed, traces };
          if (!offered.includes(fault)) {
            skipped.push({ ...c, reason: `Template ${template} has no fault type ${fault}.` });
            continue;
          }
          const scenario = scenarioOf(c, fault, `${template}-${fault}-${traces}`);
          if (scenario) planned.push({ ...c, scenario });
        }
      }
    }
    const worldOf = negativeFault ?? mustGetTemplate(template).default_patch.fault.type;
    for (const arm of arms) {
      for (const seed of negativeSeeds) {
        for (const traces of sizes) {
          const c: Combination = { template, fault: null, negative: arm, seed, traces };
          const model = offered.includes(worldOf) ? causalModelForFault(template, worldOf) : null;
          if (!model) {
            skipped.push({ ...c, reason: `Template ${template} has no causal world for ${worldOf}, so the ${arm} control cannot be made.` });
            continue;
          }
          const base = scenarioOf(c, worldOf, `${template}-negative-${arm}-${traces}`);
          if (!base) continue;
          if (base.generation === 'legacy') {
            skipped.push({ ...c, reason: 'A negative control is made from a causal world, not in a legacy generation.' });
            continue;
          }
          NEGATIVE_MODEL[arm](model);
          const scenario: Scenario = { ...base, causal_model: model };
          const errors = validateScenario(scenario).filter((f) => f.severity === 'error');
          if (errors.length > 0) skipped.push({ ...c, reason: `${errors[0].message} [${errors[0].ruleId}]` });
          else planned.push({ ...c, scenario });
        }
      }
    }
  }
  return { planned, skipped };
}

/** Names that tell nothing: `b0001`, `b0002`, ... in an order that a seed decides and the fault does not (CLI-052). */
function opaqueNames(planned: Planned[], seed: number): void {
  const order = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cli:names').shuffle(planned.map((_, i) => i));
  order.forEach((index, position) => {
    planned[index].scenario = { ...planned[index].scenario, name: `b${String(position + 1).padStart(4, '0')}` };
  });
}

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

export function suiteCommand(argv: readonly string[], io: CliIo): Done {
  const { positionals, flags } = parseFlags(argv, SUITE_FLAGS);
  if (positionals.length > 0) throw new CliError('usage', `"suite" takes flags only; got "${positionals[0]}".`);
  const names = oneOf('value of --names', (flags.names as string | undefined) ?? 'plain', ['plain', 'opaque'] as const);
  if (names === 'plain' && flags['names-seed'] !== undefined) throw new CliError('usage', '--names-seed needs --names opaque.');
  const namesSeed = wholeNumber('names-seed', (flags['names-seed'] as string | undefined) ?? '0', 0, 4294967295);
  const out = flags.plan ? ((flags.out as string | undefined) ?? '') : needed(flags, 'out');
  if (!flags.plan && !flags.force) {
    const there = io.listFolder(out);
    if (there === null && io.exists(out)) throw new CliError('exists', `${out} exists and is not a folder.`);
    if (there && there.length > 0) throw new CliError('exists', `${out} is not empty. Give an empty folder, or --force to write into it.`);
  }

  const { planned, skipped } = plan(flags, io);
  // the file name ends with the bundle's id, which the version of the program is part of (RP-OUT-001)
  const fileOf = (p: Planned): string => bundleFileName(p.scenario, io.version);
  if (names === 'opaque') opaqueNames(planned, namesSeed);
  planned.sort((a, b) => (fileOf(a) < fileOf(b) ? -1 : fileOf(a) > fileOf(b) ? 1 : 0));
  const twice = planned.find((p, i) => i > 0 && fileOf(p) === fileOf(planned[i - 1]));
  if (twice) throw new CliError('usage', `Two bundles would be ${fileOf(twice)}. Give each seed and size once.`);

  const index: BundleIndex = { index_version: INDEX_VERSION, tool: 'rootplant', version: io.version, args: contentArgs(argv), bundles: [], skipped };
  const files: OutputFile[] = [];
  const write = (file: OutputFile): void => {
    if (io.write) io.write(file);
    else files.push(file);
  };

  if (flags.plan) {
    const rows = planned.map((p) => ({ file: fileOf(p), ...combinationOf(p) }));
    const plain = [...rows.map((r) => r.file), ...skipped.map((s) => `skipped: ${s.reason}`), `${rows.length} bundles would be made, ${skipped.length} skipped. Nothing was written.`, ''].join('\n');
    return { plain, json: { plan: { bundles: rows, skipped } } };
  }

  // With --force the folder may hold the index of an earlier run. It goes before the first bundle is written, so that a
  // run that is stopped leaves no index that names bundles which are no longer those in the folder (RP-CLI-037).
  if (flags.force && io.write && io.exists(joinPath(out, INDEX_FILE))) {
    if (!io.remove) throw new CliError('internal', `${joinPath(out, INDEX_FILE)} is from an earlier run and cannot be removed here.`);
    io.remove(joinPath(out, INDEX_FILE));
  }

  planned.forEach((p, i) => {
    const file = fileOf(p);
    const { bundle, report } = makeBundle(p.scenario, io.version);
    const zip = createBundleZip(bundle);
    const summary = bundleSummary(bundle, zip, []);
    const errors = report.findings.filter((f) => f.severity === 'error');
    let reason: string | null = null;
    if (errors.length > 0) reason = `The bundle does not pass validation: ${errors[0].message} [${errors[0].ruleId}]${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`;
    else if (p.negative && !summary.inert) reason = `The ${p.negative} control did not come out inert: ${summary.affected_traces} traces were affected.`;
    if (reason) {
      skipped.push({ ...combinationOf(p), reason });
      io.progress?.(`${i + 1}/${planned.length} ${file} skipped`);
      return;
    }
    write({ path: joinPath(out, file), content: zip });
    index.bundles.push({
      file,
      sha256: summary.sha256,
      bytes: summary.bytes,
      ...combinationOf(p),
      flow_traces: summary.flow_traces,
      sync_traces: summary.sync_traces,
      spans: summary.spans,
      origin: summary.origin,
      path_length: bundle.scenario.path_length,
      affected_traces: summary.affected_traces,
      inert: summary.inert,
      target_outcome: summary.target_outcome,
    });
    io.progress?.(`${i + 1}/${planned.length} ${file}`);
  });

  // the index is written last: a folder without it is a run that did not finish (RP-CLI-037)
  write({ path: joinPath(out, INDEX_FILE), content: `${JSON.stringify(index, null, 2)}\n` });

  const total = index.bundles.reduce((sum, b) => sum + b.bytes, 0);
  const plain = [
    `${joinPath(out, INDEX_FILE)}`,
    `  ${index.bundles.length} bundles, ${megabytes(total)}, Rootplant ${io.version}`,
    ...(skipped.length ? [`  ${skipped.length} skipped:`, ...skipped.map((s) => `    ${s.template} ${s.negative ? `negative ${s.negative}` : s.fault} seed ${s.seed} size ${s.traces}: ${s.reason}`)] : []),
    '',
  ].join('\n');
  return {
    plain,
    json: { index },
    files,
    notes: versionNote(io.version),
    ...(flags.strict && skipped.length > 0 ? { failure: { code: 'skipped' as const, message: `${skipped.length} of ${index.bundles.length + skipped.length} combinations were skipped.` } } : {}),
  };
}
