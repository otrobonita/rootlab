import { describe, expect, it } from 'vitest';
import { CLI_LIMITS } from '../src/core/archive.ts';
import { compare, CompareError, compareVersions, tiers } from '../src/core/compare.ts';
import { score } from '../src/core/scorer.ts';
import type { Scorecard } from '../src/core/types.ts';
import { share } from '../src/core/wilson.ts';
import { answer, answerFiles, FIXTURE_ARGS, makeIndex, microFixture, validators } from './fixtures.ts';

// RF-001..006, RF-011, RF-012 and PRF-ACC-007: scorecards of one set side by side, with no ranking by noise.
const fixture = microFixture();

function scorecard(tool: { name: string; version: string }, kind: 'public' | 'held-out' = 'public'): Scorecard {
  const answers = fixture.map((b) => (b.origin ? answer(b, 'found', [b.origin], tool) : answer(b, 'nothing_found', [], tool)));
  return score({
    bundles: fixture.map((b) => ({ name: b.file, bytes: b.bytes })),
    indexText: makeIndex(fixture, FIXTURE_ARGS),
    answers: [...answerFiles(answers)].map(([name, bytes]) => ({ name, bytes })),
    set: 'micro-fixture',
    kind,
    unseen: null,
    scorerVersion: 'test',
    validators,
    limits: CLI_LIMITS,
  }).scorecard;
}

/** A scorecard of the fixture whose AC@1 is k of 20. */
function withAc1(tool: { name: string; version: string }, k: number): Scorecard {
  const card = structuredClone(scorecard(tool));
  card.totals.with_cause.ac_at_1 = share(k, 20);
  return card;
}

const refused = (run: () => unknown): CompareError => {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(CompareError);
    return err as CompareError;
  }
  throw new Error('the comparison was not refused');
};

