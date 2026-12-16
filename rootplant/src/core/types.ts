/**
 * Shared schema and domain types for Rootplant core, validator, worker, and UI (RP-ARC-006).
 */

export type TemplateId = 'credit' | 'logistics' | 'healthcare' | 'energy' | 'public-sector';

export type RiskClass =
  | 'none'
  | 'annex-iii-1-biometrics'
  | 'annex-iii-2-critical-infrastructure'
  | 'annex-iii-3-education'
  | 'annex-iii-4-employment'
  | 'annex-iii-5a-public-benefits'
  | 'annex-iii-5b-creditworthiness'
  | 'annex-iii-5c-insurance'
  | 'annex-iii-6-law-enforcement'
  | 'annex-iii-7-migration'
  | 'annex-iii-8-justice';

export type FaultType =
  | 'poisoned_data'
  | 'model_drift'
  | 'tool_timeout'
  | 'prompt_injection'
  | 'stale_cache'
  | 'policy_misconfig'
  | 'slow_dependency'
  | 'context_bleed'
  | 'duplicate_effect'
  | 'handoff_race'
  | 'lossy_handoff'
  | 'contract_mismatch'
  | 'misrouted_call'
  | 'crossed_fields'
  | 'partial_refresh'
  | 'short_circuit'
  | 'hot_swap'
  | 'stand_in'
  | 'renamed_setting'
  | 'silent_refusal'
  | 'reversed_grades'
  | 'complement_ratio'
  | 'paired_trigger'
  | 'clipped_answer';

export type CausalMechanism = 'data' | 'state' | 'message' | 'config' | 'model';

export type SignalType = 'traces' | 'logs' | 'metrics';

export type AnnotationMode = 'blind' | 'annotated';

export type SemconvVersion = '1.37.0' | '1.40.0';

export interface JsonPatchOp {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  from?: string;
  value?: unknown;
}

export interface ScenarioHistoryEntry {
  timestamp: string;
  /** 'assistant' appears only in files saved before the AI assistant was removed (2026-11-15); read, never written. */
  origin: 'user' | 'assistant';
  patch: JsonPatchOp[];
}

export interface ModelWeight {
  id: string;
  weight: number;
}

export type CausalScale = 'linear' | 'log' | 'bernoulli';
export type CausalEdgeKind = 'linear' | 'threshold' | 'u_shape' | 'interaction';

export interface CausalNode {
  id: string;
  component: string;
  attribute: string;
  scale: CausalScale;
  base: number;
  noise: number;
  level?: 'trace' | 'sync' | 'period';
  /** A hidden common cause exists in the model and never in the telemetry. */
  logged?: boolean;
  /** `load`: the number of flow traces in the period, relative to the mean. */
  source?: 'load';
  shock?: { rho: number; sd: number };
  min?: number;
  max?: number;
  round?: number;
}

export interface CausalEdge {
  cause: string;
  effect: string;
  weight: number;
  kind: CausalEdgeKind;
  with?: string;
  threshold?: number;
  sharpness?: number;
  center?: number;
}

/**
 * What an intervention does to the world (specs/causal-world-plan.md, section 3). Without a kind it is `shift`, as before.
 * - `shift`: the node's value moves by `weight` times the severity.
 * - `repeat`: the node's value is multiplied by `factor` (an action that ran twice changes twice as much).
 * - `rewire`: the edge's effect reads `to` instead of the edge's cause; without `to`, the edge is cut.
 * - `drop`: the edge's effect gets `fallback` instead of the cause's value: the value was not passed on.
 * - `stale`: the edge's effect reads the cause as it was `lag` traces (or sync runs) earlier.
 */
export type CausalInterventionKind = 'shift' | 'repeat' | 'rewire' | 'drop' | 'stale';

/** A condition on a node's shown value; an intervention with conditions acts only where all of them hold. */
export interface CausalCondition {
  node: string;
  above?: number;
  below?: number;
  equals?: number;
}

export interface CausalFault {
  node: string;
  weight: number;
  shape: 'step' | 'intermittent';
  on_periods?: [number, number];
  off_periods?: [number, number];
  severity?: [number, number];
  read_delay_periods: number;
  kind?: CausalInterventionKind;
  /** The edge that `rewire`, `drop` and `stale` act on; `node` is then its effect. */
  edge?: { cause: string; effect: string };
  /** `rewire`: the node the effect reads instead. */
  to?: string;
  /** `drop`: the value the effect gets instead, on the working scale of the cause. */
  fallback?: number;
  /** `stale`: how many traces (or sync runs) earlier the value is read. */
  lag?: number;
  /** `repeat`: the multiplier. */
  factor?: number;
  /** The share of the flows in a fault window that the intervention reaches; all of them when absent. */
  share?: number;
  /** Conditions that must all hold for the intervention to act on a flow (an interaction fault). */
  when?: CausalCondition[];
}

