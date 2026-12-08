import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type {
  Bundle,
  ExportLogsServiceRequest,
  ExportMetricsServiceRequest,
  ExportTraceServiceRequest,
  FaultType,
  OtlpKeyValue,
  OtlpSpan,
  Scenario,
  TemplateDefinition,
  TemplateId,
} from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * Two faults in which every step does its own work right (RP-TPL-011):
 *   misrouted_call: the screening step is served by an instance of another environment, which does not know the case.
 *   crossed_fields: the intake step writes two figures, each read right, into each other's field.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['misrouted_call', 'crossed_fields'];
const PATH_LENGTH: Record<string, number> = { misrouted_call: 1, crossed_fields: 3 };
const TRACES = 60;
const OTHER_ENVIRONMENT = 'staging';

type Value = string | number | boolean;
interface FlowSpan {
  span: OtlpSpan;
  attrs: Record<string, Value>;
  service: string;
  environment: string;
  start: bigint;
  end: bigint;
  durationMs: number;
}
interface FlowTrace {
  traceId: string;
  start: bigint;
  spans: FlowSpan[];
}

function scenarioFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind'): Scenario {
  const base = { ...createDefaultScenario(template, 4217), generation: 'legacy' as const };
  return {
    ...base,
    size: { ...base.size, traces: TRACES, window: 'PT6H' },
    signals: ['traces', 'logs', 'metrics'],
    fault: { type: fault, origin: 'auto', at: 'auto', blast_radius: 0.3 },
    path_length: PATH_LENGTH[fault],
    annotation_mode: mode,
  };
}

function bundleFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle(scenarioFor(template, fault, mode), seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
}

const resourceAttr = (attributes: OtlpKeyValue[], key: string): string => attributes.find((a) => a.key === key)?.value.stringValue ?? '';

/** The flow traces of a bundle in the order they start: the traces whose root is the template's orchestrator. */
function flowTraces(tracesJsonl: string, template: TemplateDefinition): FlowTrace[] {
  const rootName = template.flow.root.span;
  const out: FlowTrace[] = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const spans = (JSON.parse(line) as ExportTraceServiceRequest).resourceSpans.flatMap((rs) =>
      rs.scopeSpans.flatMap((ss) =>
        ss.spans.map((span) => ({
          span,
          service: resourceAttr(rs.resource.attributes, 'service.name'),
          environment: resourceAttr(rs.resource.attributes, 'deployment.environment.name'),
        })),
      ),
    );
    const root = spans.find((s) => !s.span.parentSpanId);
    if (!root || root.span.name !== rootName) continue;
    out.push({
      traceId: root.span.traceId,
      start: BigInt(root.span.startTimeUnixNano),
      spans: spans.map(({ span, service, environment }) => ({
        span,
        service,
        environment,
        attrs: Object.fromEntries(
          span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.boolValue ?? a.value.doubleValue ?? Number(a.value.intValue)] as [string, Value]),
        ),
        start: BigInt(span.startTimeUnixNano),
        end: BigInt(span.endTimeUnixNano),
        durationMs: Number(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1e6,
      })),
    });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : 1));
}

