/**
 * The fault catalogue of the credit world (specs/causal-world-plan.md, section 3; RP-SCN-055): a fault type is an
 * intervention on the causal model, not a pattern written into the spans. The generator runs the world with the
 * intervention and without it, and the answer key follows from the difference (RP-GEN-060..064).
 *
 * An entry acts on a node of the flows, or shifts a value of a sync run that the flows read. `poisoned_data` stays the shift
 * of the feed's error rate that the model was built with.
 */

import { defaultCreditCausalModel } from './causal-model.ts';
import { mustGetTemplate } from './templates.ts';
import type { CausalFault, CausalModel, FaultType, Scenario, TemplateDefinition, TemplateId } from './types.ts';

const LN = Math.log;

/** A part of the credit world that only some fault types need: nodes and edges added to a copy of the model. */
type Extension = (m: CausalModel) => void;

const node = (m: CausalModel, id: string) => m.nodes.find((n) => n.id === id) as CausalModel['nodes'][number];

/** The identity check: the quality of the documents the intake agent reads, and the mismatch the KYC agent finds. */
const withIdentityCheck: Extension = (m) => {
  m.nodes.push(
    { id: 'document_quality', component: 'intake_agent', attribute: 'credit.document_quality', scale: 'linear', base: 0.9, noise: 0.05, min: 0, max: 1, round: 3 },
    { id: 'identity_mismatch', component: 'kyc_agent', attribute: 'credit.identity_mismatch', scale: 'linear', base: 0.9, noise: 0.03, min: 0, max: 1, round: 3 },
  );
  m.edges.push(
    { cause: 'document_quality', effect: 'identity_mismatch', weight: -0.9, kind: 'linear' },
    { cause: 'identity_mismatch', effect: 'decision', weight: 6, kind: 'linear' },
  );
  // a healthy mismatch is about 0.09: the decision's base takes it back, so that a healthy case is decided as before
  node(m, 'decision').base -= 6 * 0.09;
};

/** The answer of the risk agent's model: a score needs an answer of some length; a short one leaves the score at its floor. */
const withRiskAnswer: Extension = (m) => {
  m.nodes.push({ id: 'risk_answer_tokens', component: 'risk_agent', attribute: 'credit.risk_answer_tokens', scale: 'log', base: LN(110), noise: 0.2, min: 1, round: 0 });
  m.edges.push({ cause: 'risk_answer_tokens', effect: 'risk_score', weight: 300, kind: 'threshold', threshold: LN(40), sharpness: 0.15 });
  node(m, 'risk_score').base -= 300;
};

/** The time of the bureau's fetch: past the case's time budget, the risk agent scores at its floor. */
const withFetchTime: Extension = (m) => {
  m.nodes.push({ id: 'fetch_ms', component: 'bureau_fetch', attribute: 'duration_ms', scale: 'log', base: LN(180), noise: 0.25, min: 40, round: 0 });
  m.edges.push({ cause: 'fetch_ms', effect: 'risk_score', weight: -250, kind: 'threshold', threshold: LN(3000), sharpness: 0.1 });
};

/** A value of a sync run that the flows read: the policy deploy, the model release, the sanctions list, the feed. */
const syncValue = (id: string, component: string, attribute: string, noise: number, extra: Partial<CausalModel['nodes'][number]> = {}) =>
  ({ id, component, attribute, scale: 'linear', base: 0, noise, level: 'sync', round: 4, ...extra }) as CausalModel['nodes'][number];

/** How strict the deployed policy is: every case it decides reads it. */
const withPolicyStrictness: Extension = (m) => {
  m.nodes.push(syncValue('policy_strictness', 'policy_config_deploy', 'credit.policy_strictness', 0.03));
  m.edges.push({ cause: 'policy_strictness', effect: 'decision', weight: 5, kind: 'linear' });
};