export interface CausalModel {
  period_seconds: number;
  nodes: CausalNode[];
  edges: CausalEdge[];
  fault: CausalFault;
  traffic?: { profile: 'flat' | 'diurnal' | 'bursty' };
  dropout?: { attributes: string[]; base: number; load_slope: number };
  /** Negative control: every variable keeps its distribution and every link is broken. */
  shuffle?: boolean;
  /** Emit the agent's own `workflow.outcome` on the root span. */
  report_outcome?: boolean;
  /** Plant a format change that a downstream step neutralises (RP-GEN-066). */
  absorbed_deviation?: boolean;
}

/** Real-world noise, each a share from 0 to 1 (specs/realism-spec.md). None of it is a fault, and the answer key does not change. */
export interface Realism {
  /** A failed call fails its callers too: every span above it, in its trace, gets an error status. */
  error_propagation?: number;
  /** Span links to the runs of shared state that an instrumentation left out. */
  dropped_links?: number;
  /** The organisation's own attributes left out of flow spans; the outcome and the keys an SDK or semantic convention sets are kept. */
  dropped_attributes?: number;
  /** Tool calls that time out once and are tried again: one more span, with an error. */
  retries?: number;
  /** Model calls with a slow first token (every call gets `gen_ai.server.time_to_first_token`). */
  slow_first_token?: number;
  /** Model answers cut off at the length limit (`finish_reasons` = `length`). */
  truncated_output?: number;
}

export interface Scenario {
  schema_version: string;
  name: string;
  template: TemplateId;
  risk_class: RiskClass;
  size: {
    agents: number;
    traces: number;
    window: string;
  };
  spans_per_trace: {
    min: number;
    max: number;
    /** Auto (RP-SCN-041): min and max follow the template's span range. */
    auto?: boolean;
  };
  max_depth: number;
  fault: {
    type: FaultType;
    origin: string;
    at: string;
    blast_radius: number;
  };
  path_length: number;
  /**
   * How the bundle is made (RP-SCN-058): `causal`, the default, computes the values from their causes in the template's world
   * and derives the truth by replay; `legacy` draws the outcome first and lets the values follow it, as bundles were made
   * before 2026-11-26.
   */
  generation?: 'causal' | 'legacy';
  /** What causes what (RP-SCN-050). Without it, a causal generation takes the world of the template and the fault type. */
  causal_model?: CausalModel;
  /** Real-world noise on the flow traces (RP-SCN-060, RP-GEN-070..076). Without it, the traces are as clean as before. */
  realism?: Realism;
  propagation_delay: {
    min: string;
    max: string;
  };
  noise: {
    benign_errors: number;
    decoys: number;
    decoy_ids?: string[];
  };
  models: ModelWeight[];
  signals: SignalType[];
  annotation_mode: AnnotationMode;
  time_anchor: string;
  seed: number;
  semconv_version: SemconvVersion;
  history: ScenarioHistoryEntry[];
}

export interface TemplateAgent {
  id: string;
  service: string;
  role: string;
}

export interface TemplateTool {
  id: string;
  owner: string;
  kind: string;
}

export interface TemplateFlowChild {
  span: string;
  probability: number;
  reads?: string;
  attributes?: Record<string, string>;
}

export interface TemplateFlowStep {
  n: number;
  id: string;
  agent: string;
  required: boolean;
  when?: string;
  reads?: string;
  rule?: string;
  attributes: Record<string, string>;
  children: TemplateFlowChild[];
}

export interface TemplateSyncFlow {
  id: string;
  agent: string;
  cadence: string;
  spans: string[];
  attributes: Record<string, string>;
}

export interface TemplateFaultHop {
  step: string;
  span?: string;
  mechanism: CausalMechanism;
  cross_trace?: boolean;
  signal: Record<string, unknown>;
  effect: string;
}

export interface TemplateFault {
  root: {
    origin: string;
    signal: Record<string, unknown>;
    domain_event: string | null;
  };
  effect_scope: string;
  note?: string;
  chain: TemplateFaultHop[];
  /** One narrative per hop of the chain, in chain order: the explanation and the attributes the hop's span carries (RP-GEN-031). */
  narrative: TemplateNarrative[];
  /** The causal graph of the fault for the answer key: variables and edges, named by the template's steps and tools. */
  answer_key: TemplateAnswerKey;
  offered_path_lengths?: number[];
}

export interface TemplateNarrative {
  explanation: string;
  attributes: Record<string, string | number | boolean>;
}

export interface TemplateAnswerKey {
  variables: string[];
  edges: Array<{
    cause: string;
    effect: string;
    direction: 'positive' | 'negative';
    true_ate?: number;
    definitional?: boolean;
  }>;
}

