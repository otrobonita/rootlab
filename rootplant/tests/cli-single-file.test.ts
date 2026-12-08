// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The single file is built into a folder outside the checkout and run from there, so that it can lean on nothing here:
// no node_modules, no sources, no Git.
describe('npm run build:cli (RP-CLI-009)', () => {
  let folder = '';
  let built = '';
  let version = '';
  let report = '';
  const build = (out: string) => spawnSync(process.execPath, ['scripts/build-cli.mjs', '--out', out], { encoding: 'utf8' });
  const single = (...argv: string[]) => spawnSync(process.execPath, [built, ...argv], { encoding: 'utf8', cwd: folder });
  const small = ['generate', '--template', 'logistics', '--seed', '12', '--traces', '120'];

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'rootplant-single-'));
    const script = "import('./scripts/version.mjs').then((m) => console.log(m.gitVersion()))";
    version = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim();
    const made = build(join(folder, 'a'));
    expect(made.status, made.stderr).toBe(0);
    report = made.stdout;
    built = join(folder, 'a', 'rootplant.mjs');
  }, 60000);
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('writes one file that imports nothing but Node', () => {
    expect(readdirSync(join(folder, 'a'))).toEqual(['rootplant.mjs']);
    const text = readFileSync(built, 'utf8');
    expect(text.startsWith('#!/usr/bin/env node\n')).toBe(true);
    const imported = [...text.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.filter((id) => !/^(node:)?(fs|module|path|util)$/.test(id))).toEqual([]);
    expect(text).not.toMatch(/\bfetch\(|\.listen\(/);
  });

  it('carries the version of the commit it was built from, and asks nobody for it', () => {
    const shown = spawnSync(process.execPath, [built, '--version'], { encoding: 'utf8', cwd: folder, env: { ...process.env, ROOTPLANT_VERSION: '9.9.9' } });
    expect(shown.stdout.trim()).toBe(version);
    expect(version).not.toBe('unversioned');
    expect(report).toContain(`version ${version} `);
  });

  it('carries the licence text of every package it holds', () => {
    const text = readFileSync(built, 'utf8');
    const held = /^build-cli: holds (.+)$/m.exec(report)?.[1].split(', ') ?? [];
    expect(held.map((p) => p.split(' ')[0])).toEqual(['ajv', 'fflate', 'yaml']);
    for (const pkg of held) expect(text).toContain(`\n/*\n${pkg}\n\n`);
    expect(text).toMatch(/Permission is hereby granted, free of charge/);
    expect(text).toMatch(/Permission to use, copy, modify, and\/or distribute this software/);
  });

  it('is the same bytes when it is built again', () => {
    expect(build(join(folder, 'b')).status).toBe(0);
    expect(readFileSync(join(folder, 'b', 'rootplant.mjs')).equals(readFileSync(built))).toBe(true);
  }, 60000);

  it('makes the bundle the checkout makes, byte for byte, and passes it', () => {
    const alone = single(...small, '--out', 'alone', '--json');
    expect(alone.status, alone.stderr).toBe(0);
    const doc = JSON.parse(alone.stdout);
    expect(doc.version).toBe(version);
    const name = doc.bundle.file as string;
    const checkout = spawnSync(process.execPath, ['bin/rootplant.mjs', ...small, '--out', join(folder, 'checkout')], { encoding: 'utf8' });
    expect(checkout.status, checkout.stderr).toBe(0);
    expect(readFileSync(join(folder, 'alone', name)).equals(readFileSync(join(folder, 'checkout', name)))).toBe(true);
    expect(single('validate', join('alone', name)).status).toBe(0);
  }, 60000);

  it('answers the other commands and keeps the exit codes', () => {
    const templates = single('list', 'templates', '--json');
    expect(JSON.parse(templates.stdout).rows.map((r: { id: string }) => r.id)).toEqual(['credit', 'logistics', 'healthcare']);
    expect(JSON.parse(single('schema', 'index').stdout).$id).toContain('bundle-index');
    const wrong = single('generate', '--template', 'nowhere', '--out', 'x', '--json');
    expect(wrong.status).toBe(2);
    expect(JSON.parse(wrong.stdout)).toMatchObject({ ok: false, version, error: { code: 'unknown_value' } });
    expect(wrong.stderr).toMatch(/^rootplant: /);
  });
});
