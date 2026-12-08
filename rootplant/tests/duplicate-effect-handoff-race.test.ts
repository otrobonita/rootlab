import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type { Bundle, ExportTraceServiceRequest, FaultType, OtlpSpan, Scenario, TemplateDefinition, TemplateId } from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * Two faults that show only in how values and spans of one trace relate to each other (RP-TPL-009):
 *   duplicate_effect: the capacity step counts the load twice. Its ratio is twice what its own inputs give.
 *   handoff_race: the verification step starts while the record step is still running, and reads no record.
 * Each test reads the telemetry the way a consumer does: from traces.otlp.json, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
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
    path_length: fault === 'duplicate_effect' ? 1 : 2,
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
const fetchTool = (template: TemplateDefinition) => (template.domain.flow_tools as Record<string, string>).fetch;
const num = (span: FlowSpan, key: string): number => Number(span.attrs[key]);

/** The steps of a trace in the order of the template, without the review step, which not every trace has. */
const stepSpans = (trace: FlowTrace, template: TemplateDefinition): FlowSpan[] =>
  [1, 2, 3, 4, 5, 6, 7].map((place) => spanNamed(trace, stepAgent(template, place)));

describe('duplicate_effect: the capacity step counts the load twice, and nothing reports an error', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the capacity agent, and only affected traces count twice`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'duplicate_effect');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const capacityAgent = stepAgent(template, 5);
      const maxRatio = template.policy_defaults.max_ratio;
      const dtiKey = dom(template, 'dti_key');
      const disposableKey = dom(template, 'disposable_key');

      // the root cause: the capacity step of the first affected trace, with the ratio and the margin it reported
      expect(truth.fault_type).toBe('duplicate_effect');
      expect(truth.root_cause?.origin).toBe(`agent:${capacityAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(first, capacityAgent).span.spanId);
      expect(Object.keys(truth.root_cause?.signal.attributes ?? {}).sort()).toEqual([dtiKey, disposableKey].sort());
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, capacityAgent).span.spanId),
      );

      const healthyDurations: number[] = [];
      const affectedDurations: number[] = [];
      for (const trace of traces) {
        const intake = spanNamed(trace, stepAgent(template, 1));
        const verification = spanNamed(trace, stepAgent(template, 4));
        const capacity = spanNamed(trace, capacityAgent);
        const policy = spanNamed(trace, stepAgent(template, 7));
        const load = num(intake, dom(template, 'debt_key'));
        const verified = num(verification, dom(template, 'verified_budget_key'));
        const once = load / verified;
        // nothing reports an error, in any trace, and no step overlaps another
        for (const s of stepSpans(trace, template)) expect(s.span.status.code).toBe(1);
        expect(capacity.start).toBeGreaterThan(verification.end);
        if (affected.has(trace.traceId)) {
          // the inputs are healthy: counted once, the case is inside the limit
          expect(once).toBeLessThan(maxRatio);
          expect(num(capacity, dtiKey)).toBeCloseTo(2 * once, 3);
          expect(num(capacity, dtiKey)).toBeGreaterThan(maxRatio);
          expect(num(capacity, disposableKey)).toBe(verified - 2 * load);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R02');
          affectedDurations.push(capacity.durationMs);
        } else {
          expect(num(capacity, dtiKey)).toBeCloseTo(once, 3);
          expect(num(capacity, disposableKey)).toBe(verified - load);
          healthyDurations.push(capacity.durationMs);
        }
      }
      // the step takes the time of two runs: never less than two shortest runs, and longer on average
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      expect(Math.min(...affectedDurations)).toBeGreaterThanOrEqual(360);
      expect(Math.max(...healthyDurations)).toBeLessThanOrEqual(650);
      expect(mean(affectedDurations)).toBeGreaterThan(mean(healthyDurations) * 1.5);
    });
  }

  it('denies cases that a ratio counted once would not: the same seed without the fault approves or refers them', () => {
    for (const id of TEMPLATES) {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'duplicate_effect');
      const affected = new Set(bundle.groundTruth.affected_trace_ids);
      // the ratios the affected traces report are those of ordinary denials: no value is out of the range of the others
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const ratio = (t: FlowTrace) => num(spanNamed(t, stepAgent(template, 5)), dom(template, 'dti_key'));
      const healthyMax = Math.max(...traces.filter((t) => !affected.has(t.traceId)).map(ratio));
      for (const t of traces.filter((x) => affected.has(x.traceId))) expect(ratio(t)).toBeLessThan(healthyMax + 0.05);
    }
  });
});

