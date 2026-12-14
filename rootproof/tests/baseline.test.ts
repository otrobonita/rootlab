import { describe, expect, it } from 'vitest';
import { CLI_LIMITS } from '../src/core/archive.ts';
import { baselineAnswer, benjaminiHochberg, doubledRanks, rankComponents, spearman, spearmanP, upstreamOf } from '../src/core/baseline.ts';
import { prepareBlind } from '../src/core/blind.ts';
import type { Column, Tabular } from '../src/core/tabular.ts';
import { makeBundle, microFixture, validators } from './fixtures.ts';

// Spec §6.1 (SC-007). The figures are worked by hand.
const col = (name: string, component: string, values: Column['values']): Column => ({ name, component, kind: 'numeric', values });
/** Every component of the columns feeds the outcome's, unless `edges` are given. */
function table(y: Tabular['y'], columns: Column[], edges?: Tabular['otel_dag']['edges']): Tabular {
  const feeds = [...new Set(columns.map((c) => c.component))].filter((c) => c !== 'judge').map((cause) => ({ cause, effect: 'judge', count: y.length }));
  return {
    tabular_version: '0.2', bundle_id: '0123456789ab', target_outcome: 'judge.v=no', outcome_component: 'judge', flows: y.length, start_ms: y.map((_, i) => i), y, columns, otel_dag: { edges: edges ?? feeds },
  };
}
const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

