import { describe, expect, it } from 'vitest';
import { causalModelOf } from '../src/core/fault-catalogue.ts';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { ExportTraceServiceRequest, FaultType, TemplateDefinition, TemplateId } from '../src/core/types.ts';

/**
 * What a person reads in a template is what the generator writes (RP-TPL-005): every service, every step and every
 * attribute of the template's own namespace in a generated bundle is declared in the template file.
 */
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

function declaredAttributes(t: TemplateDefinition): Set<string> {
  const keys = new Set<string>();
  const add = (attrs: unknown): void => { if (attrs && typeof attrs === 'object') for (const k of Object.keys(attrs)) keys.add(k); };
  const flow = t.flow as unknown as { root?: { attributes?: unknown }; closing?: { attributes?: unknown }; steps: Array<{ attributes?: unknown; children?: Array<{ attributes?: unknown }> }> };
  add(flow.root?.attributes); add(flow.closing?.attributes);
  for (const step of flow.steps) { add(step.attributes); for (const child of step.children ?? []) add(child.attributes); }
  for (const sync of t.sync_flows as unknown as Array<{ attributes?: unknown }>) add(sync.attributes);
  // the domain names the keys the model writes; a value that looks like a key of this template is one
  for (const value of Object.values(t.domain)) if (typeof value === 'string' && value.includes('.')) keys.add(value);
  return keys;
}

describe('a bundle holds only what its template declares (RP-TPL-005)', () => {
  for (const [id, template] of Object.entries(INSTALLED_TEMPLATES) as Array<[TemplateId, TemplateDefinition]>) {
    it(`${id}: services, steps and the template's own attributes`, () => {
      const prefix = `${String(template.domain.prefix)}.`;
      const declared = declaredAttributes(template);
      const services = new Set(template.agents.map((a) => a.service));
      const steps = new Set(template.flow.steps.map((s) => s.id));
      const undeclared = new Set<string>();
      for (const fault of FAULTS) {
        const base = createDefaultScenario(id, 1024);
        const scenario = { ...base, size: { ...base.size, traces: 65, window: 'PT6H' }, fault: { type: fault.type, origin: 'auto', at: 'auto', blast_radius: 0.3 }, path_length: fault.dist };
        const bundle = generateBundle(scenario, 1024);
        // a causal bundle also holds the values of its world, which the world declares (RP-TPL-005)
        const world = causalModelOf(scenario);
        const ownKeys = new Set([...declared, ...(world?.nodes.map((n) => n.attribute) ?? []), ...(world?.absorbed_deviation ? [`${prefix}record_format`] : [])]);
        for (const line of bundle.files['traces.otlp.json'].split('\n')) {
          if (!line.trim()) continue;
          for (const rs of (JSON.parse(line) as ExportTraceServiceRequest).resourceSpans ?? []) {
            const service = rs.resource?.attributes?.find((a) => a.key === 'service.name')?.value.stringValue ?? '';
            if (!services.has(service)) undeclared.add(`service ${service}`);
            for (const ss of rs.scopeSpans ?? []) for (const span of ss.spans ?? []) {
              for (const attr of span.attributes ?? []) if (attr.key.startsWith(prefix) && !ownKeys.has(attr.key)) undeclared.add(`attribute ${attr.key}`);
            }
          }
        }
        const key = JSON.parse(bundle.files['ground-truth.json']) as { chain: Array<{ step?: string; service?: string }>; symptoms: Array<{ step?: string }> };
        for (const hop of key.chain) {
          if (hop.step && !steps.has(hop.step)) undeclared.add(`step ${hop.step}`);
          if (hop.service && !services.has(hop.service)) undeclared.add(`service ${hop.service}`);
        }
        for (const symptom of key.symptoms) if (symptom.step && !steps.has(symptom.step)) undeclared.add(`step ${symptom.step}`);
      }
      expect([...undeclared].sort()).toEqual([]);
    }, 60000);
  }
});