/** The band table of the deployed policy: its limit for the longest term acts only on a case of that term. */
const withTermBand: Extension = (m) => {
  m.nodes.push(
    syncValue('band_limit_shift', 'policy_config_deploy', 'credit.band_limit_shift', 0.02),
    { id: 'longest_term', component: 'intake_agent', attribute: 'credit.longest_term', scale: 'bernoulli', base: -1.4, noise: 0 },
  );
  m.edges.push({ cause: 'band_limit_shift', effect: 'decision', weight: 6, kind: 'interaction', with: 'longest_term' });
};

/** The released score model's penalty: every case it scores reads it. A value of a sync run is never negative. */
const withModelPenalty: Extension = (m) => {
  m.nodes.push(syncValue('score_penalty', 'score_model_release', 'credit.score_penalty', 2, { round: 1 }));
  m.edges.push({ cause: 'score_penalty', effect: 'risk_score', weight: -1, kind: 'linear' });
  // a healthy penalty is about 1.6 points (the mean of a half-normal of 2): the score's base takes it back
  node(m, 'risk_score').base += 1.6;
};

/** The grade order of the released model: its shards; a reversed order acts only on the cases of one shard. */
const withGradeOrder: Extension = (m) => {
  m.nodes.push(
    syncValue('grade_order_shift', 'score_model_release', 'credit.grade_order_shift', 0.01),
    { id: 'model_shard', component: 'risk_agent', attribute: 'credit.model_shard', scale: 'bernoulli', base: -1.1, noise: 0 },
  );
  m.edges.push({ cause: 'grade_order_shift', effect: 'risk_score', weight: -500, kind: 'interaction', with: 'model_shard' });
};

/** The age of the sanctions list: a stale list keeps names that were removed, and the KYC agent matches them. */
const withSanctionsAge: Extension = (m) => {
  m.nodes.push(
    syncValue('sanctions_list_age_h', 'sanctions_list_sync', 'credit.sanctions_list_age_h', 0.5, { base: 2, min: 0, round: 1 }),
    { id: 'sanctions_match', component: 'kyc_agent', attribute: 'credit.sanctions_match_score', scale: 'linear', base: 0.05, noise: 0.02, min: 0, max: 1, round: 3 },
  );
  m.edges.push(
    { cause: 'sanctions_list_age_h', effect: 'sanctions_match', weight: 0.02, kind: 'linear' },
    { cause: 'sanctions_match', effect: 'decision', weight: 6, kind: 'linear' },
  );
  node(m, 'decision').base -= 6 * 0.09;
};

/** The share of the feed batch a run did not load: a missing record gives the fetch an empty income. */
const withFeedGaps: Extension = (m) => {
  m.nodes.push(syncValue('feed_missing_share', 'bureau_feed_sync', 'credit.feed_missing_share', 0.005, { base: 0.01, min: 0, max: 1 }));
  m.edges.push({ cause: 'feed_missing_share', effect: 'reported_income', weight: -3, kind: 'linear' });
  node(m, 'reported_income').base += 0.03;
};

/** The parts of the world a type needs beyond the credit model. */
const CREDIT_EXTENSIONS: Partial<Record<FaultType, Extension[]>> = {
  context_bleed: [withIdentityCheck],
  lossy_handoff: [withIdentityCheck],
  misrouted_call: [withIdentityCheck],
  silent_refusal: [withRiskAnswer],
  clipped_answer: [withRiskAnswer],
  slow_dependency: [withFetchTime],
  policy_misconfig: [withPolicyStrictness],
  hot_swap: [withPolicyStrictness],
  renamed_setting: [withPolicyStrictness],
  paired_trigger: [withTermBand],
  model_drift: [withModelPenalty],
  reversed_grades: [withGradeOrder],
  stale_cache: [withSanctionsAge],
  partial_refresh: [withFeedGaps],
};

const STEP = { shape: 'step', read_delay_periods: 0 } as const;

