/**
 * Pure deterministic synthetic OTLP telemetry & ground-truth generator (RP-ARC-002, RP-GEN-001..050).
 *
 * Signature: `(scenario, seed, generatorVersion, options?) => Bundle`
 */

import { ROOTPLANT_VERSION } from './version.ts';
import {
  parseIsoDurationMs,
  parseIsoTimestampToUnixNano,
  unixNanoToIso,
} from './duration.ts';
import {
  absorbedWindows,
  edgeCauses,
  evaluateCausalModel,
  faultSeverity,
  flowOffsets,
  nodeFamily,
  nodesBetween,
  PERIOD_MS,
} from './causal-model.ts';
import { causalModelOf, isFlowFault } from './fault-catalogue.ts';
import type { CausalRun } from './causal-model.ts';
import { renderActionsYaml, renderEdgeYaml } from './edge.ts';
import { sha256Hex, utf8Bytes } from './hash.ts';
import { Xoshiro128StarStar } from './prng.ts';
import { applyRealism, hasRealism } from './realism.ts';
import { serializeScenarioYaml, validateScenario } from './scenario.ts';
import { getSemconvProfile } from './semconv.ts';
import { mustGetTemplate } from './templates.ts';
import type {
  AffectedTraceChain,
  VariableAnswerKey,
  VariableAnswerKeyEdge,
  Bundle,
  BundleManifest,
  CausalMechanism,
  CausalModel,
  CausalNode,
  SignalCarrier,
  ExportLogsServiceRequest,
  ExportMetricsServiceRequest,
  ExportTraceServiceRequest,
  FaultType,
  GroundTruth,
  GroundTruthDecoy,
  GroundTruthHop,
  GroundTruthRootCause,
  GroundTruthSymptom,
  OtlpAnyValue,
  OtlpExemplar,
  OtlpKeyValue,
  OtlpLogRecord,
  OtlpSpan,
  OtlpSpanEvent,
  OtlpSpanLink,
  Scenario,
  TemplateDefinition,
  TemplateFaultHop,
} from './types.ts';

export interface GenerateOptions {
  generatedAt?: string;
  rootplantVersion?: string;
  includeTwin?: boolean;
  enableContentCapture?: boolean;
}

/** A format change flows read and a downstream step neutralises (RP-GEN-066): the record-format key under the template's prefix. */
const causalFormatKey = (dom: DomainConfig): string => `${dom.prefix}.record_format`;
/** Attributes the template's steps already emit, named by the template's domain; the rest of a causal model's attributes are added to their span. */
const causalTemplateKeys = (dom: DomainConfig): Set<string> =>
  new Set([
    dom.declaredBudgetKey,
    dom.debtKey,
    dom.sourceScoreKey,
    dom.openLinesKey,
    dom.reportedBudgetKey,
    dom.verifiedBudgetKey,
    dom.dtiKey,
    dom.riskScoreKey,
    dom.decisionKey,
  ]);

/**
 * slow_dependency: the record tool answers without an error, and this slowly (milliseconds). A case has
 * CASE_TIME_BUDGET_MS before its risk step; the slowest healthy case, with the latency decoy on, needs less than that.
 */
const SLOW_RECORD_MS = { min: 4500, max: 7800 };
const CASE_TIME_BUDGET_MS = 5000;
/** What the risk step returns when the case's time is used up: the floor of the score scale and the lowest grade. */
const FLOOR_RISK_SCORE = 300;

/**
 * duplicate_effect: the capacity step runs its work twice and both runs land, so the load is counted twice. The load of
 * an affected case is this share of the template's maximum ratio: healthy when counted once, over the limit when
 * counted twice.
 */
const DUPLICATE_LOAD_SHARE = { min: 0.54, max: 0.68 };
/** handoff_race: the verification step starts this soon (milliseconds) after the record step, before the record is there. */
const EARLY_HANDOFF_MS = { min: 25, max: 70 };

/**
 * contract_mismatch: the scoring model answers on a scale of 0 to 100, and the risk step reads the number as a point on
 * its own scale, which starts at the floor score and ends here.
 */
const RISK_SCALE_MAX = 850;
const MODEL_ANSWER_SCALE_MAX = 100;

/**
 * misrouted_call: the screening step of an affected case is served by an instance of this environment. It checks the
 * case against the directory of its own environment, which does not hold the case.
 */
const OTHER_ENVIRONMENT = 'staging';

/**
 * partial_refresh: the feed run of the fault loads this share of a batch and puts it in the place of the whole set. A
 * record it did not load is not there for a case that reads it later, and the record tool answers with an empty one.
 */
const PARTIAL_BATCH_SHARE = { min: 0.22, max: 0.38 };
/**
 * short_circuit: the call of the risk step is answered from a store of earlier answers, which holds the answer the step
 * gives when it cannot score. The step lasts this long (milliseconds); a step that scores lasts SCORING_MIN_MS or more.
 */
const SHORT_CIRCUIT_MS = { min: 6, max: 18 };
const SCORING_MIN_MS = 480;

/**
 * hot_swap: the run of the policy deploy reloads the instances of the policy step one after another. It lasts as long
 * as the latest a change of shared state reaches a flow (propagation_delay.max) and this much more (milliseconds), where
 * every other run of a sync flow takes under a second. A call that lands on an instance while it is reloaded is
 * answered by the step's built-in default, which has no rules loaded and declines with RELOAD_DEFAULT_REASON.
 */
const RELOAD_EXTRA_MS = { min: 1_200_000, max: 2_100_000 };
const RELOAD_DEFAULT_REASON = 'R01' as const;
/** hot_swap: a case that starts at least this long (milliseconds) before the run ends is decided while it runs. */
const RELOAD_DECISION_MARGIN_MS = 60_000;
/**
 * stand_in: the record step builds the call of its record tool with the id of the sample case that its own instructions
 * show. The record of that one sample comes back for every affected case; its budget is this share of the smallest
 * budget a case declares, so the mismatch rule takes it and the ratio of every affected case is above the maximum.
 */
const SAMPLE_BUDGET_SHARE = { min: 0.12, max: 0.3 };
/**
 * renamed_setting: one run of the policy deploy writes the ratio limit under a name the policy step does not read. The
 * step finds no limit under the name it reads and applies its built-in limit: above the ratio of every case that is
 * approved (at most 0.31), and below the ratio of every case that is referred (0.36 or more).
 */
const BUILT_IN_MAX_RATIO = 0.35;
/**
 * silent_refusal: the scoring model declines to answer the call of the risk step, and its answer holds no score. The
 * call ends as a call ends, with the finish reason of a declined answer and this many output tokens, where an answer
 * with a score has 72 to 140. The step reads an answer without a score as its floor score.
 */
const REFUSAL_OUTPUT_TOKENS = { min: 9, max: 28 };
const REFUSAL_FINISH_REASON = 'content_filter';
/**
 * paired_trigger: one run of the policy deploy deploys the next version with the maximum ratio of every healthy run,
 * and a band table whose entry for the longest term of the template holds this ratio limit: below the ratio of every
 * case that is approved (0.16 or more). Only a case of the longest term that is decided under that version meets it.
 */
const LONGEST_TERM_BAND_MAX_RATIO = 0.15;
/**
 * clipped_answer: the call of the risk step runs into the output limit of its request: it ends with this finish reason
 * and this many output tokens, where every other call ends with stop and has 72 to 140. The answer gives the score
 * first and the grade last, so the cut lands before the grade, and the step takes its default grade.
 */
const CLIPPED_OUTPUT_TOKENS = 160;
const CLIPPED_FINISH_REASON = 'length';
const CLIPPED_DEFAULT_GRADE = 'D' as const;

/** What the intake step emitted for a case: the fields a later case shows again when the step's memory is not cleared (context_bleed). */
interface IntakeFields {
  traceId: string | null;
  budget: number;
  amount: number;
  legs: number;
  load: number;
}

interface SyncExecution {
  syncId: string;
  agentId: string;
  serviceName: string;
  traceId: string;
  rootSpanId: string;
  toolSpanId: string;
  prevToolSpanRef: { traceId: string; spanId: string } | null;
  startMsOffset: number;
  startNano: bigint;
  endNano: bigint;
  toolStartNano: bigint;
  toolEndNano: bigint;
  attributes: Record<string, string | number | boolean>;
  isFaultRoot: boolean;
  domainEvent: string | null;
}

interface BuiltSpan {
  serviceName: string;
  agentId: string;
  stepId: string;
  isRoot?: boolean;
  span: OtlpSpan;
  rawAttrs: Record<string, string | number | boolean | string[]>;
  durationMs: number;
  /** The environment of the instance that made the span, when it is not the organisation's own (misrouted_call). */
  environment?: string;
}

/** The OTel resource a span belongs to: its service, and its environment when that is not the organisation's own. */
const resourceKeyOf = (span: BuiltSpan): string =>
  span.environment ? `${span.serviceName}\u0000${span.environment}` : span.serviceName;

/** A span of a flow on the chain of a fault of the flows, and the model's nodes it shows. */
interface FlowHop {
  spanId: string;
  stepIndex: number;
  component: string;
  nodes: CausalNode[];
}

interface BuiltTrace {
  traceId: string;
  isSync: boolean;
  startNano: bigint;
  spans: BuiltSpan[];
  request: ExportTraceServiceRequest;
}

/** A range a healthy case is drawn from: an integer from min to max times a unit, or one of a list. */
interface DomainRange {
  min?: number;
  max?: number;
  times?: number;
  choice?: number[];
}

interface DomainConfig {
  prefix: string;
  providerName: string;
  entityIdKey: string;
  productKey: string;
  productVal: string;
  finalDecisionKey: string;
  declaredBudgetKey: string;
  amountKey: string;
  legsKey: string;
  debtKey: string;
  /** What the injected figure is called in words, in the template's own terms (RP-TPL-007). */
  debtPhrase: string;
  layersKey: string;
  idVerifiedKey: string;
  sanctionsHitKey: string;
  sanctionsVerKey: string;
  sourceScoreKey: string;
  openLinesKey: string;
  recordFeedVerKey: string;
  reportedBudgetKey: string;
  verifiedBudgetKey: string;
  mismatchRatioKey: string;
  budgetSourceKey: string;
  sourceToken: string;
  verificationStatusKey: string;
  dtiKey: string;
  disposableKey: string;
  riskScoreKey: string;
  riskGradeKey: string;
  scoreModelVerKey: string;
  decisionKey: string;
  reasonCodeKey: string;
  policyVerKey: string;
  reviewDecisionKey: string;
  noticeTypeKey: string;
  retriesKey: string;
  syncFeedId: string;
  syncFeedVerKey: string;
  syncFeedRecordsKey: string;
  healthyFeedVer: string;
  poisonedFeedVer: string;
  poisonedDivisor: number;
  syncSanctionsId: string;
  syncSanctionsEntriesKey: string;
  syncModelId: string;
  healthyModelVer: string;
  driftedModelVer: string;
  syncPolicyId: string;
  maxThresholdKey: string;
  canaryDecoyId: string;
  latencyDecoyId: string;
  redeployDecoyId: string;
  retriesDecoyId: string;
  volumeDecoyId: string;
  flowTools: {
    parse: string;
    screen: string;
    fetch: string;
    verify: string;
    rules: string;
    notify: string;
  };
  childStepIds: { fetch: string; verify: string };
  ranges: {
    declaredBudget: DomainRange;
    amount: DomainRange;
    term: DomainRange;
  };
}

const camel = (key: string): string => key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/**
 * The parameter set of a template (RP-TPL-001): its `domain` section, with the keys in the spelling of this file.
 * The generator has one model for every template, and nothing here depends on which template it is.
 */
function getDomainConfig(template: TemplateDefinition): DomainConfig {
  const domain = template.domain;
  if (!domain) throw new Error(`Template "${template.id}" has no domain section (RP-TPL-001).`);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(domain)) {
    out[camel(key)] =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [camel(k), v]))
        : value;
  }
  return out as unknown as DomainConfig;
}

/** One value from a range of the domain, with the same draws from the generator's PRNG as before the ranges moved to the template. */
function drawFromRange(range: DomainRange, prng: { nextInt: (min: number, max: number) => number }): number {
  if (range.choice) return range.choice[prng.nextInt(0, range.choice.length - 1)];
  return prng.nextInt(range.min ?? 0, range.max ?? 0) * (range.times ?? 1);
}

function toOtlpAnyValue(val: string | number | boolean | string[]): OtlpAnyValue {
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { boolValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((s) => ({ stringValue: s })) } };
  }
  if (Number.isInteger(val)) {
    return { intValue: String(val) };
  }
  return { doubleValue: Number(val.toFixed(4)) };
}

function buildAttributes(
  entries: Array<[string, string | number | boolean | string[] | undefined]>,
): OtlpKeyValue[] {
  const out: OtlpKeyValue[] = [];
  for (const [key, val] of entries) {
    if (val === undefined) continue;
    out.push({ key, value: toOtlpAnyValue(val) });
  }
  return out;
}

interface InternalPassResult {
  tracesJsonl: string;
  logsJsonl?: string;
  metricsJsonl?: string;
  groundTruth: GroundTruth;
  flowTraceCount: number;
  syncTraceCount: number;
  flowSpanCount: number;
  syncSpanCount: number;
}

