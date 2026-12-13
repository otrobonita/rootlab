// What the two Node.js adapters share: flags, the blind folder, the answer and its check, and writing the answers.
// It uses Node.js built-ins only and imports nothing from rootproof/src, so an adapter never loads the scorer (SC-005).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitVersion } from '../../rootproof/scripts/version.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE_ID = /^[0-9a-f]{12}$/;
export const ANSWER_VERSION = '0.1';
export const BLIND_VERSION = '0.1';
export const DEFAULT_TIMEOUT_MS = 30000;

/** A mistake in the flags or the folders: the adapter stops with exit code 2 before it runs or sends anything. */
export class UsageError extends Error {}

/** The version of the adapter: the version of Rootproof, from Git (rootproof/scripts/version.mjs). */
export const adapterVersion = () => gitVersion();

/**
 * Flags as `--name value`, `--name` for a boolean, `--setting k=v` as often as needed, and everything after `--` as the
 * command. `spec` maps a flag to 'string' or 'boolean'.
 */
export function parseArgs(argv, spec) {
  const flags = { setting: [] };
  let command = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      command = argv.slice(i + 1);
      break;
    }
    if (!arg.startsWith('--')) throw new UsageError(`"${arg}" is not a flag. Give the command after --.`);
    const name = arg.slice(2);
    const kind = name === 'setting' ? 'string' : spec[name];
    if (kind === undefined) throw new UsageError(`There is no flag --${name}.`);
    if (kind === 'boolean') {
      flags[name] = true;
      continue;
    }
    const value = argv[++i];
    if (value === undefined) throw new UsageError(`--${name} needs a value.`);
    if (name === 'setting') flags.setting.push(value);
    else flags[name] = value;
  }
  return { flags, command };
}

/** The flags every adapter has: the blind folder, the answers folder, the tool, the time limit and the settings. */
export function commonOptions(flags) {
  for (const name of ['blind', 'out', 'tool-name', 'tool-version']) {
    if (typeof flags[name] !== 'string' || flags[name] === '') throw new UsageError(`Give --${name}.`);
  }
  const timeoutMs = flags['timeout-ms'] === undefined ? DEFAULT_TIMEOUT_MS : Number(flags['timeout-ms']);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new UsageError('--timeout-ms is a whole number of milliseconds, 1 or more.');
  const settings = {};
  for (const pair of flags.setting) {
    const at = pair.indexOf('=');
    if (at < 1) throw new UsageError(`--setting "${pair}" is not k=v.`);
    const key = pair.slice(0, at);
    if (key === 'prior_mode') throw new UsageError('prior_mode is set by the adapter: raw_otlp.');
    settings[key] = pair.slice(at + 1);
  }
  return {
    blind: flags.blind,
    out: flags.out,
    force: flags.force === true,
    timeoutMs,
    tool: { name: flags['tool-name'], version: flags['tool-version'], settings: { ...settings, prior_mode: 'raw_otlp' } },
  };
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new UsageError(`${file} is missing or is not JSON.`);
  }
}

/** The index of a blind folder (PRF-BLD-004), checked enough to walk its cases. It must hold the OTLP files. */
export function readBlindIndex(blind) {
  const index = readJson(path.join(blind, 'blind-index.json'));
  if (index?.blind_version !== BLIND_VERSION || !Array.isArray(index.cases) || typeof index.held_out !== 'boolean') {
    throw new UsageError(`${blind} is not a blind folder of version ${BLIND_VERSION}. Make one with "rootproof prepare".`);
  }
  if (index.projection === 'tabular') throw new UsageError(`${blind} holds no traces. Prepare it with --projection otlp or both.`);
  for (const c of index.cases) {
    if (typeof c?.bundle_id !== 'string' || !BUNDLE_ID.test(c.bundle_id)) throw new UsageError('A case has no bundle_id of 12 hexadecimal digits.');
    if (typeof c.target_outcome !== 'string' || c.target_outcome === '') throw new UsageError(`Case ${c.bundle_id} has no target_outcome.`);
  }
  return index;
}

