import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { banner, BANNER_WIDTH } from '../src/cli/banner.ts';
import { answer, answerFiles, FIXTURE_ARGS, makeIndex, microFixture, writeSet } from './fixtures.ts';

// `npm run build:cli`: the command as one file, built outside the checkout and run from there, leaning on nothing here.
describe('npm run build:cli', () => {
  let folder = '';
  let built = '';
  let version = '';
  const build = (out: string) => spawnSync(process.execPath, ['scripts/build-cli.mjs', '--out', out], { encoding: 'utf8' });

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'rootproof-single-'));
    const script = "import('./scripts/version.mjs').then((m) => console.log(m.gitVersion()))";
    version = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, ROOTPROOF_VERSION: '' } }).trim();
    const made = build(join(folder, 'a'));
    expect(made.status, made.stderr).toBe(0);
    built = join(folder, 'a', 'rootproof.mjs');
  }, 120000);
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('writes one file that imports nothing but Node, and opens no socket', () => {
    expect(readdirSync(join(folder, 'a'))).toEqual(['rootproof.mjs']);
    const text = readFileSync(built, 'utf8');
    expect(text.startsWith('#!/usr/bin/env node\n')).toBe(true);
    const imported = [...text.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imported.filter((id) => !/^(node:)?(fs|module|path|util)$/.test(id!))).toEqual([]);
    expect(text).not.toMatch(/\bfetch\(|\.listen\(|child_process/);
  });

  it('carries its version and the licence of every package it holds', () => {
    const shown = spawnSync(process.execPath, [built, '--version'], { encoding: 'utf8', cwd: folder, env: { ...process.env, ROOTPROOF_VERSION: '9.9.9' } });
    expect(shown.stdout.trim()).toBe(version);
    const text = readFileSync(built, 'utf8');
    for (const pkg of ['ajv', 'fflate', 'yaml']) expect(text).toMatch(new RegExp(`\\n/\\*\\n${pkg} \\d`));
  });

  it('is the same bytes when it is built again', () => {
    expect(build(join(folder, 'b')).status).toBe(0);
    expect(readFileSync(join(folder, 'b', 'rootproof.mjs')).equals(readFileSync(built))).toBe(true);
  }, 120000);

  it('scores as the checkout does, to the same bytes', () => {
    const fixture = microFixture();
    const set = writeSet(join(folder, 'set'), fixture, makeIndex(fixture, FIXTURE_ARGS));
    const answers = join(folder, 'answers');
    mkdirSync(answers);
    const all = fixture.map((b) => (b.origin ? answer(b, 'found', [b.origin]) : answer(b, 'nothing_found')));
    for (const [name, bytes] of answerFiles(all)) writeFileSync(join(answers, name), bytes);
    const env = { ...process.env, ROOTPROOF_VERSION: '' };
    const single = spawnSync(process.execPath, [built, 'score', '--bundles', set, '--answers', answers, '--out', join(folder, 'one')], { encoding: 'utf8', cwd: folder, env });
    expect(single.status, single.stderr).toBe(0);
    const checkout = spawnSync(process.execPath, ['bin/rootproof.mjs', 'score', '--bundles', set, '--answers', answers, '--out', join(folder, 'two')], { encoding: 'utf8', env });
    expect(checkout.status, checkout.stderr).toBe(0);
    for (const name of ['scorecard.json', 'scorecard.md']) {
      expect(readFileSync(join(folder, 'one', name)).equals(readFileSync(join(folder, 'two', name)))).toBe(true);
    }
  }, 60000);
});

describe('the banner', () => {
  it('is as wide as the panel on every line, in both colour depths', () => {
    for (const depth of ['truecolor', '256'] as const) {
      const lines = banner('a100e7e-dirty', depth).trimEnd().split('\n');
      // eslint-disable-next-line no-control-regex
      for (const line of lines) expect([...line.replace(/\u001b\[[0-9;]*m/g, '')].length).toBe(BANNER_WIDTH);
    }
  });
});
