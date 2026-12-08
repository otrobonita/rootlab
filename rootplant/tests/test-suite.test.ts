import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { defaultCreditCausalModel } from '../src/core/causal-model.ts';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import {
  SUITE_ARMS,
  baselineFamilies,
  buildTestSuite,
  checkBundle,
  correlationPanel,
  engineEdges,
  familyOf,
  judgeArm,
  pcStable,
  periodTable,
  scoreEdges,
  suiteScenario,
  traceRows,
} from '../src/core/test-suite.ts';
import type { VariableAnswerKey } from '../src/core/types.ts';

const base = { ...createDefaultScenario('credit', 4217), name: 'unit' };

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

function normalFrom(r: () => number) {
  return () => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
}

describe('Baselines on known graphs (RP-TST-005)', () => {
  const n = 96;
  const z = normalFrom(seeded(11));
  const noise = () => Array.from({ length: n }, () => z());

  it('PC keeps a chain and drops the skipped edge, which the panel flags', () => {
    const a = noise();
    const b = a.map((v) => v + z());
    const c = b.map((v) => v + z());
    const t = { columns: ['a', 'b', 'c'], values: [a, b, c] };
    const pc = pcStable(t).pairs.map((p) => p.join('-')).sort();
    expect(pc).toEqual(['a-b', 'b-c']);
    expect(correlationPanel(t).pairs.map((p) => [...p].sort().join('-'))).toContain('a-c');
  });

  it('PC orients a collider', () => {
    const a = noise();
    const b = noise();
    const c = a.map((v, i) => v + b[i] + z());
    const r = pcStable({ columns: ['a', 'b', 'c'], values: [a, b, c] });
    expect(r.directed.map((d) => d.join('>')).sort()).toEqual(['a>c', 'b>c']);
  });

  it('the panel flags nothing in independent noise', () => {
    expect(correlationPanel({ columns: ['a', 'b', 'c'], values: [noise(), noise(), noise()] }).pairs).toEqual([]);
  });
});

describe('One scorer (RP-TST-007, RP-TST-008)', () => {
  const key: VariableAnswerKey = {
    target_outcome: 'p.d=deny',
    variables: [],
    noise: [],
    edges: [
      { cause: 'a.x', effect: 'b.y', lag: 0 },
      { cause: 'b.y', effect: 'p.d', lag: 0 },
      { cause: 'b.y', effect: 'b.mirror', lag: 0, definitional: true },
    ],
  };

  it('counts true pairs, false pairs and direction, and a definitional relation neither way', () => {
    const s = scoreEdges(key, [['a.x', 'b.y'], ['a.x', 'p.d'], ['b.y', 'b.mirror']], [['b.y', 'a.x']]);
    expect(s.hits).toBe(1);
    expect(s.falsePairs).toEqual(['a.x|p.d']);
    expect(s.recall).toBe(0.5);
    expect(s.precision).toBe(0.5);
    expect(s.right).toBe(0);
    expect(s.oriented).toBe(1);
  });

  it('counts values computed from one another as related, however many steps apart', () => {
    const chain: VariableAnswerKey = { ...key, edges: [...key.edges, { cause: 'b.mirror', effect: 'b.second', lag: 0, definitional: true }] };
    expect(scoreEdges(chain, [['b.y', 'b.second']], []).falsePairs).toEqual([]);
  });

  it('maps an engine variable to its family and the outcome to the target, and only counts published edges', () => {
    expect(familyOf('p.d=deny.rate')).toBe('p.d');
    expect(familyOf('a.x.mean')).toBe('a.x');
    const r = engineEdges(key, [
      { from: 'b.y.mean', to: 'outcome.rate', kind: 'directed', status: 'promoted' },
      { from: 'a.x.mean', to: 'b.y.mean', kind: 'directed', status: 'proposed' },
      { from: 'a.x.mean', to: 'episode.completeness.mean', kind: 'directed', status: 'promoted' },
    ], []);
    expect(r.directed).toEqual([['b.y', 'p.d']]);
  });

  it('applies the written rule', () => {
    expect(judgeArm({ recall: 0.6, precision: 0.8, f1: 0.7, direction: 0.7 }, { f1: 0.6, direction: 0.5 })).toEqual({ outcome: 'holds', versusPc: 'beats' });
    expect(judgeArm({ recall: 0.5, precision: 0.9, f1: 0.65, direction: 0.9 }, { f1: 0.66, direction: 0.5 }).outcome).toBe('weakened');
    expect(judgeArm({ recall: 0.2, precision: 0.9, f1: 0.33, direction: 0.9 }, { f1: 0.7, direction: 0.5 })).toEqual({ outcome: 'fails', versusPc: 'worse' });
    expect(judgeArm({ recall: 0.9, precision: 0.9, f1: 0.9, direction: 0.7 }, { f1: 0.7, direction: 0.8 }).versusPc).toBe('worse');
  });
});