/** The folder of one case and its query.json (PRF-BLD-003). Nothing else of the blind folder is read. */
export function readCase(blind, c) {
  const dir = path.join(blind, 'cases', c.bundle_id);
  let query;
  try {
    query = JSON.parse(readFileSync(path.join(dir, 'query.json'), 'utf8'));
  } catch {
    throw new Error('query.json is missing or is not JSON.');
  }
  if (query?.bundle_id !== c.bundle_id || query.target_outcome !== c.target_outcome) {
    throw new Error('query.json does not hold the bundle_id and target_outcome of blind-index.json.');
  }
  return { dir, query, traces: path.join(dir, 'traces.otlp.json') };
}

/** Refuses to write over answers already in the folder, unless --force; before any case is run. */
export function guardOut(out, bundleIds, force) {
  if (force) return;
  const there = bundleIds.filter((id) => existsSync(path.join(out, `${id}.answer.json`)));
  if (there.length > 0) throw new UsageError(`${out} already holds ${there.length} answers. Give --force to write over them.`);
}

/** Keys sorted, no white space (RFC 8785 for the values an answer holds), so the same answer gives the same bytes. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function writeAnswer(out, answer) {
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, `${answer.bundle_id}.answer.json`), `${canonical(answer)}\n`);
}

/** The adapter's own part of every answer. */
function frame(opts, query) {
  return {
    answer_version: ANSWER_VERSION,
    bundle_id: query.bundle_id,
    target_outcome: query.target_outcome,
    tool: opts.tool,
    adapter: { name: opts.adapterName, version: opts.adapterVersion, settings: opts.adapterSettings },
  };
}

/** An answer of status error, with a short reason (AD-003, AD-008). */
export function errorAnswer(opts, query, reason) {
  return { ...frame(opts, query), status: 'error', suspects: [], error: String(reason).slice(0, 500) };
}

/**
 * The tool's answer made whole. The tool gives at least `status` and `suspects`, and may give `chain`, `error` and
 * `extensions`. The adapter writes `answer_version`, `bundle_id`, `target_outcome`, `tool` and `adapter`; a `bundle_id` or
 * `target_outcome` the tool gives must be the case's, and a `tool` or `adapter` it gives is replaced by the flags.
 * Anything that is not a valid answer then becomes status error.
 */
export function completeAnswer(opts, query, given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) return errorAnswer(opts, query, 'The tool did not answer with a JSON object.');
  if (given.answer_version !== undefined && given.answer_version !== ANSWER_VERSION) {
    return errorAnswer(opts, query, `The tool answered in answer_version ${JSON.stringify(given.answer_version)}, not ${ANSWER_VERSION}.`);
  }
  for (const key of ['bundle_id', 'target_outcome']) {
    if (given[key] !== undefined && given[key] !== query[key]) return errorAnswer(opts, query, `The tool answered for another ${key}.`);
  }
  const { tool: _tool, adapter: _adapter, ...rest } = given;
  const answer = { ...rest, ...frame(opts, query) };
  const problem = checkAnswer(answer);
  return problem === null ? answer : errorAnswer(opts, query, `The tool's answer is not valid against answer.schema.json: ${problem}`);
}

// The check of an answer. It reads schema/answer.schema.json and checks the keywords that file uses; a keyword it does not
// know fails loudly, so the schema cannot change without this check noticing. Rootproof's own validator is compiled from
// the same file, but it lives in rootproof/src and needs ajv from rootproof's node_modules; an adapter imports neither.
// The scorer validates every answer again when it reads it.
let schema;
const KNOWN = new Set([
  '$schema', '$id', '$defs', 'title', 'description', 'type', 'required', 'properties', 'additionalProperties', 'pattern',
  'minLength', 'maxLength', 'enum', 'const', 'items', 'minItems', 'maxItems', '$ref', 'allOf', 'if', 'then', 'else',
]);

function typeOk(type, v) {
  if (type === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v);
  if (type === 'array') return Array.isArray(v);
  if (type === 'number') return typeof v === 'number' && Number.isFinite(v);
  if (type === 'string') return typeof v === 'string';
  throw new Error(`The answer check does not know the type ${type}.`);
}