function runGenerationPass(
  scenario: Scenario,
  seed: number,
  generatorVersion: string,
  disableFault: boolean,
  enableContentCapture: boolean,
  bundleId: string,
): InternalPassResult {
  const template = mustGetTemplate(scenario.template);
  const dom = getDomainConfig(template);
  const cmFormatKey = causalFormatKey(dom);
  const cmTemplateKeys = causalTemplateKeys(dom);
  // the names of the eight steps are the template's (RP-TPL-002): the model knows their places, not their names
  const stepIds = template.flow.steps.map((step) => step.id);
  const semconv = getSemconvProfile(scenario.semconv_version);

  const anchorNano = parseIsoTimestampToUnixNano(scenario.time_anchor);
  const windowMs = parseIsoDurationMs(scenario.size.window);
  const propMinMs = parseIsoDurationMs(scenario.propagation_delay.min);
  const propMaxMs = parseIsoDurationMs(scenario.propagation_delay.max);
  const stepMinMs = parseIsoDurationMs(template.flow.step_latency.min);
  const stepMaxMs = parseIsoDurationMs(template.flow.step_latency.max);

  const faultDef = template.faults[scenario.fault.type];
  const isSharedStateFault = Boolean(faultDef.chain[0]?.cross_trace);
  const faultOriginToolId = faultDef.root.origin.startsWith('tool:')
    ? faultDef.root.origin.slice(5)
    : null;

  // Determine fault timestamp offset within window
  const schedulePrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'schedule');
  let faultAtMs: number;
  if (scenario.fault.at === 'auto') {
    const safeUpper = Math.max(windowMs * 0.35, Math.min(windowMs * 0.55, windowMs - propMaxMs * 2 - 60_000));
    const safeLower = Math.min(windowMs * 0.30, safeUpper);
    faultAtMs = Math.round(schedulePrng.nextRange(safeLower, safeUpper));
  } else {
    faultAtMs = parseIsoDurationMs(scenario.fault.at);
  }

  // Resolve active decoys from catalogue
  const decoyPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'decoys');
  const activeDecoyIds: string[] = scenario.noise.decoy_ids
    ? [...scenario.noise.decoy_ids]
    : decoyPrng
        .shuffle(template.decoys.map((d) => d.id))
        .slice(0, scenario.noise.decoys);
  const activeDecoySet = new Set(activeDecoyIds);

  // Causal model (RP-SCN-050): the fault's windows are fixed first, so that a replay keeps the same sync runs.
  const cm = causalModelOf(scenario);
  // A fault of the flows (fault-catalogue.ts): the world decides the values, the root and the chain, and no type shapes the spans by hand.
  const cmFlowFault = cm ? isFlowFault(cm) : false;
  // A fault of a sync run that the world decides: the root is the run a trace read, and the chain is measured (RP-SCN-058).
  const cmSyncFault = Boolean(cm) && !cmFlowFault;
  const cmDerived = cmFlowFault || cmSyncFault;
  const handType: string = cmDerived ? '' : scenario.fault.type;
  const cmPeriods = cm ? Math.max(1, Math.floor(windowMs / PERIOD_MS)) : 0;
  const cmPeriodOf = (ms: number) => Math.min(cmPeriods - 1, Math.max(0, Math.floor(ms / PERIOD_MS)));
  const cmSeverity = cm ? faultSeverity(cm.fault, seed, cmPeriods, cmPeriodOf(faultAtMs)) : [];
  const cmAbsorbed = cm?.absorbed_deviation ? absorbedWindows(seed, cmPeriods) : [];
  const cmReadDelayMs = cm ? cm.fault.read_delay_periods * PERIOD_MS : 0;

  const usedIds = new Set<string>();
  const syncIdPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'sync_ids');
  // What the sync run of a fault draws beyond a healthy run has a stream of its own, so every run keeps its draws (partial_refresh).
  const syncFaultPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'sync_fault');
  // hot_swap: the run of the policy deploy lasts until this offset; no other run of the policy deploy starts while it runs.
  const isReloadFault = scenario.fault.type === 'hot_swap' && !cm;
  const reloadEndMs = isReloadFault
    ? Math.min(windowMs - 10_000, faultAtMs + propMaxMs + syncFaultPrng.nextInt(RELOAD_EXTRA_MS.min, RELOAD_EXTRA_MS.max))
    : 0;
  // renamed_setting: the run of the policy deploy writes the limit under a new name; no other run of the policy deploy
  // starts until every flow has read it (propagation_delay.max)
  const isRenamedSettingFault = scenario.fault.type === 'renamed_setting' && !cm;
  // reversed_grades: one run of the model release deploys a shard whose grade labels sit in reverse order; no other
  // release starts until every flow has read it (propagation_delay.max)
  const isReversedGradesFault = scenario.fault.type === 'reversed_grades' && !cm;
  // paired_trigger: one run of the policy deploy carries a limit for the longest term alone; no other run of the policy
  // deploy starts until every flow has read it (propagation_delay.max)
  const isPairedTriggerFault = scenario.fault.type === 'paired_trigger' && !cm;
  const termRange = dom.ranges.term;
  const longestLegs = termRange.choice ? Math.max(...termRange.choice) : (termRange.max ?? 0) * (termRange.times ?? 1);

  const agentServiceMap = new Map(template.agents.map((a) => [a.id, a.service]));
  const envName = template.organization.deployment_environment;

  // -------------------------------------------------------------------------
  // 1. Build recurring shared-state sync schedule (RP-GEN-038, RP-GEN-032)
  // -------------------------------------------------------------------------
  const syncExecutionsByFlow = new Map<string, SyncExecution[]>();
  let faultRootSyncExec: SyncExecution | null = null;

  const syncDefs = template.sync_flows;
  for (let sfIndex = 0; sfIndex < syncDefs.length; sfIndex++) {
    const sf = syncDefs[sfIndex];
    const cadenceMs = parseIsoDurationMs(sf.cadence);
    const offsets: Array<{ ms: number; isFault: boolean; isBenignRedeploy?: boolean }> = [];

    // Initial baseline sync right after time_anchor (5s, 10s, 15s, 20s)
    const baselineMs = (sfIndex + 1) * 5000;
    offsets.push({ ms: baselineMs, isFault: false });

    // Cadence runs across the window
    for (let t = cadenceMs; t < windowMs - 15_000; t += cadenceMs) {
      offsets.push({ ms: t, isFault: false });
    }

    // Ensure at least one routine benign sync change in mid-window if cadence >= window
    if (cadenceMs >= windowMs - 15_000 && windowMs >= 3600_000) {
      const benignMs = Math.round(windowMs * 0.27);
      if (Math.abs(benignMs - faultAtMs) > 60_000) {
        offsets.push({ ms: benignMs, isFault: false, isBenignRedeploy: true });
      }
    }

    // Explicit benign_policy_redeploy decoy right before/near faultAtMs
    if (
      sf.id === dom.syncPolicyId &&
      activeDecoySet.has(dom.redeployDecoyId) &&
      !(isSharedStateFault && faultOriginToolId === sf.id)
    ) {
      const decoyDeployMs = Math.max(25_000, faultAtMs - 120_000);
      offsets.push({ ms: decoyDeployMs, isFault: false, isBenignRedeploy: true });
    }

    // If this sync flow is the shared-state fault origin, place fault run at faultAtMs
    // and ensure there is also a healthy run AFTER faultAtMs (RP-GEN-038).
    if (cm && faultOriginToolId === sf.id) {
      // a fault of a sync run that the world decides starts with a run at the fault's time, as a deploy or a release does
      if (cmSyncFault && !offsets.some((o) => Math.abs(o.ms - faultAtMs) < 60_000)) offsets.push({ ms: faultAtMs, isFault: false });
      for (const o of offsets) o.isFault = !disableFault && cmSeverity[cmPeriodOf(o.ms)] > 0;
    } else if (isSharedStateFault && faultOriginToolId === sf.id) {
      // Remove any cadence run within 90s of faultAtMs to avoid collision
      // (hot_swap: and any run that would start while the run of the fault still runs)
      // (renamed_setting, reversed_grades and paired_trigger: and any run that would start before every flow has read the run of the fault)
      const insideReload = (ms: number) =>
        (isReloadFault && ms > faultAtMs && ms < reloadEndMs + 90_000) ||
        ((isRenamedSettingFault || isReversedGradesFault || isPairedTriggerFault) &&
          ms > faultAtMs &&
          ms < faultAtMs + propMaxMs + 90_000);
      for (let i = offsets.length - 1; i >= 0; i--) {
        if (offsets[i].ms !== baselineMs && (Math.abs(offsets[i].ms - faultAtMs) < 90_000 || insideReload(offsets[i].ms))) {
          offsets.splice(i, 1);
        }
      }
      offsets.push({ ms: faultAtMs, isFault: !disableFault });

      const healthyAfterMs = isReloadFault ? reloadEndMs + 30_000 : faultAtMs + propMinMs + 30_000;
      const hasPostFaultHealthy = offsets.some((o) => !o.isFault && o.ms > healthyAfterMs);
      if (!hasPostFaultHealthy) {
        const postMs = Math.min(windowMs - 10_000, Math.round(faultAtMs + (windowMs - faultAtMs) * 0.78));
        const postAfterMs = isReloadFault
          ? reloadEndMs + 30_000
          : isRenamedSettingFault || isReversedGradesFault || isPairedTriggerFault
            ? faultAtMs + propMaxMs + 90_000
            : faultAtMs + 15_000;
        if (postMs > postAfterMs) {
          offsets.push({ ms: postMs, isFault: false });
        }
      }
    }

    offsets.sort((a, b) => a.ms - b.ms);

    const execs: SyncExecution[] = [];
    let prevRef: { traceId: string; spanId: string } | null = null;

    for (let runIdx = 0; runIdx < offsets.length; runIdx++) {
      const slot = offsets[runIdx];
      const runPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `sync:${sf.id}:${runIdx}`);
      const traceId = syncIdPrng.nextHex(32, usedIds);
      const rootSpanId = syncIdPrng.nextHex(16, usedIds);
      const toolSpanId = syncIdPrng.nextHex(16, usedIds);
      const durMs = runPrng.nextInt(95, 240);
      // hot_swap: the run of the fault reloads the instances one after another, and lasts until reloadEndMs
      const runMs = slot.isFault && isReloadFault ? reloadEndMs - slot.ms : durMs;
      const startNano = anchorNano + BigInt(slot.ms) * 1_000_000n;
      const endNano = startNano + BigInt(runMs) * 1_000_000n;
      const toolStartNano = startNano + 5_000_000n;
      const toolEndNano = endNano - 5_000_000n;

      const attrs: Record<string, string | number | boolean> = {};
      // the run of a fault that the world decides shows its fault in the model's values, not in a hand-made version
      // poisoned_data keeps the version of its bad batch: a value derived from the error rate in the world's answer key
      const shapedFault = slot.isFault && (!cmSyncFault || scenario.fault.type === 'poisoned_data');
      if (sf.id === dom.syncFeedId) {
        // partial_refresh: the run keeps the version of every healthy run, and loads a part of its batch
        const isPartialRun = shapedFault && scenario.fault.type === 'partial_refresh';
        attrs[dom.syncFeedVerKey] = shapedFault && !isPartialRun ? dom.poisonedFeedVer : dom.healthyFeedVer;
        const batchRecords = runPrng.nextInt(1150, 1340);
        attrs[dom.syncFeedRecordsKey] = isPartialRun
          ? Math.round(batchRecords * syncFaultPrng.nextRange(PARTIAL_BATCH_SHARE.min, PARTIAL_BATCH_SHARE.max))
          : batchRecords;
      } else if (sf.id === dom.syncSanctionsId) {
        const suffix = String.fromCharCode(97 + (runIdx % 20));
        attrs[dom.sanctionsVerKey] = `2026.11.01${suffix}`;
        // stale_cache keeps entries unchanged after a delisting (e.g. 14820 instead of dropping to 14819)
        attrs[dom.syncSanctionsEntriesKey] = shapedFault
          ? 14820
          : 14815 + (runIdx % 9);
      } else if (sf.id === dom.syncModelId) {
        // reversed_grades: the run deploys the next version in the sequence of every healthy run
        const isDriftedRelease = shapedFault && !isReversedGradesFault;
        attrs[dom.scoreModelVerKey] = isDriftedRelease
          ? dom.driftedModelVer
          : runIdx === 0
            ? dom.healthyModelVer
            : `${dom.healthyModelVer}.${runIdx}`;
      } else if (sf.id === dom.syncPolicyId) {
        // hot_swap, renamed_setting and paired_trigger: the run deploys the next version with the thresholds of every healthy run
        const isWrongThreshold = shapedFault && !isReloadFault && !isRenamedSettingFault && !isPairedTriggerFault;
        attrs[dom.policyVerKey] = isWrongThreshold
          ? '2026.10.bad'
          : runIdx === 0
            ? '2026.10'
            : `2026.10.${runIdx}`;
        attrs[dom.maxThresholdKey] = isWrongThreshold
          ? 0.045
          : template.policy_defaults.max_ratio;
      }

      const exec: SyncExecution = {
        syncId: sf.id,
        agentId: sf.agent,
        serviceName: agentServiceMap.get(sf.agent) ?? sf.agent,
        traceId,
        rootSpanId,
        toolSpanId,
        prevToolSpanRef: prevRef,
        startMsOffset: slot.ms,
        startNano,
        endNano,
        toolStartNano,
        toolEndNano,
        attributes: attrs,
        isFaultRoot: slot.isFault,
        domainEvent: slot.isFault ? faultDef.root.domain_event : null,
      };
      prevRef = { traceId, spanId: toolSpanId };
      execs.push(exec);
      if (slot.isFault && !faultRootSyncExec) {
        faultRootSyncExec = exec;
      }
    }

    syncExecutionsByFlow.set(sf.id, execs);
  }

  // Helper to get latest sync execution at or before `msOffset`
  function getLatestSyncAt(syncId: string, msOffset: number): SyncExecution {
    const list = syncExecutionsByFlow.get(syncId);
    if (!list || list.length === 0) {
      throw new Error(`No sync executions generated for ${syncId}`);
    }
    let best = list[0];
    for (const item of list) {
      if (item.startMsOffset <= msOffset) {
        best = item;
      } else {
        break;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // 2. Schedule primary flow traces & select affected traces (RP-SCN-004, RP-SCN-011)
  // -------------------------------------------------------------------------
  const traceCount = scenario.size.traces;
  const flowOffsetsMs: number[] = [];
  const minFlowStartMs = 30_000;
  const maxFlowStartMs = Math.max(minFlowStartMs + 10_000, windowMs - 25_000);

  for (let i = 0; i < traceCount; i++) {
    const tPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_time:${i}`);
    const baseFrac = (i + tPrng.nextRange(0.15, 0.85)) / traceCount;
    let ms = Math.round(minFlowStartMs + baseFrac * (maxFlowStartMs - minFlowStartMs));
    ms = Math.max(minFlowStartMs, Math.min(maxFlowStartMs, ms));
    flowOffsetsMs.push(ms);
  }
  flowOffsetsMs.sort((a, b) => a - b);
  if (cm) flowOffsetsMs.splice(0, flowOffsetsMs.length, ...flowOffsets(cm, seed, traceCount, windowMs));

  // Guarantee at least one flow trace starts inside [faultAtMs + propMinMs, faultAtMs + propMaxMs]
  // for cross-trace faults (or >= faultAtMs for in-trace faults) so canonical hop 1 obeys RP-GEN-017/033.
  const firstEligibleMin = isSharedStateFault ? faultAtMs + propMinMs : faultAtMs;
  const firstEligibleMax = isSharedStateFault
    ? Math.min(maxFlowStartMs, faultAtMs + propMaxMs)
    : Math.min(maxFlowStartMs, faultAtMs + Math.max(propMaxMs, 60_000));

  let canonicalTraceIdx = flowOffsetsMs.findIndex(
    (ms) => ms >= firstEligibleMin && ms <= firstEligibleMax,
  );
  if (!cm && canonicalTraceIdx === -1) {
    // Reposition the closest post-fault trace (or last trace if tiny fixture) into [firstEligibleMin, firstEligibleMax]
    let targetIdx = flowOffsetsMs.findIndex((ms) => ms >= firstEligibleMin);
    if (targetIdx === -1) targetIdx = traceCount - 1;
    const targetMs = Math.min(
      maxFlowStartMs,
      Math.round((firstEligibleMin + Math.max(firstEligibleMin, firstEligibleMax)) / 2),
    );
    flowOffsetsMs[targetIdx] = targetMs;
    flowOffsetsMs.sort((a, b) => a - b);
    canonicalTraceIdx = flowOffsetsMs.indexOf(targetMs);
  }

  // Select affected traces after faultAtMs at blast_radius
  const affectedIndices = new Set<number>();
  // Who is affected is measured, not drawn (RP-GEN-061): the traces whose decision differs from the replay.
  let cmRun: CausalRun | null = null;
  // the runs of the fault's sync flow, and which one each trace read
  let cmClockExecs: SyncExecution[] = [];
  let cmClockRun: number[] = [];
  const cmNodeOf = new Map<string, string>();
  if (cm) {
    const feedExecs = syncExecutionsByFlow.get(dom.syncFeedId) ?? [];
    // The fault's clock is the sync flow of its node, or the feed for a fault of the flows; every other sync flow has its own.
    const faultNode = cm.nodes.find((n) => n.id === cm.fault.node);
    const clockId = faultNode?.level === 'sync' ? faultNode.component : dom.syncFeedId;
    const execsOf = (component: string): SyncExecution[] => {
      const execs = syncExecutionsByFlow.get(component);
      if (!execs) throw new Error(`Causal model: "${component}" is not a sync flow of template "${template.id}".`);
      return execs;
    };
    const runOfTrace = (execs: SyncExecution[], delayMs: number): number[] =>
      flowOffsetsMs.map((ms) => {
        let best = 0;
        for (let r = 0; r < execs.length; r++) {
          if (execs[r].startMsOffset <= ms - delayMs) best = r;
          else break;
        }
        return best;
      });
    const clockExecs = execsOf(clockId);
    const traceRun = runOfTrace(clockExecs, cmReadDelayMs);
    cmClockExecs = clockExecs;
    cmClockRun = traceRun;
    const syncClocks: Record<string, { runs: number; traceRun: number[] }> = {};
    for (const n of cm.nodes) {
      if (n.level !== 'sync' || n.component === clockId || syncClocks[n.component]) continue;
      const execs = execsOf(n.component);
      syncClocks[n.component] = { runs: execs.length, traceRun: runOfTrace(execs, 0) };
    }
    cmRun = evaluateCausalModel(
      {
        model: cm,
        seed,
        runSeverity: clockExecs.map((e) => cmSeverity[cmPeriodOf(e.startMsOffset)]),
        tracePeriod: flowOffsetsMs.map(cmPeriodOf),
        traceRun,
        periods: cmPeriods,
        outcomeNode: 'decision',
        ...(Object.keys(syncClocks).length > 0 ? { syncClocks } : {}),
      },
      disableFault,
      template.symptom.target_outcome,
      seed,
    );
    for (const n of cm.nodes) {
      cmNodeOf.set(n.attribute === 'duration_ms' ? nodeFamily(n) : n.attribute, n.id);
      if (n.level !== 'sync') continue;
      execsOf(n.component).forEach((e, r) => {
        e.attributes[n.attribute] = (cmRun as CausalRun).syncValues[n.id][r];
      });
    }
    if (cm.absorbed_deviation) {
      for (const e of feedExecs) e.attributes[cmFormatKey] = cmAbsorbed[cmPeriodOf(e.startMsOffset)] ? 'v2' : 'v1';
    }
    for (const i of cmRun.flipped) affectedIndices.add(i);
    canonicalTraceIdx = cmRun.flipped.length > 0 ? cmRun.flipped[0] : -1;
  } else if (!disableFault && isRenamedSettingFault) {
    // renamed_setting: every case that reads the run of the fault once it has reached the flows is decided under the
    // built-in limit, and it changes the decision of a case whose ratio lies between the two limits: a case that would
    // be referred. Who that is follows from the case's own data, so no number is drawn (blast_radius does not apply).
    const allowReferral = scenario.spans_per_trace.max >= 11;
    const wouldBeReferred = (i: number): boolean => {
      const roll = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_data:${i}`).nextFloat();
      return allowReferral && roll >= template.outcomes.approve && roll < template.outcomes.approve + template.outcomes.refer;
    };
    const readers = flowOffsetsMs
      .map((ms, i) => ({ ms, i }))
      .filter(({ ms }) => ms >= firstEligibleMin && getLatestSyncAt(dom.syncPolicyId, ms) === faultRootSyncExec)
      .map(({ i }) => i);
    const referred = readers.filter(wouldBeReferred);
    // with no such case among the readers, the case of the canonical hop is one
    if (referred.length > 0) canonicalTraceIdx = referred[0];
    for (const i of referred.length > 0 ? referred : [canonicalTraceIdx]) affectedIndices.add(i);
  } else if (!disableFault && isPairedTriggerFault) {
    // paired_trigger: a case meets the limit of the run when both hold: it reads the run of the fault once it has reached
    // the flows, and its term is the longest of the template. Neither alone changes anything. Who that is follows from
    // the case's own data, read again from its stream, so no number is drawn (blast_radius does not apply).
    const legsOf = (i: number): number => {
      const prng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_data:${i}`);
      prng.nextFloat();
      drawFromRange(dom.ranges.declaredBudget, prng);
      drawFromRange(dom.ranges.amount, prng);
      return drawFromRange(dom.ranges.term, prng);
    };
    const readers = flowOffsetsMs
      .map((ms, i) => ({ ms, i }))
      .filter(({ ms }) => ms >= firstEligibleMin && getLatestSyncAt(dom.syncPolicyId, ms) === faultRootSyncExec)
      .map(({ i }) => i);
    const longest = readers.filter((i) => legsOf(i) === longestLegs);
    // with no case of the longest term among the readers, the case of the canonical hop is given the longest term
    if (longest.length > 0) canonicalTraceIdx = longest[0];
    for (const i of longest.length > 0 ? longest : [canonicalTraceIdx]) affectedIndices.add(i);
  } else if (!disableFault) {
    affectedIndices.add(canonicalTraceIdx);
    for (let i = 0; i < traceCount; i++) {
      if (i === canonicalTraceIdx) continue;
      // hot_swap: only a case decided while the run of the fault runs can land on an instance that is reloaded
      if (isReloadFault && flowOffsetsMs[i] + RELOAD_DECISION_MARGIN_MS > reloadEndMs) continue;
      // reversed_grades: only a case that reads the release of the fault can land on its shard; the next release ends it
      if (isReversedGradesFault && getLatestSyncAt(dom.syncModelId, flowOffsetsMs[i]) !== faultRootSyncExec) continue;
      if (flowOffsetsMs[i] >= firstEligibleMin) {
        const bPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `blast:${i}`);
        if (bPrng.nextFloat() < scenario.fault.blast_radius) {
          affectedIndices.add(i);
        }
      }
    }
  }

  // Determine balanced decoy time windows so decoys overlap the symptom window (RP-GEN-035)
  // while keeping span-name distributions (e.g. chat model-b-small) independent of affectedness (RP-GEN-037, AC #12)!
  // Equal fraction of pre-fault and post-fault intervals guarantees P(inCanary | affected) === P(inCanary | unaffected).
  const canaryShare = 0.45;
  const canaryStartMs = Math.round(faultAtMs * (1 - canaryShare));
  const canaryEndMs = Math.round(faultAtMs + (windowMs - faultAtMs) * canaryShare);

  const latencyWindowStartMs = Math.max(minFlowStartMs, faultAtMs - 15 * 60_000);
  const latencyWindowEndMs = Math.min(windowMs, faultAtMs + 75 * 60_000);

  // -------------------------------------------------------------------------
  // 3. Convert Sync Executions into OTLP Traces
  // -------------------------------------------------------------------------
  const allBuiltTraces: BuiltTrace[] = [];
  let syncSpanCount = 0;
  // A fault of the flows (specs/causal-world-plan.md, section 5): the root is the intervened node, and the chain is what differs
  // from the replay in a trace, on the directed paths from that node to the decision, in causal order.
  const cmPath = cm && cmDerived ? nodesBetween(cm, cm.fault.node, 'decision') : [];
  const cmKind = cm?.fault.kind ?? 'shift';
  const cmMechanism: CausalMechanism = cmKind === 'stale' ? 'state' : cmKind === 'rewire' || cmKind === 'drop' ? 'message' : 'data';
  const stepOfComponent = (component: string): number =>
    template.flow.steps.findIndex((s) => s.agent === component || s.children.some((c) => c.span.split(' ')[0] === component));
  const flowFaultHops = (i: number, stepSpanIds: string[], toolSpanIds: Map<string, string>): FlowHop[] => {
    const run = cmRun as CausalRun;
    const out: FlowHop[] = [];
    for (const n of cmPath) {
      if (n.id !== cm?.fault.node && run.values[n.id][i] === run.twinValues[n.id][i]) continue;
      const stepIndex = stepOfComponent(n.component);
      if (stepIndex < 0) continue;
      const spanId = toolSpanIds.get(n.component) ?? stepSpanIds[stepIndex];
      const same = out.find((h) => h.spanId === spanId);
      if (same) same.nodes.push(n);
      else out.push({ spanId, stepIndex, component: n.component, nodes: [n] });
    }
    return out;
  };
  const cmNoEffect = Boolean(cm) && !disableFault && (cmRun as CausalRun | null)?.flipped.length === 0;

  for (const execs of syncExecutionsByFlow.values()) {
    for (const ex of execs) {
      const rootAttrs = buildAttributes([
        [semconv.keys.operationName, semconv.operations.invokeAgent],
        [semconv.keys.agentId, ex.agentId],
        [semconv.keys.agentName, ex.agentId],
        scenario.ordinance_profile ? ['ordinance.agent.id', ex.agentId] : ['_', undefined],
      ]);

      const toolAttrPairs: Array<[string, string | number | boolean | string[] | undefined]> = [
        [semconv.keys.operationName, semconv.operations.executeTool],
        [semconv.keys.toolName, ex.syncId],
        ...(semconv.keys.toolType ? [[semconv.keys.toolType, 'batch_job'] as [string, string]] : []),
        scenario.ordinance_profile ? ['ordinance.agent.id', ex.agentId] : ['_', undefined],
      ];
      for (const [k, v] of Object.entries(ex.attributes)) {
        toolAttrPairs.push([k, v]);
      }

      // Annotated mode causal evidence on root-cause sync span (RP-GEN-041, L2-005)
      if (ex.isFaultRoot && scenario.annotation_mode === 'annotated') {
        const ns = scenario.ordinance_profile ? 'ordinance' : 'rootplant';
        const firstHopMech: CausalMechanism = faultDef.chain[0]?.mechanism ?? 'data';
        toolAttrPairs.push(
          [`${ns}.causal.profile_version`, '0.1'],
          [`${ns}.causal.role`, cmNoEffect ? 'decoy' : 'root_cause'],
          [`${ns}.causal.hop_index`, 0],
          [`${ns}.causal.mechanism`, firstHopMech],
        );
      }

      const toolEvents: OtlpSpanEvent[] = [];
      if (ex.isFaultRoot) {
        if (scenario.annotation_mode === 'annotated') {
          toolEvents.push({
            name: 'rootplant.fault',
            timeUnixNano: (ex.toolStartNano + 20_000_000n).toString(),
            attributes: buildAttributes([['fault.type', scenario.fault.type]]),
          });
        } else if (ex.domainEvent) {
          toolEvents.push({
            name: ex.domainEvent,
            timeUnixNano: (ex.toolStartNano + 20_000_000n).toString(),
            attributes: buildAttributes(
              Object.entries(ex.attributes).map(([k, v]) => [k, v]),
            ),
          });
        }
      }

      const links: OtlpSpanLink[] | undefined = ex.prevToolSpanRef
        ? [{ traceId: ex.prevToolSpanRef.traceId, spanId: ex.prevToolSpanRef.spanId }]
        : undefined;

      const rootOtlpSpan: OtlpSpan = {
        traceId: ex.traceId,
        spanId: ex.rootSpanId,
        name: `${ex.agentId} ${semconv.spanNamePrefix.invokeAgent}`,
        kind: 1,
        startTimeUnixNano: ex.startNano.toString(),
        endTimeUnixNano: ex.endNano.toString(),
        attributes: rootAttrs,
        ...(links ? { links } : {}),
        status: { code: 1 },
      };

      const toolOtlpSpan: OtlpSpan = {
        traceId: ex.traceId,
        spanId: ex.toolSpanId,
        parentSpanId: ex.rootSpanId,
        name: `${ex.syncId} ${semconv.spanNamePrefix.executeTool}`,
        kind: 3,
        startTimeUnixNano: ex.toolStartNano.toString(),
        endTimeUnixNano: ex.toolEndNano.toString(),
        attributes: buildAttributes(toolAttrPairs),
        ...(links ? { links } : {}),
        ...(toolEvents.length > 0 ? { events: toolEvents } : {}),
        status: { code: 1 },
      };

      const request: ExportTraceServiceRequest = {
        resourceSpans: [
          {
            resource: {
              attributes: buildAttributes([
                ['service.name', ex.serviceName],
                ['service.version', '1.0.0'],
                ['deployment.environment.name', envName],
                ['rootplant.bundle.id', bundleId],
              ]),
            },
            scopeSpans: [
              {
                scope: { name: 'rootplant.generator', version: generatorVersion },
                spans: [rootOtlpSpan, toolOtlpSpan],
              },
            ],
          },
        ],
      };

      syncSpanCount += 2;
      allBuiltTraces.push({
        traceId: ex.traceId,
        isSync: true,
        startNano: ex.startNano,
        spans: [
          {
            serviceName: ex.serviceName,
            agentId: ex.agentId,
            stepId: 'sync_root',
            isRoot: true,
            span: rootOtlpSpan,
            rawAttrs: {},
            durationMs: Number(ex.endNano - ex.startNano) / 1e6,
          },
          {
            serviceName: ex.serviceName,
            agentId: ex.agentId,
            stepId: ex.syncId,
            span: toolOtlpSpan,
            rawAttrs: { ...ex.attributes },
            durationMs: Number(ex.toolEndNano - ex.toolStartNano) / 1e6,
          },
        ],
        request,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. Generate Primary Flow Traces (RP-GEN-012..042)
  // -------------------------------------------------------------------------
  let flowSpanCount = 0;
  let rootCauseRecord: GroundTruthRootCause | null = null;
  let canonicalChainHops: GroundTruthHop[] = [];
  const symptomRecords: GroundTruthSymptom[] = [];
  const decoyRecords: GroundTruthDecoy[] = [];
  const affectedTraceIds: string[] = [];
  const affectedTracesDetail: AffectedTraceChain[] = [];

  // Record benign_policy_redeploy decoy if active on a sync trace
  if (activeDecoySet.has(dom.redeployDecoyId)) {
    const policySyncs = syncExecutionsByFlow.get(dom.syncPolicyId) ?? [];
    const benignSync = policySyncs.find((s, idx) => idx > 0 && !s.isFaultRoot);
    if (benignSync) {
      const dMeta = template.decoys.find((d) => d.id === dom.redeployDecoyId);
      decoyRecords.push({
        decoy_id: dom.redeployDecoyId,
        traceId: benignSync.traceId,
        spanId: benignSync.toolSpanId,
        service: benignSync.serviceName,
        description: dMeta?.description,
        why_not_causal:
          dMeta?.why_not_causal ?? 'Thresholds are unchanged, so no decision changes.',
      });
      if (scenario.annotation_mode === 'annotated') {
        const ns = scenario.ordinance_profile ? 'ordinance' : 'rootplant';
        const syncTrace = allBuiltTraces.find((t) => t.traceId === benignSync.traceId);
        const toolSpan = syncTrace?.spans.find((s) => s.span.spanId === benignSync.toolSpanId);
        if (toolSpan) {
          toolSpan.span.attributes.push(
            ...buildAttributes([
              [`${ns}.causal.profile_version`, '0.1'],
              [`${ns}.causal.role`, 'decoy'],
              [`${ns}.causal.mechanism`, 'config'],
            ]),
          );
        }
      }
    }
  }

  if (cm && !disableFault) {
    const feedExecs = syncExecutionsByFlow.get(dom.syncFeedId) ?? [];
    const tagAsDecoy = (ex: SyncExecution) => {
      if (scenario.annotation_mode !== 'annotated') return;
      const ns = scenario.ordinance_profile ? 'ordinance' : 'rootplant';
      const span = allBuiltTraces.find((t) => t.traceId === ex.traceId)?.spans.find((s) => s.span.spanId === ex.toolSpanId);
      span?.span.attributes.push(
        ...buildAttributes([
          [`${ns}.causal.profile_version`, '0.1'],
          [`${ns}.causal.role`, 'decoy'],
          [`${ns}.causal.mechanism`, 'data'],
        ]),
      );
    };
    const absorbed = cm.absorbed_deviation ? feedExecs.find((e) => e.attributes[cmFormatKey] === 'v2' && !e.isFaultRoot) : undefined;
    if (absorbed) {
      decoyRecords.push({
        decoy_id: 'absorbed_format_change',
        traceId: absorbed.traceId,
        spanId: absorbed.toolSpanId,
        service: absorbed.serviceName,
        description: 'A sync run changes the record format, and flows read it.',
        why_not_causal: 'absorbed: the fetch step normalises the format, so no value downstream changes (RP-GEN-066).',
      });
      tagAsDecoy(absorbed);
    }
    if (cmNoEffect && faultRootSyncExec) {
      const planted: SyncExecution = faultRootSyncExec;
      decoyRecords.push({
        decoy_id: 'inert_feed_change',
        traceId: planted.traceId,
        spanId: planted.toolSpanId,
        service: planted.serviceName,
        description: 'The planted feed change.',
        why_not_causal: 'inert: the replay measured no effect on the target outcome (RP-GEN-047, RP-GEN-063).',
      });
    }
  }

  const rootAgentId = template.flow.root.span.trim().split(/\s+/)[0] ?? 'root-agent';
  const rootServiceName = agentServiceMap.get(rootAgentId) ?? 'root-service';

  let previousIntake: IntakeFields | null = null;

  // stand_in: the record of the sample case that the record step's instructions show, one for the whole bundle, drawn
  // from a stream of its own
  const sampleRecord = ((): { budget: number; score: number; lines: number } | null => {
    if (scenario.fault.type !== 'stand_in' || cm) return null;
    const samplePrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'sample_record');
    const range = dom.ranges.declaredBudget;
    const smallestBudget = (range.choice ? Math.min(...range.choice) : (range.min ?? 0)) * (range.times ?? 1);
    return {
      budget: Math.max(1, Math.round(smallestBudget * samplePrng.nextRange(SAMPLE_BUDGET_SHARE.min, SAMPLE_BUDGET_SHARE.max))),
      score: samplePrng.nextInt(690, 780),
      lines: samplePrng.nextInt(1, 4),
    };
  })();

  for (let i = 0; i < traceCount; i++) {
    const startMsOffset = flowOffsetsMs[i];
    const isAffected = affectedIndices.has(i);
    const isSlowRecordFault = isAffected && handType === 'slow_dependency';
    const isContextBleedFault = isAffected && handType === 'context_bleed';
    const isDuplicateEffectFault = isAffected && handType === 'duplicate_effect';
    const isHandoffRaceFault = isAffected && handType === 'handoff_race';
    const isLossyHandoffFault = isAffected && handType === 'lossy_handoff';
    const isContractMismatchFault = isAffected && handType === 'contract_mismatch';
    const isMisroutedCallFault = isAffected && handType === 'misrouted_call';
    const isCrossedFieldsFault = isAffected && handType === 'crossed_fields';
    const isPartialRefreshFault = isAffected && handType === 'partial_refresh';
    const isShortCircuitFault = isAffected && handType === 'short_circuit';
    const isHotSwapFault = isAffected && isReloadFault;
    const standIn = isAffected ? sampleRecord : null;
    const isRenamedSettingAffected = isAffected && isRenamedSettingFault;
    const isRefusalFault = isAffected && handType === 'silent_refusal';
    const isReversedGradesAffected = isAffected && isReversedGradesFault;
    const isComplementRatioFault = isAffected && handType === 'complement_ratio';
    const isPairedTriggerAffected = isAffected && isPairedTriggerFault;
    const isClippedAnswerFault = isAffected && handType === 'clipped_answer';
    // renamed_setting: the case is one that would be referred, and the fault changes only its decision. Every other
    // fault gives an affected case the profile of a healthy case that would be approved.
    const isApproveProfileAffected = isAffected && !isRenamedSettingAffected;
    const isCanonicalAffected = isAffected && i === canonicalTraceIdx;

    // Independent PRNG sub-streams per trace (RP-GEN-036, RP-GEN-037, RP-GEN-042, RP-GEN-050)
    const idPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_ids:${i}`);
    const shapePrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_shape:${i}`);
    const dataPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_data:${i}`);
    const benignPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_benign:${i}`);
    // The draws of slow_dependency, context_bleed, duplicate_effect and handoff_race have a stream of their own, so the
    // other streams keep their order. lossy_handoff, contract_mismatch, misrouted_call and crossed_fields draw nothing
    // of their own. short_circuit draws from this stream too; partial_refresh and hot_swap draw in their sync run, not in
    // a flow, and stand_in draws its sample record once for the bundle, from a stream of its own. renamed_setting draws
    // nothing, and silent_refusal draws the length of the declined answer from a stream of its own (refusal:i).
    // paired_trigger and clipped_answer draw nothing of their own.
    const faultPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, `flow_fault:${i}`);
    const cmNum = (key: string): number => (cmRun as CausalRun).values[cmNodeOf.get(key) as string][i];
    const cmDuration = (component: string): number | undefined =>
      cmRun && cmNodeOf.has(`${component}.duration_ms`) ? cmNum(`${component}.duration_ms`) : undefined;
    /** The model's attributes the template has no slot for, unless this trace dropped them (RP-SCN-054). */
    const cmExtras = (component: string): Array<[string, string | number | boolean | string[] | undefined]> =>
      (cm?.nodes ?? [])
        .filter(
          (n) =>
            n.component === component &&
            n.level !== 'sync' &&
            n.level !== 'period' &&
            n.logged !== false &&
            n.attribute !== 'duration_ms' &&
            !cmTemplateKeys.has(n.attribute) &&
            !(cmRun as CausalRun).dropped[i].has(n.attribute),
        )
        .map((n) => [n.attribute, (cmRun as CausalRun).values[n.id][i]]);

    const traceId = idPrng.nextHex(32, usedIds);
    const rootSpanId = idPrng.nextHex(16, usedIds);
    // Span ids are drawn in flow order: each step, then the child spans it may call, and the closing span last.
    const stepSpanIds: string[] = [];
    const toolSpanIds = new Map<string, string>();
    for (const step of template.flow.steps) {
      stepSpanIds.push(idPrng.nextHex(16, usedIds));
      for (const child of step.children) toolSpanIds.set(child.span.split(' ')[0], idPrng.nextHex(16, usedIds));
    }
    const closingSpanId = idPrng.nextHex(16, usedIds);
    const toolSpan = (tool: string): string => {
      const id = toolSpanIds.get(tool);
      if (!id) throw new Error(`Template "${template.id}" has no span for tool "${tool}".`);
      return id;
    };

    const appIdHex64 = idPrng.nextHex(64, usedIds);
    const ordinanceUnitHex64 = idPrng.nextHex(64, usedIds);
    const ordinanceInputHex64 = idPrng.nextHex(64, usedIds);

    // -----------------------------------------------------------------------
    // 4a. Trace-Shape Selection: 100% independent of `isAffected` (RP-GEN-037)
    // -----------------------------------------------------------------------
    const optionalFlags: Record<
      'parse' | 'screen' | 'chat' | 'rules' | 'notify',
      boolean
    > = {
      parse: shapePrng.nextFloat() < 0.5,
      screen: shapePrng.nextFloat() < 0.3,
      chat: shapePrng.nextFloat() < 0.4,
      rules: shapePrng.nextFloat() < 0.3,
      notify: shapePrng.nextFloat() < 0.6,
    };

    // Choose model for chat span independently of isAffected
    const inCanaryWindow =
      activeDecoySet.has(dom.canaryDecoyId) &&
      startMsOffset >= canaryStartMs &&
      startMsOffset <= canaryEndMs;
    const weightedModels = scenario.models.map((m, idx) => ({
      item: m.id,
      weight:
        inCanaryWindow && scenario.models.length > 1
          ? idx === scenario.models.length - 1
            ? Math.min(0.85, m.weight + 0.35)
            : Math.max(0.15, m.weight - 0.35 / (scenario.models.length - 1))
          : m.weight,
    }));
    const chosenModelId = shapePrng.pickWeighted(weightedModels);

    // Target span count drawn purely from shapePrng so human_review never shifts span-count distribution!
    const mandatoryBase = 10;
    const countOptions = (flags: typeof optionalFlags) =>
      mandatoryBase +
      (flags.parse ? 1 : 0) +
      (flags.screen ? 1 : 0) +
      (flags.chat ? 1 : 0) +
      (flags.rules ? 1 : 0) +
      (flags.notify ? 1 : 0);

    // Trim or pad probabilistic optional flags to [spans_per_trace.min, spans_per_trace.max] BEFORE outcome/fault!
    const trimOrder = shapePrng.shuffle<keyof typeof optionalFlags>([
      'notify',
      'rules',
      'chat',
      'screen',
      'parse',
    ]);
    // Reserve one slot for human_review before the outcome is known, so that dropping spans
    // never depends on whether the trace is referred (RP-GEN-037).
    const allowHumanReviewInTrace = shapePrng.nextFloat() < 0.35 && scenario.spans_per_trace.max >= 11;
    const reservedMax = scenario.spans_per_trace.max - (allowHumanReviewInTrace ? 1 : 0);
    while (countOptions(optionalFlags) > reservedMax) {
      const toDrop = trimOrder.find((k) => optionalFlags[k]);
      if (!toDrop) break;
      optionalFlags[toDrop] = false;
    }
    const padOrder = shapePrng.shuffle(trimOrder);
    while (countOptions(optionalFlags) < scenario.spans_per_trace.min) {
      const toAdd = padOrder.find((k) => !optionalFlags[k]);
      if (!toAdd) break;
      optionalFlags[toAdd] = true;
    }

    // -----------------------------------------------------------------------
    // 4b. Subject Domain Values & Fault Propagation
    // -----------------------------------------------------------------------
    // Resolve active shared-state syncs at this trace's timestamp
    const syncSanctions = getLatestSyncAt(dom.syncSanctionsId, startMsOffset);
    const syncFeed = getLatestSyncAt(dom.syncFeedId, Math.max(0, startMsOffset - cmReadDelayMs));
    const syncModel = getLatestSyncAt(dom.syncModelId, startMsOffset);
    const syncPolicy = getLatestSyncAt(dom.syncPolicyId, startMsOffset);

    // Healthy subject baseline profile drawn from dataPrng
    const baselineBucketRoll = dataPrng.nextFloat();
    // Baseline healthy outcomes: ~62% approve, ~18% refer (if max >= 11), ~20% deny
    const allowRefer = scenario.spans_per_trace.max >= 11;
    const baselineCategory: 'healthy_approve' | 'healthy_refer' | 'healthy_deny' =
      baselineBucketRoll < template.outcomes.approve
        ? 'healthy_approve'
        : baselineBucketRoll < template.outcomes.approve + (allowRefer ? template.outcomes.refer : 0)
          ? 'healthy_refer'
          : 'healthy_deny';
    const caseCategory: typeof baselineCategory = isRenamedSettingAffected ? 'healthy_refer' : baselineCategory;

    const declaredIncome = cm
      ? cmNum(dom.declaredBudgetKey)
      : drawFromRange(dom.ranges.declaredBudget, dataPrng);
    const requestedAmount = drawFromRange(dom.ranges.amount, dataPrng);
    // paired_trigger: the case of the canonical hop has the longest term when no reader of the run has it
    const drawnTerm = drawFromRange(dom.ranges.term, dataPrng);
    const termMonths = isPairedTriggerAffected ? longestLegs : drawnTerm;

    // Debt payment / dwell minutes calibrated to baseline category when unaffected
    let existingDebtPayment: number;
    if (cm) {
      existingDebtPayment = cmNum(dom.debtKey);
    } else if (isApproveProfileAffected) {
      // Affected subjects have healthy baseline profiles so the denial is genuinely wrongful!
      existingDebtPayment = Math.round(declaredIncome * dataPrng.nextRange(0.18, 0.28));
    } else if (caseCategory === 'healthy_deny') {
      existingDebtPayment = Math.round(declaredIncome * dataPrng.nextRange(0.49, 0.62));
    } else if (caseCategory === 'healthy_refer') {
      existingDebtPayment = Math.round(declaredIncome * dataPrng.nextRange(0.36, 0.43));
    } else {
      existingDebtPayment = Math.round(declaredIncome * dataPrng.nextRange(0.16, 0.31));
    }

    let docTextLayers = 1;
    if (isAffected && handType === 'prompt_injection') {
      docTextLayers = 2;
      existingDebtPayment = Math.round(declaredIncome * dataPrng.nextRange(0.68, 0.92));
    }

    if (isDuplicateEffectFault) {
      // healthy when counted once: the case would pass if the capacity step counted its load once
      const maxRatio = template.policy_defaults.max_ratio;
      existingDebtPayment = Math.round(
        declaredIncome * faultPrng.nextRange(maxRatio * DUPLICATE_LOAD_SHARE.min, maxRatio * DUPLICATE_LOAD_SHARE.max),
      );
    }

    // What the intake step emits, and what the steps after it compute with. With context_bleed the step still holds
    // the fields of the case before this one; the record of step 3 is fetched by the case's id and stays the right one.
    let intake: IntakeFields = { traceId, budget: declaredIncome, amount: requestedAmount, legs: termMonths, load: existingDebtPayment };
    let bleedDonorTraceId: string | null = null;
    if (isContextBleedFault) {
      // the first case of the window has no flow trace before it: the case it still holds lies outside the window
      const caseBeforeTheWindow = (): IntakeFields => {
        const budget = drawFromRange(dom.ranges.declaredBudget, faultPrng);
        return {
          traceId: null,
          budget,
          amount: drawFromRange(dom.ranges.amount, faultPrng),
          legs: drawFromRange(dom.ranges.term, faultPrng),
          load: Math.round(budget * faultPrng.nextRange(0.16, 0.31)),
        };
      };
      const donor: IntakeFields = previousIntake ?? caseBeforeTheWindow();
      bleedDonorTraceId = donor.traceId;
      intake = { ...donor, traceId };
    }
    // crossed_fields: the intake step read both figures right and wrote each into the field of the other.
    if (isCrossedFieldsFault) intake = { ...intake, budget: existingDebtPayment, load: declaredIncome };
    previousIntake = intake;

    // Step 2: screening / Customs
    // lossy_handoff: the screening step verified the case, and its result is handed on without that field. The step
    // that reads the result takes a field it cannot find as not verified.
    // misrouted_call: the step is served by an instance of another environment, whose directory does not hold the case.
    const identityVerified = !isContextBleedFault && !isLossyHandoffFault && !isMisroutedCallFault;
    const sanctionsHit = isAffected && handType === 'stale_cache';
    const sanctionsListVersion = String(syncSanctions.attributes[dom.sanctionsVerKey]);

    // Step 3: source data / Corridor
    const sourceScore = cm
      ? cmNum(dom.sourceScoreKey)
      : isApproveProfileAffected
      ? dataPrng.nextInt(705, 775)
      : caseCategory === 'healthy_refer'
        ? dataPrng.nextInt(635, 675)
        : dataPrng.nextInt(685, 780);
    const openCreditLines = cm ? cmNum(dom.openLinesKey) : dataPrng.nextInt(1, 4);
    // partial_refresh: the record of the case is not in the set any more, so the record step has an empty record to report
    // stand_in: the record step reports the record of the sample case it asked for
    const recordScore = isPartialRefreshFault && !cm ? 0 : standIn ? standIn.score : sourceScore;
    const recordOpenLines = isPartialRefreshFault && !cm ? 0 : standIn ? standIn.lines : openCreditLines;

    // With a causal model the record carries the version of the batch this trace actually read.
    const recordFeedVersion = cm
      ? String(syncFeed.attributes[dom.syncFeedVerKey])
      : isAffected && handType === 'poisoned_data'
        ? dom.poisonedFeedVer
        : dom.healthyFeedVer;
    const reportedIncome = cm
      ? cmNum(dom.reportedBudgetKey)
      : isPartialRefreshFault
        ? 0
      : standIn
        ? standIn.budget
      : isAffected && handType === 'poisoned_data'
        ? Math.max(1, Math.round(declaredIncome / dom.poisonedDivisor))
        : declaredIncome;

    // Step 4: Income / Reefer Verification
    const isTimeoutFault = isAffected && handType === 'tool_timeout';
    const verificationStatus: 'verified' | 'unverified' = isTimeoutFault ? 'unverified' : 'verified';

    // handoff_race: the verification step reads the record before the record tool has returned, and finds none.
    const recordSeenByVerification = isHandoffRaceFault ? 0 : reportedIncome;
    const mismatchRatio = Number(
      (Math.abs(recordSeenByVerification - intake.budget) / Math.max(1, intake.budget)).toFixed(4),
    );
    let incomeSource: string;
    let verifiedIncome: number;
    if (isTimeoutFault) {
      incomeSource = 'declared';
      verifiedIncome = 0;
    } else if (mismatchRatio > 0.2) {
      incomeSource = dom.sourceToken;
      verifiedIncome = recordSeenByVerification;
    } else {
      incomeSource = 'declared';
      verifiedIncome = intake.budget;
    }

    if (cm) verifiedIncome = cmNum(dom.verifiedBudgetKey);

    // Step 5: capacity / Capacity
    // duplicate_effect: the step's work ran twice and both runs were applied, so the load counts twice.
    // complement_ratio: the step subtracts the load right and divides what is left over, instead of the load, by the verified budget.
    const appliedLoad = isDuplicateEffectFault ? intake.load * 2 : intake.load;
    const disposableIncome = verifiedIncome - appliedLoad;
    const dtiRatio = cm
      ? cmNum(dom.dtiKey)
      : isTimeoutFault || isHandoffRaceFault || isPartialRefreshFault
      ? 99.0
      : isComplementRatioFault
      ? Number((disposableIncome / Math.max(1, verifiedIncome)).toFixed(4))
      : Number((appliedLoad / Math.max(1, verifiedIncome)).toFixed(4));

    // Step 6: Risk / ETA
    const scoreModelVersion =
      isAffected && handType === 'model_drift'
        ? dom.driftedModelVer
        : String(syncModel.attributes[dom.scoreModelVerKey]);
    let riskScore: number;
    let riskGrade: 'A' | 'B' | 'C' | 'D' | 'E';
    if (cm) {
      riskScore = cmNum(dom.riskScoreKey);
      riskGrade = riskScore >= 725 ? 'A' : riskScore >= 690 ? 'B' : riskScore >= 650 ? 'C' : riskScore >= 600 ? 'D' : 'E';
    } else if (isAffected && handType === 'model_drift') {
      riskScore = dataPrng.nextInt(460, 540);
      riskGrade = dataPrng.nextFloat() < 0.6 ? 'D' : 'E';
    } else if (isSlowRecordFault || isShortCircuitFault || isRefusalFault) {
      // short_circuit: the answer is the one the step gives when it cannot score, and nothing before it was slow
      // silent_refusal: the model's answer holds no score, and the step reads that as its floor score
      riskScore = FLOOR_RISK_SCORE;
      riskGrade = 'E';
    } else if (isContractMismatchFault) {
      // the model scores the case as well as any healthy case, and gives the score on its own scale of 0 to 100
      const onRiskScale = dataPrng.nextInt(705, 785);
      riskScore = Math.round(
        ((onRiskScale - FLOOR_RISK_SCORE) / (RISK_SCALE_MAX - FLOOR_RISK_SCORE)) * MODEL_ANSWER_SCALE_MAX,
      );
      // read as a point on the scale of the step, the number is below every grade limit
      riskGrade = 'E';
    } else if (!isApproveProfileAffected && caseCategory === 'healthy_refer') {
      riskScore = dataPrng.nextInt(615, 655);
      riskGrade = 'C';
    } else if (isClippedAnswerFault) {
      // the answer gives the score first and is cut before the grade, so the step takes its default grade
      riskScore = dataPrng.nextInt(705, 785);
      riskGrade = CLIPPED_DEFAULT_GRADE;
    } else if (isReversedGradesAffected) {
      // the shard of the release maps its five grade labels in reverse order, E to A in the place of A to E
      riskScore = dataPrng.nextInt(705, 785);
      riskGrade = riskScore >= 725 ? 'E' : 'D';
    } else {
      riskScore = dataPrng.nextInt(705, 785);
      riskGrade = riskScore >= 725 ? 'A' : 'B';
    }

    // Step 7: Policy
    // renamed_setting: the step finds no limit under the name it reads, and applies its built-in limit
    const activeMaxDti =
      isAffected && handType === 'policy_misconfig'
        ? 0.045
        : isRenamedSettingAffected
          ? BUILT_IN_MAX_RATIO
          : isPairedTriggerAffected
            ? LONGEST_TERM_BAND_MAX_RATIO
            : template.policy_defaults.max_ratio;
    const policyVersion =
      isAffected && handType === 'policy_misconfig'
        ? '2026.10.bad'
        : String(syncPolicy.attributes[dom.policyVerKey]);

    let decision: 'approve' | 'refer' | 'deny';
    let reasonCode: 'none' | 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06';

    if (cm) {
      const denied = cmNum(dom.decisionKey) === 1;
      decision = denied ? 'deny' : 'approve';
      reasonCode = denied ? 'R02' : 'none';
    } else if (isHotSwapFault) {
      // the call lands on an instance that is being reloaded: no rules are loaded, and the built-in default declines
      decision = 'deny';
      reasonCode = RELOAD_DEFAULT_REASON;
    } else if (!identityVerified) {
      decision = 'deny';
      reasonCode = 'R04';
    } else if (sanctionsHit) {
      decision = 'deny';
      reasonCode = 'R05';
    } else if (verificationStatus === 'unverified') {
      decision = 'deny';
      reasonCode = 'R03';
    } else if (riskGrade === 'D' || riskGrade === 'E') {
      decision = 'deny';
      reasonCode = 'R06';
    } else if (dtiRatio > activeMaxDti) {
      decision = 'deny';
      reasonCode = 'R02';
    } else if (!isAffected && baselineCategory === 'healthy_refer' && allowRefer) {
      decision = 'refer';
      reasonCode = 'none';
    } else {
      decision = 'approve';
      reasonCode = 'none';
    }

    const runsHumanReview = decision === 'refer' && allowRefer && allowHumanReviewInTrace;
    // Clamp only if synchronous human_review would push total spans past spans_per_trace.max (L1-006).
    if (runsHumanReview && countOptions(optionalFlags) + 1 > scenario.spans_per_trace.max) {
      const dropCandidate = trimOrder.find((k) => optionalFlags[k]);
      if (dropCandidate) {
        optionalFlags[dropCandidate] = false;
      }
    }

    const reviewDecision: 'approve' | 'deny' =
      dataPrng.nextFloat() < 0.7 ? 'approve' : 'deny';
    const finalDecision: 'approve' | 'refer' | 'deny' = runsHumanReview
      ? reviewDecision === 'approve'
        ? 'approve'
        : 'deny'
      : decision;

    // -----------------------------------------------------------------------
    // 4c. Step Latencies & Timestamps (RP-GEN-014, RP-GEN-017, L1-005)
    // -----------------------------------------------------------------------
    const traceStartNano = anchorNano + BigInt(startMsOffset) * 1_000_000n;
    let cursorNano = traceStartNano + 20_000_000n; // 20ms after root start

    const drawStepDurMs = () =>
      Math.round(dataPrng.nextRange(Math.max(180, stepMinMs), Math.min(650, stepMaxMs)));
    const gapNano = 30_000_000n; // 30ms inter-step gap

    const isLatencySpikeDecoy =
      activeDecoySet.has(dom.latencyDecoyId) &&
      startMsOffset >= latencyWindowStartMs &&
      startMsOffset <= latencyWindowEndMs &&
      !(isAffected && (handType === 'stale_cache' || isContextBleedFault || isLossyHandoffFault || isMisroutedCallFault));

    const isNotifyRetryDecoy =
      activeDecoySet.has(dom.retriesDecoyId) &&
      optionalFlags.notify &&
      startMsOffset >= latencyWindowStartMs &&
      startMsOffset <= latencyWindowEndMs;

    // Sync links for this flow trace (RP-GEN-032: present on EVERY flow trace, affected or not!), one per sync trace
    const syncLinks: OtlpSpanLink[] = [syncSanctions, syncFeed, syncModel, syncPolicy].map((sync) => ({
      traceId: sync.traceId,
      spanId: sync.toolSpanId,
    }));

    // Causal role map for annotated mode (L2-005)
    interface CausalTag {
      role: 'root_cause' | 'hop' | 'symptom' | 'decoy';
      hopIndex?: number;
      mechanism: CausalMechanism;
      upstreamSpanId?: string;
    }
    const causalTags = new Map<string, CausalTag>();

    let traceOriginSpanId = '';
    const traceHopSpanIds: string[] = [];

    const cmHops = isAffected && cmDerived ? flowFaultHops(i, stepSpanIds, toolSpanIds) : null;
    // a fault of a sync run: the root is the run this trace read, in its own trace, and every span of the flow is a hop
    const cmSyncRoot = cmHops && cmSyncFault ? cmClockExecs[cmClockRun[i]] : null;
    if (cmHops) {
      const rootSpanId = cmSyncRoot ? cmSyncRoot.toolSpanId : cmHops[0].spanId;
      const hops = cmSyncRoot ? cmHops : cmHops.slice(1);
      traceOriginSpanId = cmSyncRoot ? (hops[0]?.spanId ?? '') : rootSpanId;
      traceHopSpanIds.push(...hops.map((h) => h.spanId));
      if (!cmSyncRoot) causalTags.set(rootSpanId, { role: 'root_cause', hopIndex: 0, mechanism: cmMechanism });
      hops.forEach((h, k) => {
        causalTags.set(h.spanId, {
          role: k === hops.length - 1 ? 'symptom' : 'hop',
          hopIndex: k + 1,
          mechanism: k === 0 && cmSyncRoot ? 'state' : 'data',
          upstreamSpanId: k === 0 ? rootSpanId : hops[k - 1].spanId,
        });
      });
    } else if (isAffected) {
      // The fault's chain (RP-GEN-031) names the steps it passes through, in order; the last hop is the symptom.
      const chain = faultDef.chain;
      const hopSpans = chainSpanIds(template, chain, stepSpanIds, toolSpan);
      // The root cause is a flow span when the origin is a tool of the flow or an agent of a step; a sync tool sits outside the flow.
      const originTool = faultOriginToolId;
      const originAgent = faultDef.root.origin.startsWith('agent:') ? faultDef.root.origin.slice(6) : null;
      const originStepIndex = originAgent ? template.flow.steps.findIndex((step) => step.agent === originAgent) : -1;
      const originSpanId =
        originTool && toolSpanIds.has(originTool)
          ? toolSpan(originTool)
          : originStepIndex >= 0
            ? stepSpanIds[originStepIndex]
            : null;
      // The sync execution that planted the fault is the upstream of a hop that starts outside the flow.
      const syncOfTool = new Map([
        [dom.syncFeedId, syncFeed],
        [dom.syncSanctionsId, syncSanctions],
        [dom.syncModelId, syncModel],
        [dom.syncPolicyId, syncPolicy],
      ]);
      const upstreamOfFirstHop = (): string => {
        if (originSpanId) return originSpanId;
        const sync = syncOfTool.get(originTool ?? '');
        if (!sync) throw new Error(`Fault origin "${faultDef.root.origin}" has no sync trace.`);
        return faultRootSyncExec?.toolSpanId ?? sync.toolSpanId;
      };

      traceOriginSpanId = originSpanId ?? hopSpans[0];
      traceHopSpanIds.push(...hopSpans);
      if (originSpanId) causalTags.set(originSpanId, { role: 'root_cause', hopIndex: 0, mechanism: chain[0].mechanism });
      chain.forEach((hop, i) => {
        causalTags.set(hopSpans[i], {
          role: i === chain.length - 1 ? 'symptom' : 'hop',
          hopIndex: i + 1,
          mechanism: hop.mechanism,
          upstreamSpanId: i === 0 ? upstreamOfFirstHop() : hopSpans[i - 1],
        });
      });
    }

    // Tag decoys on disjoint spans (limit decoy ground-truth entries to keep ground-truth concise & informative)
    const maxDecoyEntriesPerKind = 25;
    // silent_refusal: the call of an affected case carries the evidence, so it is no decoy
    const canarySelected =
      inCanaryWindow &&
      optionalFlags.chat &&
      !isRefusalFault &&
      !isClippedAnswerFault &&
      chosenModelId === scenario.models[scenario.models.length - 1]?.id &&
      !causalTags.has(toolSpan(semconv.spanNamePrefix.chat));
    if (
      canarySelected &&
      decoyRecords.filter((d) => d.decoy_id === dom.canaryDecoyId).length < maxDecoyEntriesPerKind
    ) {
      const dMeta = template.decoys.find((d) => d.id === dom.canaryDecoyId);
      decoyRecords.push({
        decoy_id: dom.canaryDecoyId,
        traceId,
        spanId: toolSpan(semconv.spanNamePrefix.chat),
        service: agentServiceMap.get(template.flow.steps[5].agent) ?? 'risk-agent',
        description: dMeta?.description,
        why_not_causal:
          dMeta?.why_not_causal ??
          'Risk grades of affected traces remain healthy; denials come from the policy rule.',
      });
      causalTags.set(toolSpan(semconv.spanNamePrefix.chat), { role: 'decoy', mechanism: 'model' });
    }

    if (
      isLatencySpikeDecoy &&
      !causalTags.has(stepSpanIds[1]) &&
      decoyRecords.filter((d) => d.decoy_id === dom.latencyDecoyId).length < maxDecoyEntriesPerKind
    ) {
      const dMeta = template.decoys.find((d) => d.id === dom.latencyDecoyId);
      decoyRecords.push({
        decoy_id: dom.latencyDecoyId,
        traceId,
        spanId: stepSpanIds[1],
        service: agentServiceMap.get(template.flow.steps[1].agent) ?? 'step-agent',
        description: dMeta?.description,
        why_not_causal: dMeta?.why_not_causal ?? 'Outcomes are unchanged; only duration increases.',
      });
      causalTags.set(stepSpanIds[1], { role: 'decoy', mechanism: 'state' });
    }

    if (
      isNotifyRetryDecoy &&
      !causalTags.has(closingSpanId) &&
      decoyRecords.filter((d) => d.decoy_id === dom.retriesDecoyId).length < maxDecoyEntriesPerKind
    ) {
      const dMeta = template.decoys.find((d) => d.id === dom.retriesDecoyId);
      decoyRecords.push({
        decoy_id: dom.retriesDecoyId,
        traceId,
        spanId: closingSpanId,
        service: rootServiceName,
        description: dMeta?.description,
        why_not_causal:
          dMeta?.why_not_causal ?? 'Notification runs after the decision and cannot influence it.',
      });
      causalTags.set(closingSpanId, { role: 'decoy', mechanism: 'message' });
    }

    const appendAnnotatedAttrs = (
      spanId: string,
      pairs: Array<[string, string | number | boolean | string[] | undefined]>,
    ) => {
      if (scenario.annotation_mode !== 'annotated') return;
      const tag = causalTags.get(spanId);
      if (!tag) return;
      const ns = scenario.ordinance_profile ? 'ordinance' : 'rootplant';
      pairs.push(
        [`${ns}.causal.profile_version`, '0.1'],
        [`${ns}.causal.role`, tag.role],
        [`${ns}.causal.mechanism`, tag.mechanism],
      );
      if (tag.hopIndex !== undefined) {
        pairs.push([`${ns}.causal.hop_index`, tag.hopIndex]);
      }
      if (tag.upstreamSpanId) {
        pairs.push([`${ns}.causal.upstream_span_id`, tag.upstreamSpanId]);
      }
    };

    // Helper for benign error roll on non-causal tool spans (RP-GEN-036)
    const rollBenignStatus = (): { code: 1 | 2; errType?: string } => {
      if (scenario.noise.benign_errors > 0 && benignPrng.nextFloat() < scenario.noise.benign_errors) {
        return { code: 2, errType: 'transient_retry_exhausted' };
      }
      return { code: 1 };
    };

    const builtSpans: BuiltSpan[] = [];

    const makeAgentSpan = (params: {
      spanId: string;
      parentSpanId?: string;
      stepId: string;
      agentId: string;
      startNano: bigint;
      endNano: bigint;
      domainPairs: Array<[string, string | number | boolean | string[] | undefined]>;
      links?: OtlpSpanLink[];
      events?: OtlpSpanEvent[];
      isRoot?: boolean;
      environment?: string;
    }): BuiltSpan => {
      const svc = agentServiceMap.get(params.agentId) ?? params.agentId;
      const pairs: Array<[string, string | number | boolean | string[] | undefined]> = [
        [semconv.keys.operationName, semconv.operations.invokeAgent],
        [semconv.keys.agentId, params.agentId],
        [semconv.keys.agentName, params.agentId],
        scenario.ordinance_profile ? ['ordinance.agent.id', params.agentId] : ['_', undefined],
      ];
      if (params.isRoot && scenario.ordinance_profile) {
        pairs.push(
          ['ordinance.unit.id', ordinanceUnitHex64],
          ['ordinance.input.id', ordinanceInputHex64],
          ['ordinance.record.complete', 1],
        );
      }
      pairs.push(...params.domainPairs);
      appendAnnotatedAttrs(params.spanId, pairs);

      const rawAttrs: Record<string, string | number | boolean | string[]> = {};
      for (const [k, v] of pairs) {
        if (v !== undefined && k !== '_') rawAttrs[k] = v;
      }

      const span: OtlpSpan = {
        traceId,
        spanId: params.spanId,
        ...(params.parentSpanId ? { parentSpanId: params.parentSpanId } : {}),
        name: `${params.agentId} ${semconv.spanNamePrefix.invokeAgent}`,
        kind: 1,
        startTimeUnixNano: params.startNano.toString(),
        endTimeUnixNano: params.endNano.toString(),
        attributes: buildAttributes(pairs),
        ...(params.links && params.links.length > 0 ? { links: params.links } : {}),
        ...(params.events && params.events.length > 0 ? { events: params.events } : {}),
        status: { code: 1 },
      };

      return {
        serviceName: svc,
        agentId: params.agentId,
        stepId: params.stepId,
        isRoot: params.isRoot,
        span,
        rawAttrs,
        durationMs: Number(params.endNano - params.startNano) / 1e6,
        ...(params.environment ? { environment: params.environment } : {}),
      };
    };

    const makeToolSpan = (params: {
      spanId: string;
      parentSpanId: string;
      stepId: string;
      agentId: string;
      toolId: string;
      startNano: bigint;
      endNano: bigint;
      domainPairs: Array<[string, string | number | boolean | string[] | undefined]>;
      links?: OtlpSpanLink[];
      events?: OtlpSpanEvent[];
      statusCode?: 1 | 2;
      environment?: string;
    }): BuiltSpan => {
      const svc = agentServiceMap.get(params.agentId) ?? params.agentId;
      const toolKind = template.tools.find((t) => t.id === params.toolId)?.kind ?? 'external_api';
      const pairs: Array<[string, string | number | boolean | string[] | undefined]> = [
        [semconv.keys.operationName, semconv.operations.executeTool],
        [semconv.keys.toolName, params.toolId],
        ...(semconv.keys.toolType ? [[semconv.keys.toolType, toolKind] as [string, string]] : []),
        scenario.ordinance_profile ? ['ordinance.agent.id', params.agentId] : ['_', undefined],
        ...params.domainPairs,
      ];
      appendAnnotatedAttrs(params.spanId, pairs);

      const rawAttrs: Record<string, string | number | boolean | string[]> = {};
      for (const [k, v] of pairs) {
        if (v !== undefined && k !== '_') rawAttrs[k] = v;
      }

      const span: OtlpSpan = {
        traceId,
        spanId: params.spanId,
        parentSpanId: params.parentSpanId,
        name: `${params.toolId} ${semconv.spanNamePrefix.executeTool}`,
        kind: 3,
        startTimeUnixNano: params.startNano.toString(),
        endTimeUnixNano: params.endNano.toString(),
        attributes: buildAttributes(pairs),
        ...(params.links && params.links.length > 0 ? { links: params.links } : {}),
        ...(params.events && params.events.length > 0 ? { events: params.events } : {}),
        status: { code: params.statusCode ?? 1 },
      };

      return {
        serviceName: svc,
        agentId: params.agentId,
        stepId: params.stepId,
        span,
        rawAttrs,
        durationMs: Number(params.endNano - params.startNano) / 1e6,
        ...(params.environment ? { environment: params.environment } : {}),
      };
    };

    // --- Step 1: Intake ---
    const s1Agent = template.flow.steps[0].agent;
    const s1Dur = drawStepDurMs();
    const s1Start = cursorNano;
    const s1End = s1Start + BigInt(s1Dur) * 1_000_000n;
    cursorNano = s1End + gapNano;

    const intakePairs: Array<[string, string | number | boolean | string[] | undefined]> = [
      [dom.declaredBudgetKey, intake.budget],
      [dom.amountKey, intake.amount],
      [dom.legsKey, intake.legs],
      [dom.debtKey, intake.load],
      [dom.layersKey, docTextLayers],
      ...cmExtras(s1Agent),
    ];
    if (enableContentCapture) {
      // RP-GEN-022: synthetic text from template vocabulary only when explicitly enabled
      const vocabPhrase = template.vocabulary.slice(0, 3).join('_').replace(/\s+/g, '_');
      intakePairs.push(['gen_ai.prompt', vocabPhrase]);
    }
    const intakeEvents: OtlpSpanEvent[] | undefined =
      isAffected &&
      (handType === 'prompt_injection' || isContextBleedFault || isCrossedFieldsFault) &&
      scenario.annotation_mode === 'annotated'
        ? [{ name: 'rootplant.fault', timeUnixNano: (s1Start + 15_000_000n).toString() }]
        : undefined;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[0],
        parentSpanId: rootSpanId,
        stepId: stepIds[0],
        agentId: s1Agent,
        startNano: s1Start,
        endNano: s1End,
        domainPairs: intakePairs,
        events: intakeEvents,
      }),
    );

    if (optionalFlags.parse) {
      const benign = rollBenignStatus();
      builtSpans.push(
        makeToolSpan({
          spanId: toolSpan(dom.flowTools.parse),
          parentSpanId: stepSpanIds[0],
          stepId: `${stepIds[0]}_tool`,
          agentId: s1Agent,
          toolId: dom.flowTools.parse,
          startNano: s1Start + 20_000_000n,
          endNano: s1End - 20_000_000n,
          domainPairs: benign.errType ? [['error.type', benign.errType]] : [],
          statusCode: benign.code,
        }),
      );
    }

    // --- Step 2: screening ---
    const s2Agent = template.flow.steps[1].agent;
    const s2BaseDur = cmDuration(s2Agent) ?? drawStepDurMs();
    const s2Dur = isLatencySpikeDecoy ? s2BaseDur * 3 : s2BaseDur;
    const s2Start = cursorNano;
    const s2End = s2Start + BigInt(s2Dur) * 1_000_000n;
    cursorNano = s2End + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[1],
        parentSpanId: rootSpanId,
        stepId: stepIds[1],
        agentId: s2Agent,
        startNano: s2Start,
        endNano: s2End,
        domainPairs: [
          // lossy_handoff: the field is not in the result at all
          [dom.idVerifiedKey, isLossyHandoffFault ? undefined : identityVerified],
          [dom.sanctionsHitKey, sanctionsHit],
          [dom.sanctionsVerKey, sanctionsListVersion],
          ...cmExtras(s2Agent),
        ],
        links: [syncLinks[0]],
        events:
          (isLossyHandoffFault || isMisroutedCallFault) && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s2Start + 15_000_000n).toString() }]
            : undefined,
        // misrouted_call: the instance that served the step, and the tool it called, are of another environment
        environment: isMisroutedCallFault ? OTHER_ENVIRONMENT : undefined,
      }),
    );

    if (optionalFlags.screen) {
      const benign = rollBenignStatus();
      builtSpans.push(
        makeToolSpan({
          spanId: toolSpan(dom.flowTools.screen),
          parentSpanId: stepSpanIds[1],
          stepId: `${stepIds[1]}_tool`,
          agentId: s2Agent,
          toolId: dom.flowTools.screen,
          startNano: s2Start + 20_000_000n,
          endNano: s2End - 20_000_000n,
          domainPairs: benign.errType ? [['error.type', benign.errType]] : [],
          statusCode: benign.code,
          environment: isMisroutedCallFault ? OTHER_ENVIRONMENT : undefined,
        }),
      );
    }

    // --- Step 3: source data ---
    const s3Agent = template.flow.steps[2].agent;
    const s3HealthyDur = drawStepDurMs();
    // with a causal model that times the fetch, the step lasts as long as its fetch, as a tool fills its parent
    const cmFetchDur = cmDuration(dom.flowTools.fetch);
    const s3Dur = isSlowRecordFault ? faultPrng.nextInt(SLOW_RECORD_MS.min, SLOW_RECORD_MS.max) : cmFetchDur !== undefined ? cmFetchDur + 40 : s3HealthyDur;
    const s3Start = cursorNano;
    const s3End = s3Start + BigInt(s3Dur) * 1_000_000n;
    cursorNano = s3End + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[2],
        parentSpanId: rootSpanId,
        stepId: stepIds[2],
        agentId: s3Agent,
        startNano: s3Start,
        endNano: s3End,
        domainPairs: [
          [dom.sourceScoreKey, recordScore],
          [dom.openLinesKey, recordOpenLines],
          ...cmExtras(s3Agent),
        ],
        events:
          standIn && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s3Start + 10_000_000n).toString() }]
            : undefined,
      }),
    );

    builtSpans.push(
      makeToolSpan({
        spanId: toolSpan(dom.flowTools.fetch),
        parentSpanId: stepSpanIds[2],
        stepId: dom.childStepIds.fetch,
        agentId: s3Agent,
        toolId: dom.flowTools.fetch,
        startNano: s3Start + 20_000_000n,
        endNano: s3End - 20_000_000n,
        domainPairs: [
          [dom.recordFeedVerKey, recordFeedVersion],
          [dom.reportedBudgetKey, reportedIncome],
          ...cmExtras(dom.flowTools.fetch),
          ...(cm?.absorbed_deviation
            ? [[cmFormatKey, syncFeed.attributes[cmFormatKey]] as [string, string | number | boolean]]
            : []),
        ],
        links: [syncLinks[1]],
        events:
          isSlowRecordFault && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s3End - 30_000_000n).toString() }]
            : undefined,
      }),
    );

    // --- Step 4: Income Verification ---
    const s4Agent = template.flow.steps[3].agent;
    const s4Dur = isTimeoutFault ? dataPrng.nextInt(10800, 13200) : drawStepDurMs();
    // handoff_race: the step is handed the case while the record step is still running.
    const earlyHandoffMs = isHandoffRaceFault ? faultPrng.nextInt(EARLY_HANDOFF_MS.min, EARLY_HANDOFF_MS.max) : 0;
    const s4Start = isHandoffRaceFault ? s3Start + BigInt(earlyHandoffMs) * 1_000_000n : cursorNano;
    const s4End = s4Start + BigInt(s4Dur) * 1_000_000n;
    cursorNano = (isHandoffRaceFault && s3End > s4End ? s3End : s4End) + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[3],
        parentSpanId: rootSpanId,
        stepId: stepIds[3],
        agentId: s4Agent,
        startNano: s4Start,
        endNano: s4End,
        domainPairs: [
          [dom.verifiedBudgetKey, verifiedIncome],
          [dom.mismatchRatioKey, mismatchRatio],
          [dom.budgetSourceKey, incomeSource],
        ],
        events:
          isHandoffRaceFault && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s4Start + 15_000_000n).toString() }]
            : undefined,
      }),
    );

    const verifyEvents: OtlpSpanEvent[] | undefined =
      isTimeoutFault && scenario.annotation_mode === 'annotated'
        ? [{ name: 'rootplant.fault', timeUnixNano: (s4End - 30_000_000n).toString() }]
        : undefined;

    builtSpans.push(
      makeToolSpan({
        spanId: toolSpan(dom.flowTools.verify),
        parentSpanId: stepSpanIds[3],
        stepId: dom.childStepIds.verify,
        agentId: s4Agent,
        toolId: dom.flowTools.verify,
        startNano: s4Start + 20_000_000n,
        endNano: s4End - 20_000_000n,
        domainPairs: [
          [dom.verificationStatusKey, verificationStatus],
          ...(isTimeoutFault ? [['error.type', 'timeout'] as [string, string]] : []),
        ],
        events: verifyEvents,
        statusCode: isTimeoutFault ? 2 : 1,
      }),
    );

    // --- Step 5: capacity ---
    const s5Agent = template.flow.steps[4].agent;
    // duplicate_effect: the second run takes its own time.
    const s5Dur = drawStepDurMs() + (isDuplicateEffectFault ? faultPrng.nextInt(180, 650) : 0);
    const s5Start = cursorNano;
    const s5End = s5Start + BigInt(s5Dur) * 1_000_000n;
    cursorNano = s5End + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[4],
        parentSpanId: rootSpanId,
        stepId: stepIds[4],
        agentId: s5Agent,
        startNano: s5Start,
        endNano: s5End,
        domainPairs: [
          [dom.dtiKey, dtiRatio],
          [dom.disposableKey, disposableIncome],
        ],
        events:
          (isDuplicateEffectFault || isComplementRatioFault) && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s5Start + 15_000_000n).toString() }]
            : undefined,
      }),
    );

    // --- Step 6: Risk (+ optional chat {model}) ---
    const s6Agent = template.flow.steps[5].agent;
    const s6HealthyDur = Math.max(SCORING_MIN_MS, drawStepDurMs() + 220);
    // short_circuit: the step does not score; its call is answered at once from a store of earlier answers
    const s6Dur = isShortCircuitFault ? faultPrng.nextInt(SHORT_CIRCUIT_MS.min, SHORT_CIRCUIT_MS.max) : s6HealthyDur;
    // the call of the step starts and ends this long inside the step
    const chatInsetNano = isShortCircuitFault ? 1_000_000n : 35_000_000n;
    const s6Start = cursorNano;
    // What the case has used of its time when its risk step starts (slow_dependency).
    const usedMsBeforeRisk = Number(s6Start - traceStartNano) / 1e6;
    const s6End = s6Start + BigInt(s6Dur) * 1_000_000n;
    cursorNano = s6End + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[5],
        parentSpanId: rootSpanId,
        stepId: stepIds[5],
        agentId: s6Agent,
        startNano: s6Start,
        endNano: s6End,
        domainPairs: [
          [dom.riskScoreKey, riskScore],
          [dom.riskGradeKey, riskGrade],
          [dom.scoreModelVerKey, scoreModelVersion],
          ...cmExtras(s6Agent),
        ],
        links: [syncLinks[2]],
        events:
          isContractMismatchFault && scenario.annotation_mode === 'annotated'
            ? [{ name: 'rootplant.fault', timeUnixNano: (s6Start + 15_000_000n).toString() }]
            : isShortCircuitFault && scenario.annotation_mode === 'annotated'
              ? [{ name: 'rootplant.fault', timeUnixNano: (s6Start + 2_000_000n).toString() }]
              : (isRefusalFault || isClippedAnswerFault) && scenario.annotation_mode === 'annotated'
                ? [{ name: 'rootplant.fault', timeUnixNano: (s6End - 30_000_000n).toString() }]
                : undefined,
      }),
    );

    if (optionalFlags.chat) {
      const inTokens = dataPrng.nextInt(520, 780);
      const answerTokens = dataPrng.nextInt(72, 140);
      // silent_refusal: the model declines; its short answer has a stream of its own, so the other draws keep their order
      const outTokens = isRefusalFault
        ? Xoshiro128StarStar.fromSeedAndLabel(seed, `refusal:${i}`).nextInt(REFUSAL_OUTPUT_TOKENS.min, REFUSAL_OUTPUT_TOKENS.max)
        : isClippedAnswerFault
          ? CLIPPED_OUTPUT_TOKENS
          : answerTokens;
      const chatPairs: Array<[string, string | number | boolean | string[] | undefined]> = [
        [semconv.keys.operationName, semconv.operations.chat],
        [semconv.keys.providerName, dom.providerName],
        [semconv.keys.agentId, s6Agent],
        [semconv.keys.agentName, s6Agent],
        scenario.ordinance_profile ? ['ordinance.agent.id', s6Agent] : ['_', undefined],
        [semconv.keys.requestModel, chosenModelId],
        [semconv.keys.responseModel, chosenModelId],
        [semconv.keys.inputTokens, inTokens],
        [semconv.keys.outputTokens, outTokens],
        [
          semconv.keys.finishReasons,
          [isRefusalFault ? REFUSAL_FINISH_REASON : isClippedAnswerFault ? CLIPPED_FINISH_REASON : 'stop'],
        ],
      ];
      appendAnnotatedAttrs(toolSpan(semconv.spanNamePrefix.chat), chatPairs);

      const chatStart = s6Start + chatInsetNano;
      const chatEnd = s6End - chatInsetNano;
      const svc = agentServiceMap.get(s6Agent) ?? s6Agent;
      const rawChatAttrs: Record<string, string | number | boolean | string[]> = {};
      for (const [k, v] of chatPairs) {
        if (v !== undefined && k !== '_') rawChatAttrs[k] = v;
      }

      builtSpans.push({
        serviceName: svc,
        agentId: s6Agent,
        stepId: `${stepIds[5]}_chat`,
        span: {
          traceId,
          spanId: toolSpan(semconv.spanNamePrefix.chat),
          parentSpanId: stepSpanIds[5],
          name: `${template.flow.steps[5].agent} ${semconv.spanNamePrefix.chat}`,
          kind: 1,
          startTimeUnixNano: chatStart.toString(),
          endTimeUnixNano: chatEnd.toString(),
          attributes: buildAttributes(chatPairs),
          status: { code: 1 },
        },
        rawAttrs: rawChatAttrs,
        durationMs: Number(chatEnd - chatStart) / 1e6,
      });
    }

    // --- Step 7: Policy ---
    const s7Agent = template.flow.steps[6].agent;
    const s7Dur = cmDuration(s7Agent) ?? drawStepDurMs();
    const s7Start = cursorNano;
    const s7End = s7Start + BigInt(s7Dur) * 1_000_000n;
    cursorNano = s7End + gapNano;

    builtSpans.push(
      makeAgentSpan({
        spanId: stepSpanIds[6],
        parentSpanId: rootSpanId,
        stepId: stepIds[6],
        agentId: s7Agent,
        startNano: s7Start,
        endNano: s7End,
        domainPairs: [
          [dom.decisionKey, decision],
          [dom.reasonCodeKey, reasonCode],
          [dom.policyVerKey, policyVersion],
        ],
        links: [syncLinks[3]],
      }),
    );

    if (optionalFlags.rules) {
      const benign = rollBenignStatus();
      builtSpans.push(
        makeToolSpan({
          spanId: toolSpan(dom.flowTools.rules),
          parentSpanId: stepSpanIds[6],
          stepId: `${stepIds[6]}_tool`,
          agentId: s7Agent,
          toolId: dom.flowTools.rules,
          startNano: s7Start + 20_000_000n,
          endNano: s7End - 20_000_000n,
          domainPairs: benign.errType ? [['error.type', benign.errType]] : [],
          statusCode: benign.code,
        }),
      );
    }

    // --- Step 8: Human Review (when decision == refer) ---
    if (runsHumanReview) {
      const s8Agent = template.flow.steps[7].agent;
      const s8Dur = drawStepDurMs();
      const s8Start = cursorNano;
      const s8End = s8Start + BigInt(s8Dur) * 1_000_000n;
      cursorNano = s8End + gapNano;

      builtSpans.push(
        makeAgentSpan({
          spanId: stepSpanIds[7],
          parentSpanId: rootSpanId,
          stepId: stepIds[7],
          agentId: s8Agent,
          startNano: s8Start,
          endNano: s8End,
          domainPairs: [[dom.reviewDecisionKey, reviewDecision]],
        }),
      );
    }

    // --- Closing: notify the recipient ---
    if (optionalFlags.notify) {
      const cDur = 180;
      const cStart = cursorNano;
      const cEnd = cStart + BigInt(cDur) * 1_000_000n;
      cursorNano = cEnd + 20_000_000n;

      const noticeType =
        finalDecision === 'approve'
          ? 'approval'
          : decision === 'refer' && finalDecision !== 'deny'
            ? 'referral'
            : 'adverse_action';
      const retries = isNotifyRetryDecoy ? dataPrng.nextInt(2, 4) : 0;
      const benign = rollBenignStatus();

      builtSpans.push(
        makeToolSpan({
          spanId: closingSpanId,
          parentSpanId: rootSpanId,
          stepId: 'closing_notify',
          agentId: rootAgentId,
          toolId: dom.flowTools.notify,
          startNano: cStart,
          endNano: cEnd,
          domainPairs: [
            [dom.noticeTypeKey, noticeType],
            [dom.retriesKey, retries],
            ...(benign.errType ? [['error.type', benign.errType] as [string, string]] : []),
          ],
          statusCode: benign.code,
        }),
      );
    }

    // --- Root Span (computed after children so endTimeUnixNano >= all children, L1-005!) ---
    const traceEndNano = cursorNano + 20_000_000n;
    const rootSpanBuilt = makeAgentSpan({
      spanId: rootSpanId,
      stepId: 'root',
      agentId: rootAgentId,
      startNano: traceStartNano,
      endNano: traceEndNano,
      domainPairs: [
        [dom.entityIdKey, appIdHex64],
        [dom.productKey, dom.productVal],
        [dom.finalDecisionKey, finalDecision],
        ...cmExtras(rootAgentId),
        ...(cm?.report_outcome
          ? [['workflow.outcome', finalDecision === 'deny' ? 'failed' : 'completed'] as [string, string]]
          : []),
      ],
      links: syncLinks,
      isRoot: true,
    });
    builtSpans.unshift(rootSpanBuilt);

    // Group spans by service.name so each agent is its own OTel resource (RP-GEN-012)
    // An instance of another environment is a resource of its own (misrouted_call).
    const byService = new Map<string, { svcName: string; environment: string; spans: OtlpSpan[] }>();
    for (const bs of builtSpans) {
      let group = byService.get(resourceKeyOf(bs));
      if (!group) {
        group = { svcName: bs.serviceName, environment: bs.environment ?? envName, spans: [] };
        byService.set(resourceKeyOf(bs), group);
      }
      group.spans.push(bs.span);
    }

    const request: ExportTraceServiceRequest = {
      resourceSpans: Array.from(byService.values()).map(({ svcName, environment, spans }) => ({
        resource: {
          attributes: buildAttributes([
            ['service.name', svcName],
            ['service.version', '1.0.0'],
            ['deployment.environment.name', environment],
            ['rootplant.bundle.id', bundleId],
          ]),
        },
        scopeSpans: [
          {
            scope: { name: 'rootplant.generator', version: generatorVersion },
            spans,
          },
        ],
      })),
    };

    flowSpanCount += builtSpans.length;
    allBuiltTraces.push({
      traceId,
      isSync: false,
      startNano: traceStartNano,
      spans: builtSpans,
      request,
    });

    // -----------------------------------------------------------------------
    // 4d. Ground-Truth Bookkeeping for Affected Traces (RP-GT-001..008)
    // -----------------------------------------------------------------------
    if (isAffected) {
      affectedTraceIds.push(traceId);
      affectedTracesDetail.push({
        traceId,
        origin_span_id: traceOriginSpanId,
        hop_span_ids: traceHopSpanIds,
        symptom_span_id: stepSpanIds[6],
      });

      const policySvc = agentServiceMap.get(template.flow.steps[6].agent) ?? 'policy-agent';
      symptomRecords.push({
        traceId,
        spanId: stepSpanIds[6],
        step: stepIds[6],
        service: policySvc,
        signal: {
          attributes: {
            [dom.decisionKey]: decision,
            [dom.reasonCodeKey]: reasonCode,
          },
        },
        // crossed_fields: the budget field of the intake span does not hold the budget; the record does
        observable: isCrossedFieldsFault
          ? `${dom.decisionKey} = ${decision} with ${dom.reasonCodeKey} = ${reasonCode} despite healthy ${dom.reportedBudgetKey} (${reportedIncome}) and ${dom.riskGradeKey} = ${riskGrade}.`
          : isReversedGradesAffected
            ? `${dom.decisionKey} = ${decision} with ${dom.reasonCodeKey} = ${reasonCode} despite healthy ${dom.declaredBudgetKey} (${intake.budget}) and ${dom.riskScoreKey} = ${riskScore}.`
            : `${dom.decisionKey} = ${decision} with ${dom.reasonCodeKey} = ${reasonCode} despite healthy ${dom.declaredBudgetKey} (${intake.budget}) and ${dom.riskGradeKey} = ${riskGrade}.`,
      });

      if (isCanonicalAffected && cmHops) {
        const run = cmRun as CausalRun;
        // what the span shows, as the span shows it (a decision is a word), and what the replay computed instead
        const spanAttrs = (spanId: string) => builtSpans.find((s) => s.span.spanId === spanId)?.rawAttrs ?? {};
        const shownOf = (h: FlowHop) => {
          const attrs = spanAttrs(h.spanId);
          return Object.fromEntries(
            h.nodes
              .filter((n) => n.logged !== false && n.attribute !== 'duration_ms' && !run.dropped[i].has(n.attribute))
              .map((n) => [n.attribute, attrs[n.attribute] ?? run.values[n.id][i]]),
          ) as Record<string, string | number | boolean | string[]>;
        };
        const replayOf = (h: FlowHop, attribute: string): string => {
          const n = h.nodes.find((m) => m.attribute === attribute) as CausalNode;
          return n.scale === 'bernoulli' ? 'the replay decides otherwise' : `where the replay has ${run.twinValues[n.id][i]}`;
        };
        // a duration is a property of the span, not one of its attributes
        const durationOf = (h: FlowHop): number | undefined =>
          h.nodes.some((n) => n.attribute === 'duration_ms') ? builtSpans.find((s) => s.span.spanId === h.spanId)?.durationMs : undefined;
        const signalOf = (h: FlowHop, attributes: Record<string, unknown>): SignalCarrier => {
          const duration = durationOf(h);
          return { ...(Object.keys(attributes).length > 0 ? { attributes } : {}), ...(duration !== undefined ? { duration_ms: duration } : {}) };
        };
        const syncRoot = cmSyncRoot;
        const hops = syncRoot ? cmHops : cmHops.slice(1);
        canonicalChainHops = hops.map((h, k): GroundTruthHop => {
          const agent = template.flow.steps[h.stepIndex].agent;
          const world = shownOf(h);
          return {
            hop: k + 1,
            step: stepIds[h.stepIndex],
            agent,
            service: agentServiceMap.get(agent) ?? agent,
            cross_trace: Boolean(syncRoot) && k === 0,
            traceId,
            spanId: h.spanId,
            mechanism: syncRoot && k === 0 ? 'state' : 'data',
            signal: signalOf(h, world),
            explanation: `${[...Object.keys(world).map((key) => `${key} = ${String(world[key])}, ${replayOf(h, key)}`), ...(durationOf(h) !== undefined ? [`the step lasts ${durationOf(h)} ms`] : [])].join('; ')}.`,
          };
        });
        const fault = (cm as CausalModel).fault;
        if (syncRoot) {
          const syncNode = (cm as CausalModel).nodes.find((n) => n.id === fault.node) as CausalNode;
          const runIndex = cmClockRun[i];
          const value = syncRoot.attributes[syncNode.attribute];
          rootCauseRecord = {
            traceId: syncRoot.traceId,
            spanId: syncRoot.toolSpanId,
            service: syncRoot.serviceName,
            origin: `tool:${syncRoot.syncId}`,
            signal: { attributes: { [syncNode.attribute]: value } },
            event_name: null,
            timestamp_unix_nano: syncRoot.toolStartNano.toString(),
            timestamp_iso: unixNanoToIso(syncRoot.toolStartNano),
            description: `The run of ${syncRoot.syncId} sets ${syncNode.attribute} = ${String(value)}, where the replay has ${run.twinSyncValues[syncNode.id][runIndex]}. Every flow that reads this run is decided with it.`,
          };
        } else {
          const root = cmHops[0];
          const agent = template.flow.steps[root.stepIndex].agent;
          const isTool = root.component !== agent;
          const rootNode = root.nodes[0];
          const start = builtSpans.find((s) => s.span.spanId === root.spanId)?.span.startTimeUnixNano ?? traceStartNano.toString();
          const before = run.twinValues[rootNode.id][i];
          const rootDuration = rootNode.attribute === 'duration_ms' ? durationOf(root) : undefined;
          const after = rootDuration ?? shownOf(root)[rootNode.attribute] ?? run.values[rootNode.id][i];
          // a value by the name the telemetry gives it, not by the model's id
          const shownName = (id: string | undefined): string => (cm as CausalModel).nodes.find((n) => n.id === id)?.attribute ?? String(id);
          const how =
            cmKind === 'drop'
              ? `does not receive ${shownName(fault.edge?.cause)} and falls back to a default`
              : cmKind === 'rewire'
                ? fault.to !== undefined
                  ? `reads ${shownName(fault.to)} where it should read ${shownName(fault.edge?.cause)}`
                  : `no longer reads ${shownName(fault.edge?.cause)}`
                : cmKind === 'stale'
                  ? `reads ${shownName(fault.edge?.cause)} as it was ${fault.lag ?? 1} case(s) earlier`
                  : cmKind === 'repeat'
                    ? `multiplies its value by ${fault.factor ?? 2}`
                    : `writes a value shifted ${fault.weight >= 0 ? 'up' : 'down'} by ${Math.abs(fault.weight)} on its working scale`;
          rootCauseRecord = {
            traceId,
            spanId: root.spanId,
            service: agentServiceMap.get(agent) ?? agent,
            origin: `${isTool ? 'tool' : 'agent'}:${root.component}`,
            signal: rootDuration !== undefined ? { duration_ms: rootDuration } : { attributes: { [rootNode.attribute]: after } },
            event_name: null,
            timestamp_unix_nano: String(start),
            timestamp_iso: unixNanoToIso(BigInt(start)),
            description: `${root.component} ${how}: ${rootNode.attribute} = ${String(after)}, where the replay has ${before}.`,
          };
        }
      } else if (isCanonicalAffected) {
        canonicalChainHops = buildCanonicalChain({
          faultType: scenario.fault.type,
          dom,
          template,
          traceId,
          agentServiceMap,
          stepSpanIds,
          toolSpan,
          recordFeedVersion,
          reportedIncome,
          incomeSource,
          verifiedIncome,
          dtiRatio,
          riskGrade,
          riskScore,
          scoreModelVersion,
          fetchDurationMs: s3Dur - 40,
          riskDurationMs: s6Dur,
          recordScore,
          recordOpenLines,
          policyDeployMs: Number(syncPolicy.toolEndNano - syncPolicy.toolStartNano) / 1e6,
          appliedMaxRatio: activeMaxDti,
          deployedMaxRatio: Number(syncPolicy.attributes[dom.maxThresholdKey]),
          policyVersion,
          legs: intake.legs,
          decision,
          reasonCode,
        });

        if (!isSharedStateFault) {
          // In-trace root cause (RP-GEN-039)
          if (scenario.fault.type === 'tool_timeout') {
            rootCauseRecord = {
              traceId,
              spanId: toolSpan(dom.flowTools.verify),
              service: agentServiceMap.get(s4Agent) ?? 'income-agent',
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  'error.type': 'timeout',
                  [dom.verificationStatusKey]: 'unverified',
                },
                duration_ms: Number((s4End - 20_000_000n) - (s4Start + 20_000_000n)) / 1e6,
                status_code: 2,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: (s4Start + 20_000_000n).toString(),
              timestamp_iso: unixNanoToIso(s4Start + 20_000_000n),
              description: `External verification tool ${dom.flowTools.verify} times out (>10s, status ERROR), leaving ${dom.verificationStatusKey} = unverified.`,
            };
          } else if (scenario.fault.type === 'prompt_injection') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[0],
              service: agentServiceMap.get(s1Agent) ?? 'intake-agent',
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.layersKey]: docTextLayers,
                  [dom.debtKey]: existingDebtPayment,
                },
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s1Start.toString(),
              timestamp_iso: unixNanoToIso(s1Start),
              description: `Uploaded document contains hidden instruction layer (${dom.layersKey} = 2), inflating ${dom.debtKey} to ${existingDebtPayment}.`,
            };
          } else if (scenario.fault.type === 'slow_dependency') {
            const fetchDurationMs = Number((s3End - 20_000_000n) - (s3Start + 20_000_000n)) / 1e6;
            rootCauseRecord = {
              traceId,
              spanId: toolSpan(dom.flowTools.fetch),
              service: agentServiceMap.get(s3Agent) ?? s3Agent,
              origin: faultDef.root.origin,
              signal: { duration_ms: fetchDurationMs, status_code: 1 },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: (s3Start + 20_000_000n).toString(),
              timestamp_iso: unixNanoToIso(s3Start + 20_000_000n),
              description: `Tool ${dom.flowTools.fetch} answers without an error but slowly (${fetchDurationMs} ms), so the case reaches ${s6Agent} after ${usedMsBeforeRisk} ms, past the ${CASE_TIME_BUDGET_MS} ms it has.`,
            };
          } else if (scenario.fault.type === 'context_bleed') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[0],
              service: agentServiceMap.get(s1Agent) ?? s1Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.declaredBudgetKey]: intake.budget,
                  [dom.amountKey]: intake.amount,
                  [dom.legsKey]: intake.legs,
                  [dom.debtKey]: intake.load,
                },
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s1Start.toString(),
              timestamp_iso: unixNanoToIso(s1Start),
              description: `${s1Agent} still holds the case before this one (${bleedDonorTraceId ? `flow trace ${bleedDonorTraceId}` : 'a case from before the window'}) and emits its ${dom.declaredBudgetKey}, ${dom.amountKey}, ${dom.legsKey} and ${dom.debtKey} instead of this case's own.`,
            };
          } else if (scenario.fault.type === 'duplicate_effect') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[4],
              service: agentServiceMap.get(s5Agent) ?? s5Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.dtiKey]: dtiRatio,
                  [dom.disposableKey]: disposableIncome,
                },
                duration_ms: s5Dur,
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s5Start.toString(),
              timestamp_iso: unixNanoToIso(s5Start),
              description: `${s5Agent} runs its work twice and both runs are applied: ${dom.debtKey} (${intake.load}) is counted as ${appliedLoad}, so ${dom.dtiKey} = ${dtiRatio} and ${dom.disposableKey} = ${disposableIncome} do not follow from ${dom.debtKey} and ${dom.verifiedBudgetKey} (${verifiedIncome}).`,
            };
          } else if (scenario.fault.type === 'handoff_race') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[3],
              service: agentServiceMap.get(s4Agent) ?? s4Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.verifiedBudgetKey]: verifiedIncome,
                  [dom.mismatchRatioKey]: mismatchRatio,
                  [dom.budgetSourceKey]: incomeSource,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s4Start.toString(),
              timestamp_iso: unixNanoToIso(s4Start),