const spanNamed = (trace: FlowTrace, firstWord: string): FlowSpan => {
  const found = trace.spans.find((s) => s.span.name.split(' ')[0] === firstWord && s.span.parentSpanId);
  if (!found) throw new Error(`no span ${firstWord}`);
  return found;
};
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const num = (span: FlowSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: FlowSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();
const homeOf = (template: TemplateDefinition): string => template.organization.deployment_environment;

/** The steps of a trace in the order of the template, without the review step, which not every trace has. */
const stepSpans = (trace: FlowTrace, template: TemplateDefinition): FlowSpan[] =>
  [1, 2, 3, 4, 5, 6, 7].map((place) => spanNamed(trace, stepAgent(template, place)));

/** The range a healthy case's budget is drawn from. */
function budgetRange(template: TemplateDefinition): { min: number; max: number } {
  const range = (template.domain.ranges as Record<string, { min: number; max: number; times?: number }>).declared_budget;
  return { min: range.min * (range.times ?? 1), max: range.max * (range.times ?? 1) };
}

/** What a healthy case shows from its record step to its risk step. */
function expectHealthyFromRecordOn(trace: FlowTrace, template: TemplateDefinition): void {
  const intake = spanNamed(trace, stepAgent(template, 1));
  const record = spanNamed(trace, (template.domain.flow_tools as Record<string, string>).fetch);
  const verification = spanNamed(trace, stepAgent(template, 4));
  const capacity = spanNamed(trace, stepAgent(template, 5));
  const risk = spanNamed(trace, stepAgent(template, 6));
  const declared = intake.attrs[dom(template, 'declared_budget_key')];
  expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
  expect(record.attrs[dom(template, 'reported_budget_key')]).toBe(declared);
  expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
  expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(declared);
  expect(verification.attrs[dom(template, 'budget_source_key')]).toBe('declared');
  expect(num(capacity, dom(template, 'dti_key'))).toBeLessThan(template.policy_defaults.max_ratio);
  expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
}

describe('misrouted_call: the screening step is served by an instance of another environment', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the screening agent, and only its spans of affected traces come from elsewhere`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'misrouted_call');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const home = homeOf(template);
      const screeningAgent = stepAgent(template, 2);
      const screenTool = (template.domain.flow_tools as Record<string, string>).screen;
      const idKey = dom(template, 'id_verified_key');
      const hitKey = dom(template, 'sanctions_hit_key');
      const versionKey = dom(template, 'sanctions_ver_key');
      expect(home).not.toBe(OTHER_ENVIRONMENT);

      // the root cause: the screening step of the first affected trace, with what its span reports
      expect(truth.fault_type).toBe('misrouted_call');
      expect(truth.root_cause?.origin).toBe(`agent:${screeningAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(first, screeningAgent).span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [idKey]: false, [hitKey]: false });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(spanNamed(first, screeningAgent).span.startTimeUnixNano);
      expect(truth.root_cause?.description).toContain(OTHER_ENVIRONMENT);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['message']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, screeningAgent).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const healthyVersions = new Set(healthy.map((t) => spanNamed(t, screeningAgent).attrs[versionKey]));
      const healthyDurations = healthy.map((t) => spanNamed(t, screeningAgent).durationMs);
      let withScreenTool = 0;
      for (const trace of traces) {
        const screening = spanNamed(trace, screeningAgent);
        const policy = spanNamed(trace, stepAgent(template, 7));
        // no step reports an error, in any trace, and the steps follow each other
        const steps = stepSpans(trace, template);
        for (const s of steps) expect(s.span.status.code).toBe(1);
        steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
        // the keys of the screening span are those of every trace
        expect(ownKeys(screening, template)).toEqual([idKey, hitKey, versionKey].sort());
        expect(screening.span.links?.length).toBe(1);
        if (affected.has(trace.traceId)) {
          // the instance that served the step, and the tool it called, are of another environment; nothing else is
          for (const s of trace.spans) {
            const ofTheStep = s === screening || s.span.parentSpanId === screening.span.spanId;
            expect(s.environment, s.span.name).toBe(ofTheStep ? OTHER_ENVIRONMENT : home);
          }
          if (trace.spans.some((s) => s.span.name.split(' ')[0] === screenTool)) withScreenTool += 1;
          // the service keeps its name: only the environment says where the call went
          expect(screening.service).toBe(spanNamed(healthy[0], screeningAgent).service);
          expect(screening.attrs[idKey]).toBe(false);
          expect(screening.attrs[hitKey]).toBe(false);
          expect(healthyVersions.has(screening.attrs[versionKey])).toBe(true);
          expect(screening.durationMs).toBeLessThanOrEqual(Math.max(...healthyDurations, 650));
          expectHealthyFromRecordOn(trace, template);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R04');
        } else {
          for (const s of trace.spans) expect(s.environment, s.span.name).toBe(home);
          expect(screening.attrs[idKey]).toBe(true);
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R04');
        }
      }
      // sync traces are of the organisation's own environment, the screening agent's too
      expect(bundle.files['traces.otlp.json'].split(`"${OTHER_ENVIRONMENT}"`).length - 1).toBe(affected.size);
      expect(withScreenTool).toBeLessThan(affected.size);
    });

    it(`${id}: the logs and the metrics come from the same instances as the spans`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'misrouted_call');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const elsewhere = new Set(traces.flatMap((t) => t.spans.filter((s) => s.environment === OTHER_ENVIRONMENT).map((s) => s.span.spanId)));
      expect(elsewhere.size).toBeGreaterThanOrEqual(affected.size);
      const service = spanNamed(traces[0], stepAgent(template, 2)).service;

      let logsElsewhere = 0;
      for (const line of bundle.files['logs.otlp.json'].split('\n')) {
        if (!line.trim()) continue;
        for (const rl of (JSON.parse(line) as ExportLogsServiceRequest).resourceLogs) {
          const environment = resourceAttr(rl.resource.attributes, 'deployment.environment.name');
          for (const record of rl.scopeLogs.flatMap((sl) => sl.logRecords)) {
            expect(environment === OTHER_ENVIRONMENT, record.spanId).toBe(elsewhere.has(String(record.spanId)));
            if (environment === OTHER_ENVIRONMENT) {
              logsElsewhere += 1;
              expect(resourceAttr(rl.resource.attributes, 'service.name')).toBe(service);
            }
          }
        }
      }
      expect(logsElsewhere).toBe(elsewhere.size);

      const metricResources = bundle.files['metrics.otlp.json']
        .split('\n')
        .filter((line) => line.trim())
        .flatMap((line) => (JSON.parse(line) as ExportMetricsServiceRequest).resourceMetrics)
        .filter((rm) => resourceAttr(rm.resource.attributes, 'deployment.environment.name') === OTHER_ENVIRONMENT);
      expect(metricResources.length).toBe(1);
      expect(resourceAttr(metricResources[0].resource.attributes, 'service.name')).toBe(service);
      expect(metricResources[0].scopeMetrics[0].metrics[0].histogram?.dataPoints[0].count).toBe(String(elsewhere.size));
    });
  }
});

