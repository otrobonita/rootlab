import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultCreditCausalModel } from '../src/core/causal-model.ts';
import { generateBundle } from '../src/core/generator.ts';
import { sha256Hex } from '../src/core/hash.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { FaultType, Scenario } from '../src/core/types.ts';

/**
 * The bytes a scenario gives are a promise (RP-NFR-001): the same scenario and seed give the same bundle. This test
 * holds the SHA-256 of every file of a grid of bundles, so a change to the generator that is meant to change nothing
 * can prove it. A change that is meant to change the output records new hashes, in the same commit, and says why:
 *   UPDATE_BUNDLE_HASHES=1 npx vitest run tests/bundle-hashes.test.ts
 */
const FIXTURE = resolve(process.cwd(), 'tests/fixtures/bundle-hashes.json');
const GENERATED_AT = '2026-11-17T12:00:00.000Z';
const FAULTS: Array<{ type: FaultType; dist: number }> = [
  { type: 'poisoned_data', dist: 4 },
  { type: 'stale_cache', dist: 2 },
  { type: 'model_drift', dist: 2 },
  { type: 'policy_misconfig', dist: 1 },
  { type: 'tool_timeout', dist: 3 },
  { type: 'prompt_injection', dist: 2 },
  { type: 'slow_dependency', dist: 2 },
  { type: 'context_bleed', dist: 2 },
  { type: 'duplicate_effect', dist: 1 },
  { type: 'handoff_race', dist: 2 },
  { type: 'lossy_handoff', dist: 1 },
  { type: 'contract_mismatch', dist: 1 },
  { type: 'misrouted_call', dist: 1 },
  { type: 'crossed_fields', dist: 3 },
  { type: 'partial_refresh', dist: 4 },
  { type: 'short_circuit', dist: 1 },
  { type: 'hot_swap', dist: 1 },
  { type: 'stand_in', dist: 4 },
  { type: 'renamed_setting', dist: 1 },
  { type: 'silent_refusal', dist: 1 },
  { type: 'reversed_grades', dist: 2 },
  { type: 'complement_ratio', dist: 1 },
  { type: 'paired_trigger', dist: 1 },
  { type: 'clipped_answer', dist: 1 },
];
const SEEDS = [7, 1024, 4217];
const TEMPLATES = ['credit', 'logistics', 'healthcare'] as const;

function hashesOf(scenario: Scenario, seed: number): Record<string, string> {
  const bundle = generateBundle(scenario, seed, '0.4.0', { generatedAt: GENERATED_AT, includeTwin: false });
  return Object.fromEntries(Object.keys(bundle.files).sort().map((name) => [name, sha256Hex(bundle.files[name])]));
}

function grid(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const template of TEMPLATES) {
    for (const fault of FAULTS) {
      for (const seed of SEEDS) {
        for (const mode of ['blind', 'annotated'] as const) {
          const base = createDefaultScenario(template, seed);
          const scenario: Scenario = {
            ...base,
            // the legacy grid: the bundles as they were made before the causal world became the default (RP-SCN-058)
            generation: 'legacy',
            size: { ...base.size, traces: 65, window: 'PT6H' },
            signals: ['traces', 'logs', 'metrics'],
            fault: { type: fault.type, origin: 'auto', at: 'auto', blast_radius: 0.3 },
            path_length: fault.dist,
            annotation_mode: mode,
          };
          out[`${template}/${fault.type}/${seed}/${mode}`] = hashesOf(scenario, seed);
        }
      }
    }
  }
  // the default scenario of each template as it is (a causal world), the same in legacy, and the credit scenario with its causal model
  for (const template of TEMPLATES) {
    out[`${template}/default/4217`] = hashesOf(createDefaultScenario(template, 4217), 4217);
    out[`${template}/default-legacy/4217`] = hashesOf({ ...createDefaultScenario(template, 4217), generation: 'legacy' }, 4217);
  }
  // the causal grid: every fault type of every template's world, at one seed
  for (const template of TEMPLATES) {
    for (const fault of FAULTS) {
      const base = createDefaultScenario(template, 4217);
      const scenario: Scenario = {
        ...base,
        size: { ...base.size, traces: 65, window: 'PT6H' },
        signals: ['traces', 'logs', 'metrics'],
        fault: { type: fault.type, origin: 'auto', at: 'auto', blast_radius: 0.3 },
        path_length: fault.dist,
      };
      out[`causal/${template}/${fault.type}/4217`] = hashesOf(scenario, 4217);
    }
  }
  const withModel = { ...createDefaultScenario('credit', 4217), causal_model: defaultCreditCausalModel() } as Scenario;
  out['credit/causal-model/4217'] = hashesOf(withModel, 4217);
  return out;
}

describe('the bytes of a bundle do not change by accident (RP-NFR-001)', () => {
  it('every file of the grid of bundles has the recorded SHA-256', () => {
    const now = grid();
    if (process.env.UPDATE_BUNDLE_HASHES === '1' || !existsSync(FIXTURE)) {
      writeFileSync(FIXTURE, `${JSON.stringify(now, null, 1)}\n`);
    }
    const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, Record<string, string>>;
    expect(Object.keys(now).sort()).toEqual(Object.keys(recorded).sort());
    for (const key of Object.keys(recorded)) expect(now[key], key).toEqual(recorded[key]);
  }, 240000);
});
