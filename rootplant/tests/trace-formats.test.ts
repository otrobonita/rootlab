import { describe, expect, it } from 'vitest';
import { createBundleZip, extractBundleZip } from '../src/core/bundle.ts';
import { generateBundle } from '../src/core/generator.ts';
import { sha256Hex } from '../src/core/hash.ts';
import { createDefaultScenario } from '../src/core/templates.ts';
import {
  addTraceExports,
  packLanes,
  readSpans,
  TRACE_FORMATS,
  toChromeTrace,
  toJaeger,
  toZipkin,
} from '../src/core/trace-formats.ts';
import { validateBundle, validateBundleFiles } from '../src/core/validator.ts';
import type { Bundle } from '../src/core/types.ts';

const GENERATED_AT = '2026-11-16T12:00:00.000Z';

function build(includeTwin = false): Bundle {
  const s = createDefaultScenario('credit', 4217);
  const scenario = { ...s, name: 'format-test', size: { ...s.size, traces: 40, window: 'PT6H' }, signals: ['traces' as const] };
  return generateBundle(scenario, 4217, '0.4.0', { generatedAt: GENERATED_AT, includeTwin });
}

describe('Trace formats (RP-OUT-008, RP-OUT-009)', () => {
  const bundle = build(true);
  const otlp = bundle.files['traces.otlp.json'];
  const spans = readSpans(otlp);

  it('reads every span of the OTLP lines, with its service', () => {
    expect(spans.length).toBe(bundle.manifest.counts.total_spans);
    expect(spans.every((s) => s.service.length > 0 && s.span.traceId.length === 32 && s.span.spanId.length === 16)).toBe(true);
  });

  it('Zipkin v2: an array of spans that keep the ids, in whole microseconds, with string tags (RP-OUT-009)', () => {
    const z = JSON.parse(toZipkin(spans)) as Array<Record<string, any>>;
    expect(z).toHaveLength(spans.length);
    spans.forEach(({ span, service }, i) => {
      expect(z[i].traceId).toBe(span.traceId);
      expect(z[i].id).toBe(span.spanId);
      expect(z[i].parentId).toBe(span.parentSpanId);
      expect(z[i].localEndpoint.serviceName).toBe(service);
      expect(Number.isInteger(z[i].timestamp)).toBe(true);
      expect(z[i].timestamp).toBe(Number(BigInt(span.startTimeUnixNano) / 1000n));
      expect(z[i].duration).toBeGreaterThanOrEqual(1);
      expect(Object.values(z[i].tags).every((v) => typeof v === 'string')).toBe(true);
    });
  });

  it('Jaeger: one entry for each trace, with a process for each service and the parent as a reference', () => {
    const j = JSON.parse(toJaeger(spans)) as { data: Array<{ traceID: string; spans: Array<Record<string, any>>; processes: Record<string, { serviceName: string }> }> };
    expect(j.data.reduce((n, t) => n + t.spans.length, 0)).toBe(spans.length);
    expect(new Set(j.data.map((t) => t.traceID)).size).toBe(j.data.length);
    for (const trace of j.data) {
      const ids = new Set(trace.spans.map((s) => s.spanID));
      for (const s of trace.spans) {
        expect(s.traceID).toBe(trace.traceID);
        expect(trace.processes[s.processID]).toBeDefined();
        const parent = s.references.find((r: { refType: string }) => r.refType === 'CHILD_OF');
        // a parent that is in the trace is the one that the OTLP span names
        if (parent && ids.has(parent.spanID)) expect(parent.traceID).toBe(trace.traceID);
        for (const t of s.tags) expect(['string', 'int64', 'float64', 'bool']).toContain(t.type);
      }
    }
  });

  it('Chrome Trace Event: a complete event for each span, with its ids in args, and names for the processes', () => {
    const c = JSON.parse(toChromeTrace(spans)) as { traceEvents: Array<Record<string, any>> };
    const complete = c.traceEvents.filter((e) => e.ph === 'X');
    expect(complete).toHaveLength(spans.length);
    complete.forEach((e, i) => {
      expect(e.args.traceId).toBe(spans[i].span.traceId);
      expect(e.args.spanId).toBe(spans[i].span.spanId);
      expect(e.dur).toBeGreaterThanOrEqual(1);
    });
    const named = new Set(c.traceEvents.filter((e) => e.name === 'process_name').map((e) => e.pid));
    expect(complete.every((e) => named.has(e.pid))).toBe(true);
  });

  it('puts spans in lanes where they nest or follow each other, never overlap', () => {
    const items = [
      { start: 0, end: 100, index: 0 },
      { start: 10, end: 50, index: 1 },   // inside 0
      { start: 20, end: 60, index: 2 },   // starts inside 1, ends after it: not nested, so another lane
      { start: 60, end: 90, index: 3 },   // inside 0, after 1
    ];
    const lanes = packLanes(items);
    expect(lanes[0]).toBe(0);
    expect(lanes[1]).toBe(0);
    expect(lanes[2]).not.toBe(lanes[1]);
    // in each lane, any two spans are nested or disjoint
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        if (lanes[a] !== lanes[b]) continue;
        const x = items[a], y = items[b];
        const nested = (x.start <= y.start && y.end <= x.end) || (y.start <= x.start && x.end <= y.end);
        expect(nested || x.end <= y.start || y.end <= x.start).toBe(true);
      }
    }
    // the same on a real dataset
    const real = readSpans(otlp).map((s, index) => ({ start: Number(BigInt(s.span.startTimeUnixNano) / 1000n), end: Number(BigInt(s.span.endTimeUnixNano) / 1000n) + 1, index }));
    const byTrace = new Map<string, typeof real>();
    spans.forEach((s, i) => byTrace.set(s.span.traceId, [...(byTrace.get(s.span.traceId) ?? []), real[i]]));
    for (const list of byTrace.values()) {
      const l = packLanes(list.map((it, index) => ({ ...it, index })));
      for (let a = 0; a < list.length; a++) {
        for (let b = a + 1; b < list.length; b++) {
          if (l[a] !== l[b]) continue;
          const x = list[a], y = list[b];
          expect((x.start <= y.start && y.end <= x.end) || (y.start <= x.start && x.end <= y.end) || x.end <= y.start || y.end <= x.start).toBe(true);
        }
      }
    }
  });

  it('is deterministic: the same traces give the same bytes (RP-OUT-009)', () => {
    expect(toZipkin(spans)).toBe(toZipkin(readSpans(otlp)));
    expect(toJaeger(spans)).toBe(toJaeger(readSpans(otlp)));
    expect(toChromeTrace(spans)).toBe(toChromeTrace(readSpans(otlp)));
  });

  it('the answer key names spans that are in every format (RP-OUT-009)', () => {
    const key = JSON.parse(bundle.files['ground-truth.json']) as Record<string, any>;
    const traceIds = new Set<string>(JSON.stringify(key).match(/\b[0-9a-f]{32}\b/g) ?? []);
    expect(traceIds.size).toBeGreaterThan(0);
    const inZipkin = new Set((JSON.parse(toZipkin(spans)) as Array<{ traceId: string }>).map((s) => s.traceId));
    const inJaeger = new Set((JSON.parse(toJaeger(spans)) as { data: Array<{ traceID: string }> }).data.map((t) => t.traceID));
    const inChrome = new Set((JSON.parse(toChromeTrace(spans)) as { traceEvents: Array<{ args?: { traceId?: string } }> }).traceEvents.map((e) => e.args?.traceId ?? ''));
    for (const id of traceIds) {
      if (!new Set(spans.map((s) => s.span.traceId)).has(id)) continue; // an id of a trace that is only in the twin
      expect(inZipkin.has(id) && inJaeger.has(id) && inChrome.has(id)).toBe(true);
    }
  });

  describe('in a bundle', () => {
    it('with no format chosen, returns the bundle as it is, byte for byte (RP-OUT-008)', () => {
      expect(addTraceExports(bundle, [])).toBe(bundle);
    });

    it('adds each chosen format under exports/, and the twin too, listed in the manifest with its SHA-256 (RP-OUT-003)', () => {
      const out = addTraceExports(bundle, ['jaeger', 'zipkin']);
      expect(Object.keys(out.files).filter((n) => n.startsWith('exports/')).sort()).toEqual([
        'exports/traces.jaeger.json',
        'exports/traces.zipkin.json',
        'exports/twin/traces.jaeger.json',
        'exports/twin/traces.zipkin.json',
      ]);
      for (const name of ['exports/traces.zipkin.json', 'exports/twin/traces.jaeger.json']) {
        const entry = out.manifest.files[name];
        expect(entry.sha256).toBe(sha256Hex(out.files[name]));
        expect(entry.bytes).toBe(new TextEncoder().encode(out.files[name]).length);
      }
      expect(out.manifest.files['exports/traces.zipkin.json'].format).toBe('zipkin-v2-json');
      expect(out.manifest.files['exports/traces.jaeger.json'].format).toBe('jaeger-json-v1');
      expect(JSON.parse(out.files['manifest.json'])).toEqual(out.manifest);
    });

    it('leaves every other file, and the original bundle, untouched', () => {
      const before = JSON.stringify(bundle.files);
      const out = addTraceExports(bundle, ['chrome']);
      expect(JSON.stringify(bundle.files)).toBe(before);
      for (const [name, content] of Object.entries(bundle.files)) {
        if (name !== 'manifest.json') expect(out.files[name]).toBe(content);
      }
      expect(out.manifest.counts).toEqual(bundle.manifest.counts);
      expect(out.groundTruth).toBe(bundle.groundTruth);
    });

    it('still passes the validator, as an object and as a zip that is read again', () => {
      const out = addTraceExports(bundle, TRACE_FORMATS.map((t) => t.id));
      expect(validateBundle(out).valid).toBe(true);
      const files = extractBundleZip(createBundleZip(out));
      expect(Object.keys(files)).toContain('exports/traces.chrome.json');
      const report = validateBundleFiles(files);
      expect(report.findings.filter((f) => f.severity === 'error')).toEqual([]);
    });

    it('gives the same zip name and the same zip bytes each time (RP-OUT-001)', () => {
      const a = createBundleZip(addTraceExports(bundle, ['zipkin']));
      const b = createBundleZip(addTraceExports(bundle, ['zipkin']));
      expect(sha256Hex(a)).toBe(sha256Hex(b));
      expect(addTraceExports(bundle, ['zipkin']).bundleName).toBe(bundle.bundleName);
    });
  });
});