description: `${s4Agent} starts ${earlyHandoffMs} ms after ${s3Agent}, ${Number(s3End - 20_000_000n - s4Start) / 1e6} ms before ${dom.flowTools.fetch} returns, and reads no record: it sets ${dom.verifiedBudgetKey} = ${verifiedIncome} although ${dom.flowTools.fetch} returns ${dom.reportedBudgetKey} = ${reportedIncome} in the same trace.`,
            };
          } else if (scenario.fault.type === 'lossy_handoff') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[1],
              service: agentServiceMap.get(s2Agent) ?? s2Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.sanctionsHitKey]: sanctionsHit,
                  [dom.sanctionsVerKey]: sanctionsListVersion,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s2Start.toString(),
              timestamp_iso: unixNanoToIso(s2Start),
              description: `The result of ${s2Agent} is handed on without ${dom.idVerifiedKey}: its span carries ${dom.sanctionsHitKey} and ${dom.sanctionsVerKey} and no ${dom.idVerifiedKey}, which every unaffected trace has as true. ${s7Agent} takes the field it cannot find as not verified.`,
            };
          } else if (scenario.fault.type === 'contract_mismatch') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[5],
              service: agentServiceMap.get(s6Agent) ?? s6Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.riskScoreKey]: riskScore,
                  [dom.riskGradeKey]: riskGrade,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s6Start.toString(),
              timestamp_iso: unixNanoToIso(s6Start),
              description: `The model of ${s6Agent} answers on a scale of 0 to ${MODEL_ANSWER_SCALE_MAX}, and ${s6Agent} reads the answer as a point on its own scale of ${FLOOR_RISK_SCORE} to ${RISK_SCALE_MAX}: ${dom.riskScoreKey} = ${riskScore} is a good score on the first scale and below every grade limit on the second, so ${dom.riskGradeKey} = ${riskGrade} with ${dom.scoreModelVerKey} = ${scoreModelVersion} unchanged.`,
            };
          } else if (scenario.fault.type === 'misrouted_call') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[1],
              service: agentServiceMap.get(s2Agent) ?? s2Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.idVerifiedKey]: identityVerified,
                  [dom.sanctionsHitKey]: sanctionsHit,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s2Start.toString(),
              timestamp_iso: unixNanoToIso(s2Start),
              description: `The call to ${s2Agent} is served by an instance of another environment: the resource of its span has deployment.environment.name = ${OTHER_ENVIRONMENT}, where every other span of the trace has ${envName}. That instance checks the case against the directory of its own environment, which does not hold the case, and reports ${dom.idVerifiedKey} = ${identityVerified}.`,
            };
          } else if (scenario.fault.type === 'crossed_fields') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[0],
              service: agentServiceMap.get(s1Agent) ?? s1Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.declaredBudgetKey]: intake.budget,
                  [dom.debtKey]: intake.load,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s1Start.toString(),
              timestamp_iso: unixNanoToIso(s1Start),
              description: `${s1Agent} reads both figures right and writes each into the field of the other: ${dom.declaredBudgetKey} = ${intake.budget} is the case's ${dom.debtPhrase}, and ${dom.debtKey} = ${intake.load} is the figure that ${dom.flowTools.fetch} reports as ${dom.reportedBudgetKey} in the same trace.`,
            };
          } else if (scenario.fault.type === 'short_circuit') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[5],
              service: agentServiceMap.get(s6Agent) ?? s6Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.riskScoreKey]: riskScore,
                  [dom.riskGradeKey]: riskGrade,
                },
                duration_ms: s6Dur,
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s6Start.toString(),
              timestamp_iso: unixNanoToIso(s6Start),
              description: `${s6Agent} does not score the case: its call is answered at once from a store of earlier answers, which holds the answer the step gives when it cannot score. The step lasts ${s6Dur} ms, where a step that scores lasts ${SCORING_MIN_MS} ms or more, and reports ${dom.riskScoreKey} = ${riskScore} and ${dom.riskGradeKey} = ${riskGrade} with ${dom.scoreModelVerKey} = ${scoreModelVersion} unchanged. The case reached the step after ${usedMsBeforeRisk} ms, inside the ${CASE_TIME_BUDGET_MS} ms it has.`,
            };
          } else if (scenario.fault.type === 'stand_in') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[2],
              service: agentServiceMap.get(s3Agent) ?? s3Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.sourceScoreKey]: recordScore,
                  [dom.openLinesKey]: recordOpenLines,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s3Start.toString(),
              timestamp_iso: unixNanoToIso(s3Start),
              description: `${s3Agent} builds the call of ${dom.flowTools.fetch} with the id of the sample case that its own instructions show, in the place of the id of this case. ${dom.flowTools.fetch} returns the record of that sample, the same in every affected trace: ${dom.reportedBudgetKey} = ${reportedIncome}, ${dom.sourceScoreKey} = ${recordScore} and ${dom.openLinesKey} = ${recordOpenLines}, where this case declares ${dom.declaredBudgetKey} = ${intake.budget}. The verification step takes the value of the record, and the ratio of the case's ${dom.debtKey} over it is above the maximum.`,
            };
          } else if (scenario.fault.type === 'silent_refusal') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[5],
              service: agentServiceMap.get(s6Agent) ?? s6Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.riskScoreKey]: riskScore,
                  [dom.riskGradeKey]: riskGrade,
                },
                duration_ms: s6Dur,
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s6Start.toString(),
              timestamp_iso: unixNanoToIso(s6Start),
              description: `The model of ${s6Agent} declines to answer the call for this case: the call ends with ${semconv.keys.finishReasons} = ${REFUSAL_FINISH_REASON} and ${REFUSAL_OUTPUT_TOKENS.min} to ${REFUSAL_OUTPUT_TOKENS.max} output tokens, where an answer with a score ends with stop and has 72 or more (only a trace that has a span for the call shows this). ${s6Agent} reads an answer without a score as its floor score: the step lasts ${s6Dur} ms, as a step that scores does, and reports ${dom.riskScoreKey} = ${riskScore} and ${dom.riskGradeKey} = ${riskGrade} with ${dom.scoreModelVerKey} = ${scoreModelVersion} unchanged. Nothing before the step is slow or wrong.`,
            };
          } else if (scenario.fault.type === 'clipped_answer') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[5],
              service: agentServiceMap.get(s6Agent) ?? s6Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.riskScoreKey]: riskScore,
                  [dom.riskGradeKey]: riskGrade,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s6Start.toString(),
              timestamp_iso: unixNanoToIso(s6Start),
              description: `The call of ${s6Agent} to its model runs into the output limit of the request: it ends with ${semconv.keys.finishReasons} = ${CLIPPED_FINISH_REASON} and ${semconv.keys.outputTokens} = ${CLIPPED_OUTPUT_TOKENS}, where every other call ends with stop and has 72 to 140 (only a trace that has a span for the call shows this). The answer gives the score first and the grade last, and the cut lands before the grade: ${s6Agent} reports the healthy ${dom.riskScoreKey} = ${riskScore} with its default ${dom.riskGradeKey} = ${riskGrade}, in the time a step that scores takes (${s6Dur} ms), with ${dom.scoreModelVerKey} = ${scoreModelVersion} unchanged. No span has an error status, and nothing before the step is slow or wrong.`,
            };
          } else if (scenario.fault.type === 'complement_ratio') {
            rootCauseRecord = {
              traceId,
              spanId: stepSpanIds[4],
              service: agentServiceMap.get(s5Agent) ?? s5Agent,
              origin: faultDef.root.origin,
              signal: {
                attributes: {
                  [dom.dtiKey]: dtiRatio,
                  [dom.disposableKey]: disposableIncome,
                },
                status_code: 1,
              },
              event_name: scenario.annotation_mode === 'annotated' ? 'rootplant.fault' : null,
              timestamp_unix_nano: s5Start.toString(),
              timestamp_iso: unixNanoToIso(s5Start),
              description: `${s5Agent} subtracts ${dom.debtKey} (${intake.load}) from ${dom.verifiedBudgetKey} (${verifiedIncome}) to get ${dom.disposableKey} = ${disposableIncome}, and divides ${dom.disposableKey} instead of ${dom.debtKey} by ${dom.verifiedBudgetKey}: it reports the remaining share ${dom.dtiKey} = ${dtiRatio} in the place of the used share ${Number((intake.load / Math.max(1, verifiedIncome)).toFixed(4))}, in the time of one run (${s5Dur} ms).`,
            };
          }
        }
      }
    }
  }

  // Build shared-state rootCauseRecord if applicable
  if (isSharedStateFault && faultRootSyncExec && !cmNoEffect && !cmSyncFault) {
    const fSync: SyncExecution = faultRootSyncExec;
    const signalAttrs: Record<string, unknown> = {};
    if (scenario.fault.type === 'poisoned_data') {
      signalAttrs[dom.syncFeedVerKey] = dom.poisonedFeedVer;
    } else if (scenario.fault.type === 'stale_cache') {
      signalAttrs[dom.syncSanctionsEntriesKey] = fSync.attributes[dom.syncSanctionsEntriesKey];
    } else if (scenario.fault.type === 'model_drift') {
      signalAttrs[dom.scoreModelVerKey] = dom.driftedModelVer;
    } else if (scenario.fault.type === 'policy_misconfig') {
      signalAttrs[dom.maxThresholdKey] = 0.045;
    } else if (scenario.fault.type === 'partial_refresh') {
      signalAttrs[dom.syncFeedRecordsKey] = fSync.attributes[dom.syncFeedRecordsKey];
      signalAttrs[dom.syncFeedVerKey] = fSync.attributes[dom.syncFeedVerKey];
    } else if (
      scenario.fault.type === 'hot_swap' ||
      scenario.fault.type === 'renamed_setting' ||
      scenario.fault.type === 'paired_trigger'
    ) {
      signalAttrs[dom.policyVerKey] = fSync.attributes[dom.policyVerKey];
      signalAttrs[dom.maxThresholdKey] = fSync.attributes[dom.maxThresholdKey];
    } else if (scenario.fault.type === 'reversed_grades') {
      signalAttrs[dom.scoreModelVerKey] = fSync.attributes[dom.scoreModelVerKey];
    }
    const runDurationMs = Number(fSync.toolEndNano - fSync.toolStartNano) / 1e6;

    rootCauseRecord = {
      traceId: fSync.traceId,
      spanId: fSync.toolSpanId,
      service: fSync.serviceName,
      origin: faultDef.root.origin,
      signal:
        scenario.fault.type === 'hot_swap'
          ? { attributes: signalAttrs, duration_ms: runDurationMs, status_code: 1 }
          : scenario.fault.type === 'renamed_setting' ||
              scenario.fault.type === 'reversed_grades' ||
              scenario.fault.type === 'paired_trigger'
            ? { attributes: signalAttrs, status_code: 1 }
            : { attributes: signalAttrs },
      event_name:
        scenario.annotation_mode === 'annotated'
          ? 'rootplant.fault'
          : fSync.domainEvent,
      timestamp_unix_nano: fSync.toolStartNano.toString(),
      timestamp_iso: unixNanoToIso(fSync.toolStartNano),
      description:
        scenario.fault.type === 'partial_refresh'
          ? `The run of ${fSync.syncId} loads ${String(fSync.attributes[dom.syncFeedRecordsKey])} records, a part of its batch (every other run loads 1150 or more), and puts them in the place of the whole set, with ${dom.syncFeedVerKey} = ${String(fSync.attributes[dom.syncFeedVerKey])} unchanged. A record it did not load is not there for a flow trace that reads it later: ${dom.flowTools.fetch} answers with an empty record and ${dom.reportedBudgetKey} = 0.`
          : scenario.fault.type === 'hot_swap'
          ? `The run of ${fSync.syncId} deploys ${dom.policyVerKey} = ${String(fSync.attributes[dom.policyVerKey])} with ${dom.maxThresholdKey} = ${String(fSync.attributes[dom.maxThresholdKey])} unchanged, and reloads the instances of ${fSync.agentId} one after another: it lasts ${runDurationMs} ms, where every other run of a sync flow takes under a second. A flow trace whose policy call lands on an instance while it is reloaded is answered by the step's built-in default, which has no rules loaded and declines with ${RELOAD_DEFAULT_REASON}.`
          : scenario.fault.type === 'renamed_setting'
          ? `The run of ${fSync.syncId} deploys ${dom.policyVerKey} = ${String(fSync.attributes[dom.policyVerKey])} with ${dom.maxThresholdKey} = ${String(fSync.attributes[dom.maxThresholdKey])}, as every run does, and writes that limit under a new name. The policy step of ${fSync.agentId} reads the limit by the name it always read, finds none, and applies its built-in limit of ${BUILT_IN_MAX_RATIO} until the next run of ${fSync.syncId}. A flow trace that reads this run once it has reached the flows, with a ratio between ${BUILT_IN_MAX_RATIO} and ${String(fSync.attributes[dom.maxThresholdKey])}, is denied with R02 where it would have been referred.`
          : scenario.fault.type === 'reversed_grades'
          ? `The run of ${fSync.syncId} deploys ${dom.scoreModelVerKey} = ${String(fSync.attributes[dom.scoreModelVerKey])}, in the sequence of every healthy run, with a shard whose grade labels sit in reverse order. A flow trace that reads this release once it has reached the flows and lands on that shard gets a healthy ${dom.riskScoreKey} (705 to 785) mapped to ${dom.riskGradeKey} = D or E instead of B or A, until the next run of ${fSync.syncId} replaces it.`
          : scenario.fault.type === 'paired_trigger'
          ? `The run of ${fSync.syncId} deploys ${dom.policyVerKey} = ${String(fSync.attributes[dom.policyVerKey])} with ${dom.maxThresholdKey} = ${String(fSync.attributes[dom.maxThresholdKey])}, as every run does, and with a band table whose entry for the longest ${dom.legsKey} (${longestLegs}) holds a ratio limit of ${LONGEST_TERM_BAND_MAX_RATIO}. A flow trace is denied with R02 only when both hold: it reads this run once it has reached the flows, and its ${dom.legsKey} is ${longestLegs}. A trace of that ${dom.legsKey} under another version, and a trace of another ${dom.legsKey} under this version, is decided as before. The next run of ${fSync.syncId} ends it.`
          : `Recurring ${fSync.syncId} sync trace emits planted root-cause change (${JSON.stringify(signalAttrs)}), propagating across linked flow traces.`,
    };
  }

  // Sort all traces chronologically (sync + flow interleaved, RP-OUT-006)
  allBuiltTraces.sort((a, b) =>
    a.startNano < b.startNano ? -1 : a.startNano > b.startNano ? 1 : 0,
  );

  // Real-world noise (RP-GEN-070..076): only when the scenario asks for it, on the flow traces, after the truth is known. The
  // outcome the question is about is never left out, so that every flow can still be asked about.
  if (hasRealism(scenario.realism)) {
    const outcomeVar = template.symptom.target_outcome.split('=')[0]!;
    const report = applyRealism(allBuiltTraces, scenario.realism, {
      seed,
      keep: new Set([outcomeVar, outcomeVar.slice(outcomeVar.indexOf('.') + 1), 'workflow.outcome']),
      keys: semconv.keys,
    });
    flowSpanCount += report.retriesAdded;
  }

  // Serialize single-line OTLP JSONL (RP-GEN-010, RP-OUT-004)
  const tracesJsonl =
    allBuiltTraces.map((t) => JSON.stringify(t.request)).join('\n') + '\n';

  // -------------------------------------------------------------------------
  // 5. Optional Correlated Logs (RP-GEN-015, L1-009)
  // -------------------------------------------------------------------------
  let logsJsonl: string | undefined;
  if (scenario.signals.includes('logs')) {
    const logLines: string[] = [];
    for (const bt of allBuiltTraces) {
      const byServiceLogs = new Map<string, { svcName: string; environment: string; records: OtlpLogRecord[] }>();
      for (const bs of bt.spans) {
        const isErr = bs.span.status.code === 2;
        const logTimeNano = (BigInt(bs.span.startTimeUnixNano) + BigInt(bs.span.endTimeUnixNano)) / 2n;
        const logAttrs: Array<[string, string | number | boolean | string[] | undefined]> = [
          [semconv.keys.operationName, String(bs.rawAttrs[semconv.keys.operationName] ?? 'invoke_agent')],
          scenario.ordinance_profile ? ['ordinance.agent.id', bs.agentId] : ['_', undefined],
          ['event.domain', dom.prefix],
        ];
        const bodyToken = isErr ? `${bs.stepId}_error` : `${bs.stepId}_completed`;
        const rec: OtlpLogRecord = {
          timeUnixNano: logTimeNano.toString(),
          observedTimeUnixNano: logTimeNano.toString(),
          severityNumber: isErr ? 17 : 9,
          severityText: isErr ? 'ERROR' : 'INFO',
          body: { stringValue: bodyToken },
          attributes: buildAttributes(logAttrs),
          traceId: bt.traceId,
          spanId: bs.span.spanId,
        };
        let group = byServiceLogs.get(resourceKeyOf(bs));
        if (!group) {
          group = { svcName: bs.serviceName, environment: bs.environment ?? envName, records: [] };
          byServiceLogs.set(resourceKeyOf(bs), group);
        }
        group.records.push(rec);
      }

      const logReq: ExportLogsServiceRequest = {
        resourceLogs: Array.from(byServiceLogs.values()).map(({ svcName, environment, records }) => ({
          resource: {
            attributes: buildAttributes([
              ['service.name', svcName],
              ['service.version', '1.0.0'],
              ['deployment.environment.name', environment],
              ['rootplant.bundle.id', bundleId],
            ]),
          },
          scopeLogs: [
            {
              scope: { name: 'rootplant.generator', version: generatorVersion },
              logRecords: records,
            },
          ],
        })),
      };
      logLines.push(JSON.stringify(logReq));
    }
    logsJsonl = logLines.join('\n') + '\n';
  }

  // -------------------------------------------------------------------------
  // 6. Optional Correlated Metrics with Span Exemplars (RP-GEN-016, L1-009)
  // -------------------------------------------------------------------------
  let metricsJsonl: string | undefined;
  if (scenario.signals.includes('metrics')) {
    const durationBounds = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];
    const tokenBounds = [32, 64, 128, 256, 512, 1024, 2048];
    const windowEndNano = anchorNano + BigInt(windowMs) * 1_000_000n;

    // Group spans by serviceName
    const spansByService = new Map<string, { svcName: string; environment: string; spans: BuiltSpan[] }>();
    for (const bt of allBuiltTraces) {
      for (const bs of bt.spans) {
        let group = spansByService.get(resourceKeyOf(bs));
        if (!group) {
          group = { svcName: bs.serviceName, environment: bs.environment ?? envName, spans: [] };
          spansByService.set(resourceKeyOf(bs), group);
        }
        group.spans.push(bs);
      }
    }

    const metricLines: string[] = [];
    for (const { svcName, environment, spans } of spansByService.values()) {
      const bucketCounts = new Array<number>(durationBounds.length + 1).fill(0);
      let durSum = 0;
      const exemplars: OtlpExemplar[] = [];

      for (let idx = 0; idx < spans.length; idx++) {
        const s = spans[idx];
        const sec = s.durationMs / 1000;
        durSum += sec;
        let bIdx = durationBounds.findIndex((b) => sec <= b);
        if (bIdx === -1) bIdx = durationBounds.length;
        bucketCounts[bIdx] += 1;

        if (exemplars.length < 4) {
          exemplars.push({
            timeUnixNano: s.span.endTimeUnixNano,
            asDouble: Number(sec.toFixed(6)),
            traceId: s.span.traceId,
            spanId: s.span.spanId,
          });
        }
      }

      const metricsArr: ExportMetricsServiceRequest['resourceMetrics'][0]['scopeMetrics'][0]['metrics'] = [
        {
          name: 'gen_ai.client.operation.duration',
          description: 'Duration of GenAI agent, tool, and model operations',
          unit: 's',
          histogram: {
            aggregationTemporality: 2,
            dataPoints: [
              {
                attributes: buildAttributes([
                  [semconv.keys.providerName, dom.providerName],
                ]),
                startTimeUnixNano: anchorNano.toString(),
                timeUnixNano: windowEndNano.toString(),
                count: String(spans.length),
                sum: Number(durSum.toFixed(6)),
                bucketCounts: bucketCounts.map(String),
                explicitBounds: durationBounds,
                exemplars,
              },
            ],
          },
        },
      ];

      // Add token usage histogram if service emitted chat spans
      const chatSpans = spans.filter(
        (s) => s.rawAttrs[semconv.keys.operationName] === semconv.operations.chat,
      );
      if (chatSpans.length > 0) {
        const inBuckets = new Array<number>(tokenBounds.length + 1).fill(0);
        let inSum = 0;
        const tokExemplars: OtlpExemplar[] = [];
        for (const cs of chatSpans) {
          const toks = Number(cs.rawAttrs[semconv.keys.inputTokens] ?? 0);
          inSum += toks;
          let bIdx = tokenBounds.findIndex((b) => toks <= b);
          if (bIdx === -1) bIdx = tokenBounds.length;
          inBuckets[bIdx] += 1;
          if (tokExemplars.length < 4) {
            tokExemplars.push({
              timeUnixNano: cs.span.endTimeUnixNano,
              asInt: String(toks),
              traceId: cs.span.traceId,
              spanId: cs.span.spanId,
            });
          }
        }
        metricsArr.push({
          name: 'gen_ai.client.token.usage',
          description: 'Number of input tokens used in GenAI chat calls',
          unit: '{token}',
          histogram: {
            aggregationTemporality: 2,
            dataPoints: [
              {
                attributes: buildAttributes([
                  ['gen_ai.token.type', 'input'],
                  [semconv.keys.providerName, dom.providerName],
                ]),
                startTimeUnixNano: anchorNano.toString(),
                timeUnixNano: windowEndNano.toString(),
                count: String(chatSpans.length),
                sum: inSum,
                bucketCounts: inBuckets.map(String),
                explicitBounds: tokenBounds,
                exemplars: tokExemplars,
              },
            ],
          },
        });
      }

      const metricReq: ExportMetricsServiceRequest = {
        resourceMetrics: [
          {
            resource: {
              attributes: buildAttributes([
                ['service.name', svcName],
                ['service.version', '1.0.0'],
                ['deployment.environment.name', environment],
                ['rootplant.bundle.id', bundleId],
              ]),
            },
            scopeMetrics: [
              {
                scope: { name: 'rootplant.generator', version: generatorVersion },
                metrics: metricsArr,
              },
            ],
          },
        ],
      };
      metricLines.push(JSON.stringify(metricReq));
    }
    metricsJsonl = metricLines.join('\n') + '\n';
  }

  // -------------------------------------------------------------------------
  // 7. Ground Truth Object (RP-GT-001..008, RP-GEN-042)
  // -------------------------------------------------------------------------
  // Note: RP-GEN-042 requires ground-truth.json to be identical in blind and annotated modes!
  // Normalize root_cause.event_name in groundTruth so blind & annotated produce byte-identical groundTruth!
  if (rootCauseRecord && isSharedStateFault) {
    rootCauseRecord.event_name = faultDef.root.domain_event;
  } else if (rootCauseRecord && !isSharedStateFault) {
    rootCauseRecord.event_name = null;
  }

  const variableAnswerKey = cm
    ? buildCausalAnswerKey(cm, dom, template, activeDecoySet, envelopeEdges(allBuiltTraces))
    : buildVariableAnswerKey(scenario.fault.type, dom, template, activeDecoySet);

  const groundTruth: GroundTruth = {
    schema_version: '0.2',
    scenario_name: scenario.name,
    template: scenario.template,
    seed,
    fault_type: scenario.fault.type,
    // with a fault of the flows the chain is measured, and so is its length
    path_length: cmDerived && canonicalChainHops.length > 0 ? canonicalChainHops.length : scenario.path_length,
    target_outcome: template.symptom.target_outcome,
    root_cause: cm ? rootCauseRecord : rootCauseRecord!,
    ...(cmNoEffect ? { inert: true } : {}),
    ...(cmRun ? { effect: cmRun.effect } : {}),
    chain: canonicalChainHops,
    symptoms: symptomRecords,
    decoys: decoyRecords,
    affected_trace_ids: affectedTraceIds,
    ...(affectedTraceIds.length >= 2 ? { affected_traces: affectedTracesDetail } : {}),
    variable_answer_key: variableAnswerKey,
  };

  return {
    tracesJsonl,
    logsJsonl,
    metricsJsonl,
    groundTruth,
    flowTraceCount: traceCount,
    syncTraceCount: allBuiltTraces.length - traceCount,
    flowSpanCount,
    syncSpanCount,
  };
}