describe('Every arm gives data that can be judged (RP-TST-002..004)', () => {
  it('has the required arms', () => {
    expect(SUITE_ARMS.map((a) => a.id)).toEqual(['control', 'delay-1', 'delay-2', 'nonlinear', 'sparse', 'dropout', 'combined', 'inert', 'shuffled']);
  });

  for (const arm of SUITE_ARMS) {
    it(`${arm.id}: the checks pass`, () => {
      const scenario = suiteScenario(base, { ...arm, traces: Math.min(arm.traces, 700) }, 4217);
      const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: scenario.time_anchor });
      const key = bundle.groundTruth.variable_answer_key as VariableAnswerKey;
      const rows = traceRows(bundle.files['traces.otlp.json']);
      const table = periodTable(rows, baselineFamilies(key), 'loan_orchestrator.requests');
      const failed = checkBundle(bundle, arm, table, rows).filter((c) => !c.passed);
      expect(failed).toEqual([]);
    });
  }

  it('catches a duplicate: a check that cannot fail would prove nothing', () => {
    const scenario = suiteScenario(base, { ...SUITE_ARMS[0], traces: 400 }, 4217);
    const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: scenario.time_anchor });
    const x = [1, 2, 3, 4, 5, 6];
    const checks = checkBundle(bundle, SUITE_ARMS[0], { columns: ['a', 'b'], values: [x, x.map((v) => v * 2)] }, []);
    expect(checks.find((c) => c.name === 'no-duplicates')?.passed).toBe(false);
  });

  it('catches a replay without effect in an arm that should have one', () => {
    const inert = structuredClone(suiteScenario(base, { ...SUITE_ARMS[7], traces: 400 }, 4217));
    const bundle = generateBundle(inert, 4217, '0.4.0', { generatedAt: inert.time_anchor });
    const checks = checkBundle(bundle, SUITE_ARMS[0], { columns: [], values: [] }, []);
    expect(checks.find((c) => c.name === 'replay-effect')?.passed).toBe(false);
  });
});

describe('The suite as a file (RP-TST-001, RP-TST-006)', () => {
  const small = SUITE_ARMS.map((a) => ({ ...a, traces: 200 }));
  const arms = SUITE_ARMS.splice(0, SUITE_ARMS.length, ...small);
  const first = buildTestSuite(base, [4217]);
  const second = buildTestSuite(base, [4217]);
  SUITE_ARMS.splice(0, SUITE_ARMS.length, ...arms);

  it('gives the same bytes from the same scenario and seeds', () => {
    expect(Buffer.from(first.zipBytes).equals(Buffer.from(second.zipBytes))).toBe(true);
  });

  it('holds a bundle per arm, the expectations with hashes, and a manifest', () => {
    const z = unzipSync(first.zipBytes);
    expect(Object.keys(z).filter((f) => f.startsWith('bundles/'))).toHaveLength(9);
    const expectations = strFromU8(z['EXPECTATIONS.md']);
    expect(expectations).toContain('**Holds:**');
    expect(expectations).toContain('does not mean the engine works on real traffic');
    expect(expectations).toContain(first.entries[0].sha256);
    const manifest = JSON.parse(strFromU8(z['suite-manifest.json']));
    expect(manifest.bundles[0].checks.length).toBeGreaterThan(0);
  });

  it('uses the default model when the scenario has none, and the scenario model when it has one', () => {
    const own = defaultCreditCausalModel();
    own.fault.weight = 0.5;
    const s = suiteScenario({ ...base, causal_model: own }, SUITE_ARMS[0], 1);
    expect(s.causal_model?.fault.weight).toBe(0.5);
    expect(suiteScenario(base, SUITE_ARMS[0], 1).causal_model?.fault.weight).toBe(0.6);
  });
});
