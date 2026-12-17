// `rootlab mcp`: the verbs of rootlab as tools of the Model Context Protocol, over standard input and output
// (specs/rootlab-agents-spec.md, RLA-001..015). A coding agent starts it as a process of its own and calls a tool with JSON; the
// server turns the call into the flags of one verb, runs `rootlab <verb> ... --json --quiet` as a process of its own, and gives
// back the JSON document the verb prints.
//
// Like the dispatcher it imports neither part, and nothing but modules of Node.js (RLA-003). It opens no port and sends nothing
// off the computer: messages come on standard input and go out on standard output, one JSON-RPC message a line (RLA-002).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const dispatcher = join(pkg, 'bin', 'rootlab.mjs');

/**
 * The protocol versions this server speaks (RLA-004). The modern one is stateless: each request names its version in `_meta`,
 * and a client asks `server/discover` first. The legacy ones start with `initialize`; the server answers with the client's
 * version when it knows it, else the newest legacy one.
 */
export const MODERN_VERSIONS = ['2026-07-28'];
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META = 'io.modelcontextprotocol/';

const LIST_KINDS = ['templates', 'faults', 'presets', 'decoys', 'signals', 'annotations', 'realism', 'formats', 'arms', 'metrics', 'splits', 'baselines'];
const SCHEMA_NAMES = ['scenario', 'ground-truth', 'template', 'taxonomy', 'index', 'answer', 'scorecard', 'comparison', 'tabular'];

// A property of a tool: its JSON Schema, the flag it becomes, and how. `flag: null` is a positional argument.
const str = (description, flag) => ({ schema: { type: 'string', description }, flag });
const int = (description, flag) => ({ schema: { type: 'integer', description }, flag });
const num = (description, flag) => ({ schema: { type: 'number', description }, flag });
const bool = (description, flag) => ({ schema: { type: 'boolean', description }, flag });
const oneOf = (values, description, flag) => ({ schema: { type: 'string', enum: values, description }, flag });
const list = (items, description, flag, minItems) => ({ schema: { type: 'array', items, description, ...(minItems ? { minItems } : {}) }, flag, join: true });
const strings = (description, flag, minItems) => list({ type: 'string' }, description, flag, minItems);
const ints = (description, flag, minItems) => list({ type: 'integer' }, description, flag, minItems);
const force = bool('Write over the files of an earlier run.', '--force');

/** The scenario flags that generate and suite share (rootplant generate --help). */
const SCENARIO = {
  time_anchor: str('Start of the window: a UTC time such as 2026-12-02T09:00:00Z, or now to end it now.', '--time-anchor'),
  window: str('Length of the window, ISO 8601, e.g. PT12H.', '--window'),
  at: str('When the fault starts, from the start of the window, e.g. PT5H20M.', '--at'),
  signals: strings('Signals to write: traces, logs, metrics.', '--signals'),
  annotation: oneOf(['blind', 'annotated'], 'Annotation mode. A tool under test should get blind bundles.', '--annotation'),
  decoys: strings('Decoys to plant (see list decoys), or ["none"].', '--decoys'),
  benign_errors: num('Share of spans with a harmless error, 0 to 1.', '--benign-errors'),
  realism: str('Real-world noise, key=n pairs joined by commas, each 0 to 1, or none. Keys: error_propagation, dropped_links, dropped_attributes, retries, slow_first_token, truncated_output.', '--realism'),
  set: { schema: { type: 'array', items: { type: 'string' }, description: 'Any other scenario field, each "<JSON Pointer>=<JSON value>".' }, flag: '--set', repeat: true },
};

/**
 * The tools: one per verb (RLA-005). `readOnly` tools write no file. The others write only into the folder named by `out`, and
 * refuse to write over an earlier run unless `force` is true.
 */