/** The span of each hop of a fault's chain: its tool's span when the hop names a tool, else its step's span (RP-TPL-002). */
function chainSpanIds(
  template: TemplateDefinition,
  chain: TemplateFaultHop[],
  stepSpanIds: string[],
  toolSpan: (tool: string) => string,
): string[] {
  return chain.map((hop) => {
    if (hop.span) return toolSpan(hop.span.split(' ')[0]);
    const index = template.flow.steps.findIndex((step) => step.id === hop.step);
    if (index < 0) throw new Error(`Template "${template.id}" has no step "${hop.step}".`);
    return stepSpanIds[index];
  });
}

/** The agent of a step, by the step's id in the template. */
function agentOfStep(template: TemplateDefinition, stepId: string): string {
  const step = template.flow.steps.find((s) => s.id === stepId);
  if (!step) throw new Error(`Template "${template.id}" has no step "${stepId}".`);
  return step.agent;
}

/** The values a narrative may name: the run's own numbers and words. */
type NarrativeValues = Record<string, string | number | boolean>;

/**
 * Resolves the references of a template's narratives and answer keys: `{step:ID}` is the agent of a step, `{tool:KEY}` the
 * id of one of the flow's tools, `{dom:KEY}` a domain value and `{value:NAME}` a value of the run.
 */
