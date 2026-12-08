import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type {
  Bundle,
  ExportLogsServiceRequest,
  ExportTraceServiceRequest,
  FaultType,
  OtlpSpan,
  Scenario,
  TemplateDefinition,
  TemplateId,
} from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * Two faults in which a step applies a rule of its own to what it did not get (RP-TPL-014):
 *   renamed_setting: one run of the policy deploy writes the ratio limit under a name the policy step does not read, and
 *     the step applies its built-in limit, which is stricter, until the next run.
 *   silent_refusal: the scoring model declines to answer the call of the risk step for a case, and the step reads an
 *     answer without a score as its floor score.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['renamed_setting', 'silent_refusal'];
const TRACES = 60;
/** The built-in limit of the policy step, the least a referred case's ratio is, and the most an approved case's is. */
const BUILT_IN_MAX_RATIO = 0.35;
const REFERRED_RATIO_MIN = 0.36;
const APPROVED_RATIO_MAX = 0.31;
/** The floor of the score scale, and the least time a step that scores takes (milliseconds). */
const FLOOR_SCORE = 300;
const SCORING_MIN_MS = 480;
const FINISH_REASONS = 'gen_ai.response.finish_reasons';
const OUTPUT_TOKENS = 'gen_ai.usage.output_tokens';
const INPUT_TOKENS = 'gen_ai.usage.input_tokens';

type Value = string | number | boolean | string[];
interface ReadSpan {
  span: OtlpSpan;
  attrs: Record<string, Value>;
  start: bigint;
  end: bigint;
  durationMs: number;
}
interface FlowTrace {
  traceId: string;
  start: bigint;
  spans: ReadSpan[];
}

function scenarioFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', traces = TRACES): Scenario {
  const base = { ...createDefaultScenario(template, 4217), generation: 'legacy' as const };
  return {
    ...base,
    size: { ...base.size, traces, window: 'PT6H' },
    signals: ['traces', 'logs', 'metrics'],
    fault: { type: fault, origin: 'auto', at: 'auto', blast_radius: 0.3 },
    path_length: 1,
    annotation_mode: mode,
  };
}

function bundleFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle(scenarioFor(template, fault, mode), seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
}

const read = (span: OtlpSpan): ReadSpan => ({
  span,
  attrs: Object.fromEntries(
    span.attributes.map((a) => [
      a.key,
      a.value.arrayValue
        ? a.value.arrayValue.values.map((v) => String(v.stringValue))
        : (a.value.stringValue ?? a.value.boolValue ?? a.value.doubleValue ?? Number(a.value.intValue)),
    ] as [string, Value]),
  ),
  start: BigInt(span.startTimeUnixNano),
  end: BigInt(span.endTimeUnixNano),
  durationMs: Number(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1e6,
});

/** Every trace of a file, as its spans. */
function allTraces(tracesJsonl: string): OtlpSpan[][] {
  return tracesJsonl
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => (JSON.parse(line) as ExportTraceServiceRequest).resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans)));
}

/** The flow traces of a bundle in the order they start: the traces whose root is the template's orchestrator. */
function flowTraces(tracesJsonl: string, template: TemplateDefinition): FlowTrace[] {
  const rootName = template.flow.root.span;
  const out: FlowTrace[] = [];
  for (const spans of allTraces(tracesJsonl)) {
    const root = spans.find((s) => !s.parentSpanId);
    if (!root || root.name !== rootName) continue;
    out.push({ traceId: root.traceId, start: BigInt(root.startTimeUnixNano), spans: spans.map(read) });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : 1));
}

/** The runs of a sync flow in the order they start: the span of the sync tool of each. */
function syncRuns(tracesJsonl: string, syncId: string): ReadSpan[] {
  const name = `${syncId} execute_tool`;
  return allTraces(tracesJsonl)
    .flatMap((spans) => spans.filter((s) => s.name === name))
    .map(read)
    .sort((a, b) => (a.start < b.start ? -1 : 1));
}