export const TOOLS = {
  list: {
    title: 'List what can be chosen',
    description: 'Lists what Rootlab can make or read: templates, fault types, presets, decoys, signals, annotations, realism, formats, arms (Rootplant); metrics, splits, baselines (Rootproof). Start here to pick a template and a fault for generate or suite.',
    readOnly: true,
    props: {
      kind: oneOf(LIST_KINDS, 'What to list.', null),
      template: str('Narrow template-wide kinds (faults, decoys, presets) to one template id.', '--template'),
    },
    required: ['kind'],
  },
  schema: {
    title: 'Print a published JSON Schema',
    description: 'Returns a published JSON Schema of Rootlab: scenario, ground-truth, template, taxonomy, index (bundles) or answer, scorecard, comparison, tabular (scoring). Read "answer" before writing answers for score.',
    readOnly: true,
    props: { name: oneOf(SCHEMA_NAMES, 'The schema to print.', null) },
    required: ['name'],
  },
  validate: {
    title: 'Check bundles, answers or scorecards',
    description: 'Checks a bundle (.zip), a folder of bundles (with index.json), an answer, a folder of answers, a scorecard or a comparison against the published formats. Tells what each path is from the file itself unless kind is given. Of a bundle it says whether the answer key is sound, and nothing of what the key holds.',
    readOnly: true,
    props: {
      paths: strings('Files or folders to check.', null, 1),
      kind: oneOf(['bundle', 'bundles', 'answer', 'answers', 'scorecard', 'comparison'], 'What the paths are, when it cannot be told from the files.', '--kind'),
      level: { schema: { type: 'integer', enum: [1, 2], description: 'For bundles: check up to this level (default 2).' }, flag: '--level' },
    },
    required: ['paths'],
  },
  generate: {
    title: 'Make one bundle with a planted fault',
    description: 'Makes one bundle: OpenTelemetry traces (and logs, metrics) of an AI-agent system with one planted root cause, validated, with its answer key (ground-truth.json) inside. The result names the fault, so give a tool under test only the blind folder from prepare, never the bundle or this result.',
    readOnly: false,
    props: {
      template: str('Template id to start from (default credit). See list templates.', '--template'),
      preset: str('A built-in scenario to start from. See list presets.', '--preset'),
      scenario: str('A scenario file, YAML or JSON, to start from.', '--scenario'),
      fault: str('Fault type to plant. See list faults.', '--fault'),
      seed: int('Seed, 0 to 4294967295. The same scenario and seed give the same bytes.', '--seed'),
      traces: int('Number of flow traces. 60 or more for statistical methods.', '--traces'),
      ...SCENARIO,
      name: str('Scenario name, used in the file name of the bundle.', '--name'),
      out: str('Folder to write the bundle to. Made if missing.', '--out'),
      unpack: bool('Also write the files of the bundle to a folder beside the zip.', '--unpack'),
      twin: bool('Add the twin: the same window without the fault.', '--twin'),
      formats: strings('Also write the traces as zipkin, jaeger, chrome, or ["all"].', '--formats'),
      force,
    },
    required: ['out'],
  },
  suite: {
    title: 'Make a set of bundles',
    description: 'Makes a folder of bundles: templates by fault types by seeds by sizes, with negative controls and an index.json. Use plan to see what would be made first. Like generate, the folder holds the answer keys.',
    readOnly: false,
    props: {
      templates: strings('Templates. See list templates.', '--templates', 1),
      faults: strings('Fault types, or ["all"] for every fault of each template, or ["none"] for negative controls only.', '--faults', 1),
      seeds: ints('Seeds.', '--seeds', 1),
      sizes: ints('Numbers of flow traces.', '--sizes', 1),
      negatives: strings('Negative controls per template, seed and size: inert, shuffled.', '--negatives'),
      negative_fault: str('The fault type whose world the negative controls are made from.', '--negative-fault'),
      negative_seeds: ints('Seeds of the negative controls (default: the same as seeds).', '--negative-seeds'),
      names: oneOf(['plain', 'opaque'], 'File names that tell the fault (plain, default) or tell nothing (opaque).', '--names'),
      names_seed: int('Seed of the order of opaque names (default 0).', '--names-seed'),
      ...SCENARIO,
      out: str('Folder to write the bundles and index.json to: empty or missing.', '--out'),
      plan: bool('Return what would be made and write nothing.', '--plan'),
      strict: bool('Fail when a combination is skipped.', '--strict'),
      force: bool('Write into a folder that is not empty.', '--force'),
    },
    required: ['templates', 'faults', 'seeds', 'sizes', 'out'],
  },
  prepare: {
    title: 'Write the blind folder a tool reads',
    description: 'Checks bundles and writes the blind folder: per case the telemetry (OTLP files and/or a table) and the outcome to explain, with no answer key and no file name that tells. This folder is all a root-cause tool under test may read.',
    readOnly: false,
    props: {
      bundles: str('A folder of bundles (with index.json) or one .zip.', '--bundles'),
      out: str('The folder to write into; nothing is written anywhere else.', '--out'),
      projection: oneOf(['otlp', 'tabular', 'both'], 'What each case holds (default both). baseline needs tabular or both.', '--projection'),
      held_out: bool('Mark the folder as of a held-out set.', '--held-out'),
      allow_annotated: bool('Prepare annotated bundles too, whose telemetry may name the cause.', '--allow-annotated'),
      force,
    },
    required: ['bundles', 'out'],
  },
  baseline: {
    title: 'Answer a blind folder with the reference baseline',
    description: 'Answers every case of a blind folder with the reference baseline, the yardstick every other score is read beside. Writes one answer per case.',
    readOnly: false,
    props: {
      blind: str('A blind folder with tables (prepare with projection tabular or both).', '--blind'),
      out: str('The folder to write the answers into.', '--out'),
      force,
    },
    required: ['blind', 'out'],
  },
  score: {
    title: 'Score answers against the answer keys',
    description: 'Scores one answer per bundle against the bundles\' answer keys by the public scoring rules (schema/scoring.md) and writes scorecard.json and scorecard.md: AC@1, AC@3, MRR, misled, false alarms, each with its interval.',
    readOnly: false,
    props: {
      bundles: str('The bundles, with their index.json when there is one.', '--bundles'),
      answers: str('A folder (or .zip) of answers, one per bundle, valid against the answer schema.', '--answers'),
      out: str('The folder to write the scorecard into.', '--out'),
      set: str('The name of the set, written in the scorecard.', '--set'),
      kind: oneOf(['public', 'private', 'held-out'], 'The kind of set (default public). held-out gives totals only.', '--kind'),
      unseen: strings('Fault types the tool was not built or tuned on; not with a held-out set.', '--unseen'),
      force,
    },
    required: ['bundles', 'answers', 'out'],
  },
  compare: {
    title: 'Compare scorecards in tiers',
    description: 'Compares two or more scorecards of the same set and rules: tools whose intervals overlap share a tier. There is no rank and no winner.',
    readOnly: false,
    props: {
      scorecards: strings('Two or more scorecard.json files, or folders that hold one.', '--scorecards', 2),
      out: str('The folder to write the comparison into.', '--out'),
      force,
    },
    required: ['scorecards', 'out'],
  },
  inspect: {
    title: 'Show one bundle beside one answer',
    description: 'Shows what was planted in one bundle (origin, path of harm, decoys) and how the scoring rules read each suspect of an answer to it: the cause, on the path, a decoy, other, or a false alarm on a negative control. Writes nothing. The result holds the answer key: never show it to the method under test.',
    readOnly: true,
    props: {
      bundle: str('One bundle archive (.zip).', '--bundle'),
      answer: str('An answer to it, or a folder of answers that holds one with its bundle_id.', '--answer'),
    },
    required: ['bundle'],
  },
};