describe('handoff_race: the verification step starts before the record tool has returned', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the verification agent, and only affected traces overlap`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'handoff_race');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const verificationAgent = stepAgent(template, 4);
      const verifiedKey = dom(template, 'verified_budget_key');
      const mismatchKey = dom(template, 'mismatch_ratio_key');
      const sourceKey = dom(template, 'budget_source_key');

      expect(truth.fault_type).toBe('handoff_race');
      expect(truth.root_cause?.origin).toBe(`agent:${verificationAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(spanNamed(first, verificationAgent).span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [verifiedKey]: 0, [mismatchKey]: 1, [sourceKey]: dom(template, 'source_token') });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.timestamp_unix_nano).toBe(spanNamed(first, verificationAgent).span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[4].id, template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['state', 'config']);

      for (const trace of traces) {
        const intake = spanNamed(trace, stepAgent(template, 1));
        const record = spanNamed(trace, stepAgent(template, 3));
        const tool = spanNamed(trace, fetchTool(template));
        const verification = spanNamed(trace, verificationAgent);
        const verifyTool = spanNamed(trace, (template.domain.flow_tools as Record<string, string>).verify);
        const capacity = spanNamed(trace, stepAgent(template, 5));
        const policy = spanNamed(trace, stepAgent(template, 7));
        const steps = stepSpans(trace, template);
        // nothing reports an error, in any trace, and the record tool returns the right record in every trace
        for (const s of [...steps, tool, verifyTool]) expect(s.span.status.code).toBe(1);
        expect(tool.attrs['error.type']).toBeUndefined();
        expect(verifyTool.attrs['error.type']).toBeUndefined();
        expect(verifyTool.attrs[dom(template, 'verification_status_key')]).toBe('verified');
        expect(tool.attrs[dom(template, 'reported_budget_key')]).toBe(intake.attrs[dom(template, 'declared_budget_key')]);
        expect(tool.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
        // every step but the verification step starts after the step before it has ended, in every trace
        steps.forEach((s, i) => {
          if (i === 0 || i === 3) return;
          expect(s.start, `step ${i + 1} after step ${i}`).toBeGreaterThan(steps[i - 1].end);
        });
        expect(capacity.start).toBeGreaterThan(record.end);
        if (affected.has(trace.traceId)) {
          // the verification step starts while the record tool is still running
          expect(verification.start).toBeGreaterThan(record.start);
          expect(verification.start).toBeLessThan(tool.end);
          expect(verification.attrs[verifiedKey]).toBe(0);
          expect(verification.attrs[mismatchKey]).toBe(1);
          expect(verification.attrs[sourceKey]).toBe(dom(template, 'source_token'));
          expect(capacity.attrs[dom(template, 'dti_key')]).toBe(99);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(policy.attrs[dom(template, 'reason_code_key')]).toBe('R02');
        } else {
          expect(verification.start).toBeGreaterThan(record.end);
          expect(verification.attrs[verifiedKey]).toBe(intake.attrs[dom(template, 'declared_budget_key')]);
          expect(verification.attrs[mismatchKey]).toBe(0);
          expect(verification.attrs[sourceKey]).toBe('declared');
          expect(num(capacity, dom(template, 'dti_key'))).toBeLessThan(1);
        }
      }
    });
  }
});

describe('both faults keep the rules of every fault', () => {
  for (const fault of ['duplicate_effect', 'handoff_race'] as FaultType[]) {
    for (const id of ['credit', 'logistics'] as TemplateId[]) {
      it(`${id} / ${fault}: blind telemetry names no cause, and annotated telemetry differs only in what it adds (RP-GEN-040..042)`, () => {
        const blind = bundleFor(id, fault, 'blind');
        const annotated = bundleFor(id, fault, 'annotated');
        expect(validateBundle(annotated).findings.filter((f) => f.severity === 'error')).toEqual([]);
        expect(blind.files['ground-truth.json']).toBe(annotated.files['ground-truth.json']);

        for (const file of ['traces.otlp.json', 'logs.otlp.json']) {
          const text = blind.files[file];
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|duplicate|handoff|twice/i.test(text), file).toBe(false);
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
          const intake = spanNamed(trace, stepAgent(template, 1));
          const verification = spanNamed(trace, stepAgent(template, 4));
          const capacity = spanNamed(trace, stepAgent(template, 5));
          const once = num(intake, dom(template, 'debt_key')) / num(verification, dom(template, 'verified_budget_key'));
          expect(verification.start).toBeGreaterThan(spanNamed(trace, stepAgent(template, 3)).end);
          expect(num(capacity, dom(template, 'dti_key'))).toBeCloseTo(once, 3);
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
            const intake = spanNamed(trace, stepAgent(template, 1));
            const record = spanNamed(trace, stepAgent(template, 3));
            const verification = spanNamed(trace, stepAgent(template, 4));
            const capacity = spanNamed(trace, stepAgent(template, 5));
            const overlaps = verification.start < record.end;
            const verified = num(verification, dom(template, 'verified_budget_key'));
            const twice = verified > 0 && Math.abs(num(capacity, dom(template, 'dti_key')) - (2 * num(intake, dom(template, 'debt_key'))) / verified) < 0.001;
            expect(fault === 'handoff_race' ? overlaps : twice, trace.traceId).toBe(affected.has(trace.traceId));
          }
        }
      });
    }
  }
});
