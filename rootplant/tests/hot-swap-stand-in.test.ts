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
 * Two faults in which every value is one a healthy case can have (RP-TPL-013):
 *   hot_swap: one run of the policy deploy reloads the instances of the policy step one after another, and a call that
 *     lands on an instance while it is reloaded is answered by the step's built-in default.
 *   stand_in: the record step builds the call of its record tool with the id of the sample case its own instructions
 *     show, and the record of that one sample comes back for every affected case.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['hot_swap', 'stand_in'];
const PATH_LENGTH: Record<string, number> = { hot_swap: 1, stand_in: 4 };
/** A run of the policy deploy is decided by few cases, so hot_swap is read from more of them. */
const TRACES: Record<string, number> = { hot_swap: 240, stand_in: 60 };
/** The longest a healthy run of a sync flow takes, and the least the run of hot_swap takes (milliseconds). */
const HEALTHY_RUN_MAX_MS = 240;
const RELOAD_MIN_MS = 20 * 60_000;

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

function scenarioFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', traces = TRACES[fault]): Scenario {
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
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const tool = (template: TemplateDefinition, key: string) => (template.domain.flow_tools as Record<string, string>)[key];
const num = (span: ReadSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: ReadSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();
/** The smallest budget a case of the template declares. */
const smallestBudget = (template: TemplateDefinition): number => {
  const range = (template.domain.ranges as Record<string, { min?: number; times?: number; choice?: number[] }>).declared_budget;
  return (range.choice ? Math.min(...range.choice) : (range.min ?? 0)) * (range.times ?? 1);
};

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

describe('hot_swap: one run of the policy deploy reloads the instances of the policy step one after another', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the run, and one run alone is long`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'hot_swap');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES.hot_swap);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES.hot_swap / 4);

      const syncId = dom(template, 'sync_policy_id');
      const versionKey = dom(template, 'policy_ver_key');
      const maxKey = dom(template, 'max_threshold_key');
      const runs = syncRuns(bundle.files['traces.otlp.json'], syncId);
      expect(runs.length).toBeGreaterThanOrEqual(3);

      // every run reports a version of its own and the thresholds of every healthy run, with no error and no event
      expect(new Set(runs.map((r) => r.attrs[versionKey])).size).toBe(runs.length);
      for (const run of runs) {
        expect(run.attrs[maxKey]).toBe(template.policy_defaults.max_ratio);
        expect(String(run.attrs[versionKey])).toMatch(/^2026\.10(\.\d+)?$/);
        expect(run.span.status.code).toBe(1);
        expect(run.span.events).toBeUndefined();
        expect(ownKeys(run, template)).toEqual([maxKey, versionKey].sort());
      }
      // one run alone lasts for minutes; every other run of every sync flow takes under a second
      const long = runs.filter((r) => r.durationMs > HEALTHY_RUN_MAX_MS);
      expect(long.length).toBe(1);
      const reload = long[0];
      expect(reload.durationMs).toBeGreaterThanOrEqual(RELOAD_MIN_MS);
      for (const syncFlow of template.sync_flows) {
        for (const run of syncRuns(bundle.files['traces.otlp.json'], syncFlow.id)) {
          if (run !== reload && run.span.spanId !== reload.span.spanId) expect(run.durationMs).toBeLessThanOrEqual(HEALTHY_RUN_MAX_MS);
        }
      }
      // it is neither the first run nor the last, and no run starts while it runs
      const at = runs.findIndex((r) => r.span.spanId === reload.span.spanId);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(runs.length - 1);
      expect(runs[at + 1].start).toBeGreaterThan(reload.end);

      // the root cause is that run, with what its span reports and how long it lasts
      expect(truth.fault_type).toBe('hot_swap');
      expect(truth.root_cause?.origin).toBe(`tool:${syncId}`);
      expect(truth.root_cause?.traceId).toBe(reload.span.traceId);
      expect(truth.root_cause?.spanId).toBe(reload.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [versionKey]: reload.attrs[versionKey], [maxKey]: template.policy_defaults.max_ratio });
      expect(truth.root_cause?.signal.duration_ms).toBe(reload.durationMs);
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.event_name).toBeNull();
      expect(truth.root_cause?.timestamp_unix_nano).toBe(reload.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([true]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, stepAgent(template, 7)).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const policyKeys = ownKeys(spanNamed(healthy[0], stepAgent(template, 7)), template);
      let unaffectedDuringReload = 0;
      for (const trace of traces) {
        const policy = spanNamed(trace, stepAgent(template, 7));
        const risk = spanNamed(trace, stepAgent(template, 6));
        expectQuietAndInOrder(trace, template);
        // the policy step has the keys it always has, and one link: to the run it read
        expect(ownKeys(policy, template)).toEqual(policyKeys);
        expect(policy.span.links?.length).toBe(1);
        const readsReload = policy.span.links?.[0]?.spanId === reload.span.spanId;
        if (affected.has(trace.traceId)) {
          // the case is decided while the run runs, under the version the run deploys
          expect(readsReload).toBe(true);
          expect(policy.start).toBeGreaterThan(reload.start);
          expect(policy.end).toBeLessThan(reload.end);
          expect(policy.attrs[versionKey]).toBe(reload.attrs[versionKey]);
          // the case itself is a healthy one, up to the policy step
          expectHealthyUpToCapacity(trace, template);
          expect(num(spanNamed(trace, stepAgent(template, 5)), dom(template, 'dti_key'))).toBeLessThan(template.policy_defaults.max_ratio);
          expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
          // and the built-in default of an instance with no rules declines it
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R01');
        } else {
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R01');
          if (readsReload) unaffectedDuringReload += 1;
        }
      }
      // not every case decided while the run runs is declined: other calls land on instances that are not reloaded
      expect(unaffectedDuringReload).toBeGreaterThan(0);
    });
  }
});

describe('stand_in: the record step asks for the sample record of its instructions', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the record step, and every affected trace has one record`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'stand_in');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES.stand_in);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES.stand_in / 2);

      const recordAgent = stepAgent(template, 3);
      const scoreKey = dom(template, 'source_score_key');
      const linesKey = dom(template, 'open_lines_key');
      const reportedKey = dom(template, 'reported_budget_key');

      // the root cause: the record step of the first affected trace, with what its span reports
      expect(truth.fault_type).toBe('stand_in');
      expect(truth.root_cause?.origin).toBe(`agent:${recordAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstRecordStep = spanNamed(first, recordAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstRecordStep.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [scoreKey]: firstRecordStep.attrs[scoreKey], [linesKey]: firstRecordStep.attrs[linesKey] });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstRecordStep.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([3, 4, 5, 7].map((place) => template.flow.steps[place - 1].id));
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data', 'data', 'data', 'config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([false, false, false, false]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, recordAgent).span.spanId),
      );

      // the one record that every affected trace gets
      const sample = {
        reported: num(spanNamed(first, tool(template, 'fetch')), reportedKey),
        score: num(firstRecordStep, scoreKey),
        lines: num(firstRecordStep, linesKey),
      };
      expect(sample.reported).toBeGreaterThan(0);
      expect(sample.reported).toBeLessThanOrEqual(smallestBudget(template) * 0.3);

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const keysOf = (firstWord: string): string[] => ownKeys(spanNamed(healthy[0], firstWord), template);
      const healthyRecordDurations = healthy.map((t) => spanNamed(t, tool(template, 'fetch')).durationMs);
      for (const trace of traces) {
        const intake = spanNamed(trace, stepAgent(template, 1));
        const recordStep = spanNamed(trace, recordAgent);
        const record = spanNamed(trace, tool(template, 'fetch'));
        const verification = spanNamed(trace, stepAgent(template, 4));
        const capacity = spanNamed(trace, stepAgent(template, 5));
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        expectQuietAndInOrder(trace, template);
        // no span has a key more or a key fewer, and the record carries the version of every healthy record
        for (const s of [recordStep, record, verification, capacity]) expect(ownKeys(s, template)).toEqual(keysOf(s.span.name.split(' ')[0]));
        expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
        expect(record.span.status.code).toBe(1);
        expect(record.span.links?.length).toBe(1);
        const declared = num(intake, dom(template, 'declared_budget_key'));
        const load = num(intake, dom(template, 'debt_key'));
        if (affected.has(trace.traceId)) {
          // the record of the sample comes back, in the time a record takes
          expect(num(record, reportedKey)).toBe(sample.reported);
          expect(num(recordStep, scoreKey)).toBe(sample.score);
          expect(num(recordStep, linesKey)).toBe(sample.lines);
          expect(record.durationMs).toBeLessThanOrEqual(Math.max(...healthyRecordDurations));
          // the case itself is a healthy one
          expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
          expect(spanNamed(trace, stepAgent(template, 2)).attrs[dom(template, 'id_verified_key')]).toBe(true);
          expect(load / declared).toBeLessThan(0.3);
          expect(sample.reported / declared).toBeLessThan(0.35);
          // every later step applies its own rule to what it was given
          expect(num(verification, dom(template, 'mismatch_ratio_key'))).toBeGreaterThan(0.2);
          expect(verification.attrs[dom(template, 'budget_source_key')]).toBe(dom(template, 'source_token'));
          expect(num(verification, dom(template, 'verified_budget_key'))).toBe(sample.reported);
          expect(num(capacity, dom(template, 'dti_key'))).toBeCloseTo(load / sample.reported, 3);
          expect(num(capacity, dom(template, 'dti_key'))).toBeGreaterThan(template.policy_defaults.max_ratio);
          expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R02');
        } else {
          expectHealthyUpToCapacity(trace, template);
          expect(num(record, reportedKey)).not.toBe(sample.reported);
        }
      }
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
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|swap|reload|rolling|default|stand|sample|instruction|placeholder|mix|wrong/i.test(text), file).toBe(false);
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
        const place = fault === 'hot_swap' ? 7 : 3;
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
        expect(twin.length).toBe(TRACES[fault]);
        for (const run of syncRuns(twinText, dom(template, 'sync_policy_id'))) expect(run.durationMs).toBeLessThanOrEqual(HEALTHY_RUN_MAX_MS);
        for (const trace of twin) {
          expect(spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'reason_code_key')]).not.toBe('R01');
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
          const longRuns = syncRuns(bundle.files['traces.otlp.json'], dom(template, 'sync_policy_id')).filter((r) => r.durationMs > HEALTHY_RUN_MAX_MS);
          expect(longRuns.length).toBe(fault === 'hot_swap' ? 1 : 0);
          const traces = flowTraces(bundle.files['traces.otlp.json'], template);
          const sampleBudget = num(spanNamed(traces.find((t) => affected.has(t.traceId)) as FlowTrace, tool(template, 'fetch')), dom(template, 'reported_budget_key'));
          for (const trace of traces) {
            const declinedByDefault = spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'reason_code_key')] === 'R01';
            const record = spanNamed(trace, tool(template, 'fetch'));
            const otherRecord = record.attrs[dom(template, 'reported_budget_key')] !== spanNamed(trace, stepAgent(template, 1)).attrs[dom(template, 'declared_budget_key')];
            expect(fault === 'hot_swap' ? declinedByDefault : otherRecord, trace.traceId).toBe(affected.has(trace.traceId));
            expect(fault === 'hot_swap' ? otherRecord : declinedByDefault, trace.traceId).toBe(false);
            if (fault === 'stand_in' && otherRecord) expect(num(record, dom(template, 'reported_budget_key'))).toBe(sampleBudget);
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
          const reload = syncRuns(bundle.files['traces.otlp.json'], dom(template, 'sync_policy_id')).find((r) => r.durationMs > HEALTHY_RUN_MAX_MS);
          const records = new Set<Value>();
          for (const trace of flows.filter((t) => ids.has(t.traceId))) {
            const policy = spanNamed(trace, stepAgent(template, 7));
            if (fault === 'hot_swap') {
              expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R01');
              expect(policy.span.links?.[0]?.spanId).toBe(reload?.span.spanId);
            } else {
              records.add(spanNamed(trace, tool(template, 'fetch')).attrs[dom(template, 'reported_budget_key')]);
            }
          }
          if (fault === 'stand_in') expect(records.size).toBe(1);
        }
      }, 120000);
    }
  }
});