describe('crossed_fields: the intake step writes two figures into each other\'s field', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the intake agent, and only affected traces have the two figures crossed`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'crossed_fields');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const intakeAgent = stepAgent(template, 1);
      const recordTool = (template.domain.flow_tools as Record<string, string>).fetch;
      const budgetKey = dom(template, 'declared_budget_key');
      const loadKey = dom(template, 'debt_key');
      const reportedKey = dom(template, 'reported_budget_key');
      const range = budgetRange(template);

      expect(truth.fault_type).toBe('crossed_fields');
      expect(truth.root_cause?.origin).toBe(`agent:${intakeAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstIntake = spanNamed(first, intakeAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstIntake.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [budgetKey]: firstIntake.attrs[budgetKey], [loadKey]: firstIntake.attrs[loadKey] });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstIntake.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[3].id, template.flow.steps[4].id, template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data', 'data', 'config']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, intakeAgent).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const healthyKeys = ownKeys(spanNamed(healthy[0], intakeAgent), template);
      for (const trace of traces) {
        const intake = spanNamed(trace, intakeAgent);
        const screening = spanNamed(trace, stepAgent(template, 2));
        const record = spanNamed(trace, recordTool);
        const verification = spanNamed(trace, stepAgent(template, 4));
        const capacity = spanNamed(trace, stepAgent(template, 5));
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        const steps = stepSpans(trace, template);
        for (const s of steps) expect(s.span.status.code).toBe(1);
        steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
        for (const s of trace.spans) expect(s.environment).toBe(homeOf(template));
        // the intake span has the keys it always has, and one text layer
        expect(ownKeys(intake, template)).toEqual(healthyKeys);
        expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
        const budget = num(intake, budgetKey);
        const load = num(intake, loadKey);
        const reported = num(record, reportedKey);
        // the record is the case's own, from the healthy feed, in every trace
        expect(reported).toBeGreaterThanOrEqual(range.min);
        expect(reported).toBeLessThanOrEqual(range.max);
        expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
        if (affected.has(trace.traceId)) {
          // each figure stands in the field of the other: the load is the budget the record reports
          expect(load).toBe(reported);
          expect(budget).toBeLessThan(reported);
          // where the widest budget is less than four times the narrowest, the figure is below every budget of a healthy case
          if (range.max * 0.28 < range.min) expect(budget).toBeLessThan(range.min);
          // put back, the two are the figures of a healthy case
          expect(budget / load).toBeGreaterThanOrEqual(0.179);
          expect(budget / load).toBeLessThanOrEqual(0.281);
          // every step after it does its own work right with what it was given
          expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
          expect(screening.attrs[dom(template, 'sanctions_hit_key')]).toBe(false);
          expect(num(verification, dom(template, 'mismatch_ratio_key'))).toBeCloseTo(Math.abs(reported - budget) / budget, 3);
          expect(num(verification, dom(template, 'mismatch_ratio_key'))).toBeGreaterThan(0.2);
          expect(verification.attrs[dom(template, 'budget_source_key')]).toBe(dom(template, 'source_token'));
          expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(reported);
          expect(num(capacity, dom(template, 'dti_key'))).toBe(1);
          expect(num(capacity, dom(template, 'disposable_key'))).toBe(0);
          expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R02');
        } else {
          expect(budget).toBe(reported);
          expect(load).toBeLessThan(budget);
          expect(verification.attrs[dom(template, 'budget_source_key')]).toBe('declared');
          expect(num(capacity, dom(template, 'dti_key'))).toBeCloseTo(load / budget, 3);
          expect(num(capacity, dom(template, 'dti_key'))).toBeLessThan(1);
        }
      }
    });
  }

  it('changes two values of one span: the other intake fields are in the ranges of a healthy case', () => {
    for (const id of TEMPLATES) {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'crossed_fields');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const valuesOf = (affectedOnes: boolean, key: string): number[] =>
        traces.filter((t) => affected.has(t.traceId) === affectedOnes).map((t) => num(spanNamed(t, stepAgent(template, 1)), key));
      for (const key of [dom(template, 'amount_key'), dom(template, 'legs_key')]) {
        const healthy = valuesOf(false, key);
        for (const v of valuesOf(true, key)) {
          expect(v).toBeGreaterThanOrEqual(Math.min(...healthy) * 0.5);
          expect(v).toBeLessThanOrEqual(Math.max(...healthy) * 1.5);
        }
      }
      // and the names of the spans say nothing: every name an affected trace has, a healthy trace has too
      const names = (affectedOnes: boolean): Set<string> =>
        new Set(traces.filter((t) => affected.has(t.traceId) === affectedOnes).flatMap((t) => t.spans.map((s) => s.span.name)));
      for (const name of names(true)) expect(names(false).has(name), name).toBe(true);
    }
  });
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
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|misrout|crossed|swap|wrong/i.test(text), file).toBe(false);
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
        const twin = flowTraces(withTwin.files['twin/traces.otlp.json'], template);
        expect(twin.length).toBe(TRACES);
        for (const trace of twin) {
          for (const s of trace.spans) expect(s.environment).toBe(homeOf(template));
          expect(spanNamed(trace, stepAgent(template, 2)).attrs[dom(template, 'id_verified_key')]).toBe(true);
          expect(spanNamed(trace, stepAgent(template, 1)).attrs[dom(template, 'declared_budget_key')]).toBe(
            spanNamed(trace, (template.domain.flow_tools as Record<string, string>).fetch).attrs[dom(template, 'reported_budget_key')],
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
          for (const trace of flowTraces(bundle.files['traces.otlp.json'], template)) {
            const servedElsewhere = spanNamed(trace, stepAgent(template, 2)).environment === OTHER_ENVIRONMENT;
            const crossed =
              spanNamed(trace, stepAgent(template, 1)).attrs[dom(template, 'debt_key')] ===
              spanNamed(trace, (template.domain.flow_tools as Record<string, string>).fetch).attrs[dom(template, 'reported_budget_key')];
            expect(fault === 'misrouted_call' ? servedElsewhere : crossed, trace.traceId).toBe(affected.has(trace.traceId));
            expect(fault === 'misrouted_call' ? crossed : servedElsewhere, trace.traceId).toBe(false);
          }
        }
      });
    }
  }
});