export interface TemplateDecoy {
  id: string;
  description: string;
  why_not_causal: string;
}

/** The parameter set of a template: the names and numbers the generator uses for it (RP-TPL-001). */
export type TemplateDomain = Record<string, string | number | Record<string, unknown>>;

export interface TemplateDefinition {
  domain: TemplateDomain;
  id: TemplateId;
  schema_version: string;
  name: string;
  description: string;
  risk_class: RiskClass;
  organization: {
    name: string;
    domain: string;
    deployment_environment: string;
  };
  agents: TemplateAgent[];
  tools: TemplateTool[];
  models: ModelWeight[];
  flow: {
    root: {
      span: string;
      attributes: Record<string, string>;
      links?: string;
    };
    step_latency: { min: string; max: string };
    steps: TemplateFlowStep[];
    closing: {
      span: string;
      probability: number;
      attributes: Record<string, string>;
    };
  };
  sync_flows: TemplateSyncFlow[];
  outcomes: {
    approve: number;
    refer: number;
    deny: number;
  };
  reason_codes: Record<string, string>;
  /** The limits of the policy step in healthy traffic: the highest ratio and the lowest grade it lets through. */
  policy_defaults: {
    max_ratio: number;
    min_grade: string;
  };
  vocabulary: string[];
  symptom: {
    at_step: string;
    target_outcome: string;
    observable: string;
  };
  faults: Record<FaultType, TemplateFault>;
  decoys: TemplateDecoy[];
  /** Span range the template can produce for flow traces (RP-SCN-006, RP-SCN-042). */
  span_range: { min: number; max: number };
  default_patch: {
    name: string;
    fault: { type: FaultType; origin: string; blast_radius: number };
    path_length: number;
    spans_per_trace: { min: number; max: number };
    propagation_delay: { min: string; max: string };
    noise: { benign_errors: number; decoys: number; decoy_ids?: string[] };
    size: { agents: number; traces: number; window: string };
  };
}

export interface SignalCarrier {
  attributes?: Record<string, unknown>;
  duration_ms?: number;
  status_code?: 1 | 2;
}

export interface GroundTruthRootCause {
  traceId: string;
  spanId: string;
  service?: string;
  origin?: string;
  signal: SignalCarrier;
  event_name: string | null;
  timestamp_unix_nano: string;
  timestamp_iso?: string;
  description: string;
}

export interface GroundTruthHop {
  hop: number;
  step?: string;
  agent?: string;
  service?: string;
  cross_trace?: boolean;
  traceId: string;
  spanId: string;
  mechanism: CausalMechanism;
  signal: SignalCarrier;
  explanation: string;
}

export interface GroundTruthSymptom {
  traceId: string;
  spanId: string;
  step?: string;
  service?: string;
  signal?: SignalCarrier;
  observable: string;
}

export interface GroundTruthDecoy {
  decoy_id: string;
  traceId: string;
  spanId: string;
  service?: string;
  description?: string;
  why_not_causal: string;
}

export interface AffectedTraceChain {
  traceId: string;
  origin_span_id: string;
  hop_span_ids: string[];
  symptom_span_id: string;
}

export interface VariableAnswerKeyEdge {
  cause: string;
  effect: string;
  lag: number;
  direction?: 'positive' | 'negative';
  true_ate?: number | null;
  definitional?: boolean;
}

export interface VariableAnswerKey {
  target_outcome: string;
  variables: string[];
  randomized?: string[];
  hidden?: { name: string; children: string[] }[];
  noise: string[];
  aliases?: Record<string, string>;
  edges: VariableAnswerKeyEdge[];
}

export interface GroundTruthEffect {
  outcome: string;
  affected_share: number;
  excess: number;
  ci: [number, number];
  twin_seed: number;
}

export interface GroundTruth {
  schema_version: string;
  scenario_name: string;
  template: TemplateId;
  seed: number;
  fault_type?: FaultType;
  path_length?: number;
  target_outcome: string;
  /** Null when the planted change had no measured effect (RP-GT-010). */
  root_cause: GroundTruthRootCause | null;
  inert?: boolean;
  /** Measured by replay (RP-GT-009). */
  effect?: GroundTruthEffect;
  chain: GroundTruthHop[];
  symptoms: GroundTruthSymptom[];
  decoys: GroundTruthDecoy[];
  affected_trace_ids: string[];
  affected_traces?: AffectedTraceChain[];
  variable_answer_key?: VariableAnswerKey;
}

export interface ManifestFileEntry {
  sha256: string;
  bytes: number;
  format: string;
}