describe('compare', () => {
  it('PRF-ACC-007: 12/20 and 10/20 share one tier, marked as overlapping, with no rank', () => {
    const a = withAc1({ name: 'tool-a', version: '1.0' }, 12);
    const b = withAc1({ name: 'tool-b', version: '1.0' }, 10);
    expect(a.totals.with_cause.ac_at_1?.wilson_95).toEqual([0.3866, 0.7812]);
    expect(b.totals.with_cause.ac_at_1?.wilson_95).toEqual([0.2993, 0.7007]);
    const { comparison, json, markdown } = compare(
      [
        { file: 'a.json', value: a },
        { file: 'b.json', value: b },
      ],
      validators,
    );
    expect(comparison.figures.ac_at_1.tiers).toEqual([{ labels: ['tool-a 1.0', 'tool-b 1.0'], overlapping: true }]);
    for (const text of [json, markdown]) expect(text).not.toMatch(/rank|winner|best|#1|1st/i);
  });

  it('puts no end of "on the path" first: a tool that always names the cause has 0 there (RF-011)', () => {
    // every first suspect is the cause, against every first suspect a hop of the path
    const perfect = scorecard({ name: 'perfect', version: '1' });
    const near = structuredClone(scorecard({ name: 'near', version: '1' }));
    near.totals.with_cause.ac_at_1 = share(0, 8);
    near.totals.with_cause.on_the_path = share(8, 8);
    const { comparison, markdown } = compare([{ file: 'a.json', value: perfect }, { file: 'b.json', value: near }], validators);
    expect(comparison.comparison_version).toBe('0.2');
    expect(comparison.figures.ac_at_1.tiers.map((t) => t.labels)).toEqual([['perfect 1'], ['near 1']]);
    expect(comparison.figures.on_the_path).toMatchObject({ better: 'neither', tiers: [] });
    expect(comparison.figures.on_the_path.shares['near 1']).toMatchObject({ share: 1 });
    const section = markdown.split('## ').find((part) => part.startsWith('On the path'))!;
    expect(section).toContain('Neither end is better');
    expect(section).not.toMatch(/Tiers from|- perfect/);
    expect(section).toContain('| near 1 | 1.0000 (8 of 8)');
  });

  it('still takes a comparison of version 0.1, and no direction that is none', () => {
    const a = scorecard({ name: 'tool-a', version: '1.0' });
    const { comparison } = compare([{ file: 'a.json', value: a }, { file: 'b.json', value: a }], validators);
    const old = structuredClone(comparison) as unknown as { comparison_version: string; figures: Record<string, { better: string; tiers: unknown[] }> };
    old.comparison_version = '0.1';
    old.figures.on_the_path = { ...old.figures.on_the_path!, better: 'higher', tiers: [{ labels: ['tool-a 1.0', 'tool-a 1.0 (2)'], overlapping: true }] };
    expect(validators.comparison(old)).toBe(true);
    old.figures.on_the_path!.better = 'neither';
    expect(validators.comparison(old), 'a figure where neither end is better has no tiers').toBe(false);
  });

  it('joins tools into a tier through a third tool, and keeps apart those that do not overlap', () => {
    const s = (k: number, n: number) => share(k, n);
    // A [0.00, 0.16], B [0.12, 0.46] overlaps both, C [0.40, 0.80]: one tier through B; D [0.86, 1] apart
    const result = tiers({ A: s(0, 20), B: s(5, 20), C: s(12, 20), D: s(20, 20), E: null }, 'higher');
    expect(result).toEqual([
      { labels: ['D'], overlapping: false },
      { labels: ['A', 'B', 'C'], overlapping: true },
    ]);
    expect(tiers({ A: s(0, 20), D: s(20, 20) }, 'lower')).toEqual([
      { labels: ['A'], overlapping: false },
      { labels: ['D'], overlapping: false },
    ]);
  });

  it('RF-001, RF-012: refuses another scoring_version or another set, and says which differs', () => {
    const a = scorecard({ name: 'tool-a', version: '1.0' });
    const other = structuredClone(a);
    (other as { scoring_version: string }).scoring_version = '0.2';
    let err = refused(() => compare([{ file: 'a.json', value: a }, { file: 'b.json', value: other }], validators));
    expect(err.code).toBe('incompatible_scorecards');
    expect(err.message).toContain('scoring_version');
    const set = structuredClone(a);
    set.bundles_provenance.bundles_sha256 = 'f'.repeat(64);
    err = refused(() => compare([{ file: 'a.json', value: a }, { file: 'b.json', value: set }], validators));
    expect(err.message).toContain('bundles_sha256');
    expect(err.subject).toBe('b.json');
  });

  it('refuses a scorecard that is not valid, and a comparison of one', () => {
    const a = scorecard({ name: 'tool-a', version: '1.0' });
    expect(refused(() => compare([{ file: 'a.json', value: a }, { file: 'x.json', value: { scorecard_version: '0.1' } }], validators)).code).toBe(
      'invalid_scorecard',
    );
    expect(refused(() => compare([{ file: 'a.json', value: a }], validators)).code).toBe('incompatible_scorecards');
  });

  it('RF-006: gives the deltas between versions of one tool, in version order', () => {
    const v2 = withAc1({ name: 'tool-a', version: '1.10' }, 12);
    const v1 = withAc1({ name: 'tool-a', version: '1.9' }, 10);
    const other = withAc1({ name: 'tool-b', version: '3' }, 4);
    const { comparison, markdown } = compare(
      [
        { file: 'v2.json', value: v2 },
        { file: 'b.json', value: other },
        { file: 'v1.json', value: v1 },
      ],
      validators,
    );
    expect(comparison.versions).toHaveLength(1);
    expect(comparison.versions[0]!.steps[0]).toMatchObject({ from: 'tool-a 1.9', to: 'tool-a 1.10', deltas: { ac_at_1: 0.1, misled: 0 } });
    expect(markdown).toContain('+0.1000');
  });

  it('writes a comparison that is valid against comparison.schema.json, and the schema holds no rank', () => {
    const a = withAc1({ name: 'tool-a', version: '1.0' }, 6);
    const b = withAc1({ name: 'tool-a', version: '2.0' }, 7);
    const { comparison } = compare([{ file: 'a.json', value: a }, { file: 'b.json', value: b }], validators);
    expect(validators.comparison(comparison), JSON.stringify(validators.comparison.errors)).toBe(true);
    expect(comparison.versions).toHaveLength(1);
    const ranked = structuredClone(comparison) as unknown as { figures: { ac_at_1: { tiers: Array<Record<string, unknown>> } } };
    ranked.figures.ac_at_1.tiers[0]!.rank = 1;
    expect(validators.comparison(ranked)).toBe(false);
  });

  it('labels two scorecards of one tool version apart', () => {
    const a = scorecard({ name: 'tool-a', version: '1.0' });
    const { comparison } = compare([{ file: 'a.json', value: a }, { file: 'b.json', value: a }], validators);
    expect(comparison.scorecards.map((s) => s.label)).toEqual(['tool-a 1.0', 'tool-a 1.0 (2)']);
  });

  it('compares held-out scorecards by their totals', () => {
    const a = scorecard({ name: 'tool-a', version: '1.0' }, 'held-out');
    const b = scorecard({ name: 'tool-b', version: '1.0' }, 'held-out');
    const { comparison } = compare([{ file: 'a.json', value: a }, { file: 'b.json', value: b }], validators);
    expect(comparison.dataset.kind).toBe('held-out');
    expect(refused(() => compare([{ file: 'a.json', value: a }, { file: 'p.json', value: scorecard({ name: 'tool-c', version: '1' }) }], validators)).message).toContain(
      'kind',
    );
  });

  it('orders versions as people write them', () => {
    expect(['1.10', '1.9', '1.9.1', '0.14', '2.0-beta'].sort(compareVersions)).toEqual(['0.14', '1.9', '1.9.1', '1.10', '2.0-beta']);
  });
});