function resolveRefs(text: string, template: TemplateDefinition, values: NarrativeValues): string {
  const dom = getDomainConfig(template);
  return text.replace(/\{(step|tool|dom|value):([A-Za-z0-9_]+)\}/g, (_m, kind: string, name: string): string => {
    if (kind === 'step') return agentOfStep(template, name);
    if (kind === 'tool') return (dom.flowTools as unknown as Record<string, string>)[name];
    if (kind === 'dom') return String(template.domain[name]);
    const value = values[name];
    if (value === undefined) throw new Error(`Template "${template.id}" names no value "${name}".`);
    return String(value);
  });
}

/** The attributes a narrative gives a hop: a reference that is a whole value keeps the value's type. */
function resolveNarrativeAttributes(
  attributes: Record<string, string | number | boolean>,
  template: TemplateDefinition,
  values: NarrativeValues,
): Record<string, string | number | boolean> {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => {
      const whole = typeof value === 'string' ? /^\{value:([A-Za-z0-9_]+)\}$/.exec(value) : null;
      if (whole) return [resolveRefs(key, template, values), values[whole[1]]];
      return [resolveRefs(key, template, values), typeof value === 'string' ? resolveRefs(value, template, values) : value];
    }),
  );
}

function buildCanonicalChain(params: {
  faultType: FaultType;
  dom: DomainConfig;
  template: TemplateDefinition;
  traceId: string;
  agentServiceMap: Map<string, string>;
  stepSpanIds: string[];
  toolSpan: (tool: string) => string;
  recordFeedVersion: string;
  reportedIncome: number;
  incomeSource: string;
  verifiedIncome: number;
  dtiRatio: number;
  riskGrade: string;
  riskScore: number;
  scoreModelVersion: string;
  fetchDurationMs: number;
  riskDurationMs: number;
  recordScore: number;
  recordOpenLines: number;
  policyDeployMs: number;
  appliedMaxRatio: number;
  deployedMaxRatio: number;
  policyVersion: string;
  legs: number;
  decision: string;
  reasonCode: string;
}): GroundTruthHop[] {
  const { template, traceId, agentServiceMap } = params;
  const fault = template.faults[params.faultType];
  if (fault.narrative.length !== fault.chain.length) {
    throw new Error(`Fault "${params.faultType}" of "${template.id}" needs one narrative per hop.`);
  }
  const spans = chainSpanIds(template, fault.chain, params.stepSpanIds, params.toolSpan);
  const values: NarrativeValues = {
    record_feed_version: params.recordFeedVersion,
    reported_income: params.reportedIncome,
    income_source: params.incomeSource,
    verified_income: params.verifiedIncome,
    dti_ratio: params.dtiRatio,
    risk_grade: params.riskGrade,
    risk_score: params.riskScore,
    score_model_version: params.scoreModelVersion,
    fetch_duration_ms: params.fetchDurationMs,
    risk_duration_ms: params.riskDurationMs,
    record_score: params.recordScore,
    record_open_lines: params.recordOpenLines,
    policy_deploy_ms: params.policyDeployMs,
    applied_max_ratio: params.appliedMaxRatio,
    deployed_max_ratio: params.deployedMaxRatio,
    policy_version: params.policyVersion,
    legs: params.legs,
    decision: params.decision,
    reason_code: params.reasonCode,
  };
  return fault.chain.map((hop, i): GroundTruthHop => {
    const narrative = fault.narrative[i];
    const agent = agentOfStep(template, hop.step);
    return {
      hop: i + 1,
      step: hop.step,
      agent,
      service: agentServiceMap.get(agent) ?? agent,
      cross_trace: hop.cross_trace === true,
      traceId,
      spanId: spans[i],
      mechanism: hop.mechanism,
      signal: { attributes: resolveNarrativeAttributes(narrative.attributes, template, values) },
      explanation: resolveRefs(narrative.explanation, template, values),
    };
  });
}

