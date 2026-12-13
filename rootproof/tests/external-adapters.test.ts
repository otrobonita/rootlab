import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_LIMITS } from '../src/core/archive.ts';
import { prepareBlind } from '../src/core/blind.ts';
import { FIXTURE_ARGS, freshDir, makeIndex, microFixture, validators } from './fixtures.ts';

// Spec §6.2, AD-001..010, PRF-ACC-009 and PRF-ACC-010: the Node.js adapters, run as a person runs them, each as its own process.
const ADAPTERS = resolve('..', 'adapters');
const CLI = join(ADAPTERS, 'node', 'cli-adapter.mjs');
const HTTP = join(ADAPTERS, 'node', 'http-adapter.mjs');
const fixture = microFixture().slice(0, 3);

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a file with Node.js without blocking, so that a server in this process can answer it. */
function run(file: string, args: string[]): Promise<Run> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [file, ...args], { env: { ...process.env, ROOTPROOF_VERSION: '0.0.0-test' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (status) => done({ status, stdout, stderr }));
  });
}

function writeBlind(dir: string, heldOut: boolean): string {
  const folder = prepareBlind({
    bundles: fixture.map((b) => ({ name: b.file, bytes: b.bytes })),
    indexText: makeIndex(fixture, FIXTURE_ARGS),
    projection: 'otlp',
    heldOut,
    allowAnnotated: false,
    validators,
    limits: CLI_LIMITS,
  });
  for (const f of folder.files) {
    mkdirSync(join(dir, f.path, '..'), { recursive: true });
    writeFileSync(join(dir, f.path), f.content);
  }
  return dir;
}