describe('the statistics', () => {
  it('ranks ties by their mean', () => {
    // ranks 1, 2.5, 2.5, 4, doubled
    expect(doubledRanks([1, 5, 5, 9])).toEqual([2, 5, 5, 8]);
  });

  it("gives Spearman's rho with and without ties", () => {
    // no ties: 1 - 6 * (0 + 1 + 1 + 1 + 1) / (5 * 24) = 0.8
    expect(spearman([1, 2, 3, 4, 5], [1, 3, 2, 5, 4])).toBeCloseTo(0.8, 12);
    // ties: ranks 1, 2.5, 2.5, 4 against 1.5, 1.5, 3.5, 3.5: 3 / sqrt(4.5 * 4) = 0.7071
    expect(spearman([1, 5, 5, 9], [0, 0, 1, 1])).toBeCloseTo(Math.SQRT1_2, 12);
    expect(spearman([1, 2, 3], [3, 2, 1])).toBe(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it('gives the two-sided p-value of t', () => {
    // 2 degrees of freedom have a closed form: p = 1 - |rho|
    expect(spearmanP(0.8, 4)).toBeCloseTo(0.2, 12);
    // 1 degree of freedom: p = 1 - (2 / pi) * asin(|rho|)
    expect(spearmanP(0.5, 3)).toBeCloseTo(2 / 3, 12);
    // 4 degrees of freedom: p = 1 - (3 |rho| - |rho|^3) / 2
    expect(spearmanP(-0.5, 6)).toBeCloseTo(0.3125, 12);
    expect(spearmanP(0, 50)).toBeCloseTo(1, 12);
  });

  it('D-011: p is 0 at |rho| = 1, with nothing divided by 0', () => {
    expect(spearmanP(1, 10)).toBe(0);
    expect(spearmanP(-1, 10)).toBe(0);
  });

  it('adjusts by Benjamini-Hochberg, in the order given', () => {
    // sorted 0.01, 0.02, 0.03, 0.5: times 4/1, 4/2, 4/3, 4/4, then the least from the right
    const q = benjaminiHochberg([0.5, 0.01, 0.03, 0.02]);
    [0.5, 0.04, 0.04, 0.04].forEach((want, i) => expect(q[i]).toBeCloseTo(want, 12));
    expect(benjaminiHochberg([])).toEqual([]);
  });
});

describe('the method', () => {
  const y = times(60, (i) => (i % 2) as 0 | 1);
  const exact = col('tool:a.x', 'tool:a', times(60, (i) => (i % 2) * 10 + (i % 3)));

  it('finds a clear shift in one variable at 60 flows', () => {
    const answer = baselineAnswer(table(y, [exact, col('tool:b.x', 'tool:b', times(60, (i) => Math.floor(i / 2) % 5))]), 'v9');
    expect(answer).toMatchObject({ status: 'found', suspects: [{ component: 'tool:a', attribute: 'tool:a.x' }] });
    expect(answer.suspects).toHaveLength(1);
    expect(answer.tool).toEqual({
      name: 'rootproof-baseline-rank-corr',
      version: 'v9',
      settings: { method: 'spearman_abs_max', min_flow_traces: 10, alpha_fdr: 0.1, prior_mode: 'otel_dag', tabular_version: '0.2' },
    });
    expect(validators.answer(answer)).toBe(true);
  });

  it('finds nothing under 10 flows, with one outcome, or with no outcome', () => {
    const same = (n: number) => times(n, (i) => (i % 2) as 0 | 1);
    const status = (t: Tabular) => baselineAnswer(t, 'v').status;
    expect(status(table(same(9), [col('a.x', 'a', same(9))]))).toBe('nothing_found');
    expect(status(table(same(10), [col('a.x', 'a', same(10))]))).toBe('found');
    expect(status(table(times(60, () => 1), [exact]))).toBe('nothing_found');
    expect(status({ ...table(times(60, () => null), [exact]), outcome_component: null })).toBe('nothing_found');
  });

  it("leaves out the outcome's component and a column with fewer than 10 rows set", () => {
    const thin = col('a.x', 'a', times(60, (i) => (i < 9 ? i % 2 : null)));
    expect(rankComponents(table(y, [{ ...exact, component: 'judge' }, thin]))).toEqual([]);
  });

  it('D-014: tests only components with a path to the outcome, so a step after it cannot repeat it', () => {
    const edges = [
      { cause: 'tool:a', effect: 'agent:b', count: 60 },
      { cause: 'agent:b', effect: 'judge', count: 60 },
      { cause: 'judge', effect: 'agent:after', count: 60 },
      { cause: 'tool:aside', effect: 'agent:after', count: 60 },
    ];
    const t = table(y, [exact, col('agent:after.v', 'agent:after', [...y]), col('tool:aside.x', 'tool:aside', [...y])], edges);
    expect([...upstreamOf(t)].sort()).toEqual(['agent:b', 'tool:a']);
    expect(rankComponents(t).map((r) => r.component)).toEqual(['tool:a']);
    expect(baselineAnswer(table(y, [exact], []), 'v').status).toBe('nothing_found');
    expect(upstreamOf({ ...t, outcome_component: null }).size).toBe(0);
  });

  it('takes the strongest column of a component, then orders by strength, then by name', () => {
    const weak = col('tool:a.w', 'tool:a', times(60, (i) => (i < 12 ? 1 - (i % 2) : i % 2)));
    const ranked = rankComponents(table(y, [weak, col('tool:c.y', 'tool:c', [...y]), col('tool:b.z', 'tool:b', [...y]), col('tool:a.x', 'tool:a', [...weak.values])]));
    expect(ranked.map((r) => [r.component, r.column])).toEqual([['tool:b', 'tool:b.z'], ['tool:c', 'tool:c.y'], ['tool:a', 'tool:a.w']]);
  });

  it('answers with at most the 20 suspects an answer may hold', () => {
    const answer = baselineAnswer(table(y, times(25, (i) => col(`c${i}.x`, `c${i}`, [...y]))), 'v');
    expect(answer.suspects).toHaveLength(20);
    expect(validators.answer(answer)).toBe(true);
  });
});

describe('on the micro-fixture', () => {
  const statuses = (bundles: ReturnType<typeof microFixture>) => {
    const folder = prepareBlind({
      bundles: bundles.map((b) => ({ name: b.file, bytes: b.bytes })), indexText: null, projection: 'tabular', heldOut: false, allowAnnotated: false, validators, limits: CLI_LIMITS,
    });
    return bundles.map((b) => {
      const value = JSON.parse(folder.files.find((f) => f.path === `cases/${b.bundleId}/tabular.json`)!.content as string);
      expect(validators.tabular(value)).toBe(true);
      const answer = baselineAnswer(value, 'v');
      expect(validators.answer(answer)).toBe(true);
      return [answer.status, answer.suspects[0]?.component];
    });
  };

  it('finds nothing in the negative controls, and the planted shift in the others', () => {
    const fixture = microFixture();
    expect(statuses(fixture.filter((b) => b.origin === null))).toEqual([['nothing_found', undefined], ['nothing_found', undefined]]);
    for (const got of statuses(fixture.filter((b) => b.origin !== null))) expect(got).toEqual(['found', 'tool:lookup']);
  });

  it('finds nothing in a bundle of 8 flows', () => {
    expect(statuses([makeBundle({ template: 'credit', fault: 'stale_cache', seed: 1, traces: 8 })])).toEqual([['nothing_found', undefined]]);
  });
});
