import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { BUILTIN_PATCHES, getIndustryForScenario, getPresetsForIndustry, mustGetTemplate } from '../src/core/templates.ts';
import { validateBundle } from '../src/core/validator.ts';

describe('the healthcare template: medication order checking', () => {
  const presets = getPresetsForIndustry('healthcare');

  it('has a preset for each of the six faults that have one, all on the healthcare template', () => {
    expect(presets.map((p) => p.scenario.fault.type).sort()).toEqual(
      ['model_drift', 'policy_misconfig', 'poisoned_data', 'prompt_injection', 'stale_cache', 'tool_timeout'].sort(),
    );
    for (const p of presets) {
      expect(p.scenario.template, p.id).toBe('healthcare');
      expect(getIndustryForScenario(p.scenario), p.id).toBe('healthcare');
    }
  });

  it('every preset gives a valid bundle in the words of the hospital, with nothing from another template', () => {
    for (const p of presets) {
      const bundle = generateBundle({ ...p.scenario, size: { ...p.scenario.size, traces: 65 } }, p.scenario.seed ?? 1);
      const report = validateBundle(bundle);
      expect(report.findings.filter((f) => f.severity === 'error'), p.id).toEqual([]);
      const traces = bundle.files['traces.otlp.json'];
      expect(traces, p.id).toContain('clinical.dose_load_ratio');
      expect(traces, p.id).toContain('order.medication_order_id');
      expect(/"credit\.|"logistics\.|loan\.application_id|freight\.shipment_id|bureau|kyc/.test(traces), p.id).toBe(false);
      const key = JSON.parse(bundle.files['ground-truth.json']) as { target_outcome: string; chain: Array<{ step: string }>; affected_trace_ids: string[] };
      expect(key.target_outcome).toBe('dispensing_policy_agent.clinical.decision=deny');
      expect(key.chain.at(-1)?.step, p.id).toBe('dispensing_policy');
      expect(key.affected_trace_ids.length, p.id).toBeGreaterThan(0);
    }
  });

  it('no fault of the template releases an order: every symptom is a hold', () => {
    const template = mustGetTemplate('healthcare');
    expect(template.symptom.target_outcome.endsWith('decision=deny')).toBe(true);
    for (const fault of Object.values(template.faults)) {
      const last = fault.chain.at(-1) as { signal?: Record<string, unknown> };
      expect(last.signal?.['clinical.decision']).toBe('deny');
    }
  });

  it('the presets of the other industries are untouched', () => {
    expect(BUILTIN_PATCHES.filter((p) => p.industryId !== 'healthcare').every((p) => p.scenario.template !== 'healthcare')).toBe(true);
  });
});
