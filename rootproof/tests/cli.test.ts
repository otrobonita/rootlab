import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/core/sha256.ts';
import { answer, answerFiles, FIXTURE_ARGS, freshDir, makeBundle, makeIndex, microFixture, writeSet, zip } from './fixtures.ts';

// The `rootproof` command (spec §7) run as a person runs it: from the checkout, as its own process.
const fixture = microFixture();
const withCause = fixture.filter((b) => b.origin);
const oracle = (tool = { name: 'example-tool', version: '1.0' }) =>
  fixture.map((b) => (b.origin ? answer(b, 'found', [b.origin], tool) : answer(b, 'nothing_found', [], tool)));

function run(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['bin/rootproof.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ROOTPROOF_VERSION: '0.0.0-test', ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function writeAnswers(dir: string, answers: Array<Record<string, unknown>>): string {
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of answerFiles(answers)) writeFileSync(join(dir, name), bytes);
  return dir;
}

/** Every file under a folder, by its path with `/`. */
function tree(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tree(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}

let root = '';
let set = '';
let answers = '';
beforeAll(() => {
  root = freshDir('cli');
  set = writeSet(join(root, 'set'), fixture, makeIndex(fixture, FIXTURE_ARGS));
  answers = writeAnswers(join(root, 'answers'), oracle());
});

describe('rootproof', () => {
  it('lists metrics, splits and baselines, as text and as JSON', () => {
    expect(run(['list', 'metrics']).stdout).toContain('ac_at_1');
    const splits = JSON.parse(run(['list', 'splits', '--json']).stdout);
    expect(splits).toMatchObject({ tool: 'rootproof', version: '0.0.0-test', command: 'list', ok: true, kind: 'splits' });
    expect(JSON.parse(run(['list', 'baselines', '--json']).stdout).items[0].name).toBe('rootproof-baseline-rank-corr');
    expect(run(['list', 'tools']).status).toBe(2);
  });

  it('scores into scorecard.json and scorecard.md, the same bytes under another time zone (PRF-ACC-001)', () => {
    const a = run(['score', '--bundles', set, '--answers', answers, '--set', 'micro', '--out', join(root, 'card-a')], { TZ: 'UTC' });
    expect(a.status, a.stderr).toBe(0);
    expect(a.stdout).toContain('AC@1         1.0000 (8 of 8)');
    const b = run(['score', '--bundles', set, '--answers', answers, '--set', 'micro', '--out', join(root, 'card-b')], { TZ: 'Pacific/Kiritimati' });
    expect(b.status).toBe(0);
    for (const name of ['scorecard.json', 'scorecard.md']) {
      expect(sha256Hex(readFileSync(join(root, 'card-b', name)))).toBe(sha256Hex(readFileSync(join(root, 'card-a', name))));
    }
    expect(tree(join(root, 'card-a')).sort()).toEqual(['scorecard.json', 'scorecard.md']);
  });

  it('reads answers from a .zip, and refuses one with ../ (PRF-ACC-008)', () => {
    const zipped = join(root, 'answers.zip');
    writeFileSync(zipped, zip(Object.fromEntries(answerFiles(oracle()))));
    expect(run(['score', '--bundles', set, '--answers', zipped, '--out', join(root, 'card-zip')]).status).toBe(0);
    const evil = join(root, 'evil.zip');
    writeFileSync(evil, zip({ '../../evil.txt': new TextEncoder().encode('x') }));
    const r = run(['score', '--bundles', set, '--answers', evil, '--out', join(root, 'card-evil'), '--json']);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.code).toBe('invalid_archive');
    expect(existsSync(join(root, 'card-evil'))).toBe(false);
    expect(existsSync(join(root, 'evil.txt'))).toBe(false);
  });

  it('gives the same --json bytes each run (CLI-023)', () => {
    const args = ['score', '--bundles', set, '--answers', answers, '--out', join(root, 'card-json'), '--force', '--json'];
    const a = run(args);
    const b = run(args);
    expect(a.status).toBe(0);
    expect(b.stdout).toBe(a.stdout);
    expect(JSON.parse(a.stdout)).toMatchObject({ tool: 'rootproof', command: 'score', ok: true });
  });

  it('refuses to write over an earlier run without --force (CLI-041)', () => {
    const out = join(root, 'card-force');
    expect(run(['score', '--bundles', set, '--answers', answers, '--out', out]).status).toBe(0);
    const again = run(['score', '--bundles', set, '--answers', answers, '--out', out, '--json']);
    expect(again.status).toBe(2);
    expect(JSON.parse(again.stdout).error.code).toBe('exists');
    expect(run(['score', '--bundles', set, '--answers', answers, '--out', out, '--force']).status).toBe(0);
  });

  it('writes nothing when a bundle has changed (PRF-ACC-003), or the answers come from two tools (PRF-ACC-004)', () => {
    const b = withCause[0]!;
    const traces = b.files['traces.otlp.json']!.slice();
    traces[3] ^= 1;
    const changed = writeSet(join(root, 'changed'), [{ ...b, bytes: zip({ ...b.files, 'traces.otlp.json': traces }) }]);
    let r = run(['score', '--bundles', changed, '--answers', answers, '--out', join(root, 'card-changed'), '--json']);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.code).toBe('invalid_bundle');
    r = run(['prepare', '--bundles', changed, '--out', join(root, 'blind-changed')]);
    expect(r.status).toBe(1);
    expect(existsSync(join(root, 'blind-changed'))).toBe(false);

    const mixed = oracle();
    mixed[0] = { ...mixed[0], tool: { name: 'dowhy-gcm', version: '0.14' } };
    const two = writeAnswers(join(root, 'answers-two'), mixed);
    r = run(['score', '--bundles', set, '--answers', two, '--out', join(root, 'card-two'), '--json']);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.code).toBe('mixed_tools');
    expect(existsSync(join(root, 'card-two'))).toBe(false);
  });

  it('prints no fault and no bundle name on a held-out set, and refuses --unseen with it (PRF-ACC-006)', () => {
    const r = run(['score', '--bundles', set, '--answers', answers, '--held-out', '--set', 'set-h', '--out', join(root, 'card-held')]);
    expect(r.status).toBe(0);
    const card = readFileSync(join(root, 'card-held', 'scorecard.json'), 'utf8');
    const md = readFileSync(join(root, 'card-held', 'scorecard.md'), 'utf8');
    const faults = withCause.map((b) => b.spec.fault!);
    for (const text of [card, md, r.stdout, r.stderr]) {
      for (const f of faults) expect(text).not.toContain(f);
      for (const b of fixture) expect(text).not.toContain(b.file);
    }
    const parsed = JSON.parse(card);
    for (const key of ['splits', 'rows', 'issues', 'unseen_faults']) expect(parsed).not.toHaveProperty(key);
    expect(parsed.bundles_provenance).not.toHaveProperty('index_args');

    // a changed bundle in a held-out set is refused without its name
    const b = withCause[1]!;
    const traces = b.files['traces.otlp.json']!.slice();
    traces[3] ^= 1;
    const changed = writeSet(join(root, 'changed-held'), [{ ...b, bytes: zip({ ...b.files, 'traces.otlp.json': traces }) }]);
    const refused = run(['score', '--bundles', changed, '--answers', answers, '--held-out', '--out', join(root, 'card-held-2'), '--json']);
    expect(refused.status).toBe(1);
    expect(refused.stdout + refused.stderr).not.toContain(b.file);
    expect(refused.stdout + refused.stderr).not.toContain(b.spec.fault!);

    const both = run(['score', '--bundles', set, '--answers', answers, '--held-out', '--unseen', 'hot_swap', '--out', join(root, 'card-held-3')]);
    expect(both.status).toBe(2);
  });

  it('names no bundle of a held-out set that cannot be read (SC-006)', () => {
    // a folder with the name of a bundle is the one thing that no computer can read as a file
    const dir = writeSet(join(root, 'held-unreadable'), [withCause[0]!]);
    const name = withCause[1]!.file;
    mkdirSync(join(dir, name));
    const held = join(root, 'answers-held-unreadable');
    mkdirSync(join(held, `${name}.json`), { recursive: true });
    const runs = [
      ['score', '--bundles', dir, '--answers', answers, '--held-out', '--out', join(root, 'x1')],
      ['score', '--bundles', dir, '--answers', answers, '--kind=held-out', '--out', join(root, 'x2')],
      ['score', '--bundles', writeSet(join(root, 'held-fine'), [withCause[0]!]), '--answers', held, '--held-out', '--out', join(root, 'x3')],
      ['prepare', '--bundles', dir, '--held-out', '--out', join(root, 'x4')],
    ];
    for (const argv of runs) {
      for (const flags of [[], ['--json']]) {
        const r = run([...argv, ...flags], { ROOTPROOF_DEBUG: '1' });
        expect(r.status, argv.join(' ')).toBe(2);
        expect(r.stdout + r.stderr).not.toContain(name);
        expect(r.stdout + r.stderr).not.toContain(withCause[1]!.spec.fault!);
        expect(r.stderr).toMatch(/^rootproof: .*folder.*\n$/);
      }
    }
    // on any other set the name is what a person needs
    expect(run(['prepare', '--bundles', dir, '--out', join(root, 'x5')]).stderr).toContain(name);
  });

  it('prepares a blind folder, and with --force leaves nothing of an earlier set (PRF-ACC-002)', () => {
    const out = join(root, 'blind');
    const r = run(['prepare', '--bundles', set, '--out', out, '--json']);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, cases: 10, projection: 'both' });
    const files = tree(out);
    expect(files).toContain('blind-index.json');
    for (const f of files) for (const fault of withCause.map((b) => b.spec.fault!)) expect(f).not.toContain(fault);
    expect(run(['prepare', '--bundles', set, '--out', out]).status).toBe(2);
    const one = writeSet(join(root, 'one'), [withCause[0]!]);
    expect(run(['prepare', '--bundles', one, '--out', out, '--force']).status).toBe(0);
    expect(tree(out).filter((f) => f.startsWith('cases/')).map((f) => f.split('/')[1])).toEqual(
      Array(3).fill(withCause[0]!.bundleId),
    );
    // no empty folder of a case that is gone: whoever goes through cases/ would take it for one
    expect(readdirSync(join(out, 'cases'))).toEqual([withCause[0]!.bundleId]);
  });

  it('prepares over an earlier set and leaves a file that a person put there (CLI-041)', () => {
    const out = join(root, 'blind-notes');
    expect(run(['prepare', '--bundles', set, '--out', out]).status).toBe(0);
    const gone = withCause[1]!.bundleId;
    mkdirSync(join(out, 'cases', gone, 'mine'));
    writeFileSync(join(out, 'cases', gone, 'mine', 'notes.txt'), 'keep me');
    const one = writeSet(join(root, 'one-notes'), [withCause[0]!]);
    const r = run(['prepare', '--bundles', one, '--out', out, '--force']);
    expect(r.status, r.stderr).toBe(0);
    expect(tree(join(out, 'cases', gone))).toEqual(['mine/notes.txt']);
    expect(readdirSync(join(out, 'cases')).sort()).toEqual([gone, withCause[0]!.bundleId].sort());
  });

  it('answers a blind folder with the baseline, and the answers score (SC-007)', () => {
    const blind = join(root, 'blind-b');
    const out = join(root, 'answers-b');
    expect(run(['prepare', '--bundles', set, '--projection', 'tabular', '--out', blind]).status).toBe(0);
    const r = run(['baseline', '--blind', blind, '--out', out, '--json']);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, cases: 10, found: 8, nothing_found: 2 });
    expect(tree(out)).toHaveLength(10);
    const scored = run(['score', '--bundles', set, '--answers', out, '--out', join(root, 'card-baseline'), '--json']);
    expect(scored.status, scored.stderr).toBe(0);
    expect(JSON.parse(scored.stdout).scorecard.totals.negative_controls.all.false_alarms.count).toBe(0);
    // an earlier run is kept unless --force is given
    expect(run(['baseline', '--blind', blind, '--out', out]).status).toBe(2);
    expect(run(['baseline', '--blind', blind, '--out', out, '--force']).status).toBe(0);
  });

  it('the baseline reads a blind folder with tables only, and refuses a table that was changed', () => {
    const out = join(root, 'answers-none');
    const bundles = run(['baseline', '--blind', set, '--out', out]);
    expect([bundles.status, bundles.stderr]).toEqual([2, expect.stringContaining('not a blind folder')]);
    const otlp = join(root, 'blind-otlp');
    run(['prepare', '--bundles', set, '--projection', 'otlp', '--out', otlp]);
    expect(run(['baseline', '--blind', otlp, '--out', out]).stderr).toContain('--projection tabular');
    const changed = join(root, 'blind-changed-table');
    run(['prepare', '--bundles', set, '--projection', 'tabular', '--out', changed]);
    const path = join(changed, 'cases', fixture[0]!.bundleId, 'tabular.json');
    const table = JSON.parse(readFileSync(path, 'utf8'));
    table.y.pop();
    writeFileSync(path, JSON.stringify(table));
    expect(run(['baseline', '--blind', changed, '--out', out]).status).toBe(1);
    expect(existsSync(out)).toBe(false);
  });

  it('refuses an annotated bundle in prepare unless asked', () => {
    const annotated = writeSet(join(root, 'annotated'), [makeBundle({ template: 'credit', fault: 'stale_cache', seed: 21, traces: 60, annotated: true })]);
    expect(run(['prepare', '--bundles', annotated, '--out', join(root, 'blind-a')]).status).toBe(1);
    expect(run(['prepare', '--bundles', annotated, '--out', join(root, 'blind-a'), '--allow-annotated']).status).toBe(0);
  });

  it('compares scorecards of one set, in tiers (PRF-ACC-007)', () => {
    writeAnswers(join(root, 'answers-b'), oracle({ name: 'other-tool', version: '2.0' }));
    expect(run(['score', '--bundles', set, '--answers', join(root, 'answers-b'), '--out', join(root, 'card-other')]).status).toBe(0);
    const r = run(['compare', '--scorecards', `${join(root, 'card-a')},${join(root, 'card-other', 'scorecard.json')}`, '--out', join(root, 'cmp'), '--json']);
    expect(r.status, r.stderr).toBe(0);
    const c = JSON.parse(r.stdout).comparison;
    expect(c.figures.ac_at_1.tiers).toEqual([{ labels: ['example-tool 1.0', 'other-tool 2.0'], overlapping: true }]);
    expect(tree(join(root, 'cmp')).sort()).toEqual(['comparison.json', 'comparison.md']);
    const set2 = writeSet(join(root, 'set2'), fixture.slice(0, 5));
    writeAnswers(join(root, 'answers-2'), oracle().slice(0, 5));
    expect(run(['score', '--bundles', set2, '--answers', join(root, 'answers-2'), '--out', join(root, 'card-2')]).status).toBe(0);
    const bad = run(['compare', '--scorecards', `${join(root, 'card-a')},${join(root, 'card-2')}`, '--out', join(root, 'cmp-2'), '--json']);
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout).error).toMatchObject({ code: 'incompatible_scorecards' });
    expect(JSON.parse(bad.stdout).error.message).toContain('bundles_sha256');
  });

  it('validates answers, scorecards and comparisons', () => {
    expect(run(['validate', answers]).status).toBe(0);
    expect(run(['validate', join(root, 'card-a', 'scorecard.json')]).status).toBe(0);
    const cmp = run(['validate', join(root, 'cmp', 'comparison.json'), '--json']);
    expect(cmp.status, cmp.stderr).toBe(0);
    expect(JSON.parse(cmp.stdout).files[0]).toMatchObject({ kind: 'comparison', valid: true });
    const bad = join(root, 'bad-answers');
    mkdirSync(bad, { recursive: true });
    writeFileSync(join(bad, 'x.answer.json'), JSON.stringify({ answer_version: '0.1', bundle_id: 'abc' }));
    const r = run(['validate', bad, '--json']);
    expect(r.status).toBe(1);
    const doc = JSON.parse(r.stdout);
    expect(doc.error.code).toBe('validation_failed');
    expect(doc.files[0]).toMatchObject({ valid: false, pointer: expect.any(String), rule: expect.any(String) });
    expect(run(['validate', join(root, 'nothing-here')]).status).toBe(2);
  });

  it('shows one bundle beside its answer from a folder, and writes nothing', () => {
    const b = withCause[0]!;
    const before = tree(root).length;
    const r = run(['inspect', '--bundle', join(set, b.file), '--answer', answers, '--json']);
    expect(r.status).toBe(0);
    const doc = JSON.parse(r.stdout);
    expect(doc.inspection.planted.origin).toBe(b.origin);
    expect(doc.inspection.answer.rank).toBe(1);
    expect(tree(root).length).toBe(before);
    expect(run(['inspect', '--bundle', join(set, b.file)]).stdout).toContain('No answer given');
    expect(run(['inspect', '--bundle', set]).status).toBe(2);
  });

  it('exits 2 for a wrong flag, a missing flag and a missing path', () => {
    const unknown = run(['score', '--bogus', '--json']);
    expect(unknown.status).toBe(2);
    expect(JSON.parse(unknown.stdout).error.code).toBe('unknown_flag');
    const missing = run(['score', '--bundles', set, '--json']);
    expect(missing.status).toBe(2);
    expect(JSON.parse(missing.stdout).error.code).toBe('missing_flag');
    const notFound = run(['score', '--bundles', join(root, 'nope'), '--answers', answers, '--out', join(root, 'x'), '--json']);
    expect(notFound.status).toBe(2);
    expect(JSON.parse(notFound.stdout).error.code).toBe('not_found');
    expect(run(['frobnicate']).status).toBe(2);
  });

  it('prints the help without the banner to a pipe, under NO_COLOR and with --json', () => {
    for (const env of [{}, { NO_COLOR: '1' }] as Array<Record<string, string>>) {
      const r = run(['--help'], env);
      expect(r.status).toBe(0);
      expect(r.stdout.startsWith('Usage: rootproof')).toBe(true);
      expect(r.stdout).not.toContain('\u001b[');
    }
    expect(run(['--version']).stdout).toBe('0.0.0-test\n');
    expect(run(['score', '--help']).stdout).toContain('--held-out');
  });
});