/** The intervention of each catalogued credit fault type. */
export const CREDIT_FAULT_CATALOGUE: Partial<Record<FaultType, CausalFault>> = {
  poisoned_data: defaultCreditCausalModel().fault,
  // the verification tool gives no answer, and the income agent falls back to a low default income
  tool_timeout: { ...STEP, kind: 'drop', node: 'verified_income', edge: { cause: 'reported_income', effect: 'verified_income' }, fallback: LN(1000), weight: 1, share: 0.35 },
  // a hidden instruction in an uploaded document inflates the debt the intake agent reads
  prompt_injection: { ...STEP, kind: 'shift', node: 'existing_debt', weight: 1.2, share: 0.3 },
  // the affordability step runs twice, and the debt ratio it writes doubles
  duplicate_effect: { ...STEP, kind: 'repeat', node: 'dti', factor: 2, weight: 1, share: 0.5 },
  // the income agent reads the reported income of the case before
  handoff_race: { ...STEP, kind: 'stale', node: 'verified_income', edge: { cause: 'reported_income', effect: 'verified_income' }, lag: 1, weight: 1 },
  // the income field is filled from the debt field
  crossed_fields: { ...STEP, kind: 'rewire', node: 'reported_income', edge: { cause: 'declared_income', effect: 'reported_income' }, to: 'existing_debt', weight: 1, share: 0.4 },
  // the risk agent stops before it reads the bureau score
  short_circuit: { ...STEP, kind: 'drop', node: 'risk_score', edge: { cause: 'bureau_score', effect: 'risk_score' }, fallback: 0, weight: 1, share: 0.3 },
  // the debt ratio is computed wrongly, and only for a thin credit file
  complement_ratio: { ...STEP, kind: 'shift', node: 'dti', weight: 1.5, when: [{ node: 'thin_file', equals: 1 }] },
  // the bureau's fetch answers without an error, but past the time the case has
  slow_dependency: { ...STEP, kind: 'shift', node: 'fetch_ms', weight: 3.3, share: 0.3 },
  // the intake agent carries data of another case, and the identity check fails
  context_bleed: { ...STEP, kind: 'shift', node: 'identity_mismatch', weight: 0.7, share: 0.3 },
  // the documents do not reach the KYC agent, which checks against a default
  lossy_handoff: { ...STEP, kind: 'drop', node: 'identity_mismatch', edge: { cause: 'document_quality', effect: 'identity_mismatch' }, fallback: 0.2, weight: 1, share: 0.35 },
  // the KYC call is served by another environment, whose directory does not hold the case
  misrouted_call: { ...STEP, kind: 'rewire', node: 'identity_mismatch', edge: { cause: 'document_quality', effect: 'identity_mismatch' }, weight: 1, share: 0.25 },
  // the risk agent reads the debt ratio under another contract: it gets the income in its place
  contract_mismatch: { ...STEP, kind: 'rewire', node: 'risk_score', edge: { cause: 'dti', effect: 'risk_score' }, to: 'verified_income', weight: 1, share: 0.25 },
  // the risk agent's model declines to answer
  silent_refusal: { ...STEP, kind: 'shift', node: 'risk_answer_tokens', weight: -3.5, share: 0.3 },
  // the model's answer is cut off by the output limit
  clipped_answer: { ...STEP, kind: 'repeat', node: 'risk_answer_tokens', factor: 0.2, weight: 1, share: 0.3 },
  // the bureau's fetch answers with one sample record for every case it serves
  stand_in: { ...STEP, kind: 'drop', node: 'reported_income', edge: { cause: 'declared_income', effect: 'reported_income' }, fallback: LN(9000), weight: 1, share: 0.3 },
  // Faults of a sync run: every flow that reads the run is decided with it.
  // a policy is deployed with a limit far too strict
  policy_misconfig: { ...STEP, node: 'policy_strictness', weight: 0.6 },
  // a policy reload leaves the instances without rules for one window
  hot_swap: { shape: 'intermittent', on_periods: [4, 8], off_periods: [60, 90], read_delay_periods: 0, node: 'policy_strictness', weight: 2 },
  // the limit is written under a new name, and the policy agent applies its stricter built-in limit
  renamed_setting: { ...STEP, node: 'policy_strictness', weight: 0.4 },
  // the band of the longest term holds a far lower limit: only a case of that term, under this deploy, is affected
  paired_trigger: { ...STEP, node: 'band_limit_shift', weight: 1 },
  // a released model scores every case lower
  model_drift: { ...STEP, node: 'score_penalty', weight: 150 },
  // a released model's shard has its grade order reversed: only the cases of that shard are affected
  reversed_grades: { ...STEP, node: 'grade_order_shift', weight: 1 },
  // the sanctions list stops refreshing, and keeps names that were removed
  stale_cache: { ...STEP, node: 'sanctions_list_age_h', weight: 25 },
  // a feed run loads a part of its batch
  partial_refresh: { shape: 'intermittent', on_periods: [2, 5], off_periods: [8, 16], read_delay_periods: 0, node: 'feed_missing_share', weight: 0.6 },
};

