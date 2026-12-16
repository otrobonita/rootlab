#!/usr/bin/env node
// The `rootlab` command, also `rl` (specs/rootlab-cli-spec.md). A thin dispatcher: it reads the verb, starts the part that owns
// it (Rootplant or Rootproof) as a process of its own with the arguments unchanged, and returns its exit code (RLC-020). It
// imports neither part, so the generator and an analysis still share no code (CLI-001, CLI-003, SC-010).
//
// It changes only what names the command: the help of a verb, the `<tool>:` at the start of an error line, and `tool` in a
// --json document (RLC-001, RLC-005). Everything else a part prints passes through as it is.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');

/** The verbs and the part that owns each (specs/rootlab-cli-spec.md, Verbs). list, validate and schema are decided later. */
const VERBS = {
  list: 'both',
  scenario: 'rootplant',
  generate: 'rootplant',
  suite: 'rootplant',
  validate: 'both',
  schema: 'both',
  prepare: 'rootproof',
  baseline: 'rootproof',
  score: 'rootproof',
  compare: 'rootproof',
  inspect: 'rootproof',
};

const ABOUT = {
  list: 'Prints what can be chosen or read. Kinds: templates, faults, presets, decoys, signals, annotations, realism, formats, arms; metrics, splits, baselines.',
  scenario: 'Prints the scenario the flags give, as YAML, after checking it. Writes no bundle.',
  generate: 'Makes one bundle: the zip the browser downloads, validated, with the answer attached.',
  suite: 'Makes a bundle folder: templates by fault types by seeds by sizes, negative controls, and an index.json.',
  validate: 'Checks a bundle, a bundle folder, an answer, a folder of answers, a scorecard or a comparison.',
  schema: 'Prints a published JSON Schema. Names: scenario, ground-truth, template, taxonomy, index, answer, scorecard, comparison, tabular.',
  prepare: 'Checks bundles and writes the blind folder a tool reads: the telemetry, as files and as a table, and the outcome.',
  baseline: 'Answers every case of a blind folder with the reference baseline, the yardstick for other scores.',
  score: 'Scores answers against bundles by scoring.md and writes scorecard.json and scorecard.md.',
  compare: 'Compares scorecards of one set: tools whose intervals overlap share a tier, with no rank.',
  inspect: 'Shows one bundle beside one answer: what was planted, and how the scoring rules read each suspect. It reads the answer key; it writes nothing.',
  mcp: 'Serves these commands as tools of the Model Context Protocol on standard input and output, for a coding agent.',
  help: 'Prints this help, or the help of one command.',
};

/** The kinds of `list`, by part (RLC-010). They do not overlap. */
const LIST_KINDS = {
  rootplant: ['templates', 'faults', 'presets', 'decoys', 'signals', 'annotations', 'realism', 'formats', 'arms'],
  rootproof: ['metrics', 'splits', 'baselines'],
};

/** The kinds of `validate` that the user may name, and what each part calls them (RLC-011). */
const VALIDATE_KINDS = {
  bundle: ['rootplant', null],
  bundles: ['rootplant', null],
  answer: ['rootproof', 'answer'],
  answers: ['rootproof', 'answer'],
  scorecard: ['rootproof', 'scorecard'],
  comparison: ['rootproof', 'comparison'],
};

/** The schemas of `schema` (RLC-012). Rootplant prints its own; the dispatcher prints Rootproof's from the published files. */
const SCHEMAS = {
  rootplant: ['scenario', 'ground-truth', 'template', 'taxonomy', 'index'],
  rootproof: { answer: 'answer.schema.json', scorecard: 'scorecard.schema.json', comparison: 'comparison.schema.json', tabular: 'tabular.schema.json' },
};

class UsageError extends Error {}

