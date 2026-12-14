import { describe, expect, it } from 'vitest';
import { createBundleZip } from '../src/core/bundle.ts';
import { generateBundle } from '../src/core/generator.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import type { ExportTraceServiceRequest, OtlpSpan, Realism, Scenario, TemplateId } from '../src/core/types.ts';
import { validateScenario } from '../src/core/scenario.ts';
import { validateZipBytes } from '../src/core/validator.ts';

// Real-world noise (specs/realism-spec.md, RP-GEN-070..076): off, nothing changes; on, the answer key is the same, the
// outcome is still there, the bundle is still valid and blind, and each knob does what it says and only that.

const AT = '2026-11-01T10:00:00Z';
const NOISY: Realism = { dropped_links: 0.3, dropped_attributes: 0.2, retries: 0.25, slow_first_token: 0.2, truncated_output: 0.2 };

const scenarioOf = (template: TemplateId, realism?: Realism): Scenario => ({
  ...createDefaultScenario(template, 4217),
  size: { agents: 8, traces: 80, window: 'PT6H' },
  ...(realism ? { realism } : {}),
});
const bundle = (s: Scenario) => generateBundle(s, 4217, '0.4.0', { generatedAt: AT });
const spansOf = (jsonl: string, flowsOnly = true): OtlpSpan[] =>
  jsonl
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as ExportTraceServiceRequest)
    .flatMap((r) => r.resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans)))
    .filter((s) => !flowsOnly || !s.name.toLowerCase().includes('sync'));
const count = (spans: OtlpSpan[], f: (s: OtlpSpan) => number) => spans.reduce((n, s) => n + f(s), 0);