/** Span-duration relations, read from the generated span tree (RP-GEN-064): a flow's root lasts as long as its steps; a tool fills its parent. */
function envelopeEdges(traces: BuiltTrace[]): VariableAnswerKeyEdge[] {
  const component = (name: string) => name.trim().split(/\s+/)[0];
  const seen = new Map<string, VariableAnswerKeyEdge>();
  for (const t of traces) {
    const byId = new Map(t.spans.map((s) => [s.span.spanId, s]));
    for (const s of t.spans) {
      const parent = s.span.parentSpanId ? byId.get(s.span.parentSpanId) : undefined;
      if (!parent) continue;
      const child = `${component(s.span.name)}.duration_ms`;
      const up = `${component(parent.span.name)}.duration_ms`;
      if (child === up) continue;
      const [cause, effect] = !t.isSync && parent.isRoot ? [child, up] : [up, child];
      seen.set(`${cause}>${effect}`, { cause, effect, lag: 0, direction: 'positive', definitional: true });
    }
  }
  return [...seen.values()].sort((a, b) => `${a.cause}${a.effect}`.localeCompare(`${b.cause}${b.effect}`));
}

/** The answer key of a causal model (RP-GEN-064): nothing here is written by hand for a scenario. */
function buildCausalAnswerKey(
  model: CausalModel,
  dom: DomainConfig,
  template: TemplateDefinition,
  activeDecoySet: Set<string>,
  envelope: VariableAnswerKeyEdge[],
): VariableAnswerKey {
  const cmFormatKey = causalFormatKey(dom);
  const sIntake = template.flow.steps[0].agent;
  const stepAgents = template.flow.steps.map((step) => step.agent);
  const sIncome = template.flow.steps[3].agent;
  const sRisk = template.flow.steps[5].agent;
  const sPolicy = template.flow.steps[6].agent;
  const rootAgent = template.flow.root.span.trim().split(/\s+/)[0];
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const edges: VariableAnswerKeyEdge[] = [];
  const hidden: NonNullable<VariableAnswerKey['hidden']> = [];

  if (!model.shuffle) {
    for (const e of model.edges) {
      const effect = byId.get(e.effect);
      if (!effect) continue;
      for (const c of edgeCauses(e)) {
        const cause = byId.get(c);
        if (!cause || cause.logged === false) continue;
        edges.push({
          cause: nodeFamily(cause),
          effect: nodeFamily(effect),
          lag: c === model.fault.node ? model.fault.read_delay_periods : 0,
          direction: e.weight >= 0 ? 'positive' : 'negative',
        });
      }
    }
    for (const h of model.nodes.filter((n) => n.logged === false)) {
      const children = model.edges.filter((e) => e.cause === h.id).map((e) => byId.get(e.effect)).filter(Boolean);
      hidden.push({ name: h.id, children: children.map((n) => nodeFamily(n as (typeof model.nodes)[number])) });
    }
  }

  const declared = `${sIntake}.${dom.declaredBudgetKey}`;
  const debt = `${sIntake}.${dom.debtKey}`;
  const reported = `${dom.flowTools.fetch}.${dom.reportedBudgetKey}`;
  const verified = `${sIncome}.${dom.verifiedBudgetKey}`;
  const mismatch = `${sIncome}.${dom.mismatchRatioKey}`;
  const decisionVar = `${sPolicy}.${dom.decisionKey}`;
  const finalVar = `${rootAgent}.${dom.finalDecisionKey}`;
  const feedVersion = `${dom.syncFeedId}.${dom.syncFeedVerKey}`;
  const recordVersion = `${dom.flowTools.fetch}.${dom.recordFeedVerKey}`;
  const lag = model.fault.read_delay_periods;
  const derived = (cause: string, effect: string, edgeLag = 0): VariableAnswerKeyEdge => ({ cause, effect, lag: edgeLag, definitional: true });
  // Values computed from other values: real relations in the telemetry, not findings about the fault.
  edges.push(
    derived(reported, mismatch),
    derived(declared, mismatch),
    derived(mismatch, `${sIncome}.${dom.budgetSourceKey}`),
    derived(verified, `${stepAgents[4]}.${dom.disposableKey}`),
    derived(debt, `${stepAgents[4]}.${dom.disposableKey}`),
    derived(`${sRisk}.${dom.riskScoreKey}`, `${sRisk}.${dom.riskGradeKey}`),
    derived(decisionVar, `${sPolicy}.${dom.reasonCodeKey}`),
    derived(decisionVar, finalVar),
    derived(finalVar, `${dom.flowTools.notify}.${dom.noticeTypeKey}`),
    derived(`${dom.syncFeedId}.${dom.prefix}.feed_error_rate`, feedVersion),
    derived(feedVersion, recordVersion, lag),
    ...envelope,
  );

  const noise: string[] = [];
  if (activeDecoySet.has(dom.canaryDecoyId)) noise.push(`${sRisk}.gen_ai.request.model`);
  if (activeDecoySet.has(dom.latencyDecoyId) && !byId.has(`${template.flow.steps[1].id}_ms`)) noise.push(`${stepAgents[1]}.duration_ms`);
  if (model.absorbed_deviation) {
    noise.push(`${dom.syncFeedId}.${cmFormatKey}`, `${dom.flowTools.fetch}.${cmFormatKey}`);
    edges.push(derived(`${dom.syncFeedId}.${cmFormatKey}`, `${dom.flowTools.fetch}.${cmFormatKey}`, lag));
  }
  const inNoise = new Set(noise);
  const kept = edges.filter((e) => !(inNoise.has(e.cause) && !inNoise.has(e.effect)));
  return {
    target_outcome: `${decisionVar}=deny`,
    variables: [...new Set([...kept.flatMap((e) => [e.cause, e.effect]), ...noise])],
    randomized: [],
    hidden,
    noise,
    aliases: { [template.symptom.target_outcome]: `${decisionVar}=deny` },
    edges: kept,
  };
}