/** A published schema file: in the package, or in schema/ of a checkout. */
function schemaFile(file) {
  for (const dir of [join(pkg, 'dist', 'schemas'), resolve(pkg, '..', 'schema')]) {
    if (existsSync(join(dir, file))) return join(dir, file);
  }
  throw new Error(`cannot find ${file}. Run "npm run build" in ${pkg}, or use rootlab from a checkout of Rootlab.`);
}

/** The MCP server: a program of the package, started like a part and importing neither (specs/rootlab-agents-spec.md). */
function serveMcp(args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(pkg, 'lib', 'mcp.mjs'), ...args], { env: childEnv(), stdio: 'inherit' });
    child.on('error', (err) => {
      process.stderr.write(`rootlab: cannot start the MCP server: ${err.message}\n`);
      done(1);
    });
    child.on('close', (code, signal) => done(code ?? (signal === 'SIGINT' ? 130 : 1)));
  });
}

/** Where a part's command is: the built file in the package, or the command of a checkout. */
function partFile(part) {
  const built = join(pkg, 'dist', `${part}.mjs`);
  if (existsSync(built)) return built;
  const checkout = resolve(pkg, '..', part, 'bin', `${part}.mjs`);
  if (existsSync(checkout)) return checkout;
  throw new Error(`cannot find ${part}. Run "npm run build" in ${pkg}, or use rootlab from a checkout of Rootlab.`);
}

/** The Rootlab version: written by the build, or asked of Rootplant in a checkout (RLC-003). */
function version() {
  const file = join(pkg, 'dist', 'version.txt');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const out = spawnSync(process.execPath, [partFile('rootplant'), '--version'], { encoding: 'utf8', env: childEnv() });
  return (out.stdout ?? '').trim() || 'unknown';
}

function childEnv() {
  return { ...process.env, ROOTLAB_DISPATCH: '1' };
}

/** The positional arguments of a verb: everything that is not a flag or the value of a flag that takes one. */
function positionals(args, flagsWithValue) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      if (!a.includes('=') && flagsWithValue.includes(a)) i++;
      continue;
    }
    if (a === '-h') continue;
    out.push(a);
  }
  return out;
}

/** Takes `--kind <value>` or `--kind=<value>` out of the arguments, and gives it back. */
function takeKind(args) {
  const rest = [];
  let kind;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--kind') {
      kind = args[i + 1];
      i++;
    } else if (a.startsWith('--kind=')) kind = a.slice('--kind='.length);
    else rest.push(a);
  }
  return { kind, rest };
}

/** What a path to validate holds, by the thing itself (RLC-011): 'bundle', 'json' or undefined when it cannot tell. */
function whatIs(path) {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return undefined;
  }
  if (stat.isDirectory()) return existsSync(join(path, 'index.json')) ? 'bundle' : 'json';
  if (/\.zip$/i.test(path)) return 'bundle';
  if (/\.json$/i.test(path)) return 'json';
  return undefined;
}

