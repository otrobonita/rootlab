import { describe, expect, it } from 'vitest';
import { causalModelProblems, defaultCreditCausalModel, evaluateCausalModel } from '../src/core/causal-model.ts';
import type { CausalFault, CausalModel } from '../src/core/types.ts';

// The kinds of intervention (specs/causal-world-plan.md, section 3): each changes the world in its own way, only in the flows of a
// fault window, only in the world and never in the replay, and the model's checks refuse what cannot be computed.

const N = 400;
// four sync runs, the middle two in a fault window; every flow reads the run i % 4
const runSeverity = [0, 1, 1, 0];
const traceRun = Array.from({ length: N }, (_, i) => i % 4);
const tracePeriod = Array.from({ length: N }, () => 0);
const inWindow = (i: number) => traceRun[i] === 1 || traceRun[i] === 2;

const model = (fault: Partial<CausalFault>): CausalModel => ({
  period_seconds: 900,
  nodes: [
    { id: 'a', component: 'step_a', attribute: 'x.a', scale: 'linear', base: 0, noise: 1, round: 6 },
    { id: 'c', component: 'step_c', attribute: 'x.c', scale: 'linear', base: 0, noise: 1, round: 6 },
    { id: 'b', component: 'step_b', attribute: 'x.b', scale: 'linear', base: 0, noise: 0.1, round: 6 },
    { id: 'decision', component: 'step_d', attribute: 'x.decision', scale: 'bernoulli', base: 0, noise: 0 },
  ],
  edges: [
    { cause: 'a', effect: 'b', weight: 1, kind: 'linear' },
    { cause: 'b', effect: 'decision', weight: 3, kind: 'linear' },
  ],
  fault: { node: 'b', weight: 5, shape: 'step', read_delay_periods: 0, ...fault },
});

const run = (m: CausalModel) => {
  const input = { model: m, seed: 4217, runSeverity, tracePeriod, traceRun, periods: 1, outcomeNode: 'decision' };
  return { world: evaluateCausalModel(input, false, 'x.decision=1', 7), twin: evaluateCausalModel(input, true, 'x.decision=1', 7) };
};
const b = (r: ReturnType<typeof run>['world']) => Array.from(r.values.b);
const a = (r: ReturnType<typeof run>['world']) => Array.from(r.values.a);
const c = (r: ReturnType<typeof run>['world']) => Array.from(r.values.c);