/** The answers of a folder, by bundle_id; each checked against the precompiled schema. */
function answers(dir: string): Record<string, Record<string, any>> {
  const out: Record<string, Record<string, any>> = {};
  for (const name of readdirSync(dir)) {
    const answer = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    expect(validators.answer(answer), `${name}: ${JSON.stringify(validators.answer.errors)}`).toBe(true);
    expect(name).toBe(`${answer.bundle_id}.answer.json`);
    out[answer.bundle_id] = answer;
  }
  return out;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// A tool under test. It answers for every case, except that it hangs (with a child of its own) on one and crashes on another.
// It fails when its folder holds anything but the two files a fair test allows.
const TOOL = `
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const [queryPath, slow, crash, pidFile, mode] = process.argv.slice(2);
const query = JSON.parse(readFileSync(queryPath, 'utf8'));
if (readdirSync('.').sort().join() !== 'query.json,traces.otlp.json') process.exit(5);
if (query.bundle_id === slow) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  writeFileSync(pidFile, JSON.stringify([process.pid, child.pid]));
  setTimeout(() => {}, 60000);
} else if (query.bundle_id === crash) {
  throw new Error('the tool fell over');
} else if (mode === 'invalid') {
  console.log(JSON.stringify({ status: 'found', suspects: [] }));
} else {
  const lines = readFileSync('traces.otlp.json', 'utf8').trim().split('\\n').length;
  console.log(JSON.stringify({ bundle_id: query.bundle_id, status: 'found', suspects: [{ component: 'tool:example', score: lines }] }));
}
`;

let root = '';
let blind = '';
let heldOut = '';
let tool = '';
let ids: string[] = [];
beforeAll(() => {
  root = freshDir('adapters');
  blind = writeBlind(join(root, 'blind'), false);
  heldOut = writeBlind(join(root, 'held-out'), true);
  tool = join(root, 'tool.mjs');
  writeFileSync(tool, TOOL);
  ids = JSON.parse(readFileSync(join(blind, 'blind-index.json'), 'utf8')).cases.map((c: { bundle_id: string }) => c.bundle_id);
});

const toolFlags = ['--tool-name', 'example-tool', '--tool-version', '1.2.3'];

describe('cli-adapter.mjs', () => {
  it('writes a valid found answer with the tool, the adapter and the bundle_id, from a folder that holds only the two files', async () => {
    const out = join(root, 'cli-good');
    const r = await run(CLI, ['--blind', blind, '--out', out, ...toolFlags, '--setting', 'depth=3', '--', process.execPath, tool, '{query}', '-', '-', '-']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('3 found, 0 nothing found, 0 error');
    const got = answers(out);
    expect(Object.keys(got).sort()).toEqual(ids);
    for (const id of ids) {
      expect(got[id]).toMatchObject({
        answer_version: '0.1',
        bundle_id: id,
        status: 'found',
        suspects: [{ component: 'tool:example' }],
        tool: { name: 'example-tool', version: '1.2.3', settings: { depth: '3', prior_mode: 'raw_otlp' } },
        adapter: { name: 'rootproof-cli-adapter', version: '0.0.0-test', settings: { timeout_ms: 30000 } },
      });
      expect(got[id]!.target_outcome).toBe(fixture.find((b) => b.bundleId === id)!.targetOutcome);
      // the tool read the traces of its own case
      expect(got[id]!.suspects[0].score).toBe(readFileSync(join(blind, 'cases', id, 'traces.otlp.json'), 'utf8').trim().split('\n').length);
    }
  });

  it('PRF-ACC-009: stops a tool that runs past --timeout-ms, and its children, gives error for it and a crash, and answers the rest', async () => {
    const out = join(root, 'cli-fail');
    const pidFile = join(root, 'pids.json');
    const [slow, crash, good] = ids as [string, string, string];
    const started = Date.now();
    const r = await run(CLI, ['--blind', blind, '--out', out, ...toolFlags, '--timeout-ms', '1500', '--', process.execPath, tool, '{query}', slow, crash, pidFile]);
    expect(r.status, r.stderr).toBe(0);
    expect(Date.now() - started).toBeLessThan(20000);
    const got = answers(out);
    expect(got[slow]).toMatchObject({ status: 'error', suspects: [], tool: { name: 'example-tool' } });
    expect(got[slow]!.error).toContain('time limit of 1500 ms');
    expect(got[crash]).toMatchObject({ status: 'error', suspects: [], error: 'The command exited with code 1.' });
    expect(got[good]).toMatchObject({ status: 'found' });
    // the tool and the process it started are both gone
    const pids = JSON.parse(readFileSync(pidFile, 'utf8')) as number[];
    for (const pid of pids) expect(alive(pid), `process ${pid}`).toBe(false);
  });

  it('gives error for output that is not a valid answer, and for a command that cannot start', async () => {
    const invalid = join(root, 'cli-invalid');
    const r = await run(CLI, ['--blind', blind, '--out', invalid, ...toolFlags, '--', process.execPath, tool, '{query}', '-', '-', '-', 'invalid']);
    expect(r.status, r.stderr).toBe(0);
    for (const a of Object.values(answers(invalid))) {
      expect(a.status).toBe('error');
      expect(a.error).toContain('not valid against answer.schema.json');
    }
    const missing = join(root, 'cli-missing');
    const m = await run(CLI, ['--blind', blind, '--out', missing, ...toolFlags, '--', join(root, 'no-such-tool')]);
    expect(m.status, m.stderr).toBe(0);
    for (const a of Object.values(answers(missing))) expect(a.error).toContain('could not start');
  });

  it('reads the answer from {answer} when the command writes a file', async () => {
    const out = join(root, 'cli-file');
    const script = "require('fs').writeFileSync(process.argv[1], JSON.stringify({ status: 'nothing_found', suspects: [] }))";
    const r = await run(CLI, ['--blind', blind, '--out', out, ...toolFlags, '--', process.execPath, '-e', script, '{answer}']);
    expect(r.status, r.stderr).toBe(0);
    for (const a of Object.values(answers(out))) expect(a).toMatchObject({ status: 'nothing_found', adapter: { settings: { answer_from: 'file' } } });
  });

  it('refuses to write over answers without --force, and a missing command, with exit code 2', async () => {
    const out = join(root, 'cli-good');
    const again = await run(CLI, ['--blind', blind, '--out', out, ...toolFlags, '--', process.execPath, tool, '{query}', '-', '-', '-']);
    expect(again.status).toBe(2);
    expect(again.stderr).toContain('--force');
    expect((await run(CLI, ['--blind', blind, '--out', join(root, 'x'), ...toolFlags])).status).toBe(2);
  });
});

describe('http-adapter.mjs', () => {
  let server: Server;
  let base = '';
  let requests: Array<Record<string, string>> = [];
  let reply: (body: Record<string, string>, res: ServerResponse) => void = () => {};
  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let text = '';
      req.on('data', (c) => (text += c));
      req.on('end', () => {
        const body = JSON.parse(text);
        requests.push(body);
        reply(body, res);
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/answer`;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  const json = (res: ServerResponse, status: number, value: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };

  it('posts each case to a loopback address and writes the answers it gets back', async () => {
    requests = [];
    reply = (body, res) => json(res, 200, { status: 'found', suspects: [{ component: `svc-${body.bundle_id}` }] });
    const out = join(root, 'http-good');
    const r = await run(HTTP, ['--blind', blind, '--out', out, '--url', base, ...toolFlags]);
    expect(r.status, r.stderr).toBe(0);
    expect(requests.map((b) => b.bundle_id).sort()).toEqual(ids);
    for (const b of requests) {
      expect(Object.keys(b).sort()).toEqual(['bundle_id', 'target_outcome', 'traces_otlp_jsonl']);
      expect(b.traces_otlp_jsonl).toBe(readFileSync(join(blind, 'cases', b.bundle_id!, 'traces.otlp.json'), 'utf8'));
    }
    const got = answers(out);
    for (const id of ids) {
      expect(got[id]).toMatchObject({
        status: 'found',
        suspects: [{ component: `svc-${id}` }],
        tool: { name: 'example-tool', version: '1.2.3', settings: { prior_mode: 'raw_otlp' } },
        adapter: { name: 'rootproof-http-adapter', version: '0.0.0-test', settings: { remote: false } },
      });
      expect(JSON.stringify(got[id])).not.toContain(base);
    }
  });

  it('gives error for status 500, a reply that is not JSON, and a time-out, and goes on with the other cases', async () => {
    const [bad, garbled, slow] = ids as [string, string, string];
    reply = (body, res) => {
      if (body.bundle_id === bad) json(res, 500, { status: 'found', suspects: [{ component: 'x' }] });
      else if (body.bundle_id === garbled) res.end('not json');
      else if (body.bundle_id === slow) setTimeout(() => json(res, 200, { status: 'nothing_found', suspects: [] }), 3000);
    };
    const out = join(root, 'http-fail');
    const r = await run(HTTP, ['--blind', blind, '--out', out, '--url', base, ...toolFlags, '--timeout-ms', '1000']);
    expect(r.status, r.stderr).toBe(0);
    const got = answers(out);
    expect(got[bad]).toMatchObject({ status: 'error', error: 'The tool replied with HTTP status 500.' });
    expect(got[garbled]).toMatchObject({ status: 'error', error: 'The reply is not JSON.' });
    expect(got[slow]).toMatchObject({ status: 'error' });
    expect(got[slow]!.error).toContain('time limit of 1000 ms');
  });

  it('does not follow a redirect', async () => {
    reply = (_body, res) => {
      res.writeHead(307, { location: 'http://192.0.2.1:9/' });
      res.end();
    };
    const out = join(root, 'http-redirect');
    const r = await run(HTTP, ['--blind', blind, '--out', out, '--url', base, ...toolFlags, '--timeout-ms', '2000']);
    expect(r.status, r.stderr).toBe(0);
    for (const a of Object.values(answers(out))) expect(a.error).toBe('The tool replied with HTTP status 307.');
  });

  it('refuses an address that is not loopback without --allow-remote, with exit code 2 and no answers', async () => {
    for (const url of ['http://192.0.2.1:9/', 'http://localhost.example.com/', 'http://10.0.0.1/', 'ftp://127.0.0.1/']) {
      const out = join(root, 'http-refused');
      const r = await run(HTTP, ['--blind', blind, '--out', out, '--url', url, ...toolFlags, '--timeout-ms', '500']);
      expect(r.status, url).toBe(2);
      expect(existsSync(out)).toBe(false);
    }
    const r = await run(HTTP, ['--blind', blind, '--out', join(root, 'http-refused'), '--url', 'http://192.0.2.1:9/', ...toolFlags]);
    expect(r.stderr).toContain('Give --allow-remote');
  });

  it('PRF-ACC-010: refuses a held-out folder with --allow-remote and an address that is not loopback, before any request', async () => {
    const out = join(root, 'http-held-out');
    // 192.0.2.1 is TEST-NET-1: a request would hang until the time-out, so a quick refusal shows that none was sent
    const started = Date.now();
    const r = await run(HTTP, ['--blind', heldOut, '--out', out, '--url', 'http://192.0.2.1:9/', '--allow-remote', ...toolFlags, '--timeout-ms', '10000']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('held out');
    expect(r.stderr).toContain('even with --allow-remote');
    expect(Date.now() - started).toBeLessThan(5000);
    expect(existsSync(out)).toBe(false);
  });

  it('sends a held-out folder to a loopback address', async () => {
    requests = [];
    reply = (_body, res) => json(res, 200, { status: 'nothing_found', suspects: [] });
    const r = await run(HTTP, ['--blind', heldOut, '--out', join(root, 'http-held-out-local'), '--url', base, ...toolFlags]);
    expect(r.status, r.stderr).toBe(0);
    expect(requests).toHaveLength(3);
  });
});

describe('the adapters', () => {
  it('import nothing of the scorer, nor anything of rootproof/src', () => {
    // the adapters' own code, without installed packages (.venv, node_modules) or caches
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true })
        .filter((e) => !(e.isDirectory() && (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__')))
        .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
    const code = files(ADAPTERS).filter((f) => /\.(mjs|js|ts|py)$/.test(f));
    expect(code).toContain(CLI);
    expect(code).toContain(HTTP);
    for (const f of code) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/^\s*(?:import|from)\b[^\n]*scorer|require\([^)]*scorer|import\([^)]*scorer/m);
      if (/\.(mjs|js|ts)$/.test(f)) expect(text, f).not.toMatch(/rootproof\/src\//);
    }
  });
});
