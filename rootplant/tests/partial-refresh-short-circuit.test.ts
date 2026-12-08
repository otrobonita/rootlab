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
 * Two faults that show in a number that is small where it stands (RP-TPL-012):
 *   partial_refresh: one run of the feed sync loads a part of its batch in the place of the whole set, and the record of a
 *     later case is not there.
 *   short_circuit: the risk step does not score; its call is answered at once from a store of earlier answers.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['partial_refresh', 'short_circuit'];
const PATH_LENGTH: Record<string, number> = { partial_refresh: 4, short_circuit: 1 };
const TRACES = 60;
/** The fewest records a whole batch holds, and the least time a risk step that scores takes (milliseconds). */
const WHOLE_BATCH_MIN = 1150;
const SCORING_MIN_MS = 480;
const SHORT_CIRCUIT_MAX_MS = 18;

type Value = string | number | boolean;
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
    path_length: PATH_LENGTH[fault],
    annotation_mode: mode,
  };
}

function bundleFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle(scenarioFor(template, fault, mode), seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
}

const read = (span: OtlpSpan): ReadSpan => ({
  span,
  attrs: Object.fromEntries(
    span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.boolValue ?? a.value.doubleValue ?? Number(a.value.intValue)] as [string, Value]),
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

/** The runs of the feed sync in the order they start: the span of the sync tool of each. */
function feedRuns(tracesJsonl: string, template: TemplateDefinition): ReadSpan[] {
  const name = `${dom(template, 'sync_feed_id')} execute_tool`;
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
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const tool = (template: TemplateDefinition, key: string) => (template.domain.flow_tools as Record<string, string>)[key];
const num = (span: ReadSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: ReadSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();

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
  const recordStep = spanNamed(trace, stepAgent(template, 3));
  const record = spanNamed(trace, tool(template, 'fetch'));
  const verification = spanNamed(trace, stepAgent(template, 4));
  const capacity = spanNamed(trace, stepAgent(template, 5));
  const declared = intake.attrs[dom(template, 'declared_budget_key')];
  expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
  expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
  expect(screening.attrs[dom(template, 'sanctions_hit_key')]).toBe(false);
  expect(num(recordStep, dom(template, 'source_score_key'))).toBeGreaterThan(600);
  expect(num(recordStep, dom(template, 'open_lines_key'))).toBeGreaterThanOrEqual(1);
  expect(record.attrs[dom(template, 'reported_budget_key')]).toBe(declared);
  expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
  expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(declared);
  expect(verification.attrs[dom(template, 'budget_source_key')]).toBe('declared');
  expect(num(capacity, dom(template, 'dti_key'))).toBeCloseTo(num(intake, dom(template, 'debt_key')) / Number(declared), 3);
}

describe('partial_refresh: one run of the feed sync loads a part of its batch in the place of the whole set', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the run, and one run alone is short`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'partial_refresh');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const recordsKey = dom(template, 'sync_feed_records_key');
      const versionKey = dom(template, 'sync_feed_ver_key');
      const healthyVersion = dom(template, 'healthy_feed_ver');
      const runs = feedRuns(bundle.files['traces.otlp.json'], template);
      expect(runs.length).toBeGreaterThan(10);

      // every run reports the version of a healthy run and no error, and takes the time a run takes
      const healthyRuns = runs.filter((r) => num(r, recordsKey) >= WHOLE_BATCH_MIN);
      const durations = healthyRuns.map((r) => r.durationMs);
      for (const run of runs) {
        expect(run.attrs[versionKey]).toBe(healthyVersion);
        expect(run.span.status.code).toBe(1);
        expect(run.span.events).toBeUndefined();
        expect(ownKeys(run, template)).toEqual([recordsKey, versionKey].sort());
        expect(run.durationMs).toBeGreaterThanOrEqual(Math.min(...durations, 85));
        expect(run.durationMs).toBeLessThanOrEqual(Math.max(...durations, 230));
      }
      // one run alone loads a part of a batch: between a fifth and two fifths of the smallest whole one
      const short = runs.filter((r) => num(r, recordsKey) < WHOLE_BATCH_MIN);
      expect(short.length).toBe(1);
      expect(num(short[0], recordsKey)).toBeGreaterThan(WHOLE_BATCH_MIN * 0.2);
      expect(num(short[0], recordsKey)).toBeLessThan(WHOLE_BATCH_MIN * 0.45);
      // and it is not the last: whole runs follow it
      expect(runs.indexOf(short[0])).toBeLessThan(runs.length - 1);
      expect(runs.indexOf(short[0])).toBeGreaterThan(0);

      // the root cause is that run, with what its span reports
      expect(truth.fault_type).toBe('partial_refresh');
      expect(truth.root_cause?.origin).toBe(`tool:${dom(template, 'sync_feed_id')}`);
      expect(truth.root_cause?.traceId).toBe(short[0].span.traceId);
      expect(truth.root_cause?.spanId).toBe(short[0].span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [recordsKey]: short[0].attrs[recordsKey], [versionKey]: healthyVersion });
      expect(truth.root_cause?.event_name).toBeNull();
      expect(truth.root_cause?.timestamp_unix_nano).toBe(short[0].span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([3, 4, 5, 7].map((place) => template.flow.steps[place - 1].id));
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data', 'data', 'data', 'config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([true, false, false, false]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, tool(template, 'fetch')).span.spanId),
      );

      // a run links to the run before it, so the run a case read leads back to every earlier run
      const runBefore = new Map(runs.map((r) => [r.span.spanId, r.span.links?.[0]?.spanId]));
      const leadsBackToShortRun = (spanId: string | undefined): boolean => {
        for (let at = spanId; at; at = runBefore.get(at)) if (at === short[0].span.spanId) return true;
        return false;
      };

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const keysOf = (firstWord: string): string[] => ownKeys(spanNamed(healthy[0], firstWord), template);
      const healthyRecordDurations = healthy.map((t) => spanNamed(t, tool(template, 'fetch')).durationMs);
      for (const trace of traces) {
        const intake = spanNamed(trace, stepAgent(template, 1));
        const recordStep = spanNamed(trace, stepAgent(template, 3));
        const record = spanNamed(trace, tool(template, 'fetch'));
        const verification = spanNamed(trace, stepAgent(template, 4));
        const verifyTool = spanNamed(trace, tool(template, 'verify'));
        const capacity = spanNamed(trace, stepAgent(template, 5));
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        expectQuietAndInOrder(trace, template);
        // no span has a key more or a key fewer, and the record carries the version of every healthy record
        for (const s of [recordStep, record, verification, capacity]) expect(ownKeys(s, template)).toEqual(keysOf(s.span.name.split(' ')[0]));
        expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(healthyVersion);
        expect(record.span.status.code).toBe(1);
        expect(record.span.links?.length).toBe(1);
        expect(verifyTool.attrs[dom(template, 'verification_status_key')]).toBe('verified');
        const declared = num(intake, dom(template, 'declared_budget_key'));
        const load = num(intake, dom(template, 'debt_key'));
        if (affected.has(trace.traceId)) {
          // the case starts after the short run, and the run it read leads back to the short run
          expect(trace.start).toBeGreaterThan(short[0].end);
          expect(leadsBackToShortRun(record.span.links?.[0]?.spanId)).toBe(true);
          // the record of the case is not there: an empty record comes back, in the time a record takes
          expect(num(record, dom(template, 'reported_budget_key'))).toBe(0);
          expect(num(recordStep, dom(template, 'source_score_key'))).toBe(0);
          expect(num(recordStep, dom(template, 'open_lines_key'))).toBe(0);
          expect(record.durationMs).toBeLessThanOrEqual(Math.max(...healthyRecordDurations));
          // the case itself is a healthy one
          expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
          expect(load / declared).toBeLessThan(0.3);
          // every later step applies its own rule to what it was given
          expect(num(verification, dom(template, 'mismatch_ratio_key'))).toBe(1);
          expect(verification.attrs[dom(template, 'budget_source_key')]).toBe(dom(template, 'source_token'));
          expect(num(verification, dom(template, 'verified_budget_key'))).toBe(0);
          expect(num(capacity, dom(template, 'dti_key'))).toBe(99);
          expect(num(capacity, dom(template, 'disposable_key'))).toBe(-load);
          expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R02');
        } else {
          expectHealthyUpToCapacity(trace, template);
          expect(num(record, dom(template, 'reported_budget_key'))).toBeGreaterThan(0);
        }
      }
      // no case before the short run has an empty record, and not every case after it has one
      const after = traces.filter((t) => t.start > short[0].end);
      expect(after.length).toBeGreaterThan(affected.size);
    });
  }
});

describe('short_circuit: the risk step answers without scoring', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the risk agent, and only its span of affected traces is short`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'short_circuit');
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
      expect(truth.fault_type).toBe('short_circuit');
      expect(truth.root_cause?.origin).toBe(`agent:${riskAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstRisk = spanNamed(first, riskAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstRisk.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [scoreKey]: 300, [gradeKey]: 'E' });
      expect(truth.root_cause?.signal.duration_ms).toBe(firstRisk.durationMs);
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstRisk.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, riskAgent).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const healthyModels = new Set(healthy.map((t) => spanNamed(t, riskAgent).attrs[modelKey]));
      const healthyRiskKeys = ownKeys(spanNamed(healthy[0], riskAgent), template);
      const healthyRecordDurations = healthy.map((t) => spanNamed(t, tool(template, 'fetch')).durationMs);
      const callOf = (trace: FlowTrace): ReadSpan | undefined =>
        trace.spans.find((s) => s.span.parentSpanId === spanNamed(trace, riskAgent).span.spanId);
      const healthyCall = healthy.map(callOf).find((s) => s) as ReadSpan;
      let withCall = 0;
      for (const trace of traces) {
        const risk = spanNamed(trace, riskAgent);
        const policy = spanNamed(trace, stepAgent(template, 7));
        const call = callOf(trace);
        expectQuietAndInOrder(trace, template);
        // the risk span has the keys it always has, its link, and a model that healthy traces carry too
        expect(ownKeys(risk, template)).toEqual(healthyRiskKeys);
        expect(risk.span.links?.length).toBe(1);
        if (call) {
          // the call of the step lies inside the step
          expect(call.start).toBeGreaterThan(risk.start);
          expect(call.end).toBeLessThan(risk.end);
          expect(Object.keys(call.attrs).sort()).toEqual(Object.keys(healthyCall.attrs).sort());
          expect(call.span.status.code).toBe(1);
        }
        if (affected.has(trace.traceId)) {
          // the step ends in a time in which no step scores, and reports its floor score and lowest grade
          expect(risk.durationMs).toBeGreaterThan(0);
          expect(risk.durationMs).toBeLessThanOrEqual(SHORT_CIRCUIT_MAX_MS);
          expect(risk.attrs[scoreKey]).toBe(300);
          expect(risk.attrs[gradeKey]).toBe('E');
          expect(healthyModels.has(risk.attrs[modelKey])).toBe(true);
          if (call) withCall += 1;
          // nothing before it is slow or odd: the case reaches the step inside the time it has
          expect(Number(risk.start - trace.start) / 1e6).toBeLessThan(5000);
          expect(spanNamed(trace, tool(template, 'fetch')).durationMs).toBeLessThanOrEqual(Math.max(...healthyRecordDurations));
          expectHealthyUpToCapacity(trace, template);
          expect(num(spanNamed(trace, stepAgent(template, 5)), dom(template, 'dti_key'))).toBeLessThan(template.policy_defaults.max_ratio);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R06');
        } else {
          expect(risk.durationMs).toBeGreaterThanOrEqual(SCORING_MIN_MS);
          expect(num(risk, scoreKey)).toBeGreaterThan(600);
          expect(['A', 'B', 'C']).toContain(risk.attrs[gradeKey]);
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R06');
        }
      }
      // the call of the step has a span of its own in some traces only, affected or not (RP-GEN-037)
      expect(withCall).toBeLessThan(affected.size);
    });

    it(`${id}: the logs of an affected risk step are those of a step that completed`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'short_circuit');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const riskSpanIds = new Map(traces.map((t) => [spanNamed(t, stepAgent(template, 6)).span.spanId, affected.has(t.traceId)]));
      const bodies = new Map<boolean, Set<string>>([[true, new Set()], [false, new Set()]]);
      for (const line of bundle.files['logs.otlp.json'].split('\n')) {
        if (!line.trim()) continue;
        for (const record of (JSON.parse(line) as ExportLogsServiceRequest).resourceLogs.flatMap((rl) => rl.scopeLogs.flatMap((sl) => sl.logRecords))) {
          const isAffected = riskSpanIds.get(String(record.spanId));
          if (isAffected === undefined) continue;
          bodies.get(isAffected)?.add(`${record.severityText} ${record.body?.stringValue ?? ''}`);
        }
      }
      expect(bodies.get(true)?.size).toBe(1);
      expect([...(bodies.get(true) ?? [])]).toEqual([...(bodies.get(false) ?? [])]);
    });
  }
});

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
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|partial|refresh|truncat|missing|empty|short|circuit|skip|fallback|cache/i.test(text), file).toBe(false);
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
        for (const run of feedRuns(twinText, template)) expect(num(run, dom(template, 'sync_feed_records_key'))).toBeGreaterThanOrEqual(WHOLE_BATCH_MIN);
        for (const trace of twin) {
          expect(spanNamed(trace, stepAgent(template, 6)).durationMs).toBeGreaterThanOrEqual(SCORING_MIN_MS);
          expect(spanNamed(trace, stepAgent(template, 1)).attrs[dom(template, 'declared_budget_key')]).toBe(
            spanNamed(trace, tool(template, 'fetch')).attrs[dom(template, 'reported_budget_key')],
          );
        }
      });

      it(`${id} / ${fault}: other seeds keep the same evidence`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const seed of [7, 1024]) {
          const bundle = generateBundle({ ...scenarioFor(id, fault), seed }, seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);
          const affected = new Set(bundle.groundTruth.affected_trace_ids);
          expect(affected.size).toBeGreaterThan(0);
          const shortRuns = feedRuns(bundle.files['traces.otlp.json'], template).filter((r) => num(r, dom(template, 'sync_feed_records_key')) < WHOLE_BATCH_MIN);
          expect(shortRuns.length).toBe(fault === 'partial_refresh' ? 1 : 0);
          for (const trace of flowTraces(bundle.files['traces.otlp.json'], template)) {
            const emptyRecord = spanNamed(trace, tool(template, 'fetch')).attrs[dom(template, 'reported_budget_key')] === 0;
            const notScored = spanNamed(trace, stepAgent(template, 6)).durationMs < SCORING_MIN_MS;
            expect(fault === 'partial_refresh' ? emptyRecord : notScored, trace.traceId).toBe(affected.has(trace.traceId));
            expect(fault === 'partial_refresh' ? notScored : emptyRecord, trace.traceId).toBe(false);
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
          expect(truth.chain.length).toBe(PATH_LENGTH[fault]);
          expect(truth.symptoms.length).toBe(truth.affected_trace_ids.length);
          // the evidence is there at every size
          const ids = new Set(truth.affected_trace_ids);
          for (const trace of flows.filter((t) => ids.has(t.traceId))) {
            if (fault === 'partial_refresh') expect(spanNamed(trace, tool(template, 'fetch')).attrs[dom(template, 'reported_budget_key')]).toBe(0);
            else expect(spanNamed(trace, stepAgent(template, 6)).durationMs).toBeLessThanOrEqual(SHORT_CIRCUIT_MAX_MS);
          }
        }
      }, 120000);
    }
  }
});