/**
 * The worlds of the other templates (step 2 of the plan). The templates have the same eight steps by design (RP-TPL-002), so
 * a world is the credit world in the template's own terms: its agents, tools, sync flows and attribute names, its own
 * names for the values the template has no key for and for the hidden common cause, and amounts on the scale of its domain.
 */
interface WorldTerms {
  /** The template's names for the model's values that the template has no key for, by the credit name without its prefix. */
  names: Record<string, string>;
  /** The hidden common cause, which no span shows. */
  hidden: string;
  /** The middle of the domain's declared amount, against the credit world's 45000. */
  amount: number;
}

const WORLDS: Partial<Record<TemplateId, WorldTerms>> = {
  logistics: {
    hidden: 'port_congestion',
    amount: 420,
    names: {
      thin_file: 'remote_origin',
      feed_dependency: 'corridor_feed_dependency',
      feed_quality: 'corridor_feed_quality',
      queue_depth: 'dispatch_queue_depth',
      document_quality: 'manifest_quality',
      identity_mismatch: 'origin_mismatch',
      risk_answer_tokens: 'eta_answer_tokens',
      policy_strictness: 'sla_strictness',
      band_limit_shift: 'leg_band_shift',
      longest_term: 'longest_route',
      score_penalty: 'eta_penalty',
      sanctions_list_age_h: 'customs_list_age_h',
      sanctions_match_score: 'embargo_match_score',
      follow_up_minutes: 'claim_handling_minutes',
    },
  },
  healthcare: {
    hidden: 'ward_acuity',
    amount: 2200,
    names: {
      thin_file: 'sparse_history',
      feed_dependency: 'formulary_feed_dependency',
      feed_quality: 'formulary_feed_quality',
      queue_depth: 'order_queue_depth',
      document_quality: 'referral_quality',
      identity_mismatch: 'patient_mismatch',
      risk_answer_tokens: 'safety_answer_tokens',
      policy_strictness: 'dispensing_strictness',
      band_limit_shift: 'dose_band_shift',
      longest_term: 'highest_frequency',
      score_penalty: 'safety_penalty',
      sanctions_list_age_h: 'interaction_list_age_h',
      sanctions_match_score: 'interaction_match_score',
      follow_up_minutes: 'pharmacist_follow_up_minutes',
    },
  },
};

const CREDIT_AMOUNT = 45000;
/** Nodes and fallbacks on the scale of the declared amount: moved to the domain's scale with the amount. */
const AMOUNT_NODES = ['declared_income', 'existing_debt'];
const AMOUNT_FALLBACK_EDGES = ['declared_income>reported_income', 'reported_income>verified_income'];

