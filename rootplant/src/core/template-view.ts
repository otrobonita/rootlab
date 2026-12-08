/**
 * The readable form of a template (RP-UX-080). A pure model: no page, no markup. The Template window draws it, and the
 * tests read it. Every line is taken from the template itself, so what a person reads is what generates.
 */

import type { TemplateDefinition } from './types.ts';

export interface TemplateViewHop {
  n: number;
  step: string;
  mechanism: string;
  crossTrace: boolean;
  signal: string;
  effect: string;
}

export interface TemplateViewFault {
  id: string;
  origin: string;
  event: string | null;
  scope: string;
  note: string | null;
  hops: TemplateViewHop[];
}

export interface TemplateView {
  id: string;
  name: string;
  description: string;
  riskClass: string;
  organization: string;
  agents: Array<{ id: string; service: string; role: string }>;
  tools: Array<{ id: string; owner: string; kind: string }>;
  steps: Array<{ n: number; id: string; agent: string; required: boolean; condition: string | null; rule: string | null; children: string[] }>;
  syncs: Array<{ id: string; agent: string; cadence: string }>;
  symptom: { step: string; outcome: string; observable: string };
  limits: { maxRatio: number; minGrade: string };
  reasonCodes: Array<{ code: string; meaning: string }>;
  faults: TemplateViewFault[];
  decoys: Array<{ id: string; description: string; whyNot: string }>;
}

/** A signal as a person reads it: `key = value, key = value`. */
export function describeSignal(signal: Record<string, unknown> | undefined): string {
  return Object.entries(signal ?? {})
    .map(([key, value]) => `${key} = ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(', ');
}

export function buildTemplateView(tpl: TemplateDefinition): TemplateView {
  return {
    id: tpl.id,
    name: tpl.name,
    description: tpl.description,
    riskClass: tpl.risk_class,
    organization: `${tpl.organization.name} (${tpl.organization.deployment_environment})`,
    agents: tpl.agents.map((a) => ({ id: a.id, service: a.service, role: a.role })),
    tools: tpl.tools.map((t) => ({ id: t.id, owner: t.owner, kind: t.kind })),
    steps: tpl.flow.steps.map((s) => ({
      n: s.n,
      id: s.id,
      agent: s.agent,
      required: s.required,
      condition: s.when ?? null,
      rule: s.rule ?? null,
      children: s.children.map((c) => `${c.span} (${Math.round(c.probability * 100)} %)`),
    })),
    syncs: tpl.sync_flows.map((f) => ({ id: f.id, agent: f.agent, cadence: f.cadence })),
    symptom: { step: tpl.symptom.at_step, outcome: tpl.symptom.target_outcome, observable: tpl.symptom.observable },
    limits: { maxRatio: tpl.policy_defaults.max_ratio, minGrade: tpl.policy_defaults.min_grade },
    reasonCodes: Object.entries(tpl.reason_codes).map(([code, meaning]) => ({ code, meaning })),
    faults: Object.entries(tpl.faults).map(([id, f]) => ({
      id,
      origin: f.root.origin,
      event: f.root.domain_event,
      scope: f.effect_scope,
      note: f.note ?? null,
      hops: f.chain.map((h, i) => ({
        n: i + 1,
        step: h.step,
        mechanism: h.mechanism,
        crossTrace: h.cross_trace === true,
        signal: describeSignal(h.signal),
        effect: h.effect,
      })),
    })),
    decoys: tpl.decoys.map((d) => ({ id: d.id, description: d.description, whyNot: d.why_not_causal })),
  };
}
