import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { Bundle, ExportTraceServiceRequest, FaultType, OtlpSpan, Scenario, TemplateDefinition, TemplateId } from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * The two faults that change no single value into an odd one (RP-TPL-008):
 *   slow_dependency: the record tool is slow and reports no error, and the risk step, two steps later, returns its floor.
 *   context_bleed: the intake step emits the fields of the flow trace before, each of them healthy in itself.
 * Each test reads the telemetry the way a consumer does: from traces.otlp.json, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const TRACES = 60;

type Value = string | number | boolean;
interface FlowTrace {
  traceId: string;
  start: bigint;
  spans: Array<{ span: OtlpSpan; attrs: Record<string, Value>; durationMs: number }>;
}

function scenarioFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind'): Scenario {
  const base = { ...createDefaultScenario(template, 4217), generation: 'legacy' as const };
  return {
    ...base,
    size: { ...base.size, traces: TRACES, window: 'PT6H' },
    fault: { type: fault, origin: 'auto', at: 'auto', blast_radius: 0.3 },
    path_length: 2,
    annotation_mode: mode,
  };
}

function bundleFor(template: TemplateId, fault: FaultType, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle(scenarioFor(template, fault, mode), seed, '0.4.0', { generatedAt: '2026-11-22T12:00:00.000Z' });
}

/** The flow traces of a bundle in the order they start: the traces whose root is the template's orchestrator. */
function flowTraces(bundle: Bundle, template: TemplateDefinition): FlowTrace[] {
  const rootName = template.flow.root.span;
  const out: FlowTrace[] = [];
  for (const line of bundle.files['traces.otlp.json'].split('\n')) {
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
        durationMs: Number(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1e6,
      })),
    });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : 1));
}

const spanNamed = (trace: FlowTrace, firstWord: string) => {
  const found = trace.spans.find((s) => s.span.name.split(' ')[0] === firstWord && s.span.parentSpanId);
  if (!found) throw new Error(`no span ${firstWord}`);
  return found;
};
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const fetchTool = (template: TemplateDefinition) => (template.domain.flow_tools as Record<string, string>).fetch;

