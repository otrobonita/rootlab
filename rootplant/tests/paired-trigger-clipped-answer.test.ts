import { describe, expect, it } from 'vitest';
import { generateBundle } from '../src/core/generator.ts';
import { INSTALLED_TEMPLATES, createDefaultScenario } from '../src/core/templates.ts';
import type {
  Bundle,
  ExportLogsServiceRequest,
  ExportTraceServiceRequest,
  OtlpSpan,
  Scenario,
  TemplateDefinition,
  TemplateId,
} from '../src/core/types.ts';
import { validateBundle } from '../src/core/validator.ts';

/**
 * Two faults that leave no error and no value a healthy case cannot have (RP-TPL-016):
 *   paired_trigger: one run of the policy deploy deploys the next version with a band table whose entry for the
 *     longest term of the template holds a ratio limit below that of every approved case. Only a case that has both,
 *     the version and the longest term, is denied; each alone is common in healthy traffic and changes nothing.
 *   clipped_answer: the model call of the risk step ends at the output limit of its request, before the answer has
 *     given its grade, and the step reports the healthy score with its default grade D.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
type PairFault = 'paired_trigger' | 'clipped_answer';
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: PairFault[] = ['paired_trigger', 'clipped_answer'];
const TRACES = 60;
const HEALTHY_HIGH_SCORE_MIN = 705;
const SCORING_MIN_MS = 480;
const CLIPPED_TOKENS = 160;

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

function scenarioFor(template: TemplateId, fault: PairFault, mode: 'blind' | 'annotated' = 'blind', traces = TRACES): Scenario {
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

function bundleFor(template: TemplateId, fault: PairFault, mode: 'blind' | 'annotated' = 'blind', seed = 4217): Bundle {
  return generateBundle({ ...scenarioFor(template, fault, mode), seed }, seed, '0.4.0', { generatedAt: '2026-11-25T12:00:00.000Z' });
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

function allTraces(tracesJsonl: string): OtlpSpan[][] {
  return tracesJsonl
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => (JSON.parse(line) as ExportTraceServiceRequest).resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans)));
}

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
const chatOf = (trace: FlowTrace, template: TemplateDefinition): ReadSpan | undefined =>
  trace.spans.find((s) => s.span.name === `${template.flow.steps[5].agent} chat`);
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const num = (span: ReadSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: ReadSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();
const decisionOf = (trace: FlowTrace, template: TemplateDefinition) =>
  spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'decision_key')];
const reasonOf = (trace: FlowTrace, template: TemplateDefinition) =>
  spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'reason_code_key')];
const ratioOf = (trace: FlowTrace, template: TemplateDefinition) => num(spanNamed(trace, stepAgent(template, 5)), dom(template, 'dti_key'));
const legsOf = (trace: FlowTrace, template: TemplateDefinition) => num(spanNamed(trace, stepAgent(template, 1)), dom(template, 'legs_key'));
const scoreOf = (trace: FlowTrace, template: TemplateDefinition) => num(spanNamed(trace, stepAgent(template, 6)), dom(template, 'risk_score_key'));
const gradeOf = (trace: FlowTrace, template: TemplateDefinition) =>
  String(spanNamed(trace, stepAgent(template, 6)).attrs[dom(template, 'risk_grade_key')]);
const longestLegs = (template: TemplateDefinition): number => {
  const range = (template.domain.ranges as { term: { min?: number; max?: number; times?: number; choice?: number[] } }).term;
  return range.choice ? Math.max(...range.choice) : (range.max ?? 0) * (range.times ?? 1);
};

/** Denied for its ratio at a ratio the deployed limit allows. */
const hasPairedTrigger = (trace: FlowTrace, template: TemplateDefinition): boolean =>
  decisionOf(trace, template) === 'deny' &&
  reasonOf(trace, template) === 'R02' &&
  ratioOf(trace, template) <= template.policy_defaults.max_ratio;

