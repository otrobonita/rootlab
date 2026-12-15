/**
 * From flags to a scenario (specs/cli-spec.md, section 4.1). The scenario is built in a fixed order: the start (a template,
 * a preset or a file), then the fault type as the page sets it, then one field per named flag, then `--set`.
 * It holds no default of its own: every value comes from a template, a preset or the caller (RP-CLI-010).
 */

import { parseIsoDurationMs } from '../core/duration.ts';
import { causalModelOf } from '../core/fault-catalogue.ts';
import { applyJsonPatch, parseScenarioYaml, validateScenario } from '../core/scenario.ts';
import { BUILTIN_PATCHES, INSTALLED_TEMPLATES, createDefaultScenario, getMinFlowSpans, getOfferedPathLengths, mustGetTemplate } from '../core/templates.ts';
import type { FaultType, Realism, Scenario, SignalType, TemplateId, ValidationFinding } from '../core/types.ts';
import { CliError, commaList, fraction, oneOf, wholeNumber, type FlagTable, type ParsedArgs } from './args.ts';

export const SIGNALS: readonly SignalType[] = ['traces', 'logs', 'metrics'];
export const ANNOTATION_MODES = ['blind', 'annotated'] as const;
/** The kinds of real-world noise (RP-SCN-060). Typed as a full record, so a kind added to `Realism` must be added here. */
const REALISM: Record<keyof Required<Realism>, true> = {
  error_propagation: true,
  dropped_links: true,
  dropped_attributes: true,
  retries: true,
  slow_first_token: true,
  truncated_output: true,
};
export const REALISM_KEYS = Object.keys(REALISM) as Array<keyof Realism>;

export const SCENARIO_FLAGS: FlagTable = {
  template: { kind: 'string', value: '<id>', help: 'Start from a template\'s default scenario (default: credit). See "list templates".' },
  preset: { kind: 'string', value: '<id>', help: 'Start from a built-in scenario. See "list presets".' },
  scenario: { kind: 'string', value: '<file>', help: 'Start from a scenario file, YAML or JSON.' },
  fault: { kind: 'string', value: '<type>', help: 'Fault type; sets where it starts and the path length too. See "list faults".' },
  seed: { kind: 'string', value: '<n>', help: 'Seed, 0 to 4294967295.' },
  traces: { kind: 'string', value: '<n>', help: 'Number of flow traces (size.traces). Sync traces come on top.' },
  'time-anchor': { kind: 'string', value: '<time|now>', help: 'Start of the window, a UTC time such as 2026-12-02T09:00:00Z, or now to end it now.' },
  window: { kind: 'string', value: '<duration>', help: 'Length of the window, ISO 8601, e.g. PT12H.' },
  at: { kind: 'string', value: '<duration>', help: 'When the fault starts, from the start of the window, e.g. PT5H20M.' },
  'blast-radius': { kind: 'string', value: '<0..1>', help: 'Share of later traces affected. Legacy generation only.' },
  'path-length': { kind: 'string', value: '<n|min|max>', help: 'Hops from root cause to symptom. Legacy generation only.' },
  signals: { kind: 'string', value: '<s,s>', help: `Signals to write: ${SIGNALS.join(', ')}.` },
  annotation: { kind: 'string', value: '<mode>', help: `Annotation mode: ${ANNOTATION_MODES.join(' or ')}.` },
  decoys: { kind: 'string', value: '<id,id|none>', help: 'Decoys to plant. See "list decoys".' },
  'benign-errors': { kind: 'string', value: '<0..1>', help: 'Share of spans with a harmless error.' },
  realism: { kind: 'string', value: '<key=n,..|none>', help: `Real-world noise, each 0 to 1: ${REALISM_KEYS.join(', ')}.` },
  name: { kind: 'string', value: '<slug>', help: 'Scenario name, used in the bundle\'s file name.' },
  set: { kind: 'list', value: '<pointer>=<json>', help: 'Any other field: a JSON Pointer (its first / may be left out) and a JSON value. May be repeated.' },
};

export interface ScenarioIo {
  /** The text of a file the caller named. Throws a `CliError` when it is missing or cannot be read. */
  readFile: (path: string) => string;
  /** A warning about the input that does not stop the command, such as a field that a newer format ignores (RP-SCN-061). */
  note?: (message: string) => void;
  /** The clock, for `--time-anchor now` only. */
  now?: () => Date;
}

const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

const wholeSecond = (time: Date): string => time.toISOString().replace(/\.\d+Z$/, 'Z');

/**
 * `--time-anchor`: a UTC time, or `now`, the clock to the whole second. A tool that takes no old data needs a window near the
 * present; the scenario holds the time that was used, so the same scenario file still makes the same bytes (RP-CLI-016).
 */