describe('slow_dependency: a slow record tool without an error, and a floor score two steps later', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the tool, and only affected traces are slow`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'slow_dependency');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle, template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      // the root cause: the record tool of the first affected trace, carried by its duration alone
      expect(truth.fault_type).toBe('slow_dependency');
      expect(truth.root_cause?.origin).toBe(`tool:${fetchTool(template)}`);
      expect(truth.root_cause?.signal.attributes).toBeUndefined();
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.signal.duration_ms).toBeGreaterThanOrEqual(4460);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(first, fetchTool(template)).span.spanId);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[5].id, template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['message', 'config']);

      for (const trace of traces) {
        const tool = spanNamed(trace, fetchTool(template));
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        const usedBeforeRisk = Number(BigInt(risk.span.startTimeUnixNano) - trace.start) / 1e6;
        // no span of the cause reports an error, in any trace
        expect(tool.span.status.code).toBe(1);
        expect(tool.attrs['error.type']).toBeUndefined();
        expect(risk.span.status.code).toBe(1);
        // the record itself is the healthy one, in every trace
        expect(tool.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
        if (affected.has(trace.traceId)) {
          expect(tool.durationMs).toBeGreaterThanOrEqual(4460);
          expect(tool.durationMs).toBeLessThanOrEqual(7760);
          expect(usedBeforeRisk).toBeGreaterThan(5000);
          expect(risk.attrs[dom(template, 'risk_score_key')]).toBe(300);
          expect(risk.attrs[dom(template, 'risk_grade_key')]).toBe('E');
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R06');
        } else {
          // the latency decoy is on in this scenario: a healthy case stays inside its time
          expect(tool.durationMs).toBeLessThan(700);
          expect(usedBeforeRisk).toBeLessThan(5000);
          expect(risk.attrs[dom(template, 'risk_score_key')]).toBeGreaterThan(300);
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R06');
        }
      }
    });
  }

  it('has the latency decoy in the scenario the budget is checked against', () => {
    for (const id of TEMPLATES) {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      expect(bundleFor(id, 'slow_dependency').groundTruth.decoys.map((d) => d.decoy_id)).toContain(dom(template, 'latency_decoy_id'));
    }
  });
});

describe('context_bleed: the intake step emits the fields of the flow trace before', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the intake agent, and only affected traces repeat the trace before`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'context_bleed');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle, template);
      const affected = new Set(truth.affected_trace_ids);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const intakeAgent = stepAgent(template, 1);
      const fields = ['declared_budget_key', 'amount_key', 'legs_key', 'debt_key'].map((k) => dom(template, k));
      const intakeOf = (trace: FlowTrace) => fields.map((k) => spanNamed(trace, intakeAgent).attrs[k]);

      expect(truth.fault_type).toBe('context_bleed');
      expect(truth.root_cause?.origin).toBe(`agent:${intakeAgent}`);
      const firstIndex = traces.findIndex((t) => affected.has(t.traceId));
      expect(truth.root_cause?.traceId).toBe(traces[firstIndex].traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(traces[firstIndex], intakeAgent).span.spanId);
      expect(Object.keys(truth.root_cause?.signal.attributes ?? {}).sort()).toEqual([...fields].sort());
      // the description names the trace the fields came from
      expect(truth.root_cause?.description).toContain(traces[firstIndex - 1].traceId);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[1].id, template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['state', 'config']);

      let repeatsAmongHealthy = 0;
      traces.forEach((trace, i) => {
        const intake = spanNamed(trace, intakeAgent);
        const screening = spanNamed(trace, stepAgent(template, 2));
        const policy = spanNamed(trace, stepAgent(template, 7));
        const tool = spanNamed(trace, fetchTool(template));
        const repeats = i > 0 && JSON.stringify(intakeOf(trace)) === JSON.stringify(intakeOf(traces[i - 1]));
        // nothing on the intake span is odd in itself: one text layer, no error, in every trace
        expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
        expect(intake.span.status.code).toBe(1);
        if (affected.has(trace.traceId)) {
          expect(repeats, `trace ${i} repeats the trace before`).toBe(true);
          expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(false);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R04');
        } else {
          if (repeats) repeatsAmongHealthy += 1;
          expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
          expect(policy.attrs[dom(template, 'reason_code_key')]).not.toBe('R04');
          // a healthy case's record agrees with what its own intake declared
          expect(tool.attrs[dom(template, 'reported_budget_key')]).toBe(intake.attrs[dom(template, 'declared_budget_key')]);
        }
      });
      expect(repeatsAmongHealthy).toBe(0);
    });
  }

  it('gives the first case of a window fields from a case before the window', () => {
    const scenario: Scenario = { ...scenarioFor('credit', 'context_bleed'), size: { agents: 8, traces: 1, window: 'PT1H' }, noise: { benign_errors: 0, decoys: 0 } };
    const bundle = generateBundle(scenario, 7, '0.4.0', { generatedAt: '2026-11-22T12:00:00.000Z' });
    expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(bundle.groundTruth.affected_trace_ids.length).toBe(1);
    expect(bundle.groundTruth.root_cause?.description).toContain('a case from before the window');
  });
});

describe('both faults keep the rules of every fault', () => {
  for (const fault of ['slow_dependency', 'context_bleed'] as FaultType[]) {
    for (const id of ['credit', 'logistics'] as TemplateId[]) {
      it(`${id} / ${fault}: blind telemetry names no cause, and annotated telemetry differs only in what it adds (RP-GEN-040..042)`, () => {
        const blind = bundleFor(id, fault, 'blind');
        const annotated = bundleFor(id, fault, 'annotated');
        expect(blind.files['ground-truth.json']).toBe(annotated.files['ground-truth.json']);

        const blindText = blind.files['traces.otlp.json'];
        expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|slow_dependency|context_bleed/.test(blindText)).toBe(false);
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

        const withTwin = generateBundle(scenarioFor(id, fault), 4217, '0.4.0', { generatedAt: '2026-11-22T12:00:00.000Z', includeTwin: true });
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const twin = flowTraces({ ...withTwin, files: { 'traces.otlp.json': withTwin.files['twin/traces.otlp.json'] } }, template);
        expect(twin.length).toBe(TRACES);
        for (const trace of twin) {
          expect(spanNamed(trace, fetchTool(template)).durationMs).toBeLessThan(700);
          expect(spanNamed(trace, stepAgent(template, 2)).attrs[dom(template, 'id_verified_key')]).toBe(true);
        }
      });
    }
  }
});