/** The credit world's names, by the template's role for each: steps, tools, sync flows and domain keys. */
function rolesOf(template: TemplateDefinition): Map<string, string> {
  const domain = (template.domain ?? {}) as Record<string, unknown>;
  const out = new Map<string, string>();
  template.flow.steps.forEach((step, i) => out.set(`step:${i}`, step.agent));
  out.set('root', template.flow.root.span.trim().split(/\s+/)[0]);
  for (const [k, v] of Object.entries((domain.flow_tools ?? {}) as Record<string, string>)) out.set(`tool:${k}`, v);
  for (const [k, v] of Object.entries(domain)) if (typeof v === 'string' && (k.endsWith('_key') || /^sync_\w+_id$/.test(k))) out.set(k, v);
  return out;
}

/** The credit model put in the terms of another template. */
function inTermsOf(model: CausalModel, templateId: TemplateId): CausalModel {
  const terms = WORLDS[templateId];
  if (!terms) return model;
  const credit = rolesOf(mustGetTemplate('credit'));
  const target = rolesOf(mustGetTemplate(templateId));
  const prefix = String((mustGetTemplate(templateId).domain as Record<string, unknown>).prefix);
  // a credit name to the template's name, through the role both hold
  const rename = new Map<string, string>();
  for (const [role, name] of credit) if (target.has(role)) rename.set(name, target.get(role) as string);
  const attribute = (a: string): string => {
    if (rename.has(a)) return rename.get(a) as string;
    if (!a.startsWith('credit.')) return a;
    const bare = a.slice('credit.'.length);
    return `${prefix}.${terms.names[bare] ?? bare}`;
  };
  const id = (x: string) => (x === 'market_stress' ? terms.hidden : x);
  const shift = Math.log(terms.amount / CREDIT_AMOUNT);
  const out = structuredClone(model);
  for (const n of out.nodes) {
    if (AMOUNT_NODES.includes(n.id)) n.base += shift;
    n.id = id(n.id);
    n.component = rename.get(n.component) ?? n.component;
    n.attribute = n.id === terms.hidden ? terms.hidden : attribute(n.attribute);
  }
  for (const e of out.edges) {
    e.cause = id(e.cause);
    e.effect = id(e.effect);
    if (e.with) e.with = id(e.with);
  }
  const f = out.fault;
  if (f.edge && f.fallback !== undefined && AMOUNT_FALLBACK_EDGES.includes(`${f.edge.cause}>${f.edge.effect}`)) f.fallback += shift;
  if (f.to) f.to = id(f.to);
  for (const c of f.when ?? []) c.node = id(c.node);
  return out;
}

/** The fault types of a template that the causal world can generate. */
export function catalogueTypes(template: string): FaultType[] {
  return template === 'credit' || template in WORLDS ? (Object.keys(CREDIT_FAULT_CATALOGUE) as FaultType[]) : [];
}

/** The world of a template with the intervention of a catalogued fault type, or null when the type is not catalogued. */
export function causalModelForFault(template: string, type: FaultType): CausalModel | null {
  const fault = catalogueTypes(template).includes(type) ? CREDIT_FAULT_CATALOGUE[type] : undefined;
  if (!fault) return null;
  const model: CausalModel = { ...defaultCreditCausalModel(), fault: structuredClone(fault) };
  for (const extend of CREDIT_EXTENSIONS[type] ?? []) extend(model);
  return inTermsOf(model, template as TemplateId);
}

/**
 * The model a scenario is generated from (RP-SCN-058): its own `causal_model`, or the world of its template and fault type,
 * or none for a legacy generation or a type the catalogue does not have.
 */
export function causalModelOf(scenario: Pick<Scenario, 'generation' | 'causal_model' | 'template' | 'fault'>): CausalModel | null {
  if (scenario.causal_model) return scenario.causal_model;
  if (scenario.generation === 'legacy') return null;
  return causalModelForFault(scenario.template, scenario.fault.type);
}

/** Whether a fault acts on the flows rather than on a sync run or a period: its root is then a span of the flow. */
export function isFlowFault(model: CausalModel): boolean {
  const node = model.nodes.find((n) => n.id === model.fault.node);
  return Boolean(node) && node?.level !== 'sync' && node?.level !== 'period';
}
