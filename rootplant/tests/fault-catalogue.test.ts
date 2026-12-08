import { describe, expect, it } from 'vitest';
import { causalModelProblems, nodeFamily } from '../src/core/causal-model.ts';
import { CREDIT_FAULT_CATALOGUE, causalModelForFault, catalogueTypes, isFlowFault } from '../src/core/fault-catalogue.ts';
import { generateBundle } from '../src/core/generator.ts';
import { validateScenario } from '../src/core/scenario.ts';
import { createDefaultScenario, mustGetTemplate } from '../src/core/templates.ts';
import { validateBundle } from '../src/core/validator.ts';
import type { FaultType, Scenario, TemplateId } from '../src/core/types.ts';

// Step 1b of specs/causal-world-plan.md: each catalogued credit fault type is an intervention on the world, and its answer
// key follows from the replay: affected traces exist, and the root is the span of the node the intervention acts on.

const GENERATED_AT = '2026-11-05T12:00:00.000Z';
const template = mustGetTemplate('credit');
const derivedTypes = catalogueTypes('credit').filter((t) => t !== 'poisoned_data');
const flowTypes = derivedTypes.filter((t) => isFlowFault(causalModelForFault('credit', t)!));
const syncTypes = derivedTypes.filter((t) => !flowTypes.includes(t));

function scenario(type: FaultType, traces: number, seed = 4217, templateId: TemplateId = 'credit'): Scenario {
  const s = createDefaultScenario(templateId, seed);
  const tpl = mustGetTemplate(templateId);
  return {
    ...s,
    name: `catalogue-${type}`,
    causal_model: causalModelForFault(templateId, type) ?? undefined,
    fault: { ...s.fault, type, origin: tpl.faults[type].root.origin, at: 'PT4H' },
    path_length: tpl.faults[type].chain.length,
    spans_per_trace: { min: 10, max: 15 },
    size: { ...s.size, traces, window: 'PT24H' },
    signals: ['traces'],
  };
}

const build = (type: FaultType, traces: number, seed = 4217) =>
  generateBundle(scenario(type, traces, seed), seed, '0.4.0', { generatedAt: GENERATED_AT });

describe('the credit fault catalogue', () => {
  it('has an entry for every kind of intervention, each on a node of the flows', () => {
    const kinds = new Set(flowTypes.map((t) => CREDIT_FAULT_CATALOGUE[t]?.kind ?? 'shift'));
    expect([...kinds].sort()).toEqual(['drop', 'repeat', 'rewire', 'shift', 'stale']);
    expect(flowTypes.some((t) => (CREDIT_FAULT_CATALOGUE[t]?.when ?? []).length > 0)).toBe(true);
    for (const t of flowTypes) expect(isFlowFault(causalModelForFault('credit', t)!), t).toBe(true);
    expect(isFlowFault(causalModelForFault('credit', 'poisoned_data')!)).toBe(false);
    // every credit fault type of the template is catalogued, and the sync types act on a sync run of the template
    expect(catalogueTypes('credit').sort()).toEqual(Object.keys(template.faults).sort());
    const syncIds = new Set(template.sync_flows.map((s) => s.id));
    for (const t of syncTypes) {
      const m = causalModelForFault('credit', t)!;
      expect(syncIds.has(m.nodes.find((n) => n.id === m.fault.node)!.component), t).toBe(true);
    }
  });

  it('takes a catalogued type, and refuses an uncatalogued one or a fault on the wrong level', () => {
    for (const t of derivedTypes) expect(validateScenario(scenario(t, 60)).filter((f) => f.severity === 'error'), t).toEqual([]);
    // a credit world under another template's name is refused: its fault acts on values that template does not have
    const other = { ...scenario('tool_timeout', 60), template: 'nowhere' } as unknown as Scenario;
    expect(validateScenario(other).some((f) => f.ruleId === 'RP-SCN-055')).toBe(true);
    const wrong = scenario('tool_timeout', 60);
    wrong.causal_model = causalModelForFault('credit', 'poisoned_data') ?? undefined;
    expect(validateScenario(wrong).some((f) => f.ruleId === 'RP-SCN-055')).toBe(true);
  });

  for (const type of syncTypes) {
    it(`${type}: the replay finds affected traces at 60 and 400 flows, and the root is the run of the sync flow`, () => {
      const model = causalModelForFault('credit', type)!;
      const node = model.nodes.find((n) => n.id === model.fault.node)!;
      for (const traces of [60, 400]) {
        const bundle = build(type, traces);
        const gt = bundle.groundTruth;
        expect(gt.affected_trace_ids.length, `${type} at ${traces}`).toBeGreaterThan(0);
        const root = gt.root_cause!;
        expect(root.origin).toBe(`tool:${node.component}`);
        expect(Object.keys(root.signal.attributes ?? {})).toEqual([node.attribute]);
        expect(gt.affected_trace_ids).not.toContain(root.traceId);
        expect(gt.chain[0]?.cross_trace).toBe(true);
        expect(gt.chain.at(-1)?.step).toBe(template.flow.steps[6].id);
        expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error'), `${type} at ${traces}`).toEqual([]);
      }
    });
  }

  for (const type of flowTypes) {
    it(`${type}: the replay finds affected traces at 60 and 400 flows, and the root is the intervened node`, () => {
      const model = causalModelForFault('credit', type)!;
      const node = model.nodes.find((n) => n.id === model.fault.node)!;
      for (const traces of [60, 400]) {
        const bundle = build(type, traces);
        const gt = bundle.groundTruth;
        expect(gt.affected_trace_ids.length, `${type} at ${traces}`).toBeGreaterThan(0);
        expect(gt.inert).toBeUndefined();
        const root = gt.root_cause!;
        if (node.attribute === 'duration_ms') expect(root.signal.duration_ms).toBeGreaterThan(0);
        else expect(Object.keys(root.signal.attributes ?? {})).toEqual([node.attribute]);
        expect(root.origin).toMatch(new RegExp(`:${node.component}$`));
        // the chain ends at the decision, and no hop is the root's span
        expect(gt.chain.length).toBeGreaterThan(0);
        expect(gt.chain.at(-1)?.step).toBe(template.flow.steps[6].id);
        expect(gt.chain.every((h) => h.spanId !== root.spanId)).toBe(true);
        // the answer key is the model's: the intervened node is one of its variables
        expect(gt.variable_answer_key?.variables).toContain(nodeFamily(node));
        expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error'), `${type} at ${traces}`).toEqual([]);
      }
    });
  }

  it('is deterministic, and its replay differs from the world', () => {
    const a = build('duplicate_effect', 200);
    expect(build('duplicate_effect', 200).groundTruth).toEqual(a.groundTruth);
    const withTwin = generateBundle(scenario('duplicate_effect', 200), 4217, '0.4.0', { generatedAt: GENERATED_AT, includeTwin: true });
    expect(withTwin.files['twin/traces.otlp.json']).toBeDefined();
    expect(withTwin.files['twin/traces.otlp.json']).not.toEqual(withTwin.files['traces.otlp.json']);
  });
});