/** The part and the arguments to give it, for a verb and its arguments. */
function route(verb, args) {
  const owner = VERBS[verb];
  if (owner !== 'both') return { part: owner, args: [verb, ...args] };
  if (args.includes('--help') || args.includes('-h')) return { part: null, args };

  if (verb === 'schema') {
    const [name, ...more] = positionals(args, []);
    const known = [...SCHEMAS.rootplant, ...Object.keys(SCHEMAS.rootproof)];
    if (name === undefined || more.length > 0) throw new UsageError(`Give one schema: ${known.join(', ')}.`);
    if (SCHEMAS.rootplant.includes(name)) return { part: 'rootplant', args: [verb, ...args] };
    if (name in SCHEMAS.rootproof) return { part: 'own', name };
    throw new UsageError(`Unknown schema "${name}". Known: ${known.join(', ')}.`);
  }

  if (verb === 'list') {
    const [kind] = positionals(args, ['--template']);
    if (kind === undefined) throw new UsageError(`Give one kind: ${[...LIST_KINDS.rootplant, ...LIST_KINDS.rootproof].join(', ')}.`);
    const part = LIST_KINDS.rootproof.includes(kind) ? 'rootproof' : 'rootplant';
    return { part, args: [verb, ...args] };
  }

  // validate
  const { kind, rest } = takeKind(args);
  if (kind !== undefined) {
    const known = VALIDATE_KINDS[kind];
    if (known === undefined) throw new UsageError(`Unknown --kind "${kind}". Known: ${Object.keys(VALIDATE_KINDS).join(', ')}.`);
    const [part, partKind] = known;
    return { part, args: [verb, ...rest, ...(partKind ? ['--kind', partKind] : [])] };
  }
  const paths = positionals(rest, ['--level']);
  if (paths.length === 0) throw new UsageError('Give a bundle, a bundle folder, an answer, a folder of answers, a scorecard or a comparison.');
  const missing = paths.find((p) => !existsSync(p));
  if (missing !== undefined) throw new UsageError(`${missing} does not exist.`);
  const seen = new Set(paths.map(whatIs));
  if (seen.size === 1 && seen.has('bundle')) return { part: 'rootplant', args: [verb, ...rest] };
  if (seen.size === 1 && seen.has('json')) return { part: 'rootproof', args: [verb, ...rest] };
  throw new UsageError('Cannot tell what to validate. Name it with --kind bundle, bundles, answer, answers, scorecard or comparison.');
}

const NAME = /\b(rootplant|rootproof)(?= [a-z<[-])/g;

function helpText() {
  const width = Math.max(...Object.keys(ABOUT).map((v) => v.length));
  const lines = Object.entries(ABOUT).map(([v, about]) => `  ${v.padEnd(width)}  ${about}`);
  return [
    'Usage: rootlab <command> [arguments] [flags]',
    '',
    'Open tools for testing root-cause analysis on AI agent traces: make bundles with a planted fault, hide the answer key,',
    'let a tool answer, and score the answers by public rules. rl is the same command.',
    '',
    'Commands:',
    ...lines,
    '',
    'rootlab <command> --help or rootlab help <command> says more. rootlab --version prints the version.',
    '',
  ].join('\n');
}

/** Rewrites the `<tool>: ` that starts an error line, in a stream of standard error, without holding back more than a line. */
function errorLines(from, to) {
  let rest = '';
  from.setEncoding('utf8');
  from.on('data', (chunk) => {
    const text = rest + chunk;
    const cut = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'));
    if (cut < 0) {
      rest = text;
      return;
    }
    rest = text.slice(cut + 1);
    to.write(text.slice(0, cut + 1).replace(/(^|[\n\r])(rootplant|rootproof): /g, '$1rootlab: ').replace(NAME, 'rootlab'));
  });
  from.on('end', () => {
    if (rest) to.write(rest.replace(/^(rootplant|rootproof): /, 'rootlab: ').replace(NAME, 'rootlab'));
  });
}

/** Starts a part and waits for it. With `transform`, standard output is collected and given to it; otherwise it passes through. */
function run(part, args, transform) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [partFile(part), ...args], {
      env: childEnv(),
      stdio: ['inherit', transform ? 'pipe' : 'inherit', 'pipe'],
    });
    let out = '';
    if (transform) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        out += chunk;
      });
    }
    errorLines(child.stderr, process.stderr);
    child.on('error', (err) => {
      process.stderr.write(`rootlab: cannot start ${part}: ${err.message}\n`);
      done(1);
    });
    child.on('close', (code, signal) => {
      if (transform) process.stdout.write(transform(out));
      done(code ?? (signal === 'SIGINT' ? 130 : 1));
    });
  });
}

/** Sets `tool` to rootlab and adds `part` after it, in the one JSON document a part prints with --json (RLC-005). */
function jsonDocument(part) {
  return (text) => {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      return text;
    }
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return text;
    const { tool: _tool, ...rest } = doc;
    return `${JSON.stringify({ tool: 'rootlab', part, ...rest }, null, 2)}\n`;
  };
}