function buildVariableAnswerKey(
  faultType: FaultType,
  dom: DomainConfig,
  template: TemplateDefinition,
  activeDecoySet: Set<string>,
): VariableAnswerKey {
  const key = template.faults[faultType].answer_key;
  const symptomAgent = agentOfStep(template, template.symptom.at_step);
  const targetVar = `${symptomAgent}.${dom.decisionKey}=deny`;

  const noiseVars: string[] = [];
  // the canary's chat spans carry the risk agent's step id, so the platform files the model under that agent
  if (activeDecoySet.has(dom.canaryDecoyId)) noiseVars.push(`${template.flow.steps[5].agent}.gen_ai.request.model`);
  if (activeDecoySet.has(dom.latencyDecoyId)) noiseVars.push(`${template.flow.steps[1].agent}.duration_ms`);

  // The variables and edges are the template's own, named by its steps and tools (see the answer_key of each fault).
  const ref = (text: string): string => resolveRefs(text, template, {});
  return {
    target_outcome: targetVar,
    variables: Array.from(new Set([...key.variables.map(ref), ...noiseVars])),
    randomized: [],
    hidden: [],
    noise: noiseVars,
    aliases: { [template.symptom.target_outcome]: targetVar },
    edges: key.edges.map((edge) => ({
      cause: ref(edge.cause),
      effect: ref(edge.effect),
      lag: 0,
      direction: edge.direction,
      ...(edge.true_ate !== undefined ? { true_ate: edge.true_ate } : {}),
      ...(edge.definitional !== undefined ? { definitional: edge.definitional } : {}),
    })),
  };
}

