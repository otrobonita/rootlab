import { describe, expect, it } from 'vitest';
import { PLANTED_AS, summarizeCatalog } from '../src/core/catalog.ts';
import { createDefaultScenario } from '../src/core/templates.ts';

describe('known causal vulnerabilities for a scenario', () => {
  it('counts the catalog and marks the one the scenario plants', () => {
    const scenario = createDefaultScenario('credit', 4217);
    const summary = summarizeCatalog(scenario);
    expect(summary.total).toBeGreaterThan(20);
    expect(summary.planted.map((f) => f.id)).toEqual([PLANTED_AS[scenario.fault.type]]);
    expect(summary.notPlanted).toBe(summary.total - 1);
  });

  it('maps every Rootplant fault type to a catalog item that exists', () => {
    const scenario = createDefaultScenario('credit', 4217);
    for (const [faultType, id] of Object.entries(PLANTED_AS)) {
      const scenarioWithFault = { ...scenario, fault: { ...scenario.fault, type: faultType as never } };
      expect(summarizeCatalog(scenarioWithFault).planted.map((f) => f.id)).toEqual([id]);
    }
  });
});