export interface BundleManifest {
  manifest_version: string;
  rootplant_version: string;
  generator_version: string;
  bundle_name: string;
  /** 12 hexadecimal digits; every resource of the bundle's telemetry carries it as `rootplant.bundle.id` */
  bundle_id: string;
  scenario_name: string;
  template: TemplateId;
  organization: string;
  seed: number;
  semconv_version: SemconvVersion;
  annotation_mode: AnnotationMode;
  generated_at: string;
  schema_versions: {
    scenario: string;
    ground_truth: string;
    template: string;
    level_2_profile: string;
  };
  counts: {
    flow_traces: number;
    sync_traces: number;
    total_traces: number;
    flow_spans: number;
    sync_spans: number;
    total_spans: number;
    traces_id: string;
  };
  files: Record<string, ManifestFileEntry>;
}

export interface Bundle {
  bundleName: string;
  files: Record<string, string>;
  manifest: BundleManifest;
  groundTruth: GroundTruth;
  scenario: Scenario;
}

export interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values: OtlpAnyValue[] };
}

export interface OtlpKeyValue {
  key: string;
  value: OtlpAnyValue;
}

export interface OtlpSpanLink {
  traceId: string;
  spanId: string;
  attributes?: OtlpKeyValue[];
}

export interface OtlpSpanEvent {
  name: string;
  timeUnixNano: string;
  attributes?: OtlpKeyValue[];
}

export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpKeyValue[];
  links?: OtlpSpanLink[];
  events?: OtlpSpanEvent[];
  status: { code?: number; message?: string };
}

export interface ExportTraceServiceRequest {
  resourceSpans: Array<{
    resource: { attributes: OtlpKeyValue[] };
    scopeSpans: Array<{
      scope: { name: string; version: string };
      spans: OtlpSpan[];
    }>;
  }>;
}

export interface OtlpLogRecord {
  timeUnixNano: string;
  observedTimeUnixNano: string;
  severityNumber: number;
  severityText: string;
  body: OtlpAnyValue;
  attributes: OtlpKeyValue[];
  traceId: string;
  spanId: string;
}

export interface ExportLogsServiceRequest {
  resourceLogs: Array<{
    resource: { attributes: OtlpKeyValue[] };
    scopeLogs: Array<{
      scope: { name: string; version: string };
      logRecords: OtlpLogRecord[];
    }>;
  }>;
}

export interface OtlpExemplar {
  timeUnixNano: string;
  asDouble?: number;
  asInt?: string;
  spanId: string;
  traceId: string;
  filteredAttributes?: OtlpKeyValue[];
}

export interface OtlpHistogramDataPoint {
  attributes: OtlpKeyValue[];
  startTimeUnixNano: string;
  timeUnixNano: string;
  count: string;
  sum: number;
  bucketCounts: string[];
  explicitBounds: number[];
  exemplars?: OtlpExemplar[];
}

export interface ExportMetricsServiceRequest {
  resourceMetrics: Array<{
    resource: { attributes: OtlpKeyValue[] };
    scopeMetrics: Array<{
      scope: { name: string; version: string };
      metrics: Array<{
        name: string;
        description: string;
        unit: string;
        histogram: {
          aggregationTemporality: number;
          dataPoints: OtlpHistogramDataPoint[];
        };
      }>;
    }>;
  }>;
}

export type ValidationSeverity = 'error' | 'warning';
export type ValidationProfile = 'scenario' | 'L1' | 'L2';

export interface ValidationFinding {
  ruleId: string;
  profile: ValidationProfile;
  profileVersion: string;
  severity: ValidationSeverity;
  location: {
    file: string;
    pointer: string;
  };
  message: string;
  section?: SectionId;
  /**
   * The finding says something of the answer key or the planted fault, in its words or by being there at all. `rootplant
   * validate` does not show it unless it is asked to (RP-CLI-041).
   */
  ofKey?: true;
}

export interface ValidationReport {
  valid: boolean;
  l1Status: 'pass' | 'warn' | 'fail';
  l2Status: 'pass' | 'warn' | 'fail';
  findings: ValidationFinding[];
}

export type SectionId =
  | 'patch'
  | 'validation_lights'
  | 'spans_per_trace'
  | 'scope'
  | 'fault'
  | 'propagation'
  | 'noise'
  | 'size'
  | 'mode'
  | 'template'
  | 'seed'
  | 'signals'
  | 'models'
  | 'generation'
  | 'plant_eject';

export type IndustryId =
  | 'banking'
  | 'healthcare'
  | 'retail'
  | 'manufacturing'
  | 'insurance'
  | 'defence'
  | 'other';

export interface IndustryOption {
  id: IndustryId;
  label: string;
  sublabel: string;
  templateId: TemplateId;
  riskClass: RiskClass;
}

export interface PresetPatch {
  id: string;
  industryId?: IndustryId;
  label: string;
  shortLabel?: string;
  /** Plain-language reason to use this preset: what it imitates and when to reach for it. */
  purpose: string;
  description: string;
  scenario: Scenario;
}