describe('the kinds of intervention', () => {
  it('shifts a node of the flows in the fault window only, and the replay is untouched', () => {
    const { world, twin } = run(model({}));
    for (let i = 0; i < N; i++) {
      const d = b(world)[i] - b(twin)[i];
      if (inWindow(i)) expect(d).toBeCloseTo(5, 5);
      else expect(d).toBe(0);
    }
    expect(world.flipped.length).toBeGreaterThan(0);
    expect(world.flipped.every(inWindow)).toBe(true);
    expect(twin.flipped).toEqual([]);
  });

  it('repeats: multiplies the value', () => {
    const { world, twin } = run(model({ kind: 'repeat', factor: 3 }));
    for (let i = 0; i < N; i++) expect(b(world)[i]).toBeCloseTo(inWindow(i) ? 3 * b(twin)[i] : b(twin)[i], 4);
  });

  it('rewires: the effect reads another cause, or none when the edge is cut', () => {
    const swapped = run(model({ kind: 'rewire', edge: { cause: 'a', effect: 'b' }, to: 'c' }));
    const cut = run(model({ kind: 'rewire', edge: { cause: 'a', effect: 'b' } }));
    for (let i = 0; i < N; i++) {
      if (!inWindow(i)) continue;
      expect(b(swapped.world)[i] - b(swapped.twin)[i]).toBeCloseTo(c(swapped.world)[i] - a(swapped.world)[i], 4);
      expect(b(cut.world)[i] - b(cut.twin)[i]).toBeCloseTo(-a(cut.world)[i], 4);
    }
  });

  it('drops: the effect gets the fallback instead of the value', () => {
    const { world, twin } = run(model({ kind: 'drop', edge: { cause: 'a', effect: 'b' }, fallback: 2 }));
    for (let i = 0; i < N; i++) if (inWindow(i)) expect(b(world)[i] - b(twin)[i]).toBeCloseTo(2 - a(world)[i], 4);
  });

  it('reads stale: the effect reads the value of an earlier flow', () => {
    const { world, twin } = run(model({ kind: 'stale', edge: { cause: 'a', effect: 'b' }, lag: 2 }));
    for (let i = 2; i < N; i++) if (inWindow(i)) expect(b(world)[i] - b(twin)[i]).toBeCloseTo(a(world)[i - 2] - a(world)[i], 4);
  });

  it('acts only where its conditions hold: an interaction of two ordinary conditions', () => {
    const { world, twin } = run(model({ when: [{ node: 'c', above: 0 }, { node: 'a', below: 0.5 }] }));
    let reached = 0;
    for (let i = 0; i < N; i++) {
      const d = b(world)[i] - b(twin)[i];
      const meets = inWindow(i) && c(world)[i] > 0 && a(world)[i] < 0.5;
      expect(Math.abs(d) > 1e-9).toBe(meets);
      if (meets) reached++;
    }
    // each condition alone is common, and the two together are not rare
    expect(reached).toBeGreaterThan(N / 2 / 5);
    expect(reached).toBeLessThan(N / 2);
  });

  it('reaches only its share of the flows in the window, from a stream of its own', () => {
    const { world, twin } = run(model({ share: 0.3 }));
    const reached = Array.from({ length: N }, (_, i) => i).filter((i) => inWindow(i) && Math.abs(b(world)[i] - b(twin)[i]) > 1e-9).length;
    expect(reached / (N / 2)).toBeGreaterThan(0.2);
    expect(reached / (N / 2)).toBeLessThan(0.4);
    // the same seed gives the same flows
    expect(run(model({ share: 0.3 })).world.flipped).toEqual(world.flipped);
  });
});

describe('the checks of an intervention', () => {
  const problems = (fault: Partial<CausalFault>) => causalModelProblems(model(fault));

  it('takes every kind when it is complete', () => {
    for (const f of [{}, { kind: 'repeat' as const }, { kind: 'rewire' as const, edge: { cause: 'a', effect: 'b' }, to: 'c' }, { kind: 'drop' as const, edge: { cause: 'a', effect: 'b' } }, { kind: 'stale' as const, edge: { cause: 'a', effect: 'b' }, lag: 1 }, { share: 0.5, when: [{ node: 'c', above: 0 }] }]) {
      expect(problems(f), JSON.stringify(f)).toEqual([]);
    }
  });

  it('refuses what cannot be computed, each with its reason', () => {
    expect(problems({ kind: 'drop' })).toEqual(['A drop needs "edge", an edge of the model.']);
    expect(problems({ kind: 'rewire', node: 'decision', edge: { cause: 'a', effect: 'b' } })[0]).toMatch(/must be "b"/);
    expect(problems({ kind: 'rewire', edge: { cause: 'a', effect: 'b' }, to: 'decision' })[0]).toMatch(/depends on "b"/);
    expect(problems({ kind: 'stale', edge: { cause: 'a', effect: 'b' }, lag: 0 })[0]).toMatch(/lag/);
    expect(problems({ edge: { cause: 'a', effect: 'b' } })[0]).toMatch(/acts on a node, not on an edge/);
    expect(problems({ when: [{ node: 'decision', above: 0 }] })[0]).toMatch(/cannot depend on "b"/);
    expect(problems({ when: [{ node: 'nowhere', above: 0 }] })[0]).toMatch(/unknown node/);
    expect(problems({ share: 1.5 })[0]).toMatch(/share/);
  });

  it('keeps the fault of a sync node a plain shift, as the credit model has it', () => {
    const credit = defaultCreditCausalModel();
    expect(causalModelProblems(credit)).toEqual([]);
    expect(causalModelProblems({ ...credit, fault: { ...credit.fault, share: 0.5 } })[0]).toMatch(/only be a shift/);
  });
});
