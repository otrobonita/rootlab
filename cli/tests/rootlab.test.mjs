// Tests of the rootlab command (specs/rootlab-cli-spec.md). They run the dispatcher as a process, as a reader would: on the
// built package when cli/dist exists, otherwise on the parts of the checkout. `node --test tests/` in cli/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(pkg, 'bin', 'rootlab.mjs');
const env = { ...process.env, NO_COLOR: '1' };
delete env.ROOTLAB_DISPATCH;
// Node's test runner sets FORCE_COLOR for the files it runs in a terminal; with NO_COLOR too, Node warns on standard error
delete env.FORCE_COLOR;

const run = (args, cwd = pkg) => {
  const out = spawnSync(process.execPath, [bin, ...args], { cwd, env, encoding: 'utf8', timeout: 120_000 });
  return { code: out.status, stdout: out.stdout, stderr: out.stderr };
};
const VERBS = ['list', 'scenario', 'generate', 'suite', 'validate', 'schema', 'prepare', 'baseline', 'score', 'compare', 'inspect', 'help'];

test('rootlab and rl are one program (RLC-001)', () => {
  const { bin: bins } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(bins).sort(), ['rl', 'rootlab']);
  assert.equal(bins.rl, bins.rootlab);
});

test('the dispatcher imports neither part (RLC-020)', () => {
  const source = readFileSync(bin, 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const from of imports) assert.match(from, /^node:/, `${from} is not a module of Node.js`);
  assert.doesNotMatch(source, /\bimport\s*\(/);
});

test('--help lists every verb, and help is the same (RLC-004)', () => {
  const help = run(['--help']);
  assert.equal(help.code, 0);
  for (const verb of VERBS) assert.match(help.stdout, new RegExp(`^  ${verb} `, 'm'));
  assert.equal(run(['help']).stdout, help.stdout);
  assert.equal(run([]).stdout, help.stdout);
});

test('help <verb> prints what <verb> --help prints, named rootlab (RLC-001, RLC-004)', () => {
  for (const verb of ['generate', 'score', 'list', 'validate', 'schema']) {
    const a = run(['help', verb]);
    const b = run([verb, '--help']);
    assert.equal(a.code, 0, a.stderr);
    assert.equal(a.stdout, b.stdout);
    assert.match(a.stdout, new RegExp(`^Usage: rootlab ${verb}`));
    assert.doesNotMatch(a.stdout, /\broot(plant|proof) [a-z<[-]/);
  }
});

test('an unknown verb, or one after help, is bad input (CLI-031)', () => {
  for (const args of [['frob'], ['help', 'frob']]) {
    const out = run(args);
    assert.equal(out.code, 2);
    assert.match(out.stderr, /^rootlab: Unknown command "frob"/);
  }
  const json = run(['frob', '--json']);
  const doc = JSON.parse(json.stdout);
  assert.equal(doc.tool, 'rootlab');
  assert.equal(doc.ok, false);
  assert.equal(doc.error.code, 'usage');
});

test('--version prints one version, the one of both parts (RLC-003)', () => {
  const out = run(['--version']);
  assert.equal(out.code, 0);
  assert.match(out.stdout, /^\S+\n$/);
  const doc = JSON.parse(run(['list', 'metrics', '--json']).stdout);
  assert.equal(`${doc.version}\n`, out.stdout);
});

test('list takes the kinds of both parts, and --json names the part (RLC-005, RLC-010)', () => {
  const metrics = JSON.parse(run(['list', 'metrics', '--json']).stdout);
  assert.deepEqual([metrics.tool, metrics.part, metrics.ok], ['rootlab', 'rootproof', true]);
  const faults = JSON.parse(run(['list', 'faults', '--json']).stdout);
  assert.deepEqual([faults.tool, faults.part, faults.ok], ['rootlab', 'rootplant', true]);
  const none = run(['list']);
  assert.equal(none.code, 2);
  assert.match(none.stderr, /templates.*metrics/);
});

test('an error of a part is named rootlab, also inside the message (RLC-001)', () => {
  const out = run(['baseline', '--blind', 'nothere', '--out', 'x']);
  assert.equal(out.code, 2);
  assert.match(out.stderr, /^rootlab: /);
  assert.doesNotMatch(out.stderr, /root(plant|proof)/);
});

test('schema takes the names of both parts (RLC-012)', () => {
  for (const [name, file] of [['index', 'bundle-index'], ['answer', 'answer'], ['tabular', 'tabular']]) {
    const out = run(['schema', name]);
    assert.equal(out.code, 0, out.stderr);
    assert.match(JSON.parse(out.stdout).$id, new RegExp(`/${file}\\.schema\\.json$`));
  }
  const doc = JSON.parse(run(['schema', 'scorecard', '--json']).stdout);
  assert.deepEqual([doc.tool, doc.part, doc.name, doc.ok], ['rootlab', 'rootproof', 'scorecard', true]);
  assert.equal(run(['schema', 'nothing']).code, 2);
});

test('validate tells a missing path, and asks for --kind when it cannot tell (RLC-011)', () => {
  const missing = run(['validate', 'nothere.zip']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /nothere\.zip does not exist/);
  const odd = run(['validate', 'package.json', 'bin/rootlab.mjs']);
  assert.equal(odd.code, 2);
  assert.match(odd.stderr, /--kind/);
  assert.equal(run(['validate', 'x', '--kind', 'nothing']).code, 2);
});

// What one part writes, the others must read: every optional file at once, through the whole path
test('a bundle with a twin and every export format is prepared and scored, and the twin reaches no tool', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rootlab-'));
  try {
    const generated = run(['generate', '--template', 'credit', '--fault', 'stale_cache', '--seed', '3', '--traces', '200', '--twin', '--formats', 'all', '--signals', 'traces,logs,metrics', '--out', 'set', '--quiet'], dir);
    assert.equal(generated.code, 0, generated.stderr);
    const [bundle] = readdirSync(path.join(dir, 'set')).filter((name) => name.endsWith('.zip'));
    const steps = [
      ['validate', path.join('set', bundle)],
      ['prepare', '--bundles', 'set', '--out', 'blind', '--quiet'],
      ['baseline', '--blind', 'blind', '--out', 'answers', '--quiet'],
      ['score', '--bundles', 'set', '--answers', 'answers', '--out', 'card', '--quiet'],
    ];
    for (const step of steps) {
      const out = run(step, dir);
      assert.equal(out.code, 0, `${step[0]}: ${out.stderr}`);
    }
    const given = readdirSync(path.join(dir, 'blind'), { recursive: true }).map(String);
    assert.ok(given.some((name) => name.endsWith('traces.otlp.json')));
    assert.deepEqual(given.filter((name) => /twin|exports/.test(name)), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a whole run: bundles, a blind folder, the baseline, a scorecard, each validated', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rootlab-'));
  try {
    const steps = [
      ['suite', '--templates', 'credit', '--faults', 'stale_cache', '--seeds', '31,32', '--sizes', '200', '--out', 'set1', '--quiet'],
      ['validate', 'set1'],
      ['prepare', '--bundles', 'set1', '--out', 'blind', '--quiet'],
      ['baseline', '--blind', 'blind', '--out', 'answers', '--quiet'],
      ['validate', 'answers'],
      ['score', '--bundles', 'set1', '--answers', 'answers', '--out', 'card', '--quiet'],
      ['validate', 'card/scorecard.json'],
      ['validate', 'set1', '--kind', 'bundles'],
      ['validate', 'card/scorecard.json', '--kind', 'scorecard'],
    ];
    for (const args of steps) {
      const out = run(args, dir);
      assert.equal(out.code, 0, `rootlab ${args.join(' ')}\n${out.stderr}`);
      assert.doesNotMatch(out.stderr, /goes away/, 'the hint of the old commands is not shown under rootlab (RLC-041)');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