/** The first problem of `v` against schema node `s`, as text, or null. */
function problemOf(s, v, at) {
  for (const key of Object.keys(s)) if (!KNOWN.has(key)) throw new Error(`The answer check does not know the keyword ${key}.`);
  if (s.$ref !== undefined) return problemOf(schema.$defs[s.$ref.replace('#/$defs/', '')], v, at);
  if (s.type !== undefined && !typeOk(s.type, v)) return `${at || '/'} must be ${s.type}`;
  if (s.const !== undefined && v !== s.const) return `${at || '/'} must be ${JSON.stringify(s.const)}`;
  if (s.enum !== undefined && !s.enum.includes(v)) return `${at || '/'} must be one of ${s.enum.join(', ')}`;
  if (typeof v === 'string') {
    const length = [...v].length;
    if (s.minLength !== undefined && length < s.minLength) return `${at} must have at least ${s.minLength} characters`;
    if (s.maxLength !== undefined && length > s.maxLength) return `${at} must have at most ${s.maxLength} characters`;
    if (s.pattern !== undefined && !new RegExp(s.pattern, 'u').test(v)) return `${at} must match ${s.pattern}`;
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) return `${at} must have at least ${s.minItems} items`;
    if (s.maxItems !== undefined && v.length > s.maxItems) return `${at} must have at most ${s.maxItems} items`;
    if (s.items !== undefined) {
      for (let i = 0; i < v.length; i++) {
        const p = problemOf(s.items, v[i], `${at}/${i}`);
        if (p) return p;
      }
    }
  }
  if (typeOk('object', v)) {
    for (const key of s.required ?? []) if (!(key in v)) return `${at || '/'} must have ${key}`;
    for (const [key, value] of Object.entries(v)) {
      if (s.properties?.[key] !== undefined) {
        const p = problemOf(s.properties[key], value, `${at}/${key}`);
        if (p) return p;
      } else if (s.additionalProperties === false) return `${at || '/'} must not have ${key}`;
    }
  }
  for (const sub of s.allOf ?? []) {
    const p = problemOf(sub, v, at);
    if (p) return p;
  }
  if (s.if !== undefined) {
    const branch = problemOf(s.if, v, at) === null ? s.then : s.else;
    if (branch !== undefined) return problemOf(branch, v, at);
  }
  return null;
}

/** The first problem of an answer against schema/answer.schema.json, or null when it is valid. */
export function checkAnswer(answer) {
  schema ??= JSON.parse(readFileSync(path.join(here, '..', '..', 'schema', 'answer.schema.json'), 'utf8'));
  return problemOf(schema, answer, '');
}

/**
 * Runs every case in turn and writes one answer each. Anything that goes wrong in a case becomes an answer of status error
 * for that case, and the next case runs (AD-008).
 */
export async function runCases(opts, index, answerCase) {
  guardOut(opts.out, index.cases.map((c) => c.bundle_id), opts.force);
  const counts = { found: 0, nothing_found: 0, error: 0 };
  for (const c of index.cases) {
    let answer;
    try {
      answer = await answerCase(c);
    } catch (err) {
      answer = errorAnswer(opts, c, err instanceof Error ? err.message : String(err));
    }
    writeAnswer(opts.out, answer);
    counts[answer.status]++;
    if (answer.status === 'error') process.stderr.write(`${c.bundle_id}: error: ${answer.error}\n`);
  }
  const n = index.cases.length;
  process.stdout.write(
    `Answered ${n} ${n === 1 ? 'case' : 'cases'} in ${opts.out}: ${counts.found} found, ${counts.nothing_found} nothing found, ${counts.error} error.\n`,
  );
}

/**
 * Runs an adapter's main function: exit code 2 on a usage error, 1 on anything else that stops the run. The code is set and
 * the process ends by itself: process.exit() while fetch is closing its sockets can crash Node.js on Windows.
 */
export function main(name, run) {
  run(process.argv.slice(2)).then(
    () => {
      process.exitCode = 0;
    },
    (err) => {
      process.stderr.write(`${name}: ${err.message}\n`);
      process.exitCode = err instanceof UsageError ? 2 : 1;
    },
  );
}