function timeAnchor(value: string, io: ScenarioIo): string {
  if (value === 'now') {
    if (!io.now) throw new CliError('internal', '--time-anchor now needs a clock, and this caller gives none.');
    return wholeSecond(io.now());
  }
  if (!UTC_TIME.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new CliError('usage', `--time-anchor takes a UTC time such as 2026-12-02T09:00:00Z, or now; got "${value}".`);
  }
  return value;
}

const installedTemplates = (): TemplateId[] => Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const text = (flags: ParsedArgs['flags'], name: string): string | undefined => flags[name] as string | undefined;

function invalid(findings: ValidationFinding[], source: string): CliError {
  const errors = findings.filter((f) => f.severity === 'error');
  const first = errors[0];
  const more = errors.length > 1 ? ` (and ${errors.length - 1} more)` : '';
  // an error is one line (CLI-032): a parser's message keeps its first, which says what is wrong and where
  const message = first.message.split('\n')[0].replace(/:$/, '');
  return new CliError('invalid_scenario', `${source}: ${message} [${first.ruleId} at ${first.location.pointer}]${more}`, {
    pointer: first.location.pointer,
    rule: first.ruleId,
    findings: errors.map((f) => ({ rule: f.ruleId, pointer: f.location.pointer, message: f.message })),
  });
}

function startScenario(flags: ParsedArgs['flags'], io: ScenarioIo): { scenario: Scenario; source: string } {
  const starts = ['template', 'preset', 'scenario'].filter((name) => flags[name] !== undefined);
  if (starts.length > 1) throw new CliError('usage', `Give one of --template, --preset and --scenario, not ${starts.map((s) => `--${s}`).join(' and ')}.`);
  const preset = text(flags, 'preset');
  if (preset !== undefined) {
    const id = oneOf('preset', preset, BUILTIN_PATCHES.map((p) => p.id), 'rootplant list presets');
    return { scenario: structuredClone(BUILTIN_PATCHES.find((p) => p.id === id)!.scenario), source: `preset ${id}` };
  }
  const file = text(flags, 'scenario');
  if (file !== undefined) {
    const { scenario, findings } = parseScenarioYaml(io.readFile(file));
    if (!scenario) throw invalid(findings, file);
    for (const f of findings) if (f.severity === 'warning') io.note?.(`${file}: ${f.ruleId} ${f.message}`);
    return { scenario, source: file };
  }
  const template = oneOf('template', text(flags, 'template') ?? 'credit', installedTemplates());
  return { scenario: createDefaultScenario(template), source: `template ${template}` };
}

/** Sets a fault type as the page's fault selector does: its own origin, a path length the template offers, room for its spans. */
function setFaultType(scenario: Scenario, value: string): void {
  const template = mustGetTemplate(scenario.template);
  const type = oneOf('fault type', value, Object.keys(template.faults) as FaultType[], `rootplant list faults --template ${template.id}`);
  const offered = getOfferedPathLengths(template, type);
  scenario.fault.type = type;
  scenario.fault.origin = template.faults[type].root.origin;
  if (!offered.includes(scenario.path_length)) scenario.path_length = offered[0];
  scenario.spans_per_trace.max = Math.max(scenario.spans_per_trace.max, getMinFlowSpans(template, type));
}

function pathLength(scenario: Scenario, value: string): number {
  const offered = getOfferedPathLengths(mustGetTemplate(scenario.template), scenario.fault.type);
  if (value === 'min') return offered[0];
  if (value === 'max') return offered[offered.length - 1];
  const n = wholeNumber('path-length', value, 1, 99);
  if (!offered.includes(n)) {
    throw new CliError('unknown_value', `Path length ${n} is not offered for ${scenario.fault.type} in ${scenario.template}. Offered: ${offered.join(', ')}.`);
  }
  return n;
}

function realism(value: string): Realism | undefined {
  if (value === 'none') return undefined;
  const out: Realism = {};
  for (const part of commaList('realism', value)) {
    const [key, amount, ...rest] = part.split('=');
    if (amount === undefined || rest.length > 0) throw new CliError('usage', `--realism takes key=number pairs; got "${part}".`);
    out[oneOf('kind of realism', key, REALISM_KEYS)] = fraction('realism', amount);
  }
  return out;
}

