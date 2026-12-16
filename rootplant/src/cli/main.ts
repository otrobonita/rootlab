/**
 * The `rootplant` command (specs/cli-spec.md). A second shell around the core, beside the page: it calls the core and holds
 * no generation or validation of its own (RP-CLI-001).
 *
 * `runCli` is pure. It gets the arguments and a way to read a file, and returns what to print, what to write and the exit
 * code. `bin/rootplant.mjs` is the only place that touches the file system, the streams and the process (RP-CLI-003).
 */

import bundleIndexSchema from '../../../schema/bundle-index.schema.json';
import groundTruthSchema from '../../../schema/ground-truth.schema.json';
import scenarioSchema from '../../../schema/scenario.schema.json';
import taxonomySchema from '../../../schema/taxonomy.schema.json';
import templateSchema from '../../../schema/template.schema.json';
import { serializeScenarioYaml } from '../core/scenario.ts';
import { banner } from './banner.ts';
import { COMMON_FLAGS, CliError, helpText, oneOf, parseFlags, type FlagTable } from './args.ts';
import { GENERATE_FLAGS, VALIDATE_FLAGS, generateCommand, validateCommand } from './bundles.ts';
import { baseName, type CliIo, type CliOutput, type Done } from './io.ts';
import { LIST_KINDS, installedTemplateIds, listRows, plainTable } from './list.ts';
import { SCENARIO_FLAGS, scenarioFromFlags } from './scenario-flags.ts';
import { SUITE_FLAGS, suiteCommand } from './suite.ts';

export type { CliIo, CliOutput } from './io.ts';

interface Verb {
  about: string;
  usage: string;
  example: string;
  flags: FlagTable;
  run: (argv: readonly string[], io: CliIo) => Done;
}

const SCHEMAS: Record<string, unknown> = {
  scenario: scenarioSchema,
  'ground-truth': groundTruthSchema,
  template: templateSchema,
  taxonomy: taxonomySchema,
  index: bundleIndexSchema,
};

function onePositional(positionals: string[], what: string, known: string[]): string {
  if (positionals.length !== 1) throw new CliError('usage', `Give one ${what}: ${known.join(', ')}.`);
  return oneOf(what, positionals[0], known);
}

const VERBS: Record<string, Verb> = {
  list: {
    about: `Prints what can be chosen. Kinds: ${Object.keys(LIST_KINDS).join(', ')}.`,
    usage: 'rootplant list <kind> [--template <id>] [--json]',
    example: 'rootplant list faults --template credit',
    flags: { template: { kind: 'string', value: '<id>', help: 'Only this template (faults, presets, decoys).' }, ...COMMON_FLAGS },
    run: (argv) => {
      const { positionals, flags } = parseFlags(argv, VERBS.list.flags);
      const kind = onePositional(positionals, 'kind', Object.keys(LIST_KINDS));
      const template = flags.template === undefined ? undefined : oneOf('template', flags.template as string, installedTemplateIds());
      if (template !== undefined && !LIST_KINDS[kind].perTemplate) throw new CliError('usage', `--template does not narrow "list ${kind}".`);
      const rows = listRows(kind, template);
      return { plain: plainTable(rows, LIST_KINDS[kind].columns), json: { kind, rows } };
    },
  },
  scenario: {
    about: 'Prints the scenario the flags give, as YAML, after checking it. Writes no bundle.',
    usage: 'rootplant scenario [scenario flags] [--out <file>] [--force] [--json]',
    example: 'rootplant scenario --template logistics --fault stale_cache --traces 800 --signals traces',
    flags: {
      ...SCENARIO_FLAGS,
      out: { kind: 'string', value: '<file>', help: 'Write the YAML to this file, not to standard output.' },
      force: { kind: 'boolean', help: 'Write over the file if it exists.' },
      ...COMMON_FLAGS,
    },
    run: (argv, io) => {
      const { positionals, flags } = parseFlags(argv, VERBS.scenario.flags);
      if (positionals.length > 0) throw new CliError('usage', `"scenario" takes flags only; got "${positionals[0]}".`);
      const out = flags.out as string | undefined;
      if (out !== undefined && !flags.force && io.exists(out)) throw new CliError('exists', `${out} exists. Give --force to write over it.`);
      const notes: string[] = [];
      const scenario = scenarioFromFlags(flags, { ...io, note: (m) => notes.push(`warning: ${m}`) });
      const yaml = serializeScenarioYaml(scenario);
      if (out === undefined) return { plain: yaml, json: { scenario }, notes };
      return { plain: `${out}\n`, json: { file: baseName(out), scenario }, files: [{ path: out, content: yaml }], notes };
    },
  },
  generate: {
    about: 'Makes one bundle: the zip the page downloads, validated, with the answer attached.',
    usage: 'rootplant generate [scenario flags] --out <folder> [--unpack] [--twin] [--formats <f,f>] [--force] [--json]',
    example: 'rootplant generate --template credit --fault stale_cache --seed 5309 --traces 800 --out set1',
    flags: GENERATE_FLAGS,
    run: generateCommand,
  },
  suite: {
    about: 'Makes a bundle folder: templates by fault types by seeds by sizes, negative controls, and an index.json.',
    usage: 'rootplant suite --templates <t,t> --faults <f,f|all|none> --seeds <n,n> --sizes <n,n> --out <folder> [flags]',
    example: 'rootplant suite --templates credit,logistics --faults stale_cache,hot_swap --seeds 31,32 --sizes 200,800 --negatives inert,shuffled --out set1',
    flags: SUITE_FLAGS,
    run: suiteCommand,
  },
  validate: {
    about: 'Checks bundles against Level 1 (OTLP validity) and Level 2 (the compatibility profile), and a bundle folder against its index. It says nothing of the answer key.',
    usage: 'rootplant validate <zip> [<zip> ...] | <folder> [--level <1|2>] [--show-key] [--json]',
    example: 'rootplant validate set1',
    flags: VALIDATE_FLAGS,
    run: validateCommand,
  },
  schema: {
    about: `Prints a published JSON Schema. Names: ${Object.keys(SCHEMAS).join(', ')}.`,
    usage: 'rootplant schema <name> [--json]',
    example: 'rootplant schema ground-truth',
    flags: { ...COMMON_FLAGS },
    run: (argv) => {
      const { positionals } = parseFlags(argv, VERBS.schema.flags);
      const name = onePositional(positionals, 'schema', Object.keys(SCHEMAS));
      return { plain: `${JSON.stringify(SCHEMAS[name], null, 2)}\n`, json: { name, schema: SCHEMAS[name] } };
    },
  },
};

