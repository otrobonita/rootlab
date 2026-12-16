// Tests of `rootlab mcp` (specs/rootlab-agents-spec.md). They start the server through the dispatcher, as a coding agent
// would, and speak the protocol to it on standard input and output, one request at a time. `node --test tests/` in cli/.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(pkg, 'bin', 'rootlab.mjs');
const env = { ...process.env, NO_COLOR: '1' };
delete env.ROOTLAB_DISPATCH;
delete env.FORCE_COLOR;

/** Every server a test started, so that one a failed test left open is stopped at the end. */
const children = [];

/** A client of one server: request(method, params), send(line), close(). */
function client(args = [], cwd = pkg) {
  const child = spawn(process.execPath, [bin, 'mcp', ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  children.push(child);
  const waiting = new Map();
  const lines = [];
  let stderr = '';
  let next = 1;
  child.stderr.setEncoding('utf8').on('data', (c) => (stderr += c));
  createInterface({ input: child.stdout }).on('line', (line) => {
    lines.push(line);
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  const exited = new Promise((done) => child.on('close', (code) => done(code)));
  return {
    lines,
    get stderr() {
      return stderr;
    },
    send(msg) {
      child.stdin.write(`${typeof msg === 'string' ? msg : JSON.stringify(msg)}\n`);
    },
    request(method, params) {
      const id = next++;
      return new Promise((done) => {
        waiting.set(id, done);
        this.send({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
      });
    },
    async close() {
      child.stdin.end();
      return exited;
    },
  };
}

const call = (c, name, args) => c.request('tools/call', { name, arguments: args }).then((m) => m.result);

let dir;
before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rootlab-mcp-'));
});
after(() => {
  for (const child of children) if (child.exitCode === null) child.kill();
  rmSync(dir, { recursive: true, force: true });
});

test('the server imports neither part, and nothing but Node.js (RLA-003)', () => {
  const source = readFileSync(path.join(pkg, 'lib', 'mcp.mjs'), 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const from of imports) assert.match(from, /^node:/, `${from} is not a module of Node.js`);
  assert.doesNotMatch(source, /\bimport\s*\(/);
  assert.doesNotMatch(source, /node:(net|http|https|http2|dgram|tls)'/, 'the server opens no port (RLA-002)');
});

test('initialize answers with the version the client asked for, or the newest (RLA-004)', async () => {
  const c = client();
  const a = await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(a.result.protocolVersion, '2025-06-18');
  assert.equal(a.result.serverInfo.name, 'rootlab');
  // the icons are on the project's site, and the same in the registry entry (cli/server.json)
  const icons = a.result.serverInfo.icons;
  assert.ok(icons.length > 0);
  for (const icon of icons) assert.match(icon.src, /^https:\/\/otrobonita\.github\.io\/rootlab\/icon[\w-]*\.(svg|png)$/);
  assert.deepEqual(JSON.parse(readFileSync(path.join(pkg, 'server.json'), 'utf8')).icons, icons);
  const docs = path.join(pkg, '..', 'docs');
  if (existsSync(docs)) for (const icon of icons) assert.ok(existsSync(path.join(docs, icon.src.split('/').pop())), icon.src);
  assert.ok(a.result.capabilities.tools);
  const b = await c.request('initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(b.result.protocolVersion, '2025-11-25');
  assert.deepEqual((await c.request('ping')).result, {});
  assert.equal((await c.request('nope/nothing')).error.code, -32601);
  assert.equal(await c.close(), 0);
  assert.equal(c.stderr, '');
});

test('the stateless version: server/discover, and _meta on every request (RLA-004)', async () => {
  const c = client([], dir);
  const meta = (v = '2026-07-28') => ({
    'io.modelcontextprotocol/protocolVersion': v,
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '0' },
  });
  const found = (await c.request('server/discover', { _meta: meta() })).result;
  assert.equal(found.resultType, 'complete');
  assert.deepEqual(found.supportedVersions, ['2026-07-28']);
  assert.equal(found._meta['io.modelcontextprotocol/serverInfo'].name, 'rootlab');
  const listed = (await c.request('tools/list', { _meta: meta() })).result;
  assert.equal(listed.resultType, 'complete');
  assert.equal(listed.cacheScope, 'public');
  assert.ok(listed.ttlMs > 0);
  assert.equal(listed.tools.length, 10);
  const called = (await c.request('tools/call', { _meta: meta(), name: 'list', arguments: { kind: 'faults' } })).result;
  assert.equal(called.resultType, 'complete');
  assert.equal(called.isError, false);
  const old = await c.request('tools/list', { _meta: meta('2030-01-01') });
  assert.equal(old.error.code, -32022);
  assert.deepEqual(old.error.data.supported, ['2026-07-28']);
  const bare = await c.request('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } });
  assert.equal(bare.error.code, -32602);
  await c.close();
});

test('tools/list offers one tool per verb, with a closed input schema (RLA-005, RLA-006)', async () => {
  const c = client();
  const { tools } = (await c.request('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['list', 'schema', 'validate', 'generate', 'suite', 'prepare', 'baseline', 'score', 'compare', 'inspect']);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false);
    for (const r of t.inputSchema.required) assert.ok(r in t.inputSchema.properties, `${t.name}: ${r}`);
    assert.equal(t.annotations.openWorldHint, false);
    assert.equal(t.annotations.readOnlyHint, ['list', 'schema', 'validate', 'inspect'].includes(t.name));
  }
  await c.close();
});

test('--tools offers only the tools named, and refuses the others (RLA-011)', async () => {
  const c = client(['--tools', 'prepare,list']);
  const { tools } = (await c.request('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['list', 'prepare']);
  const refused = await c.request('tools/call', { name: 'generate', arguments: { out: 'x' } });
  assert.equal(refused.error.code, -32602);
  await c.close();
});

test('a call returns the JSON document of the verb, as text and as structured content (RLA-007, RLA-008)', async () => {
  const c = client([], dir);
  const listed = await call(c, 'list', { kind: 'templates' });
  assert.equal(listed.isError, false);
  assert.equal(listed.structuredContent.tool, 'rootlab');
  assert.equal(listed.structuredContent.exit_code, 0);
  assert.ok(listed.structuredContent.rows.some((r) => r.id === 'credit'));
  assert.deepEqual(JSON.parse(listed.content[0].text).rows, listed.structuredContent.rows);

  const schema = await call(c, 'schema', { name: 'answer' });
  assert.equal(schema.structuredContent.name, 'answer');
  await c.close();
});

test('the whole path runs through the tools: generate, prepare, baseline, score (RLA-005)', async () => {
  const c = client([], dir);
  const made = await call(c, 'generate', { template: 'credit', fault: 'stale_cache', seed: 31, traces: 80, out: 'bundles' });
  assert.equal(made.isError, false, made.content.map((x) => x.text).join('\n'));
  const prepared = await call(c, 'prepare', { bundles: 'bundles', out: 'blind' });
  assert.equal(prepared.isError, false, prepared.content.map((x) => x.text).join('\n'));
  assert.ok(existsSync(path.join(dir, 'blind', 'blind-index.json')));
  const answered = await call(c, 'baseline', { blind: 'blind', out: 'answers' });
  assert.equal(answered.isError, false, answered.content.map((x) => x.text).join('\n'));
  const scored = await call(c, 'score', { bundles: 'bundles', answers: 'answers', out: 'card', set: 'mcp-test' });
  assert.equal(scored.isError, false, scored.content.map((x) => x.text).join('\n'));
  assert.ok(existsSync(path.join(dir, 'card', 'scorecard.json')));
  const checked = await call(c, 'validate', { paths: ['card/scorecard.json'] });
  assert.equal(checked.isError, false);
  await c.close();
});

test('the tools for a method under test do not give the answer key away: validate (RLA-022)', async () => {
  const owner = client([], dir);
  const made = await call(owner, 'generate', { template: 'credit', fault: 'stale_cache', seed: 31, traces: 200, realism: 'dropped_links=0.3', out: 'noisy', unpack: true, name: 'case-a' });
  assert.equal(made.isError, false, made.content.map((x) => x.text).join('\n'));
  await owner.close();
  const zip = made.structuredContent.bundle.file;
  const key = JSON.parse(readFileSync(path.join(dir, 'noisy', zip.replace(/\.zip$/, ''), 'ground-truth.json'), 'utf8'));
  assert.ok(made.structuredContent.bundle.validation.findings.some((f) => f.message.includes(key.root_cause.spanId)), 'the maker of the bundle sees the cause in the warnings');

  const c = client(['--tools', 'prepare,validate,schema,list'], dir);
  const checked = await call(c, 'validate', { paths: [`noisy/${zip}`] });
  assert.equal(checked.isError, false);
  assert.equal(checked.structuredContent.answer_key, 'hidden');
  const said = JSON.stringify(checked);
  const secrets = [key.root_cause, ...key.chain, ...key.symptoms, ...key.decoys].map((k) => k.spanId);
  for (const secret of [...secrets, key.root_cause.origin, key.fault_type, 'root_cause', 'symptom']) assert.ok(!said.includes(secret), `validate says ${secret}`);
  const asked = await call(c, 'validate', { paths: [`noisy/${zip}`], show_key: true });
  assert.equal(asked.isError, true);
  assert.match(asked.content[0].text, /unknown argument "show_key"/);
  await c.close();
});

test('bad input is a tool error that says what is wrong, not a crash (RLA-009)', async () => {
  const c = client([], dir);
  for (const [name, args, says] of [
    ['list', {}, /kind is needed/],
    ['list', { kind: 'nope' }, /must be one of/],
    ['list', { kind: 'faults', extra: 1 }, /unknown argument "extra"/],
    ['generate', { out: 'x', seed: 'one' }, /seed must be an integer/],
    ['validate', { paths: ['--force'] }, /must not start with "-"/],
    ['compare', { scorecards: ['a.json'], out: 'x' }, /at least 2/],
  ]) {
    const r = await call(c, name, args);
    assert.equal(r.isError, true, name);
    assert.match(r.content[0].text, says);
  }
  // A verb that fails gives its own error document and exit code
  const missing = await call(c, 'validate', { paths: ['missing.json'] });
  assert.equal(missing.isError, true);
  assert.equal(missing.structuredContent.exit_code, 2);
  assert.equal(missing.structuredContent.ok, false);
  await c.close();
});

test('a line that is not JSON gets a parse error, and the server goes on (RLA-009)', async () => {
  const c = client();
  c.send('this is not json');
  const pong = await c.request('ping');
  assert.deepEqual(pong.result, {});
  assert.equal(JSON.parse(c.lines[0]).error.code, -32700);
  await c.close();
});

test('mcp --help, help mcp, and an unknown flag (RLA-001)', async () => {
  const { spawnSync } = await import('node:child_process');
  const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: pkg, env, encoding: 'utf8' });
  const help = run(['mcp', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: rootlab mcp/);
  assert.equal(run(['help', 'mcp']).stdout, help.stdout);
  assert.match(run(['--help']).stdout, /^ {2}mcp /m);
  const bad = run(['mcp', '--port', '80']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^rootlab: unknown argument/);
});
