import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { Bundle, ExportTraceServiceRequest, FaultType, OtlpSpan, Scenario, TemplateDefinition, TemplateId } from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * Two faults whose root is a step that no fault before them starts in (RP-TPL-010):
 *   lossy_handoff: the result of the screening step is handed on without one of its fields. No value is wrong.
 *   contract_mismatch: the risk step reports a score on a scale of 0 to 100, read as a point on its scale of 300 to 850.
 * Each test reads the telemetry the way a consumer does: from traces.otlp.json, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['lossy_handoff', 'contract_mismatch'];
const TRACES = 60;

type Value = string | number | boolean;
interface FlowSpan {
  span: OtlpSpan;
  attrs: Record<string, Value>;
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
    fault: { type: fault, origin: 'auto', at: 'auto', blast_radius: 0.3 },
    path_length: 1,
    annotation_mode: mode,
  };
}

function bundleFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle(scenarioFor(template, fault, mode), seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
}

/** The flow traces of a bundle in the order they start: the traces whose root is the template's orchestrator. */
function flowTraces(tracesJsonl: string, template: TemplateDefinition): FlowTrace[] {
  const rootName = template.flow.root.span;
  const out: FlowTrace[] = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const spans = (JSON.parse(line) as ExportTraceServiceRequest).resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans));
    const root = spans.find((s) => !s.parentSpanId);
    if (!root || root.name !== rootName) continue;
    out.push({
      traceId: root.traceId,
      start: BigInt(root.startTimeUnixNano),
      spans: spans.map((span) => ({
        span,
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

/** The steps of a trace in the order of the template, without the review step, which not every trace has. */
const stepSpans = (trace: FlowTrace, template: TemplateDefinition): FlowSpan[] =>
  [1, 2, 3, 4, 5, 6, 7].map((place) => spanNamed(trace, stepAgent(template, place)));

/** Everything a healthy case shows before its policy step, apart from the step a test names itself. */
function expectHealthyCase(trace: FlowTrace, template: TemplateDefinition, except: 'screening' | 'risk'): void {
  const intake = spanNamed(trace, stepAgent(template, 1));
  const screening = spanNamed(trace, stepAgent(template, 2));
  const record = spanNamed(trace, (template.domain.flow_tools as Record<string, string>).fetch);
  const verification = spanNamed(trace, stepAgent(template, 4));
  const capacity = spanNamed(trace, stepAgent(template, 5));
  const risk = spanNamed(trace, stepAgent(template, 6));
  const declared = intake.attrs[dom(template, 'declared_budget_key')];
  expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
  expect(screening.attrs[dom(template, 'sanctions_hit_key')]).toBe(false);
  expect(record.attrs[dom(template, 'reported_budget_key')]).toBe(declared);
  expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
  expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(declared);
  expect(num(capacity, dom(template, 'dti_key'))).toBeLessThan(template.policy_defaults.max_ratio);
  if (except !== 'screening') expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
  if (except !== 'risk') expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
}

describe('lossy_handoff: the screening result arrives without one of its fields, and no value is wrong', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the screening agent, and only affected traces lack the field`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'lossy_handoff');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const screeningAgent = stepAgent(template, 2);
      const idKey = dom(template, 'id_verified_key');
      const hitKey = dom(template, 'sanctions_hit_key');
      const versionKey = dom(template, 'sanctions_ver_key');

      // the root cause: the screening step of the first affected trace, with the fields it does carry
      expect(truth.fault_type).toBe('lossy_handoff');
      expect(truth.root_cause?.origin).toBe(`agent:${screeningAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(first, screeningAgent).span.spanId);
      expect(Object.keys(truth.root_cause?.signal.attributes ?? {}).sort()).toEqual([hitKey, versionKey].sort());
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(spanNamed(first, screeningAgent).span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['message']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, screeningAgent).span.spanId),
      );

      const healthyKeys = [idKey, hitKey, versionKey].sort();
      const healthyVersions = new Set(traces.filter((t) => !affected.has(t.traceId)).map((t) => spanNamed(t, screeningAgent).attrs[versionKey]));
      for (const trace of traces) {
        const screening = spanNamed(trace, screeningAgent);
        const policy = spanNamed(trace, stepAgent(template, 7));
        // nothing reports an error, in any trace, and the steps follow each other
        const steps = stepSpans(trace, template);
        for (const s of steps) expect(s.span.status.code).toBe(1);
        steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
        if (affected.has(trace.traceId)) {
          // the field is not there: not false, not empty
          expect(ownKeys(screening, template)).toEqual([hitKey, versionKey].sort());
          expect(screening.span.attributes.some((a) => a.key === idKey)).toBe(false);
          // the fields that did arrive are those of a healthy case, and so is every step before the policy step
          expect(healthyVersions.has(screening.attrs[versionKey])).toBe(true);
          expectHealthyCase(trace, template, 'screening');
          // the screening step is no slower than a step is
          expect(screening.durationMs).toBeLessThanOrEqual(650);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R04');
        } else {
          expect(ownKeys(screening, template)).toEqual(healthyKeys);
          expect(screening.attrs[idKey]).toBe(true);
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R04');
        }
      }
    });
  }

  it('changes the keys of one span only: every other span of an affected trace has the keys it has in a healthy trace', () => {
    for (const id of TEMPLATES) {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'lossy_handoff');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const keysOf = (affectedOnes: boolean, place: number): Set<string> =>
        new Set(traces.filter((t) => affected.has(t.traceId) === affectedOnes).map((t) => ownKeys(spanNamed(t, stepAgent(template, place)), template).join(',')));
      for (const place of [1, 3, 4, 5, 6, 7]) expect([...keysOf(true, place)], `step ${place}`).toEqual([...keysOf(false, place)]);
      // and the names of the spans say nothing: every name an affected trace has, a healthy trace has too
      const names = (affectedOnes: boolean): Set<string> =>
        new Set(traces.filter((t) => affected.has(t.traceId) === affectedOnes).flatMap((t) => t.spans.map((s) => s.span.name)));
      for (const name of names(true)) expect(names(false).has(name), name).toBe(true);
    }
  });
});