/** A healthy high score next to grade D. */
const hasClippedAnswer = (trace: FlowTrace, template: TemplateDefinition): boolean =>
  scoreOf(trace, template) >= HEALTHY_HIGH_SCORE_MIN && gradeOf(trace, template) === 'D';

const evidence = (fault: PairFault, trace: FlowTrace, template: TemplateDefinition): boolean =>
  fault === 'paired_trigger' ? hasPairedTrigger(trace, template) : hasClippedAnswer(trace, template);

function expectQuietAndInOrder(trace: FlowTrace, template: TemplateDefinition): void {
  const steps = [1, 2, 3, 4, 5, 6, 7].map((place) => spanNamed(trace, stepAgent(template, place)));
  for (const s of trace.spans) expect(s.span.status.code).toBe(1);
  for (const s of trace.spans) expect(s.attrs['error.type']).toBeUndefined();
  steps.forEach((s, i) => { if (i > 0) expect(s.start).toBeGreaterThan(steps[i - 1].end); });
}

describe('paired_trigger: a release changes the outcome only where it meets the longest term', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the run, and only cases with both conditions are denied`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const scenario = scenarioFor(id, 'paired_trigger');
      const bundle = bundleFor(id, 'paired_trigger');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(0);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const syncId = dom(template, 'sync_policy_id');
      const versionKey = dom(template, 'policy_ver_key');
      const maxKey = dom(template, 'max_threshold_key');
      const runs = syncRuns(bundle.files['traces.otlp.json'], syncId);
      expect(runs.length).toBeGreaterThanOrEqual(3);
      expect(new Set(runs.map((r) => r.attrs[versionKey])).size).toBe(runs.length);
      for (const run of runs) {
        expect(String(run.attrs[versionKey])).toMatch(/^2026\.10(\.\d+)?$/);
        expect(run.attrs[maxKey]).toBe(template.policy_defaults.max_ratio);
        expect(run.span.status.code).toBe(1);
        expect(run.span.events).toBeUndefined();
        expect(run.durationMs).toBeLessThanOrEqual(240);
      }

      expect(truth.fault_type).toBe('paired_trigger');
      expect(truth.root_cause?.origin).toBe(`tool:${syncId}`);
      const at = runs.findIndex((r) => r.span.spanId === truth.root_cause?.spanId);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(runs.length - 1);
      const run = runs[at];
      expect(truth.root_cause?.traceId).toBe(run.span.traceId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [versionKey]: run.attrs[versionKey], [maxKey]: run.attrs[maxKey] });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.event_name).toBeNull();
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([true]);
      expect(truth.target_outcome).toBe(template.symptom.target_outcome);

      const reachedNano = run.start + BigInt(Number.parseInt(scenario.propagation_delay.min.replace(/\D/g, ''), 10) * 60_000) * 1_000_000n;
      const longest = longestLegs(template);
      let versionAlone = 0;
      let legsAlone = 0;
      for (const trace of traces) {
        const policy = spanNamed(trace, stepAgent(template, 7));
        expectQuietAndInOrder(trace, template);
        const readsRun = policy.span.links?.[0]?.spanId === run.span.spanId;
        const both = readsRun && trace.start >= reachedNano && legsOf(trace, template) === longest;
        // the denial follows exactly where both conditions meet
        expect(affected.has(trace.traceId), trace.traceId).toBe(both);
        expect(hasPairedTrigger(trace, template), trace.traceId).toBe(both);
        if (both) {
          expect(policy.attrs[versionKey]).toBe(run.attrs[versionKey]);
          expect(ratioOf(trace, template)).toBeGreaterThanOrEqual(0.16);
          expect(ratioOf(trace, template)).toBeLessThanOrEqual(0.31);
          expect(['A', 'B']).toContain(gradeOf(trace, template));
          expect(decisionOf(trace, template)).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R02');
        } else if (readsRun && trace.start >= reachedNano) {
          versionAlone += 1;
        } else if (legsOf(trace, template) === longest) {
          legsAlone += 1;
        }
      }
      // each condition alone is common in healthy traffic
      expect(versionAlone).toBeGreaterThan(affected.size);
      expect(legsAlone).toBeGreaterThan(0);
    });
  }
});

describe('clipped_answer: the model call of the risk step ends at its output limit, with no error', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the risk step, and the only mark is in the model signals`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'clipped_answer');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const riskAgent = stepAgent(template, 6);
      expect(truth.fault_type).toBe('clipped_answer');
      expect(truth.root_cause?.origin).toBe(`agent:${riskAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstRisk = spanNamed(first, riskAgent);
      expect(truth.root_cause?.spanId).toBe(firstRisk.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({
        [dom(template, 'risk_score_key')]: firstRisk.attrs[dom(template, 'risk_score_key')],
        [dom(template, 'risk_grade_key')]: 'D',
      });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const riskKeys = ownKeys(spanNamed(healthy[0], riskAgent), template);
      let clippedCalls = 0;
      const healthyChat = healthy.map((t) => chatOf(t, template)).find((c) => c !== undefined) as ReadSpan;
      const chatKeys = Object.keys(healthyChat.attrs).sort();
      for (const trace of traces) {
        const risk = spanNamed(trace, riskAgent);
        const chat = chatOf(trace, template);
        expectQuietAndInOrder(trace, template);
        expect(ownKeys(risk, template)).toEqual(riskKeys);
        expect(risk.durationMs).toBeGreaterThanOrEqual(SCORING_MIN_MS);
        if (affected.has(trace.traceId)) {
          expect(scoreOf(trace, template)).toBeGreaterThanOrEqual(HEALTHY_HIGH_SCORE_MIN);
          expect(scoreOf(trace, template)).toBeLessThanOrEqual(785);
          expect(gradeOf(trace, template)).toBe('D');
          expect(ratioOf(trace, template)).toBeLessThan(template.policy_defaults.max_ratio);
          expect(decisionOf(trace, template)).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R06');
          if (chat) {
            clippedCalls += 1;
            expect(chat.attrs['gen_ai.response.finish_reasons']).toEqual(['length']);
            expect(num(chat, 'gen_ai.usage.output_tokens')).toBe(CLIPPED_TOKENS);
          }
        } else {
          expect(hasClippedAnswer(trace, template)).toBe(false);
          if (chat) {
            expect(chat.attrs['gen_ai.response.finish_reasons']).toEqual(['stop']);
            expect(num(chat, 'gen_ai.usage.output_tokens')).toBeLessThanOrEqual(140);
          }
        }
        if (chat) {
          // the call has the keys of every call, no error, and the input of any call
          expect(Object.keys(chat.attrs).sort()).toEqual(chatKeys);
          expect(chat.span.status.code).toBe(1);
          expect(num(chat, 'gen_ai.usage.input_tokens')).toBeGreaterThanOrEqual(520);
          expect(num(chat, 'gen_ai.usage.input_tokens')).toBeLessThanOrEqual(780);
        }
      }
      expect(clippedCalls).toBeGreaterThan(0);
    });
  }
});

describe('both faults keep the rules of every fault', () => {
  for (const fault of FAULTS) {
    for (const id of TEMPLATES) {
      it(`${id} / ${fault}: blind telemetry names no cause, and annotated telemetry differs only in what it adds (RP-GEN-040..042)`, () => {
        const blind = bundleFor(id, fault, 'blind');
        const annotated = bundleFor(id, fault, 'annotated');
        expect(validateBundle(annotated).findings.filter((f) => f.severity === 'error')).toEqual([]);
        expect(blind.files['ground-truth.json']).toBe(annotated.files['ground-truth.json']);
        for (const file of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) {
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|paired|trigger|clipped|band|truncat|wrong/i.test(blind.files[file]), file).toBe(false);
        }
        expect(blind.files['traces.otlp.json'].includes('"events"')).toBe(false);
        expect(annotated.files['traces.otlp.json']).toContain('rootplant.fault');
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
        expect(strip(annotated.files['traces.otlp.json'])).toBe(strip(blind.files['traces.otlp.json']));
      });

      it(`${id} / ${fault}: the logs of an affected trace are those of steps that completed`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const bundle = bundleFor(id, fault);
        const affected = new Set(bundle.groundTruth.affected_trace_ids);
        const place = fault === 'paired_trigger' ? 7 : 6;
        const traces = flowTraces(bundle.files['traces.otlp.json'], template);
        const stepSpanIds = new Map(traces.map((t) => [spanNamed(t, stepAgent(template, place)).span.spanId, affected.has(t.traceId)]));
        const bodies = new Map<boolean, Set<string>>([[true, new Set()], [false, new Set()]]);
        for (const line of bundle.files['logs.otlp.json'].split('\n')) {
          if (!line.trim()) continue;
          for (const record of (JSON.parse(line) as ExportLogsServiceRequest).resourceLogs.flatMap((rl) => rl.scopeLogs.flatMap((sl) => sl.logRecords))) {
            const isAffected = stepSpanIds.get(String(record.spanId));
            if (isAffected === undefined) continue;
            expect(record.severityText).not.toMatch(/ERROR|WARN/);
            bodies.get(isAffected)?.add(`${record.severityText}`);
          }
        }
        for (const body of bodies.get(true) ?? []) expect(bodies.get(false)?.has(body)).toBe(true);
      });

      it(`${id} / ${fault}: the same seed gives the same bytes, and the twin has no affected trace`, () => {
        const a = bundleFor(id, fault);
        const b = bundleFor(id, fault);
        expect(a.files['traces.otlp.json']).toBe(b.files['traces.otlp.json']);
        expect(a.files['ground-truth.json']).toBe(b.files['ground-truth.json']);
        const withTwin = generateBundle(scenarioFor(id, fault), 4217, '0.4.0', { generatedAt: '2026-11-25T12:00:00.000Z', includeTwin: true });
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const twin = flowTraces(withTwin.files['twin/traces.otlp.json'], template);
        expect(twin.length).toBe(TRACES);
        for (const trace of twin) {
          expect(evidence('paired_trigger', trace, template)).toBe(false);
          expect(evidence('clipped_answer', trace, template)).toBe(false);
          const chat = chatOf(trace, template);
          if (chat) expect(chat.attrs['gen_ai.response.finish_reasons']).toEqual(['stop']);
        }
      });

      it(`${id} / ${fault}: other seeds keep the same evidence`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const seed of [7, 1024]) {
          const bundle = bundleFor(id, fault, 'blind', seed);
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);
          const affected = new Set(bundle.groundTruth.affected_trace_ids);
          expect(affected.size).toBeGreaterThan(0);
          const other: PairFault = fault === 'paired_trigger' ? 'clipped_answer' : 'paired_trigger';
          for (const trace of flowTraces(bundle.files['traces.otlp.json'], template)) {
            expect(evidence(fault, trace, template), trace.traceId).toBe(affected.has(trace.traceId));
            expect(evidence(other, trace, template), trace.traceId).toBe(false);
          }
        }
      });

      it(`${id} / ${fault}: generates at every size a measurement uses`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const traces of [1, 10, 60, 400]) {
          const bundle = generateBundle(scenarioFor(id, fault, 'blind', traces), 4217, '0.4.0', { generatedAt: '2026-11-25T12:00:00.000Z' });
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error'), `${traces} traces`).toEqual([]);
          const truth = bundle.groundTruth;
          const flows = flowTraces(bundle.files['traces.otlp.json'], template);
          expect(flows.length).toBe(traces);
          expect(truth.affected_trace_ids.length).toBeGreaterThanOrEqual(1);
          expect(truth.affected_trace_ids.length).toBeLessThanOrEqual(Math.max(1, traces / 2));
          expect(truth.root_cause).toBeTruthy();
          expect(truth.chain.length).toBe(1);
          const ids = new Set(truth.affected_trace_ids);
          for (const trace of flows) expect(evidence(fault, trace, template), `${traces} traces`).toBe(ids.has(trace.traceId));
        }
      }, 120000);
    }
  }
});