export const VERB_NAMES = Object.keys(VERBS);

function topHelp(): string {
  const width = Math.max(...VERB_NAMES.map((v) => v.length));
  return [
    'Usage: rootplant <command> [arguments] [flags]',
    '',
    'Synthetic OpenTelemetry traces of AI agent systems, with a planted root cause and the answer attached.',
    '',
    'Commands:',
    ...Object.entries(VERBS).map(([name, verb]) => `  ${name.padEnd(width)}  ${verb.about}`),
    '',
    'rootplant <command> --help says more. rootplant --version prints the version.',
    '',
  ].join('\n');
}

/** Runs one command line. Never throws: an error becomes a line on standard error and an exit code (CLI-032). */
export function runCli(argv: readonly string[], io: CliIo): CliOutput {
  const json = argv.includes('--json');
  const quiet = argv.includes('--quiet');
  const [first, ...rest] = argv;
  const command = first !== undefined && Object.hasOwn(VERBS, first) ? first : null;
  const document = (body: Record<string, unknown>): string => `${JSON.stringify({ tool: 'rootplant', version: io.version, command, ...body }, null, 2)}\n`;
  try {
    if (first === '--version' && rest.length === 0) return { exitCode: 0, stdout: `${io.version}\n`, stderr: '', files: [] };
    if ((first === '--help' || first === '-h') && rest.length === 0) {
      return { exitCode: 0, stdout: (io.color ? banner(io.version, io.color) : '') + topHelp(), stderr: '', files: [] };
    }
    // A person at a terminal who types the name alone gets the banner and the help; a program gets the usage error (RP-CLI-040)
    if (first === undefined && io.color) return { exitCode: 0, stdout: banner(io.version, io.color) + topHelp(), stderr: '', files: [] };
    if (first === undefined) throw new CliError('usage', 'No command given. Run "rootplant --help".');
    if (!command) throw new CliError('usage', `Unknown command "${first}". Commands: ${VERB_NAMES.join(', ')}.`);
    const verb = VERBS[command];
    if (rest.includes('--help') || rest.includes('-h')) {
      return { exitCode: 0, stdout: helpText(verb.usage, verb.about, verb.flags, verb.example), stderr: '', files: [] };
    }
    const done = verb.run(rest, io);
    const notes = quiet ? [] : (done.notes ?? []).map((note) => `rootplant: ${note}\n`);
    if (done.failure) {
      // the input was fine and the work failed: the result is still printed, since it says what failed (CLI-033)
      return {
        exitCode: 1,
        stdout: json ? document({ ok: false, error: done.failure, ...done.json }) : done.plain,
        stderr: `${notes.join('')}rootplant: ${done.failure.message}\n`,
        files: done.files ?? [],
      };
    }
    return { exitCode: 0, stdout: json ? document({ ok: true, ...done.json }) : done.plain, stderr: notes.join(''), files: done.files ?? [] };
  } catch (err) {
    const error = err instanceof CliError ? err : new CliError('internal', err instanceof Error ? err.message : String(err));
    return {
      exitCode: error.exitCode,
      stdout: json ? document({ ok: false, error: { code: error.code, message: error.message, ...error.detail } }) : '',
      stderr: `rootplant: ${error.message}\n${io.debug && err instanceof Error && err.stack ? `${err.stack}\n` : ''}`,
      files: [],
    };
  }
}