describe('contract_mismatch: the risk step reports a score on another scale than its own', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the risk agent, and only affected traces are off the scale`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'contract_mismatch');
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

      expect(truth.fault_type).toBe('contract_mismatch');
      expect(truth.root_cause?.origin).toBe(`agent:${riskAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstRisk = spanNamed(first, riskAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstRisk.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [scoreKey]: firstRisk.attrs[scoreKey], [gradeKey]: 'E' });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstRisk.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, riskAgent).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const healthyModels = new Set(healthy.map((t) => spanNamed(t, riskAgent).attrs[modelKey]));
      const healthyDurations = healthy.map((t) => spanNamed(t, riskAgent).durationMs);
      for (const trace of traces) {
        const risk = spanNamed(trace, riskAgent);
        const policy = spanNamed(trace, stepAgent(template, 7));
        const steps = stepSpans(trace, template);
        for (const s of steps) expect(s.span.status.code).toBe(1);
        steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
        const score = num(risk, scoreKey);
        if (affected.has(trace.traceId)) {
          // a whole number that is a good score out of 100, and below the floor of the scale the step grades on
          expect(Number.isInteger(score)).toBe(true);
          expect(score).toBeGreaterThanOrEqual(74);
          expect(score).toBeLessThanOrEqual(88);
          expect(risk.attrs[gradeKey]).toBe('E');
          // no model was released for it: the version is one that healthy traces carry too
          expect(healthyModels.has(risk.attrs[modelKey])).toBe(true);
          expect(risk.durationMs).toBeLessThanOrEqual(Math.max(...healthyDurations));
          expectHealthyCase(trace, template, 'risk');
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R06');
        } else {
          // on the scale of the step, and graded by its limits
          expect(score).toBeGreaterThanOrEqual(600);
          expect(score).toBeLessThanOrEqual(850);
          expect(risk.attrs[gradeKey]).toBe(score >= 725 ? 'A' : score >= 690 ? 'B' : 'C');
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R06');
        }
      }
    });
  }

  it('keeps the order of the cases: the score out of 100 is the healthy score of the same seed, on the other scale', () => {
    for (const id of TEMPLATES) {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'contract_mismatch');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const scoreKey = dom(template, 'risk_score_key');
      const healthyScores = traces.filter((t) => !affected.has(t.traceId)).map((t) => num(spanNamed(t, stepAgent(template, 6)), scoreKey));
      for (const t of traces.filter((x) => affected.has(x.traceId))) {
        const onStepScale = 300 + (num(spanNamed(t, stepAgent(template, 6)), scoreKey) / 100) * 550;
        // put back on the scale of the step, it is a score that healthy cases get
        expect(onStepScale).toBeGreaterThanOrEqual(Math.min(...healthyScores));
        expect(onStepScale).toBeLessThanOrEqual(Math.max(...healthyScores) + 3);
      }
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

        for (const file of ['traces.otlp.json', 'logs.otlp.json']) {
          const text = blind.files[file];
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|lossy|contract|omit|missing|scale/i.test(text), file).toBe(false);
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
          expect(spanNamed(trace, stepAgent(template, 2)).attrs[dom(template, 'id_verified_key')]).toBe(true);
          expect(num(spanNamed(trace, stepAgent(template, 6)), dom(template, 'risk_score_key'))).toBeGreaterThanOrEqual(600);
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
            const withoutField = !(dom(template, 'id_verified_key') in spanNamed(trace, stepAgent(template, 2)).attrs);
            const offScale = num(spanNamed(trace, stepAgent(template, 6)), dom(template, 'risk_score_key')) < 300;
            expect(fault === 'lossy_handoff' ? withoutField : offScale, trace.traceId).toBe(affected.has(trace.traceId));
            expect(fault === 'lossy_handoff' ? offScale : withoutField, trace.traceId).toBe(false);
          }
        }
      });
    }
  }
});
