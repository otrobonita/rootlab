import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { ExportTraceServiceRequest, FaultType } from '../src/core/types.ts';

// The platform scores a dataset against variable_answer_key by variable name, and it names a variable by its component
// (causalagent/services/ordinance/ordinance/otlp.py `parse`): the resource's service.name (hyphens to underscores) when that
// service emits one kind of span, else the span name's first token (the template's step id). A key that names a
// step the template does not have (the credit template's bureau_fetch inside a logistics bundle) scores a found
// edge as missed. Every prefix the key uses must be a component the platform will derive from the traces.

function ordinanceComponents(tracesJsonl: string): Set<string> {
  const perService = new Map<string, Set<string>>();
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const doc = JSON.parse(line) as ExportTraceServiceRequest;
    for (const rs of doc.resourceSpans ?? []) {
      const service = String(
        rs.resource?.attributes?.find((a) => a.key === 'service.name')?.value.stringValue ?? 'unknown',
      ).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
      const ops = perService.get(service) ?? new Set<string>();
      for (const ss of rs.scopeSpans ?? []) {
        for (const sp of ss.spans ?? []) {
          ops.add((sp.name ?? '').split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
        }
      }
      perService.set(service, ops);
    }
  }
  const out = new Set<string>();
  for (const [service, ops] of perService) {
    if (ops.size > 1) for (const op of ops) out.add(op);
    else out.add(service);
  }
  return out;
}

const FAULTS: FaultType[] = ['poisoned_data', 'stale_cache', 'model_drift', 'policy_misconfig', 'tool_timeout', 'prompt_injection', 'slow_dependency', 'context_bleed', 'duplicate_effect', 'handoff_race', 'lossy_handoff', 'contract_mismatch', 'misrouted_call', 'crossed_fields', 'partial_refresh', 'short_circuit', 'hot_swap', 'stand_in', 'renamed_setting', 'silent_refusal', 'reversed_grades', 'complement_ratio', 'paired_trigger', 'clipped_answer'];

describe('variable_answer_key names the components the platform derives from the traces', () => {
  for (const template of ['credit', 'logistics', 'healthcare'] as const) {
    for (const fault of FAULTS) {
      it(`${template} / ${fault}`, () => {
        const base = createDefaultScenario(template, 4217);
        const scenario = {
          ...base,
          size: { agents: 8, traces: 60, window: 'PT6H' },
          fault: { ...base.fault, type: fault, origin: 'auto' },
          path_length: fault === 'poisoned_data' || fault === 'partial_refresh' || fault === 'stand_in' ? 4 : fault === 'tool_timeout' || fault === 'crossed_fields' ? 3 : fault === 'policy_misconfig' || fault === 'duplicate_effect' || fault === 'lossy_handoff' || fault === 'contract_mismatch' || fault === 'misrouted_call' || fault === 'short_circuit' || fault === 'hot_swap' || fault === 'renamed_setting' || fault === 'silent_refusal' || fault === 'complement_ratio' || fault === 'paired_trigger' || fault === 'clipped_answer' ? 1 : 2,
        };
        const bundle = generateBundle(scenario, 4217, '0.4.0', { generatedAt: '2026-11-03T00:00:00Z' });
        const components = ordinanceComponents(bundle.files['traces.otlp.json']);
        const key = bundle.groundTruth.variable_answer_key;
        expect(key).toBeDefined();
        if (!key) return;
        const prefixes = new Set<string>();
        for (const e of key.edges) for (const v of [e.cause, e.effect]) prefixes.add(v.split('.')[0]);
        for (const v of key.variables) prefixes.add(v.split('.')[0]);
        for (const p of prefixes) {
          expect(components, `${p} is not a component the platform derives from the ${template} traces`).toContain(p);
        }
      });
    }
  }
});
