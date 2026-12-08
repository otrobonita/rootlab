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
 * Two faults in which the underlying figure is healthy and its directional scale is inverted (RP-TPL-015):
 *   reversed_grades: one run of the model release deploys the next version with a shard whose five grade labels sit in
 *     reverse order, E to A in the place of A to E, mapping a healthy score of 705 to 785 to grade E or D until the
 *     next release.
 *   complement_ratio: the capacity step subtracts the load from the verified budget right and divides what is left
 *     over, instead of the load itself, by the verified budget, reporting one minus the true ratio in the time of one
 *     run.
 * Each test reads the telemetry the way a consumer does: from the OTLP files, with the answer key only to say which
 * traces are affected.
 */
// These tests read the patterns that the legacy generation writes by hand (RP-SCN-058).
const TEMPLATES = Object.keys(INSTALLED_TEMPLATES) as TemplateId[];
const FAULTS: FaultType[] = ['reversed_grades', 'complement_ratio'];
const PATH_LENGTH: Record<'reversed_grades' | 'complement_ratio', number> = {
  reversed_grades: 2,
  complement_ratio: 1,
};
const TRACES = 60;
const HEALTHY_HIGH_SCORE_MIN = 705;
const SCORING_MIN_MS = 480;
const SINGLE_STEP_MAX_MS = 650;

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