// Step 2: the worlds of logistics and healthcare, the credit world in each template's own terms.
for (const templateId of ['logistics', 'healthcare'] as TemplateId[]) {
  describe(`the ${templateId} world`, () => {
    const tpl = mustGetTemplate(templateId);
    const prefix = String((tpl.domain as Record<string, unknown>).prefix);

    it('catalogues every fault type, in the terms of the template', () => {
      expect(catalogueTypes(templateId).sort()).toEqual(Object.keys(tpl.faults).sort());
      const agents = new Set([...tpl.flow.steps.map((s) => s.agent), tpl.flow.root.span.split(' ')[0]]);
      const tools = new Set(tpl.flow.steps.flatMap((s) => s.children.map((c) => c.span.split(' ')[0])));
      const syncs = new Set(tpl.sync_flows.map((s) => s.id));
      for (const type of catalogueTypes(templateId)) {
        const m = causalModelForFault(templateId, type)!;
        expect(causalModelProblems(m), type).toEqual([]);
        for (const n of m.nodes) {
          expect(agents.has(n.component) || tools.has(n.component) || syncs.has(n.component), `${type}: ${n.component}`).toBe(true);
          if (n.logged !== false && n.attribute !== 'duration_ms' && n.attribute !== 'requests') expect(n.attribute.startsWith(`${prefix}.`), `${type}: ${n.attribute}`).toBe(true);
        }
        // what a span or the answer key shows is in the template's terms; the model's node ids are its own and never shown
        const shown = JSON.stringify(m.nodes.map((n) => [n.component, n.logged === false ? n.id : n.attribute]));
        expect(shown, type).not.toMatch(/credit.|market_stress|loan_|bureau_/);
      }
    });

    for (const type of catalogueTypes(templateId)) {
      it(`${type}: the replay finds affected traces at 60 and 400 flows, and the bundle validates`, () => {
        const model = causalModelForFault(templateId, type)!;
        const node = model.nodes.find((n) => n.id === model.fault.node)!;
        // poisoned_data is the weakest fault of the world, and at 60 flows it may reach no decision: an inert bundle (RP-GEN-063)
        for (const traces of type === 'poisoned_data' ? [400] : [60, 400]) {
          const bundle = generateBundle(scenario(type, traces, 4217, templateId), 4217, '0.4.0', { generatedAt: GENERATED_AT });
          const gt = bundle.groundTruth;
          expect(gt.affected_trace_ids.length, `${type} at ${traces}`).toBeGreaterThan(0);
          if (type !== 'poisoned_data') {
            const root = gt.root_cause!;
            if (node.attribute === 'duration_ms') expect(root.signal.duration_ms).toBeGreaterThan(0);
            else expect(Object.keys(root.signal.attributes ?? {})).toEqual([node.attribute]);
            expect(gt.chain.at(-1)?.step).toBe(tpl.flow.steps[6].id);
          }
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error'), `${type} at ${traces}`).toEqual([]);
        }
      });
    }
  });
}