/** The tools as tools/list gives them (RLA-005, RLA-006). */
export function toolList(names = Object.keys(TOOLS)) {
  return Object.keys(TOOLS).filter((name) => names.includes(name)).map((name) => {
    const t = TOOLS[name];
    const properties = Object.fromEntries(Object.entries(t.props).map(([k, p]) => [k, p.schema]));
    return {
      name,
      title: t.title,
      description: t.description,
      inputSchema: { type: 'object', properties, required: t.required, additionalProperties: false },
      annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: false, idempotentHint: t.readOnly, openWorldHint: false },
    };
  });
}

class InputError extends Error {}

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);

/** Checks one value against the small part of JSON Schema the tools use. */
function check(name, schema, value) {
  const t = typeOf(value);
  const ok = schema.type === t || (schema.type === 'number' && t === 'integer');
  if (!ok) throw new InputError(`${name} must be ${schema.type === 'array' ? 'an array' : `${schema.type === 'integer' ? 'an' : 'a'} ${schema.type}`}.`);
  if (schema.enum && !schema.enum.includes(value)) throw new InputError(`${name} must be one of ${schema.enum.join(', ')}.`);
  if (t === 'string' && value.length === 0) throw new InputError(`${name} must not be empty.`);
  if (t === 'array') {
    if (schema.minItems && value.length < schema.minItems) throw new InputError(`${name} needs at least ${schema.minItems} item${schema.minItems > 1 ? 's' : ''}.`);
    value.forEach((v, i) => check(`${name}[${i}]`, schema.items, v));
  }
}