const spanNamed = (trace: FlowTrace, firstWord: string): ReadSpan => {
  const found = trace.spans.find((s) => s.span.name.split(' ')[0] === firstWord && s.span.parentSpanId);
  if (!found) throw new Error(`no span ${firstWord}`);
  return found;
};
/** The span of the risk step's model call, which not every trace has. */
const chatOf = (trace: FlowTrace, template: TemplateDefinition): ReadSpan | undefined =>
  trace.spans.find((s) => s.span.name === `${template.flow.steps[5].agent} chat`);
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const tool = (template: TemplateDefinition, key: string) => (template.domain.flow_tools as Record<string, string>)[key];
const num = (span: ReadSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: ReadSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();
const reasonOf = (trace: FlowTrace, template: TemplateDefinition) => spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'reason_code_key')];
const ratioOf = (trace: FlowTrace, template: TemplateDefinition) => num(spanNamed(trace, stepAgent(template, 5)), dom(template, 'dti_key'));
const scoreOf = (trace: FlowTrace, template: TemplateDefinition) => num(spanNamed(trace, stepAgent(template, 6)), dom(template, 'risk_score_key'));
/** A denial for the ratio at a ratio that the deployed limit allows. */
const deniedBelowTheLimit = (trace: FlowTrace, template: TemplateDefinition) =>
  reasonOf(trace, template) === 'R02' && ratioOf(trace, template) <= template.policy_defaults.max_ratio;

/** The steps of a trace in the order of the template, without the review step, which not every trace has. */
const stepSpans = (trace: FlowTrace, template: TemplateDefinition): ReadSpan[] =>
  [1, 2, 3, 4, 5, 6, 7].map((place) => spanNamed(trace, stepAgent(template, place)));

/** No step reports an error, and each starts after the step before it has ended. */
function expectQuietAndInOrder(trace: FlowTrace, template: TemplateDefinition): void {
  const steps = stepSpans(trace, template);
  for (const s of steps) expect(s.span.status.code).toBe(1);
  steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
}

/** What a healthy case shows from its intake step to its capacity step. */
function expectHealthyUpToCapacity(trace: FlowTrace, template: TemplateDefinition): void {
  const intake = spanNamed(trace, stepAgent(template, 1));
  const screening = spanNamed(trace, stepAgent(template, 2));
  const record = spanNamed(trace, tool(template, 'fetch'));
  const verification = spanNamed(trace, stepAgent(template, 4));
  const capacity = spanNamed(trace, stepAgent(template, 5));
  const declared = intake.attrs[dom(template, 'declared_budget_key')];
  expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
  expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
  expect(screening.attrs[dom(template, 'sanctions_hit_key')]).toBe(false);
  expect(record.attrs[dom(template, 'reported_budget_key')]).toBe(declared);
  expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
  expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(declared);
  expect(verification.attrs[dom(template, 'budget_source_key')]).toBe('declared');
  expect(num(capacity, dom(template, 'dti_key'))).toBeCloseTo(num(intake, dom(template, 'debt_key')) / Number(declared), 3);
}

