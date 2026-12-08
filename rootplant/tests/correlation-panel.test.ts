import { describe, expect, it } from 'vitest';
import { nodesBetween } from '../src/core/causal-model.ts';
import { catalogueTypes, causalModelOf } from '../src/core/fault-catalogue.ts';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario, mustGetTemplate } from '../src/core/templates.ts';
import type { FaultType, Scenario, TemplateId } from '../src/core/types.ts';
import { correlationRanking } from './support/correlation-panel.ts';

// RP-GEN-067, step 4 of specs/causal-world-plan.md: a world must defeat a correlation panel. Over the catalogue of a world, the
// panel names a distractor first (a step off every path from the fault to the outcome) in at least DISTRACTOR_FIRST of the
// bundles, and the fault's own step first in at most CAUSE_FIRST. If it does not, the world has too few distractors.

const DISTRACTOR_FIRST = 0.4;
const CAUSE_FIRST = 0.25;

for (const templateId of ['credit', 'logistics', 'healthcare'] as TemplateId[]) {
  describe(`the ${templateId} world against a correlation panel (RP-GEN-067)`, () => {
    it('the panel names a distractor first often, and the fault’s own step first seldom', () => {
      const template = mustGetTemplate(templateId);
      const count = { cause: 0, path: 0, distractor: 0, total: 0 };
      for (const type of catalogueTypes(templateId) as FaultType[]) {
        const base = createDefaultScenario(templateId, 4217);
        const scenario: Scenario = {
          ...base,
          fault: { ...base.fault, type, origin: template.faults[type].root.origin },
          path_length: template.faults[type].chain.length,
          size: { ...base.size, traces: 400 },
          signals: ['traces'],
        };
        const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-27T00:00:00.000Z' });
        if (!bundle.groundTruth.root_cause) continue;
        const model = causalModelOf(scenario)!;
        const onPath = new Set(nodesBetween(model, model.fault.node, 'decision').map((n) => n.component));
        const faultStep = model.nodes.find((n) => n.id === model.fault.node)!.component;
        const top = correlationRanking(bundle, template)[0]?.component;
        count.total += 1;
        if (top === faultStep) count.cause += 1;
        else if (onPath.has(top)) count.path += 1;
        else count.distractor += 1;
      }
      expect(count.total).toBeGreaterThanOrEqual(20);
      expect(count.distractor / count.total, JSON.stringify(count)).toBeGreaterThanOrEqual(DISTRACTOR_FIRST);
      expect(count.cause / count.total, JSON.stringify(count)).toBeLessThanOrEqual(CAUSE_FIRST);
    }, 120000);
  });
}