/** `--set /a/b=<json>`: the value is JSON; a value that is not JSON is taken as a string, so a shell's quoting cannot spoil it. */
function setPointer(scenario: Scenario, pair: string): Scenario {
  const eq = pair.indexOf('=');
  if (eq < 1) throw new CliError('usage', `--set takes <pointer>=<json>, with a pointer such as /size/agents; got "${pair}".`);
  // the first slash may be left out: some shells on Windows rewrite an argument that starts with one into a file path
  const pointer = pair.startsWith('/') ? pair.slice(0, eq) : `/${pair.slice(0, eq)}`;
  const raw = pair.slice(eq + 1);
  let value: unknown = raw;
  try {
    value = JSON.parse(raw);
  } catch {
    // a plain string
  }
  try {
    return applyJsonPatch(scenario, [{ op: 'add', path: pointer, value }]);
  } catch (err) {
    throw new CliError('usage', `--set ${pair}: ${(err as Error).message}`);
  }
}

/** The scenario the flags ask for, valid, or a `CliError` that says what is wrong and where (RP-CLI-011). */
export function scenarioFromFlags(flags: ParsedArgs['flags'], io: ScenarioIo): Scenario {
  const start = startScenario(flags, io);
  let scenario = start.scenario;
  const given = (name: string): string | undefined => text(flags, name);

  const fault = given('fault');
  if (fault !== undefined) {
    if (!INSTALLED_TEMPLATES[scenario.template]) throw invalid(validateScenario(scenario), start.source);
    const before = scenario.fault.type;
    setFaultType(scenario, fault);
    // The start's name tells of the start's fault, and the name is the bundle's file name: with another fault it would
    // mislead, and two faults with one seed would be one file. `--name` still has the last word (RP-CLI-015).
    if (scenario.fault.type !== before) scenario.name = `${scenario.template}-${scenario.fault.type}`;
  }

  const seed = given('seed');
  if (seed !== undefined) scenario.seed = wholeNumber('seed', seed, 0, 4294967295);
  const traces = given('traces');
  if (traces !== undefined) scenario.size.traces = wholeNumber('traces', traces, 1, 10_000_000);
  const anchorFlag = given('time-anchor');
  const anchor = anchorFlag === undefined ? undefined : timeAnchor(anchorFlag, io);
  if (anchor !== undefined) scenario.time_anchor = anchor;
  if (given('window') !== undefined) scenario.size.window = given('window')!;
  if (given('at') !== undefined) scenario.fault.at = given('at')!;
  const blast = given('blast-radius');
  if (blast !== undefined) scenario.fault.blast_radius = fraction('blast-radius', blast);
  const hops = given('path-length');
  if (hops !== undefined) scenario.path_length = pathLength(scenario, hops);
  const signals = given('signals');
  if (signals !== undefined) scenario.signals = commaList('signals', signals).map((s) => oneOf('signal', s, SIGNALS));
  const annotation = given('annotation');
  if (annotation !== undefined) scenario.annotation_mode = oneOf('annotation mode', annotation, ANNOTATION_MODES);
  const decoys = given('decoys');
  if (decoys !== undefined) {
    const known = mustGetTemplate(scenario.template).decoys.map((d) => d.id);
    const ids = decoys === 'none' ? [] : commaList('decoys', decoys).map((d) => oneOf('decoy', d, known, `rootplant list decoys --template ${scenario.template}`));
    scenario.noise = { benign_errors: scenario.noise.benign_errors, decoys: ids.length, ...(ids.length ? { decoy_ids: ids } : {}) };
  }
  const benign = given('benign-errors');
  if (benign !== undefined) scenario.noise.benign_errors = fraction('benign-errors', benign);
  const noise = given('realism');
  if (noise !== undefined) {
    const next = realism(noise);
    if (next) scenario.realism = next;
    else delete scenario.realism;
  }
  if (given('name') !== undefined) scenario.name = given('name')!;
  for (const pair of (flags.set as string[] | undefined) ?? []) scenario = setPointer(scenario, pair);

  const findings = validateScenario(scenario);
  if (findings.some((f) => f.severity === 'error')) throw invalid(findings, start.source);

  // `now` is the end of the window: from its start on, most of the bundle would lie in the future, where a tool drops or hides
  // it. Moved here, when `--window` and `--set` have had their say; a start that `--set` gave stays (RP-CLI-016)
  if (anchorFlag === 'now' && scenario.time_anchor === anchor) {
    scenario.time_anchor = wholeSecond(new Date(Date.parse(anchor) - parseIsoDurationMs(scenario.size.window)));
  }

  // A flag that sets nothing is refused, not ignored (RP-CLI-013): in a causal generation the affected share and the chain
  // are measured, not dialled in (RP-SCN-058)
  if (causalModelOf(scenario)) {
    for (const name of ['blast-radius', 'path-length']) {
      if (flags[name] !== undefined) {
        throw new CliError(
          'flag_without_effect',
          `--${name} sets nothing here: ${scenario.fault.type} in ${scenario.template} is generated from a causal world, where who is affected and the path are measured (RP-SCN-058). Leave the flag out, or add --set generation=legacy.`,
        );
      }
    }
  }
  return scenario;
}