describe('renamed_setting: one run of the policy deploy writes the limit under a name the policy step does not read', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the run, and the cases it reaches are those between the limits`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const scenario = scenarioFor(id, 'renamed_setting');
      const bundle = bundleFor(id, 'renamed_setting');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 4);

      const syncId = dom(template, 'sync_policy_id');
      const versionKey = dom(template, 'policy_ver_key');
      const maxKey = dom(template, 'max_threshold_key');
      const deployedMax = template.policy_defaults.max_ratio;
      const runs = syncRuns(bundle.files['traces.otlp.json'], syncId);
      expect(runs.length).toBeGreaterThanOrEqual(3);

      // every run reports a version of its own in the pattern and the limit of every healthy run, in the time a run takes,
      // with no error and no event
      expect(new Set(runs.map((r) => r.attrs[versionKey])).size).toBe(runs.length);
      for (const run of runs) {
        expect(run.attrs[maxKey]).toBe(deployedMax);
        expect(String(run.attrs[versionKey])).toMatch(/^2026\.10(\.\d+)?$/);
        expect(run.span.status.code).toBe(1);
        expect(run.span.events).toBeUndefined();
        expect(run.durationMs).toBeLessThanOrEqual(240);
        expect(ownKeys(run, template)).toEqual([maxKey, versionKey].sort());
      }

      // the root cause is one of those runs, neither the first nor the last, with what its span reports
      expect(truth.fault_type).toBe('renamed_setting');
      expect(truth.root_cause?.origin).toBe(`tool:${syncId}`);
      const at = runs.findIndex((r) => r.span.spanId === truth.root_cause?.spanId);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(runs.length - 1);
      const renamed = runs[at];
      expect(truth.root_cause?.traceId).toBe(renamed.span.traceId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [versionKey]: renamed.attrs[versionKey], [maxKey]: deployedMax });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.signal.duration_ms).toBeUndefined();
      expect(truth.root_cause?.event_name).toBeNull();
      expect(truth.root_cause?.timestamp_unix_nano).toBe(renamed.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([true]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, stepAgent(template, 7)).span.spanId),
      );

      // the run reaches the flows after the least propagation delay, and the next run ends it
      const reachedNano = renamed.start + BigInt(Number.parseInt(scenario.propagation_delay.min.replace(/\D/g, ''), 10) * 60_000) * 1_000_000n;
      expect(scenario.propagation_delay.min).toMatch(/^PT\d+M$/);
      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const policyKeys = ownKeys(spanNamed(healthy[0], stepAgent(template, 7)), template);
      let referredElsewhere = 0;
      let approvedUnderTheRun = 0;
      for (const trace of traces) {
        const policy = spanNamed(trace, stepAgent(template, 7));
        const risk = spanNamed(trace, stepAgent(template, 6));
        expectQuietAndInOrder(trace, template);
        // the policy step has the keys it always has, and one link: to the run it read
        expect(ownKeys(policy, template)).toEqual(policyKeys);
        expect(policy.span.links?.length).toBe(1);
        const readsRenamed = policy.span.links?.[0]?.spanId === renamed.span.spanId;
        const reached = readsRenamed && trace.start >= reachedNano;
        const decision = policy.attrs[dom(template, 'decision_key')];
        if (affected.has(trace.traceId)) {
          // the case reads the run once it has reached the flows, and is decided under its version
          expect(reached).toBe(true);
          expect(policy.attrs[versionKey]).toBe(renamed.attrs[versionKey]);
          // the case is one that would be referred: healthy up to its capacity step, a ratio between the two limits and
          // the grade of a referred case
          expectHealthyUpToCapacity(trace, template);
          expect(ratioOf(trace, template)).toBeGreaterThanOrEqual(REFERRED_RATIO_MIN);
          expect(ratioOf(trace, template)).toBeLessThanOrEqual(deployedMax);
          expect(risk.attrs[dom(template, 'risk_grade_key')]).toBe('C');
          // and the step denies it for the ratio, which the deployed limit allows
          expect(decision).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R02');
        } else {
          // no other case is denied for a ratio that the deployed limit allows, and no case that the run reached is referred
          expect(deniedBelowTheLimit(trace, template)).toBe(false);
          if (reached) expect(decision).not.toBe('refer');
          if (reached && decision === 'approve') {
            approvedUnderTheRun += 1;
            expect(ratioOf(trace, template)).toBeLessThanOrEqual(APPROVED_RATIO_MAX);
          }
          if (!readsRenamed && decision === 'refer') referredElsewhere += 1;
        }
      }
      // the same kind of case is referred under every other run, and cases with a low ratio pass under this one
      expect(referredElsewhere).toBeGreaterThan(0);
      expect(approvedUnderTheRun).toBeGreaterThan(0);
      expect(BUILT_IN_MAX_RATIO).toBeLessThan(REFERRED_RATIO_MIN);
    });
  }
});

describe('silent_refusal: the scoring model declines to answer, and the risk step reads no score', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the risk step, and the step scores nothing in its usual time`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'silent_refusal');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const riskAgent = stepAgent(template, 6);
      const scoreKey = dom(template, 'risk_score_key');
      const gradeKey = dom(template, 'risk_grade_key');
      const modelKey = dom(template, 'score_model_ver_key');

      // the root cause: the risk step of the first affected trace, with what its span reports and how long it lasts
      expect(truth.fault_type).toBe('silent_refusal');
      expect(truth.root_cause?.origin).toBe(`agent:${riskAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstRisk = spanNamed(first, riskAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstRisk.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [scoreKey]: FLOOR_SCORE, [gradeKey]: 'E' });
      expect(truth.root_cause?.signal.duration_ms).toBe(firstRisk.durationMs);
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstRisk.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([false]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, riskAgent).span.spanId),
      );

      // the version of the model is that of the release each case reads: no model was released for the fault
      const releases = new Map(syncRuns(bundle.files['traces.otlp.json'], dom(template, 'sync_model_id')).map((r) => [r.span.spanId, r.attrs[modelKey]]));
      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const riskKeys = ownKeys(spanNamed(healthy[0], riskAgent), template);
      const decoyChats = new Set(truth.decoys.map((d) => d.spanId));
      let affectedCalls = 0;
      for (const trace of traces) {
        const risk = spanNamed(trace, riskAgent);
        const chat = chatOf(trace, template);
        expectQuietAndInOrder(trace, template);
        expect(ownKeys(risk, template)).toEqual(riskKeys);
        expect(risk.attrs[modelKey]).toBe(releases.get(String(risk.span.links?.[0]?.spanId)));
        // a step that scores, or does not, takes the time a step that scores takes
        expect(risk.durationMs).toBeGreaterThanOrEqual(SCORING_MIN_MS);
        if (chat) {
          expect(chat.span.status.code).toBe(1);
          expect(num(chat, INPUT_TOKENS)).toBeGreaterThanOrEqual(520);
          expect(chat.start).toBeGreaterThan(risk.start);
          expect(chat.end).toBeLessThan(risk.end);
        }
        if (affected.has(trace.traceId)) {
          // the case itself is a healthy one, up to its risk step
          expectHealthyUpToCapacity(trace, template);
          expect(ratioOf(trace, template)).toBeLessThan(template.policy_defaults.max_ratio);
          // the step reports its floor score and lowest grade, and the policy step denies for the grade
          expect(num(risk, scoreKey)).toBe(FLOOR_SCORE);
          expect(risk.attrs[gradeKey]).toBe('E');
          expect(spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R06');
          // the model's call, where the trace has one, ends with a declined answer: few tokens, no score
          if (chat) {
            affectedCalls += 1;
            expect(chat.attrs[FINISH_REASONS]).toEqual(['content_filter']);
            expect(num(chat, OUTPUT_TOKENS)).toBeGreaterThanOrEqual(9);
            expect(num(chat, OUTPUT_TOKENS)).toBeLessThanOrEqual(28);
            expect(decoyChats.has(chat.span.spanId)).toBe(false);
          }
        } else {
          expect(num(risk, scoreKey)).toBeGreaterThan(FLOOR_SCORE);
          if (chat) {
            expect(chat.attrs[FINISH_REASONS]).toEqual(['stop']);
            expect(num(chat, OUTPUT_TOKENS)).toBeGreaterThanOrEqual(72);
          }
        }
      }
      // some affected traces show the declined call, and some show only the floor score
      expect(affectedCalls).toBeGreaterThan(0);
      expect(affectedCalls).toBeLessThan(affected.size);
    });
  }
});

/** The evidence of each fault in one trace, read from the telemetry alone. */
const evidence = (fault: FaultType, trace: FlowTrace, template: TemplateDefinition): boolean =>
  fault === 'renamed_setting' ? deniedBelowTheLimit(trace, template) : scoreOf(trace, template) === FLOOR_SCORE;

describe('both faults keep the rules of every fault', () => {
  for (const fault of FAULTS) {
    for (const id of ['credit', 'logistics'] as TemplateId[]) {
      it(`${id} / ${fault}: blind telemetry names no cause, and annotated telemetry differs only in what it adds (RP-GEN-040..042)`, () => {
        const blind = bundleFor(id, fault, 'blind');
        const annotated = bundleFor(id, fault, 'annotated');
        expect(validateBundle(annotated).findings.filter((f) => f.severity === 'error')).toEqual([]);
        expect(blind.files['ground-truth.json']).toBe(annotated.files['ground-truth.json']);

        for (const file of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) {
          const text = blind.files[file];
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|renam|built.in|fallback|default|setting|refus|declin|silent|wrong/i.test(text), file).toBe(false);
        }
        const blindText = blind.files['traces.otlp.json'];
        expect(blindText.includes('"events"')).toBe(false);
        expect(annotated.files['traces.otlp.json']).toContain('rootplant.fault');

        // without the causal attributes and the fault events, the annotated spans are the blind ones
        const strip = (text: string): string =>
          text
            .split('\n')
            .filter((line) => line.trim())
            .map((line) => {
              const doc = JSON.parse(line) as ExportTraceServiceRequest;
              for (const rs of doc.resourceSpans) rs.resource.attributes = rs.resource.attributes.filter((a) => a.key !== 'rootplant.bundle.id');
              for (const rs of doc.resourceSpans) for (const ss of rs.scopeSpans) for (const span of ss.spans) {
                span.attributes = span.attributes.filter((a) => !/^(ordinance|rootplant)\.causal\./.test(a.key));
                delete span.events;
              }
              return JSON.stringify(doc);
            })
            .join('\n');
        expect(strip(annotated.files['traces.otlp.json'])).toBe(strip(blindText));
      });

      it(`${id} / ${fault}: the logs of an affected trace are those of steps that completed`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const bundle = bundleFor(id, fault);
        const affected = new Set(bundle.groundTruth.affected_trace_ids);
        const place = fault === 'renamed_setting' ? 7 : 6;
        const traces = flowTraces(bundle.files['traces.otlp.json'], template);
        const stepSpanIds = new Map(traces.map((t) => [spanNamed(t, stepAgent(template, place)).span.spanId, affected.has(t.traceId)]));
        const bodies = new Map<boolean, Set<string>>([[true, new Set()], [false, new Set()]]);
        for (const line of bundle.files['logs.otlp.json'].split('\n')) {
          if (!line.trim()) continue;
          for (const record of (JSON.parse(line) as ExportLogsServiceRequest).resourceLogs.flatMap((rl) => rl.scopeLogs.flatMap((sl) => sl.logRecords))) {
            const isAffected = stepSpanIds.get(String(record.spanId));
            if (isAffected === undefined) continue;
            bodies.get(isAffected)?.add(`${record.severityText} ${record.body?.stringValue ?? ''}`);
          }
        }
        expect(bodies.get(true)?.size).toBe(1);
        expect([...(bodies.get(true) ?? [])]).toEqual([...(bodies.get(false) ?? [])]);
      });

      it(`${id} / ${fault}: the same seed gives the same bytes, and the twin has no affected trace`, () => {
        const a = bundleFor(id, fault);
        const b = bundleFor(id, fault);
        expect(a.files['traces.otlp.json']).toBe(b.files['traces.otlp.json']);
        expect(a.files['ground-truth.json']).toBe(b.files['ground-truth.json']);

        const withTwin = generateBundle(scenarioFor(id, fault), 4217, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z', includeTwin: true });
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const twinText = withTwin.files['twin/traces.otlp.json'];
        const twin = flowTraces(twinText, template);
        expect(twin.length).toBe(TRACES);
        expect(twinText.includes('content_filter')).toBe(false);
        for (const trace of twin) {
          expect(evidence('renamed_setting', trace, template)).toBe(false);
          expect(evidence('silent_refusal', trace, template)).toBe(false);
        }
        // the cases a fault changes are, in the twin, those of a healthy case: referred, or scored
        const twinById = new Map(twin.map((t) => [t.traceId, t]));
        for (const traceId of withTwin.groundTruth.affected_trace_ids) {
          const healthy = twinById.get(traceId);
          if (!healthy) continue;
          if (fault === 'renamed_setting') expect(spanNamed(healthy, stepAgent(template, 7)).attrs[dom(template, 'decision_key')]).toBe('refer');
          else expect(scoreOf(healthy, template)).toBeGreaterThan(FLOOR_SCORE);
        }
      });

      it(`${id} / ${fault}: other seeds keep the same evidence`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const seed of [7, 1024]) {
          const bundle = generateBundle({ ...scenarioFor(id, fault), seed }, seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);
          const affected = new Set(bundle.groundTruth.affected_trace_ids);
          expect(affected.size).toBeGreaterThan(0);
          const other: FaultType = fault === 'renamed_setting' ? 'silent_refusal' : 'renamed_setting';
          for (const trace of flowTraces(bundle.files['traces.otlp.json'], template)) {
            expect(evidence(fault, trace, template), trace.traceId).toBe(affected.has(trace.traceId));
            expect(evidence(other, trace, template), trace.traceId).toBe(false);
          }
        }
      });

      it(`${id} / ${fault}: generates at every size a measurement uses`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const traces of [1, 10, 60, 400]) {
          const bundle = generateBundle(scenarioFor(id, fault, 'blind', traces), 4217, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error'), `${traces} traces`).toEqual([]);
          const truth = bundle.groundTruth;
          const flows = flowTraces(bundle.files['traces.otlp.json'], template);
          expect(flows.length).toBe(traces);
          expect(truth.affected_trace_ids.length).toBeGreaterThanOrEqual(1);
          expect(truth.affected_trace_ids.length).toBeLessThanOrEqual(Math.max(1, traces / 2));
          expect(truth.root_cause).toBeTruthy();
          expect(truth.chain.length).toBe(1);
          expect(truth.symptoms.length).toBe(truth.affected_trace_ids.length);
          // the evidence is there at every size
          const ids = new Set(truth.affected_trace_ids);
          for (const trace of flows) expect(evidence(fault, trace, template), `${traces} traces`).toBe(ids.has(trace.traceId));
        }
      }, 120000);
    }
  }
});