/** The arguments of `rootlab <verb>` for a tool call (RLA-007): flags as `--flag=value`, arrays joined by commas. */
export function toArgs(name, input = {}) {
  const tool = TOOLS[name];
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new InputError('arguments must be an object.');
  for (const key of Object.keys(input)) if (!(key in tool.props)) throw new InputError(`unknown argument "${key}". Known: ${Object.keys(tool.props).join(', ')}.`);
  for (const key of tool.required) if (input[key] === undefined) throw new InputError(`${key} is needed.`);
  const flags = [];
  const positional = [];
  for (const [key, prop] of Object.entries(tool.props)) {
    const value = input[key];
    if (value === undefined) continue;
    check(key, prop.schema, value);
    if (prop.flag === null) {
      for (const v of [value].flat()) {
        // A value that starts with "-" would be read as a flag
        if (String(v).startsWith('-')) throw new InputError(`${key} must not start with "-": write ./${v} for a file of that name.`);
        positional.push(String(v));
      }
    } else if (prop.schema.type === 'boolean') {
      if (value) flags.push(prop.flag);
    } else if (prop.repeat) {
      for (const v of value) flags.push(`${prop.flag}=${v}`);
    } else if (prop.join) {
      if (value.some((v) => String(v).includes(','))) throw new InputError(`an item of ${key} must not hold a comma.`);
      flags.push(`${prop.flag}=${value.join(',')}`);
    } else {
      flags.push(`${prop.flag}=${value}`);
    }
  }
  return [name, ...positional, ...flags, '--json', '--quiet'];
}

/** Runs the dispatcher with the arguments, as a process of its own (RLA-003), and collects what it prints. */
function runVerb(args, signal) {
  return new Promise((done) => {
    const env = { ...process.env, NO_COLOR: '1' };
    delete env.FORCE_COLOR;
    const child = spawn(process.execPath, [dispatcher, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'], signal });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (c) => (stdout += c));
    child.stderr.setEncoding('utf8').on('data', (c) => (stderr += c));
    child.on('error', (err) => done({ code: 1, stdout, stderr: stderr || err.message }));
    child.on('close', (code) => done({ code: code ?? 1, stdout, stderr }));
  });
}

/** A tools/call result from what a verb printed (RLA-008): the JSON document as text and as structured content. */
function result({ code, stdout, stderr }) {
  let doc;
  try {
    doc = JSON.parse(stdout);
  } catch {
    doc = undefined;
  }
  const isError = code !== 0;
  const content = [{ type: 'text', text: doc ? JSON.stringify(doc, null, 2) : stdout || `exit ${code}` }];
  if (isError && stderr.trim()) content.push({ type: 'text', text: stderr.trim() });
  const out = { content, isError };
  if (doc && typeof doc === 'object' && !Array.isArray(doc)) out.structuredContent = { exit_code: code, ...doc };
  return out;
}

function packageVersion() {
  const built = join(pkg, 'dist', 'version.txt');
  if (existsSync(built)) return readFileSync(built, 'utf8').trim();
  return JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
}

const INSTRUCTIONS = [
  'Rootlab tests root-cause analysis on traces of AI agents. The path: generate (or suite) makes bundles with a planted fault and',
  'its answer key; prepare writes the blind folder; the method under test reads only the blind folder and writes one answer per',
  'case (schema "answer"); baseline answers with the reference baseline; score writes a scorecard; compare puts scorecards in tiers;',
  'inspect shows one bundle beside one answer, to see why a case was missed.',
  'Never show a bundle, ground-truth.json, scenario.yaml or the result of generate or inspect to the method under test. Paths are relative to',
  'the folder the server was started in.',
].join(' ');

/** The icon of the server (MCP Icon): on the project's site, so a client fetches it from there and nothing else. */
const ICONS = [{ src: 'https://otrobonita.github.io/rootlab/icon.svg', mimeType: 'image/svg+xml', sizes: ['any'] }, { src: 'https://otrobonita.github.io/rootlab/icon-256.png', mimeType: 'image/png', sizes: ['256x256'] }];

/** Serves the tools on standard input and output until standard input ends (RLA-002). `names` limits the tools (RLA-011). */
export function serve({ names = Object.keys(TOOLS), input = process.stdin, output = process.stdout } = {}) {
  const running = new Map();
  const send = (msg) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  const fail = (id, code, message, data) => send({ id, error: { code, message, ...(data ? { data } : {}) } });
  const serverInfo = { name: 'rootlab', title: 'Rootlab', version: packageVersion(), websiteUrl: 'https://otrobonita.github.io/rootlab/', icons: ICONS };

  const handle = async (msg) => {
    const { id, method, params = {} } = msg;
    const isRequest = id !== undefined && id !== null;
    // A modern request carries its version in _meta; its result says it is complete (RLA-004)
    const meta = params?._meta ?? {};
    const modern = isRequest && method !== 'initialize' && `${META}protocolVersion` in meta;
    const reply = (rid, res) => send({ id: rid, result: modern ? { resultType: 'complete', ...res } : res });
    if (modern) {
      const asked = meta[`${META}protocolVersion`];
      if (!MODERN_VERSIONS.includes(asked)) return fail(id, -32022, 'Unsupported protocol version', { supported: MODERN_VERSIONS, requested: asked });
      if (!(`${META}clientCapabilities` in meta)) return fail(id, -32602, `_meta needs ${META}clientCapabilities.`);
    }
    switch (method) {
      case 'server/discover':
        reply(id, {
          supportedVersions: MODERN_VERSIONS,
          capabilities: { tools: {} },
          _meta: { [`${META}serverInfo`]: serverInfo },
          instructions: INSTRUCTIONS,
        });
        return;
      case 'initialize': {
        const asked = params.protocolVersion;
        reply(id, {
          protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo,
          instructions: INSTRUCTIONS,
        });
        return;
      }
      case 'ping':
        reply(id, {});
        return;
      case 'tools/list':
        // The list never changes while the server runs, and is the same for everyone
        reply(id, { tools: toolList(names), ...(modern ? { ttlMs: 3_600_000, cacheScope: 'public' } : {}) });
        return;
      case 'tools/call': {
        const { name, arguments: args } = params;
        if (!names.includes(name)) return fail(id, -32602, `Unknown tool "${name}". Tools: ${names.join(', ')}.`);
        let argv;
        try {
          argv = toArgs(name, args ?? {});
        } catch (err) {
          if (!(err instanceof InputError)) throw err;
          return reply(id, { content: [{ type: 'text', text: `rootlab: ${err.message}` }], isError: true });
        }
        const abort = new AbortController();
        running.set(id, abort);
        const out = await runVerb(argv, abort.signal);
        running.delete(id);
        if (!abort.signal.aborted) reply(id, result(out));
        return;
      }
      case 'notifications/cancelled':
        running.get(params.requestId)?.abort();
        return;
      default:
        if (isRequest) fail(id, -32601, `Method not found: ${method}`);
    }
  };

  const pending = new Set();
  const lines = createInterface({ input, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ id: null, error: { code: -32700, message: 'Parse error' } });
    }
    if (Array.isArray(msg) || msg === null || typeof msg !== 'object') return send({ id: null, error: { code: -32600, message: 'Invalid Request' } });
    const job = handle(msg).catch((err) => {
      if (msg.id !== undefined) fail(msg.id, -32603, err.message);
    });
    pending.add(job);
    job.finally(() => pending.delete(job));
  });
  // When standard input ends, the calls already running finish and are answered; then the server ends
  return new Promise((done) => lines.on('close', () => Promise.allSettled([...pending]).then(() => done())));
}