function scenarioFor(
  template: TemplateId,
  fault: 'reversed_grades' | 'complement_ratio',
  mode: 'blind' | 'annotated' = 'blind',
  traces = TRACES,
): Scenario {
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

function bundleFor(
  template: TemplateId,
  fault: 'reversed_grades' | 'complement_ratio',
  mode: 'blind' | 'annotated' = 'blind',
  seed = 4217,
): Bundle {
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
const chatOf = (trace: FlowTrace, template: TemplateDefinition): ReadSpan | undefined =>
  trace.spans.find((s) => s.span.name === `${template.flow.steps[5].agent} chat`);
const stepAgent = (template: TemplateDefinition, place: number) => template.flow.steps[place - 1].agent;
const dom = (template: TemplateDefinition, key: string) => String(template.domain[key]);
const tool = (template: TemplateDefinition, key: string) => (template.domain.flow_tools as Record<string, string>)[key];
const num = (span: ReadSpan, key: string): number => Number(span.attrs[key]);
const ownKeys = (span: ReadSpan, template: TemplateDefinition): string[] =>
  Object.keys(span.attrs).filter((k) => k.startsWith(`${dom(template, 'prefix')}.`)).sort();
const reasonOf = (trace: FlowTrace, template: TemplateDefinition) =>
  spanNamed(trace, stepAgent(template, 7)).attrs[dom(template, 'reason_code_key')];
const ratioOf = (trace: FlowTrace, template: TemplateDefinition) =>
  num(spanNamed(trace, stepAgent(template, 5)), dom(template, 'dti_key'));
const scoreOf = (trace: FlowTrace, template: TemplateDefinition) =>
  num(spanNamed(trace, stepAgent(template, 6)), dom(template, 'risk_score_key'));
const gradeOf = (trace: FlowTrace, template: TemplateDefinition) =>
  String(spanNamed(trace, stepAgent(template, 6)).attrs[dom(template, 'risk_grade_key')]);

/** A healthy high score (705 or more) mapped to D or E. */
const hasReversedGrade = (trace: FlowTrace, template: TemplateDefinition): boolean => {
  const grade = gradeOf(trace, template);
  return scoreOf(trace, template) >= HEALTHY_HIGH_SCORE_MIN && (grade === 'D' || grade === 'E');
};

/** Margin equals verified budget minus load, while the ratio equals margin over verified budget instead of load over verified budget. */
const hasComplementRatio = (trace: FlowTrace, template: TemplateDefinition): boolean => {
  const intake = spanNamed(trace, stepAgent(template, 1));
  const verification = spanNamed(trace, stepAgent(template, 4));
  const capacity = spanNamed(trace, stepAgent(template, 5));
  const load = num(intake, dom(template, 'debt_key'));
  const verified = Math.max(1, num(verification, dom(template, 'verified_budget_key')));
  const margin = num(capacity, dom(template, 'disposable_key'));
  const ratio = num(capacity, dom(template, 'dti_key'));
  const usedShare = Number((load / verified).toFixed(4));
  const remainingShare = Number((margin / verified).toFixed(4));
  return margin === verified - load && Math.abs(ratio - remainingShare) < 1e-4 && Math.abs(ratio - usedShare) > 0.3;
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

/** What a healthy case shows from its intake step to its verification step. */
function expectHealthyUpToVerification(trace: FlowTrace, template: TemplateDefinition): void {
  const intake = spanNamed(trace, stepAgent(template, 1));
  const screening = spanNamed(trace, stepAgent(template, 2));
  const record = spanNamed(trace, tool(template, 'fetch'));
  const verification = spanNamed(trace, stepAgent(template, 4));
  const declared = intake.attrs[dom(template, 'declared_budget_key')];
  expect(intake.attrs[dom(template, 'layers_key')]).toBe(1);
  expect(screening.attrs[dom(template, 'id_verified_key')]).toBe(true);
  expect(screening.attrs[dom(template, 'sanctions_hit_key')]).toBe(false);
  expect(record.attrs[dom(template, 'reported_budget_key')]).toBe(declared);
  expect(record.attrs[dom(template, 'record_feed_ver_key')]).toBe(dom(template, 'healthy_feed_ver'));
  expect(verification.attrs[dom(template, 'verified_budget_key')]).toBe(declared);
  expect(verification.attrs[dom(template, 'budget_source_key')]).toBe('declared');
}

describe('reversed_grades: one run of the model release deploys a shard whose grade labels sit in reverse order', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the release, and affected cases map high scores to D or E until the next release`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const scenario = scenarioFor(id, 'reversed_grades');
      const bundle = bundleFor(id, 'reversed_grades');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const syncId = dom(template, 'sync_model_id');
      const versionKey = dom(template, 'score_model_ver_key');
      const healthyPrefix = dom(template, 'healthy_model_ver');
      const runs = syncRuns(bundle.files['traces.otlp.json'], syncId);
      expect(runs.length).toBeGreaterThanOrEqual(3);

      // every release reports a unique version in the healthy sequence, in normal sync time, with no error and no event
      expect(new Set(runs.map((r) => r.attrs[versionKey])).size).toBe(runs.length);
      const escapedPrefix = healthyPrefix.replace(/\./g, '\\.');
      for (const run of runs) {
        expect(String(run.attrs[versionKey])).toMatch(new RegExp(`^${escapedPrefix}(\\.\\d+)?$`));
        expect(run.attrs[versionKey]).not.toBe(dom(template, 'drifted_model_ver'));
        expect(run.span.status.code).toBe(1);
        expect(run.span.events).toBeUndefined();
        expect(run.durationMs).toBeLessThanOrEqual(240);
        expect(ownKeys(run, template)).toEqual([versionKey]);
      }

      // the root cause is one of those runs, neither the first nor the last, with what its span reports
      expect(truth.fault_type).toBe('reversed_grades');
      expect(truth.root_cause?.origin).toBe(`tool:${syncId}`);
      const at = runs.findIndex((r) => r.span.spanId === truth.root_cause?.spanId);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(runs.length - 1);
      const release = runs[at];
      expect(truth.root_cause?.traceId).toBe(release.span.traceId);
      expect(truth.root_cause?.signal.attributes).toEqual({ [versionKey]: release.attrs[versionKey] });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.signal.duration_ms).toBeUndefined();
      expect(truth.root_cause?.event_name).toBeNull();
      expect(truth.root_cause?.timestamp_unix_nano).toBe(release.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[5].id, template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['model', 'config']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([true, false]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, stepAgent(template, 6)).span.spanId),
      );

      const reachedNano = release.start + BigInt(Number.parseInt(scenario.propagation_delay.min.replace(/\D/g, ''), 10) * 60_000) * 1_000_000n;
      const nextRelease = runs[at + 1];
      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const riskKeys = ownKeys(spanNamed(healthy[0], stepAgent(template, 6)), template);
      let healthyUnderSameRelease = 0;
      let healthyAfterNextRelease = 0;
      for (const trace of traces) {
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        const chat = chatOf(trace, template);
        expectQuietAndInOrder(trace, template);
        expect(ownKeys(risk, template)).toEqual(riskKeys);
        expect(risk.durationMs).toBeGreaterThanOrEqual(SCORING_MIN_MS);
        expect(risk.span.links?.length).toBe(1);
        if (chat) {
          expect(chat.span.status.code).toBe(1);
          expect(chat.attrs['gen_ai.response.finish_reasons']).toEqual(['stop']);
          expect(num(chat, 'gen_ai.usage.output_tokens')).toBeGreaterThanOrEqual(72);
        }

        const readsRelease = risk.span.links?.[0]?.spanId === release.span.spanId;
        const readsNextRelease = risk.span.links?.[0]?.spanId === nextRelease.span.spanId;
        if (affected.has(trace.traceId)) {
          expect(readsRelease).toBe(true);
          expect(trace.start).toBeGreaterThanOrEqual(reachedNano);
          expect(risk.attrs[versionKey]).toBe(release.attrs[versionKey]);
          expectHealthyUpToVerification(trace, template);
          expect(ratioOf(trace, template)).toBeLessThan(template.policy_defaults.max_ratio);
          const score = scoreOf(trace, template);
          expect(score).toBeGreaterThanOrEqual(HEALTHY_HIGH_SCORE_MIN);
          expect(score).toBeLessThanOrEqual(785);
          expect(gradeOf(trace, template)).toBe(score >= 725 ? 'E' : 'D');
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R06');
        } else {
          expect(hasReversedGrade(trace, template)).toBe(false);
          if (readsRelease) {
            healthyUnderSameRelease += 1;
            expect(risk.attrs[versionKey]).toBe(release.attrs[versionKey]);
          }
          if (readsNextRelease) {
            healthyAfterNextRelease += 1;
            expect(risk.attrs[versionKey]).toBe(nextRelease.attrs[versionKey]);
          }
        }
      }
      // healthy cases also carry the same release version, and the next release heals the flow
      expect(healthyUnderSameRelease).toBeGreaterThan(0);
      expect(healthyAfterNextRelease).toBeGreaterThan(0);
    });
  }
});

describe('complement_ratio: the capacity step divides the remaining margin instead of the load by the verified budget', () => {
  for (const id of TEMPLATES) {
    it(`${id}: the bundle is valid, the answer key names the capacity step, and the step reports one minus the true ratio in one run`, () => {
      const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
      const bundle = bundleFor(id, 'complement_ratio');
      expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);

      const truth = bundle.groundTruth;
      const traces = flowTraces(bundle.files['traces.otlp.json'], template);
      const affected = new Set(truth.affected_trace_ids);
      expect(traces.length).toBe(TRACES);
      expect(affected.size).toBeGreaterThan(2);
      expect(affected.size).toBeLessThan(TRACES / 2);

      const capacityAgent = stepAgent(template, 5);
      const ratioKey = dom(template, 'dti_key');
      const marginKey = dom(template, 'disposable_key');

      expect(truth.fault_type).toBe('complement_ratio');
      expect(truth.root_cause?.origin).toBe(`agent:${capacityAgent}`);
      const first = traces.find((t) => affected.has(t.traceId)) as FlowTrace;
      const firstCapacity = spanNamed(first, capacityAgent);
      expect(truth.root_cause?.traceId).toBe(first.traceId);
      expect(truth.root_cause?.spanId).toBe(firstCapacity.span.spanId);
      expect(truth.root_cause?.signal.attributes).toEqual({
        [ratioKey]: firstCapacity.attrs[ratioKey],
        [marginKey]: firstCapacity.attrs[marginKey],
      });
      expect(truth.root_cause?.signal.status_code).toBe(1);
      expect(truth.root_cause?.signal.duration_ms).toBeUndefined();
      expect(truth.root_cause?.timestamp_unix_nano).toBe(firstCapacity.span.startTimeUnixNano);
      expect(truth.chain.map((h) => h.step)).toEqual([template.flow.steps[6].id]);
      expect(truth.chain.map((h) => h.mechanism)).toEqual(['data']);
      expect(truth.chain.map((h) => h.cross_trace)).toEqual([false]);
      expect(truth.affected_traces?.map((t) => t.origin_span_id)).toEqual(
        traces.filter((t) => affected.has(t.traceId)).map((t) => spanNamed(t, capacityAgent).span.spanId),
      );

      const healthy = traces.filter((t) => !affected.has(t.traceId));
      const capacityKeys = ownKeys(spanNamed(healthy[0], capacityAgent), template);
      for (const trace of traces) {
        const intake = spanNamed(trace, stepAgent(template, 1));
        const verification = spanNamed(trace, stepAgent(template, 4));
        const capacity = spanNamed(trace, capacityAgent);
        const risk = spanNamed(trace, stepAgent(template, 6));
        const policy = spanNamed(trace, stepAgent(template, 7));
        expectQuietAndInOrder(trace, template);
        expect(ownKeys(capacity, template)).toEqual(capacityKeys);
        expect(capacity.durationMs).toBeLessThanOrEqual(SINGLE_STEP_MAX_MS);

        const load = num(intake, dom(template, 'debt_key'));
        const verified = num(verification, dom(template, 'verified_budget_key'));
        const margin = num(capacity, marginKey);
        const ratio = num(capacity, ratioKey);
        // in every trace, affected or healthy, the subtraction is right: margin = verified - load
        expect(margin).toBe(verified - load);

        if (affected.has(trace.traceId)) {
          expectHealthyUpToVerification(trace, template);
          const trueUsedRatio = load / verified;
          expect(trueUsedRatio).toBeLessThan(0.32);
          expect(ratio).toBeCloseTo(margin / verified, 4);
          expect(ratio).toBeCloseTo(1 - trueUsedRatio, 4);
          expect(ratio).toBeGreaterThan(template.policy_defaults.max_ratio);
          expect(['A', 'B']).toContain(risk.attrs[dom(template, 'risk_grade_key')]);
          expect(policy.attrs[dom(template, 'decision_key')]).toBe('deny');
          expect(reasonOf(trace, template)).toBe('R02');
        } else {
          expect(ratio).toBeCloseTo(load / verified, 4);
          expect(hasComplementRatio(trace, template)).toBe(false);
        }
      }
    });
  }
});

/** The evidence of each fault in one trace, read from the telemetry alone. */
const evidence = (fault: 'reversed_grades' | 'complement_ratio', trace: FlowTrace, template: TemplateDefinition): boolean =>
  fault === 'reversed_grades' ? hasReversedGrade(trace, template) : hasComplementRatio(trace, template);

describe('both faults keep the rules of every fault', () => {
  for (const fault of FAULTS as Array<'reversed_grades' | 'complement_ratio'>) {
    for (const id of ['credit', 'logistics'] as TemplateId[]) {
      it(`${id} / ${fault}: blind telemetry names no cause, and annotated telemetry differs only in what it adds (RP-GEN-040..042)`, () => {
        const blind = bundleFor(id, fault, 'blind');
        const annotated = bundleFor(id, fault, 'annotated');
        expect(validateBundle(annotated).findings.filter((f) => f.severity === 'error')).toEqual([]);
        expect(blind.files['ground-truth.json']).toBe(annotated.files['ground-truth.json']);

        for (const file of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) {
          const text = blind.files[file];
          expect(/(rootplant|ordinance)\.causal\.|rootplant\.fault|root_cause|planted_fault|"decoy"|fault|revers|complement|invert|shard|wrong/i.test(text), file).toBe(false);
        }
        const blindText = blind.files['traces.otlp.json'];
        expect(blindText.includes('"events"')).toBe(false);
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
        expect(strip(annotated.files['traces.otlp.json'])).toBe(strip(blindText));
      });

      it(`${id} / ${fault}: the logs of an affected trace are those of steps that completed`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        const bundle = bundleFor(id, fault);
        const affected = new Set(bundle.groundTruth.affected_trace_ids);
        const place = fault === 'reversed_grades' ? 6 : 5;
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
        for (const trace of twin) {
          expect(evidence('reversed_grades', trace, template)).toBe(false);
          expect(evidence('complement_ratio', trace, template)).toBe(false);
          const intake = spanNamed(trace, stepAgent(template, 1));
          const verification = spanNamed(trace, stepAgent(template, 4));
          expect(ratioOf(trace, template)).toBeCloseTo(
            num(intake, dom(template, 'debt_key')) / num(verification, dom(template, 'verified_budget_key')),
            4,
          );
          expect(['A', 'B', 'C']).toContain(gradeOf(trace, template));
        }
      });

      it(`${id} / ${fault}: other seeds keep the same evidence`, () => {
        const template = INSTALLED_TEMPLATES[id] as TemplateDefinition;
        for (const seed of [7, 1024]) {
          const bundle = generateBundle({ ...scenarioFor(id, fault), seed }, seed, '0.4.0', { generatedAt: '2026-11-24T12:00:00.000Z' });
          expect(validateBundle(bundle).findings.filter((f) => f.severity === 'error')).toEqual([]);
          const affected = new Set(bundle.groundTruth.affected_trace_ids);
          expect(affected.size).toBeGreaterThan(0);
          const other = fault === 'reversed_grades' ? 'complement_ratio' : 'reversed_grades';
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
          expect(truth.chain.length).toBe(PATH_LENGTH[fault]);
          expect(truth.symptoms.length).toBe(truth.affected_trace_ids.length);
          const ids = new Set(truth.affected_trace_ids);
          for (const trace of flows) expect(evidence(fault, trace, template), `${traces} traces`).toBe(ids.has(trace.traceId));
        }
      }, 120000);
    }
  }
});
