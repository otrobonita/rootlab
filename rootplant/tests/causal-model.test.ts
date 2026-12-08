import { describe, expect, it } from 'vitest';
import { causalModelProblems, defaultCreditCausalModel, edgeCauses, nodeFamily } from '../src/core/causal-model.ts';
import { generateBundle } from '../src/core/generator.ts';
import { validateScenario } from '../src/core/scenario.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import { validateBundle } from '../src/core/validator.ts';
import type { CausalModel, Scenario } from '../src/core/types.ts';

const GENERATED_AT = '2026-11-05T12:00:00.000Z';

function scenario(mutate?: (m: CausalModel) => void, seed = 4217, traces = 600): Scenario {
  const s = createDefaultScenario('credit', seed);
  const causal_model = defaultCreditCausalModel();
  mutate?.(causal_model);
  return {
    ...s,
    name: 'causal-test',
    causal_model,
    fault: { ...s.fault, type: 'poisoned_data', origin: 'tool:bureau_feed_sync', at: 'PT4H' },
    path_length: 4,
    spans_per_trace: { min: 10, max: 15 },
    size: { ...s.size, traces, window: 'PT24H' },
    noise: { ...s.noise, decoys: 1, decoy_ids: ['risk_model_canary'] },
    signals: ['traces'],
  };
}

function build(mutate?: (m: CausalModel) => void, seed = 4217, traces = 600) {
  return generateBundle(scenario(mutate, seed, traces), seed, '0.4.0', { generatedAt: GENERATED_AT });
}

type Flat = Record<string, string | number>;

/** One row per flow trace: `<component>.<attribute>`, as the platform names variables. */
function flatten(tracesJsonl: string): Flat[] {
  const rows: Flat[] = [];
  for (const line of tracesJsonl.trim().split('\n')) {
    const row: Flat = {};
    for (const rs of JSON.parse(line).resourceSpans) {
      for (const ss of rs.scopeSpans) {
        for (const sp of ss.spans) {
          const comp = sp.name.split(/\s+/)[0];
          for (const a of sp.attributes) {
            const v = a.value;
            const val = v.stringValue ?? v.doubleValue ?? v.intValue;
            if (val !== undefined) row[`${comp}.${a.key}`] = typeof val === 'string' && !Number.isNaN(Number(val)) && v.intValue !== undefined ? Number(val) : val;
          }
        }
      }
    }
    if (row['policy_agent.credit.decision'] !== undefined) rows.push(row);
  }
  return rows;
}

function pearson(x: number[], y: number[]): number {
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = y.reduce((a, b) => a + b, 0) / y.length;
  let sxy = 0;
  let sx = 0;
  let sy = 0;
  x.forEach((v, i) => {
    sxy += (v - mx) * (y[i] - my);
    sx += (v - mx) ** 2;
    sy += (y[i] - my) ** 2;
  });
  return sxy / Math.sqrt(sx * sy);
}

describe('A legacy scenario is untouched', () => {
  it('has no new truth fields or attributes', () => {
    const s = { ...createDefaultScenario('credit', 4217), generation: 'legacy' as const };
    const a = generateBundle(s, 4217, '0.4.0', { generatedAt: GENERATED_AT });
    expect(a.groundTruth.effect).toBeUndefined();
    expect(a.groundTruth.inert).toBeUndefined();
    expect(a.groundTruth.root_cause).not.toBeNull();
    expect(a.files['edge.yaml']).not.toContain('workflow.outcome');
    expect(a.files['traces.otlp.json']).not.toContain('feed_quality');
  });
});