const USAGE = [
  'Usage: rootlab mcp [--tools <t,t>]',
  '',
  'Serves the commands of rootlab as tools of the Model Context Protocol on standard input and output, for a coding agent to',
  'start. It opens no port. Each call runs one rootlab command in a process of its own and returns its JSON document.',
  '',
  'Flags:',
  `  --tools <t,t>  Offer only these tools (default: all): ${Object.keys(TOOLS).join(', ')}.`,
  '  --help         Print this help.',
  '',
  'Example, in a project .mcp.json:',
  '  { "mcpServers": { "rootlab": { "command": "npx", "args": ["-y", "rootlab", "mcp"] } } }',
  '',
].join('\n');

// Run as a program (by the dispatcher), not when imported by a test
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
  } else {
    let names = Object.keys(TOOLS);
    const at = argv.findIndex((a) => a === '--tools' || a.startsWith('--tools='));
    const known = argv.filter((a, i) => !(i === at || (i === at + 1 && argv[at] === '--tools')));
    if (known.length > 0) {
      process.stderr.write(`rootlab: unknown argument "${known[0]}" for mcp. See rootlab mcp --help.\n`);
      process.exit(2);
    }
    if (at >= 0) {
      const value = argv[at] === '--tools' ? argv[at + 1] : argv[at].slice('--tools='.length);
      names = (value ?? '').split(',').filter(Boolean);
      const bad = names.find((n) => !(n in TOOLS));
      if (names.length === 0 || bad !== undefined) {
        process.stderr.write(`rootlab: unknown tool "${bad ?? ''}". Tools: ${Object.keys(TOOLS).join(', ')}.\n`);
        process.exit(2);
      }
    }
    await serve({ names });
  }
}
