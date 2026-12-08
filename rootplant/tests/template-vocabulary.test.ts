import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario, mustGetTemplate } from '../src/core/templates.ts';
import type { FaultType, TemplateId } from '../src/core/types.ts';

/**
 * Each template speaks its own industry (RP-TPL-007). The engine has one model for every template, so a word of another
 * industry in a bundle can only come from a template's names or from engine code that was never made generic. This test
 * generates every fault of the freight and clinical templates and reads every file: none may carry the words of banking.
 */
const BANKING = /\b(bureau|kyc|income|affordab\w*|sanction\w*|applicant\w*|loan\w*|borrower\w*|credit\w*|dti|bank\w*|debt\w*)\b/i;
const FAULTS: FaultType[] = ['poisoned_data', 'stale_cache', 'model_drift', 'policy_misconfig', 'tool_timeout', 'prompt_injection', 'slow_dependency', 'context_bleed', 'duplicate_effect', 'handoff_race', 'lossy_handoff', 'contract_mismatch', 'misrouted_call', 'crossed_fields', 'partial_refresh', 'short_circuit', 'hot_swap', 'stand_in', 'renamed_setting', 'silent_refusal', 'reversed_grades', 'complement_ratio', 'paired_trigger', 'clipped_answer'];

describe('RP-TPL-007: each template speaks its own industry', () => {
  for (const template of ['logistics', 'healthcare'] as TemplateId[]) {
    it(`${template}: no bundle of any fault has a word of banking`, () => {
      for (const fault of FAULTS) {
        const base = createDefaultScenario(template, 4217);
        const hops = mustGetTemplate(template).faults[fault].chain.length;
        const scenario = { ...base, path_length: hops, fault: { ...base.fault, type: fault, origin: 'auto' } };
        const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-17T12:00:00.000Z', includeTwin: false });
        for (const [name, text] of Object.entries(bundle.files)) {
          const hit = text.match(BANKING);
          expect(hit, `${template} ${fault} ${name}`).toBeNull();
        }
      }
    });
  }

});