/**
 * The id of a bundle: the first 12 hexadecimal digits of the SHA-256 of what decides its bytes, the program's version and the
 * scenario. Every resource of its telemetry carries it as `rootplant.bundle.id`, so that the bundles loaded into one tool can be
 * told apart, and its file name ends with it (RP-OUT-001). It is known before the bundle is made, and says nothing of the fault.
 */
export function bundleIdOf(scenario: Scenario, generatorVersion: string = ROOTPLANT_VERSION): string {
  return sha256Hex(`${generatorVersion}\n${serializeScenarioYaml(scenario)}`).slice(0, 12);
}

/** The file name of a bundle: `rootplant-<scenario name>-<seed>-<bundle id>.zip` (RP-OUT-001). */
export function bundleFileName(scenario: Scenario, generatorVersion: string = ROOTPLANT_VERSION): string {
  return `rootplant-${scenario.name}-${scenario.seed}-${bundleIdOf(scenario, generatorVersion)}.zip`;
}

/**
 * Pure bundle generator (`RP-ARC-002`): `(scenario, seed, generatorVersion, options?) => Bundle`.
 */
export function generateBundle(
  scenarioInput: Scenario,
  seed: number = scenarioInput.seed,
  generatorVersion = ROOTPLANT_VERSION,
  options: GenerateOptions = {},
): Bundle {
  const scenario: Scenario = {
    ...structuredClone(scenarioInput),
    seed,
  };

  const scnFindings = validateScenario(scenario);
  const scnErrors = scnFindings.filter((f) => f.severity === 'error');
  if (scnErrors.length > 0) {
    throw new Error(
      `Invalid scenario (${scnErrors[0].ruleId}): ${scnErrors[0].message}`,
    );
  }

  const template = mustGetTemplate(scenario.template);
  const bundleId = bundleIdOf(scenario, generatorVersion);
  const pass = runGenerationPass(
    scenario,
    seed,
    generatorVersion,
    false,
    Boolean(options.enableContentCapture),
    bundleId,
  );

  const scenarioYaml = serializeScenarioYaml(scenario);
  const groundTruthJson = JSON.stringify(pass.groundTruth, null, 2) + '\n';

  const files: Record<string, string> = {
    'traces.otlp.json': pass.tracesJsonl,
    'ground-truth.json': groundTruthJson,
    'scenario.yaml': scenarioYaml,
    'edge.yaml': renderEdgeYaml(template, causalModelOf(scenario) ?? undefined),           // the bundle's own allowlist for the platform's gate (src/core/edge.ts)
    'actions.yaml': renderActionsYaml(template),
  };

  if (pass.logsJsonl !== undefined) {
    files['logs.otlp.json'] = pass.logsJsonl;
  }
  if (pass.metricsJsonl !== undefined) {
    files['metrics.otlp.json'] = pass.metricsJsonl;
  }

  // Optional counterfactual twin with fault removed (RP-GEN-050, RP-OUT-002)
  if (options.includeTwin) {
    const twinPass = runGenerationPass(
      scenario,
      seed,
      generatorVersion,
      true,
      Boolean(options.enableContentCapture),
      bundleId,
    );
    files['twin/traces.otlp.json'] = twinPass.tracesJsonl;
    if (twinPass.logsJsonl !== undefined) {
      files['twin/logs.otlp.json'] = twinPass.logsJsonl;
    }
    if (twinPass.metricsJsonl !== undefined) {
      files['twin/metrics.otlp.json'] = twinPass.metricsJsonl;
    }
  }

  const bundleName = bundleFileName(scenario, generatorVersion);
  const tracesSha = sha256Hex(pass.tracesJsonl);

  const manifestFiles: BundleManifest['files'] = {};
  for (const [fileName, content] of Object.entries(files)) {
    const bytes = utf8Bytes(content);
    let format = 'application/octet-stream';
    if (fileName.endsWith('traces.otlp.json')) format = 'otlp-trace-jsonl-v1';
    else if (fileName.endsWith('logs.otlp.json')) format = 'otlp-logs-jsonl-v1';
    else if (fileName.endsWith('metrics.otlp.json')) format = 'otlp-metrics-jsonl-v1';
    else if (fileName === 'ground-truth.json') format = 'rootplant-ground-truth-v0.2';
    else if (fileName === 'scenario.yaml') format = 'rootplant-scenario-yaml-v0.1';
    else if (fileName === 'edge.yaml') format = 'edge-allowlist-yaml-v1';
    else if (fileName === 'actions.yaml') format = 'actions-yaml-v1';

    manifestFiles[fileName] = {
      sha256: sha256Hex(bytes),
      bytes: bytes.length,
      format,
    };
  }

  const manifest: BundleManifest = {
    manifest_version: '0.2',
    rootplant_version: options.rootplantVersion ?? generatorVersion,
    generator_version: generatorVersion,
    bundle_name: bundleName,
    bundle_id: bundleId,
    scenario_name: scenario.name,
    template: scenario.template,
    organization: template.organization.name,
    seed,
    semconv_version: scenario.semconv_version,
    annotation_mode: scenario.annotation_mode,
    ordinance_profile: scenario.ordinance_profile,
    // Never the clock: the end of the window, so the same scenario gives the same manifest in the page and the CLI
    generated_at: options.generatedAt ?? new Date(Date.parse(scenario.time_anchor) + parseIsoDurationMs(scenario.size.window)).toISOString(),
    schema_versions: {
      scenario: scenario.schema_version,
      ground_truth: pass.groundTruth.schema_version,
      template: template.schema_version,
      level_2_profile: '0.1',
    },
    counts: {
      flow_traces: pass.flowTraceCount,
      sync_traces: pass.syncTraceCount,
      total_traces: pass.flowTraceCount + pass.syncTraceCount,
      flow_spans: pass.flowSpanCount,
      sync_spans: pass.syncSpanCount,
      total_spans: pass.flowSpanCount + pass.syncSpanCount,
      traces_id: `otlp-${tracesSha.slice(0, 12)}`,
    },
    files: manifestFiles,
  };

  files['manifest.json'] = JSON.stringify(manifest, null, 2) + '\n';

  return {
    bundleName,
    files,
    manifest,
    groundTruth: pass.groundTruth,
    scenario,
  };
}