function usageFailure(command, message, json) {
  process.stderr.write(`rootlab: ${message}\n`);
  if (json) {
    const doc = { tool: 'rootlab', version: version(), command, ok: false, error: { code: 'usage', message } };
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
  }
  return 2;
}

async function main(argv) {
  const json = argv.includes('--json');
  const [first, ...rest] = argv;

  if (first === undefined || first === '--help' || first === '-h') {
    process.stdout.write(helpText());
    return 0;
  }
  if (first === '--version') {
    process.stdout.write(`${version()}\n`);
    return 0;
  }

  // help [verb] is --help of the command or of the verb (RLC-004)
  if (first === 'help') {
    const [verb, ...extra] = rest.filter((a) => !a.startsWith('--'));
    if (verb === undefined) {
      process.stdout.write(helpText());
      return 0;
    }
    if (verb === 'help') {
      process.stdout.write(`rootlab help [command]\n\n${ABOUT.help}\n`);
      return 0;
    }
    if (verb === 'mcp' && extra.length === 0) return serveMcp(['--help']);
    if (extra.length > 0 || !(verb in VERBS)) return usageFailure('help', `Unknown command "${[verb, ...extra].join(' ')}". Commands: ${Object.keys(ABOUT).join(', ')}.`, json);
    return main([verb, '--help']);
  }

  // mcp is the dispatcher's own: a server that runs the other verbs, each in a process of its own (RLA-001, RLA-003)
  if (first === 'mcp') return serveMcp(rest);

  if (!(first in VERBS)) return usageFailure(first, `Unknown command "${first}". Commands: ${Object.keys(ABOUT).join(', ')}.`, json);

  let routed;
  try {
    routed = route(first, rest);
  } catch (err) {
    if (err instanceof UsageError) return usageFailure(first, err.message, json);
    throw err;
  }

  // A schema of Rootproof's, printed from the published file
  if (routed.part === 'own') {
    const schema = JSON.parse(readFileSync(schemaFile(SCHEMAS.rootproof[routed.name]), 'utf8'));
    const doc = json
      ? { tool: 'rootlab', part: 'rootproof', version: version(), command: 'schema', ok: true, name: routed.name, schema }
      : schema;
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
    return 0;
  }

  // The help of a verb that both parts have is the dispatcher's own, since neither part knows the other half
  if (routed.part === null) {
    const flags = first === 'list'
      ? ['  --template <id>  Narrow templates-wide kinds to one template (Rootplant kinds).', '  --json           Print one JSON document.']
      : first === 'schema'
      ? ['  --json           Print one JSON document.']
      : [
          '  --kind <bundle|bundles|answer|answers|scorecard|comparison>  What the paths are. Without it, rootlab tells by the files.',
          '  --level <1|2>    For bundles: check up to this level (default 2).',
          '  --show-key       For bundles: also show what the checks say of the answer key. That gives parts of the answer away.',
          '  --json           Print one JSON document.',
        ];
    const usage = {
      list: 'rootlab list <kind> [--template <id>] [--json]',
      schema: 'rootlab schema <name> [--json]',
      validate: 'rootlab validate <path> [<path> ...] [--kind <kind>] [--json]',
    }[first];
    process.stdout.write([`Usage: ${usage}`, '', ABOUT[first], '', 'Flags:', ...flags, '  --quiet          Print nothing on standard error except an error.', '  --help           Print this help.', ''].join('\n'));
    return 0;
  }

  const help = routed.args.includes('--help') || routed.args.includes('-h');
  const transform = help ? (text) => text.replace(NAME, 'rootlab') : json ? jsonDocument(routed.part) : undefined;
  return run(routed.part, routed.args, transform);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`rootlab: ${err.message}\n`);
  process.exitCode = 1;
}