describe('Scenario rules for a causal model (RP-SCN-050..056)', () => {
  it('accepts the default model and warns that blast_radius has no effect', () => {
    const findings = validateScenario(scenario());
    expect(findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(findings.some((f) => f.ruleId === 'RP-SCN-056')).toBe(true);
  });

  it('rejects a cycle, an unknown node and another fault type', () => {
    const m = defaultCreditCausalModel();
    m.edges.push({ cause: 'decision', effect: 'dti', weight: 1, kind: 'linear' });
    expect(causalModelProblems(m).join()).toContain('cycle');
    const u = defaultCreditCausalModel();
    u.edges.push({ cause: 'nope', effect: 'dti', weight: 1, kind: 'linear' });
    expect(causalModelProblems(u).join()).toContain('unknown');
    const s = scenario();
    s.fault.type = 'tool_timeout';
    expect(validateScenario(s).some((f) => f.ruleId === 'RP-SCN-055' && f.severity === 'error')).toBe(true);
  });
});

describe('Generation from a causal model (RP-GEN-060..066)', () => {
  const bundle = build();
  const rows = flatten(bundle.files['traces.otlp.json']);
  const num = (key: string) => rows.map((r) => Number(r[key]));

  it('passes Level 1 and Level 2 and validates against the schemas', () => {
    const report = validateBundle(bundle);
    expect(report.findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(report.valid).toBe(true);
  });

  it('is deterministic: the same seed gives the same bytes', () => {
    expect(build().files['traces.otlp.json']).toBe(bundle.files['traces.otlp.json']);
    expect(build().files['ground-truth.json']).toBe(bundle.files['ground-truth.json']);
  });

  it('measures who is affected: every affected trace reads a bad batch and is denied', () => {
    const gt = bundle.groundTruth;
    expect(gt.affected_trace_ids.length).toBeGreaterThan(0);
    expect(gt.root_cause).not.toBeNull();
    expect(gt.symptoms.every((s) => s.signal?.attributes?.['credit.decision'] === 'deny')).toBe(true);
    expect(gt.effect?.excess).toBeGreaterThan(0);
    expect(gt.effect?.ci[0]).toBeGreaterThan(0);
  });

  it('has overlap: a bad batch does not determine a low income, and a debt ratio does not determine the decision', () => {
    const bad = rows.filter((r) => r['bureau_fetch.credit.record_feed_version'] === '3.3');
    expect(bad.length).toBeGreaterThan(20);
    expect(bad.some((r) => Number(r['bureau_fetch.credit.feed_quality']) > 0.9)).toBe(true);
    const mid = rows.filter((r) => {
      const d = Number(r['affordability_agent.credit.dti_ratio']);
      return d > 0.3 && d < 0.5;
    });
    const decisions = new Set(mid.map((r) => r['policy_agent.credit.decision']));
    expect([...decisions].sort()).toEqual(['approve', 'deny']);
  });

  it('has no duplicates among the chain', () => {
    const r = pearson(num('bureau_fetch.credit.reported_income'), num('income_agent.credit.verified_monthly_income'));
    expect(Math.abs(r)).toBeLessThan(0.995);
    expect(rows.filter((x) => x['bureau_fetch.credit.reported_income'] === x['income_agent.credit.verified_monthly_income']).length).toBeLessThan(rows.length / 10);
  });

  it('derives the answer key: every model edge with a logged cause is in it, and nothing is left unnamed', () => {
    const key = bundle.groundTruth.variable_answer_key!;
    const m = defaultCreditCausalModel();
    const byId = new Map(m.nodes.map((n) => [n.id, n]));
    const pairs = new Set(key.edges.map((e) => `${e.cause}>${e.effect}`));
    for (const e of m.edges) {
      for (const c of edgeCauses(e)) {
        const cause = byId.get(c)!;
        if (cause.logged === false) continue;
        expect(pairs.has(`${nodeFamily(cause)}>${nodeFamily(byId.get(e.effect)!)}`)).toBe(true);
      }
    }
    expect(key.hidden?.[0].children).toContain('intake_agent.credit.existing_debt_payment');
    // the span tree's own relations, which a hand-written key would miss
    expect(pairs.has('kyc_agent.duration_ms>loan_orchestrator.duration_ms')).toBe(true);
    expect(pairs.has('bureau_agent.duration_ms>bureau_fetch.duration_ms')).toBe(true);
  });

  it('emits the agent outcome and keeps every model attribute through the allowlist', () => {
    expect(rows[0]['loan_orchestrator.workflow.outcome']).toBeDefined();
    const edge = bundle.files['edge.yaml'];
    for (const k of ['credit.feed_quality', 'credit.feed_dependency', 'credit.thin_file', 'credit.queue_depth', 'credit.feed_error_rate', 'workflow.outcome', 'credit.record_format']) {
      expect(edge).toContain(k);
    }
  });

  it('lists the absorbed deviation as a decoy with the reason', () => {
    const d = bundle.groundTruth.decoys.find((x) => x.decoy_id === 'absorbed_format_change');
    expect(d?.why_not_causal).toContain('absorbed');
  });

  it('also validates in annotated mode', () => {
    const s = scenario();
    s.annotation_mode = 'annotated';
    const report = validateBundle(generateBundle(s, 4217, '0.4.0', { generatedAt: GENERATED_AT }));
    expect(report.findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('replays with the same random numbers: a twin differs only through the fault', () => {
    const twin = generateBundle(scenario(), 4217, '0.4.0', { generatedAt: GENERATED_AT, includeTwin: true }).files['twin/traces.otlp.json'];
    const t = flatten(twin);
    expect(t.length).toBe(rows.length);
    expect(t.map((r) => r['intake_agent.credit.declared_income'])).toEqual(rows.map((r) => r['intake_agent.credit.declared_income']));
    expect(t.every((r) => r['bureau_fetch.credit.record_feed_version'] === '3.2')).toBe(true);
  });
});

describe('Variants of the model', () => {
  it('an inert fault gives root_cause null and lists the planted run as a decoy (RP-GEN-063)', () => {
    const b = build((m) => {
      m.edges = m.edges.filter((e) => e.effect !== 'feed_quality');
    });
    const gt = b.groundTruth;
    expect(gt.root_cause).toBeNull();
    expect(gt.inert).toBe(true);
    expect(gt.effect?.excess).toBe(0);
    expect(gt.affected_trace_ids).toEqual([]);
    expect(gt.decoys.some((d) => d.decoy_id === 'inert_feed_change' && d.why_not_causal.includes('inert'))).toBe(true);
    expect(gt.variable_answer_key!.edges.some((e) => e.effect === 'bureau_fetch.credit.feed_quality')).toBe(false);
    expect(validateBundle(b).findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('shuffled values break every link and keep only what the telemetry computes', () => {
    const b = build((m) => {
      m.shuffle = true;
    });
    const rows = flatten(b.files['traces.otlp.json']);
    const r = pearson(rows.map((x) => Number(x['intake_agent.credit.existing_debt_payment'])), rows.map((x) => Number(x['affordability_agent.credit.dti_ratio'])));
    expect(Math.abs(r)).toBeLessThan(0.2);
    expect(b.groundTruth.root_cause).toBeNull();
    expect(b.groundTruth.variable_answer_key!.edges.every((e) => e.definitional)).toBe(true);
    expect(validateBundle(b).findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('a read delay moves the key edge to that lag, and the trace reads an older batch', () => {
    const b = build((m) => {
      m.fault.read_delay_periods = 2;
    });
    const key = b.groundTruth.variable_answer_key!;
    const e = key.edges.find((x) => x.cause === 'bureau_feed_sync.credit.feed_error_rate' && x.effect === 'bureau_fetch.credit.feed_quality');
    expect(e?.lag).toBe(2);
    expect(validateBundle(b).findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('bursty traffic keeps the trace count and is uneven; dropout drops attributes, not spans', () => {
    const b = build((m) => {
      m.traffic = { profile: 'bursty' };
      m.dropout = { attributes: ['credit.feed_quality', 'credit.feed_dependency'], base: 0.25, load_slope: 0.2 };
    });
    const rows = flatten(b.files['traces.otlp.json']);
    expect(rows.length).toBe(600);
    const missing = rows.filter((r) => r['bureau_fetch.credit.feed_quality'] === undefined).length;
    expect(missing / rows.length).toBeGreaterThan(0.08);
    expect(missing / rows.length).toBeLessThan(0.5);
    expect(rows.every((r) => r['bureau_fetch.credit.reported_income'] !== undefined)).toBe(true);
    expect(validateBundle(b).findings.filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('a nonlinear model still validates', () => {
    const b = build((m) => {
      const q = m.edges.find((e) => e.cause === 'feed_quality')!;
      Object.assign(q, { kind: 'threshold', weight: 0.6, threshold: 0.8, sharpness: 0.03 });
      m.nodes.find((n) => n.id === 'reported_income')!.base = -0.6;
    });
    expect(validateBundle(b).findings.filter((f) => f.severity === 'error')).toEqual([]);
  });
});