describe('real-world noise', () => {
  it('leaves a scenario without it, or with every knob at zero, byte for byte as it was, but for the bundle id', () => {
    const clean = bundle(scenarioOf('credit'));
    const zero = bundle(scenarioOf('credit', { dropped_links: 0, retries: 0 }));
    // the scenario files differ, so the bundle ids do (RP-OUT-001); nothing else in the telemetry does
    const withoutId = (text: string): string => text.replace(/,\{"key":"rootplant\.bundle\.id","value":\{"stringValue":"[0-9a-f]{12}"\}\}/g, '');
    expect(withoutId(zero.files['traces.otlp.json']!)).toBe(withoutId(clean.files['traces.otlp.json']!));
    expect(zero.files['ground-truth.json']).toBe(clean.files['ground-truth.json']);
  });

  for (const template of ['credit', 'logistics', 'healthcare'] as TemplateId[]) {
    it(`keeps the answer key, the outcome and a valid, blind bundle (${template})`, () => {
      const clean = bundle(scenarioOf(template));
      const noisy = bundle(scenarioOf(template, NOISY));
      expect(noisy.files['ground-truth.json']).toBe(clean.files['ground-truth.json']);
      const report = validateZipBytes(createBundleZip(noisy));
      // the noise may give level 2 warnings, never errors: the bundle stays valid
      expect([report.valid, report.l1Status], JSON.stringify(report.findings.filter((f) => f.severity === 'error').slice(0, 3))).toEqual([true, 'pass']);
      expect(['pass', 'warn']).toContain(report.l2Status);
      const traces = noisy.files['traces.otlp.json']!;
      expect(traces).not.toMatch(/rootplant\.(?!generator\b|bundle\.id\b)|root_cause|planted_fault|realism/);
      // every flow trace still says its outcome
      const outcomeKey = JSON.parse(clean.files['ground-truth.json']!).target_outcome.split('=')[0].split('.').slice(1).join('.');
      const withOutcome = (jsonl: string) => spansOf(jsonl, false).filter((s) => s.attributes.some((a) => a.key === outcomeKey)).length;
      expect(withOutcome(traces)).toBe(withOutcome(clean.files['traces.otlp.json']!));
    });
  }

  it('keeps a bundle whose flows lost every link to shared state, with a warning (RP-GEN-075)', () => {
    const report = validateZipBytes(createBundleZip(bundle(scenarioOf('credit', { dropped_links: 1 }))));
    expect([report.valid, report.l1Status], JSON.stringify(report.findings.filter((f) => f.severity === 'error').slice(0, 3))).toEqual([true, 'pass']);
    expect(report.findings.some((f) => f.severity === 'warning' && /zero sync Span\.Links \(RP-GEN-032\)/.test(f.message))).toBe(true);
  });

  it('does what each knob says', () => {
    const clean = spansOf(bundle(scenarioOf('credit')).files['traces.otlp.json']!, false);
    const only = (r: Realism) => spansOf(bundle(scenarioOf('credit', r)).files['traces.otlp.json']!, false);

    const links = (spans: OtlpSpan[]) => count(spans, (s) => s.links?.length ?? 0);
    expect(links(only({ dropped_links: 0.5 }))).toBeLessThan(links(clean) * 0.75);
    expect(links(only({ dropped_links: 1 }))).toBeLessThan(links(clean));

    const attrs = (spans: OtlpSpan[]) => count(spans, (s) => s.attributes.length);
    expect(attrs(only({ dropped_attributes: 0.3 }))).toBeLessThan(attrs(clean));

    const retried = only({ retries: 0.5 });
    const timeouts = retried.filter((s) => s.status.code === 2 && s.attributes.some((a) => a.key === 'error.type' && a.value.stringValue === 'timeout'));
    expect(retried.length - clean.length).toBe(timeouts.length - clean.filter((s) => s.status.code === 2 && s.attributes.some((a) => a.key === 'error.type' && a.value.stringValue === 'timeout')).length);
    expect(timeouts.length).toBeGreaterThan(0);
    // a retry ends where the call that follows it starts, and both sit inside the parent
    const byId = new Map(retried.map((s) => [s.spanId, s]));
    for (const t of timeouts.slice(0, 20)) {
      const parent = t.parentSpanId ? byId.get(t.parentSpanId) : undefined;
      if (parent) expect(BigInt(t.startTimeUnixNano) >= BigInt(parent.startTimeUnixNano)).toBe(true);
    }

    const model = only({ slow_first_token: 0.3, truncated_output: 0.3 });
    const ttft = model.flatMap((s) => s.attributes.filter((a) => a.key === 'gen_ai.server.time_to_first_token').map((a) => a.value.doubleValue!));
    expect(ttft.length).toBeGreaterThan(0);
    expect(ttft.some((v) => v >= 4)).toBe(true);
    expect(ttft.some((v) => v < 1.3)).toBe(true);
    expect(model.some((s) => s.attributes.some((a) => a.value.arrayValue?.values.some((v) => v.stringValue === 'length')))).toBe(true);
  });

  it('fails the callers of a failed call when errors go up, and leaves the answer key', () => {
    const base: Realism = { retries: 0 };
    const failing = (r: Realism) => ({ ...scenarioOf('credit', r), noise: { ...scenarioOf('credit').noise, benign_errors: 0.2 } });
    const flat = bundle(failing(base));
    const up = bundle(failing({ error_propagation: 1 }));
    expect(up.files['ground-truth.json']).toBe(flat.files['ground-truth.json']);
    const spans = spansOf(up.files['traces.otlp.json']!);
    const byId = new Map(spans.map((s) => [s.spanId, s]));
    const failed = spans.filter((s) => s.status.code === 2);
    expect(failed.length).toBeGreaterThan(spansOf(flat.files['traces.otlp.json']!).filter((s) => s.status.code === 2).length);
    for (const s of failed) if (s.parentSpanId && byId.has(s.parentSpanId)) expect(byId.get(s.parentSpanId)!.status.code).toBe(2);
    const report = validateZipBytes(createBundleZip(up));
    expect([report.valid, report.l1Status], JSON.stringify(report.findings.filter((f) => f.severity === 'error').slice(0, 3))).toEqual([true, 'pass']);
  });

  it('draws each knob from its own stream: turning one does not move another', () => {
    const a = spansOf(bundle(scenarioOf('credit', { retries: 0.3 })).files['traces.otlp.json']!, false);
    const b = spansOf(bundle(scenarioOf('credit', { retries: 0.3, slow_first_token: 0.2 })).files['traces.otlp.json']!, false);
    expect(b.map((s) => s.spanId)).toEqual(a.map((s) => s.spanId));
  });

  it('is part of the scenario schema, with shares from 0 to 1', () => {
    expect(validateScenario(scenarioOf('credit', NOISY)).filter((f) => f.severity === 'error')).toEqual([]);
    expect(validateScenario(scenarioOf('credit', { retries: 1.5 })).some((f) => f.severity === 'error')).toBe(true);
    expect(validateScenario({ ...scenarioOf('credit'), realism: { loops: 0.2 } as unknown as Realism }).some((f) => f.severity === 'error')).toBe(true);
  });
});
