import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { BundleSession } from '../src/core/bundle-session.ts';
import type { SetFile, SignalsSummary } from '../src/core/types.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { FLOW_1_READ_SPAN, FLOW_1_ROOT_SPAN, FLOW_1_TRACE_ID, makeSampleBundle, SHARED_TRACE_ID, textBytes } from './fixtures.ts';

const service = (name: string) => ({ attributes: [{ key: 'service.name', value: { stringValue: name } }] });
const nano = (ms: number) => String(1_700_000_000_000_000_000n + BigInt(Math.round(ms * 1e6)));
const HOSTILE = '<script>window.__pwned=1</script> [click](https://evil.example) <img src=x onerror=alert(1)>';

const record = (traceId: string | undefined, spanId: string | undefined, ms: number, body: unknown, more: object = {}) => ({ timeUnixNano: nano(ms), severityNumber: 9, severityText: 'INFO', body, attributes: [], ...(traceId ? { traceId } : {}), ...(spanId ? { spanId } : {}), ...more });
const logLine = (name: string, records: unknown[]) => JSON.stringify({ resourceLogs: [{ resource: service(name), scopeLogs: [{ logRecords: records }] }] });

/** Logs as a collector can write them: more than one on a span, one with no span, one of a span that was lost, a hostile one. */
const LOGS = [
  logLine('credit-orchestrator', [
    record(FLOW_1_TRACE_ID, FLOW_1_READ_SPAN, 1012, { stringValue: 'profile read' }, { attributes: [{ key: 'credit.rows', value: { intValue: '3' } }] }),
    record(FLOW_1_TRACE_ID, FLOW_1_READ_SPAN, 1011, { stringValue: HOSTILE }, { severityNumber: 17, severityText: 'ERROR' }),
    record(FLOW_1_TRACE_ID, FLOW_1_ROOT_SPAN, 1001, { kvlistValue: { values: [{ key: 'step', value: { stringValue: 'start' } }] } }),
  ]),
  '',
  logLine('scheduler', [
    record(undefined, undefined, 5, { stringValue: 'scheduler started' }),
    record(FLOW_1_TRACE_ID, undefined, 6, { stringValue: 'a trace and no span' }),
    record(FLOW_1_TRACE_ID, 'dddddddddddddddd', 7, { stringValue: 'its span was lost' }),
  ]),
].join('\n');

const exemplar = (traceId: string, spanId: string, value: number) => ({ timeUnixNano: nano(1020), asDouble: value, traceId, spanId });
const metricLine = (metrics: unknown[]) => JSON.stringify({ resourceMetrics: [{ resource: service('kyc-agent'), scopeMetrics: [{ metrics }] }] });
const METRICS = [
  metricLine([
    {
      name: 'gen_ai.client.operation.duration', unit: 's', description: 'How long an operation took',
      histogram: { aggregationTemporality: 2, dataPoints: [{ attributes: [{ key: 'gen_ai.provider.name', value: { stringValue: 'local' } }], startTimeUnixNano: nano(1000), timeUnixNano: nano(2000), count: '7', sum: 2.1, bucketCounts: ['0', '2', '5', '0'], explicitBounds: [0.1, 0.25, 0.5], exemplars: [exemplar(FLOW_1_TRACE_ID, FLOW_1_READ_SPAN, 0.02), exemplar('f'.repeat(32), 'e'.repeat(16), 0.4)] }] },
    },
  ]),
  metricLine([
    { name: 'queue.length', gauge: { dataPoints: [{ timeUnixNano: nano(1500), asInt: '12' }, { timeUnixNano: nano(1900), asDouble: 3.5 }] } },
    { name: 'requests', sum: { isMonotonic: true, aggregationTemporality: 1, dataPoints: [{ startTimeUnixNano: nano(1000), timeUnixNano: nano(2000), asInt: '9007199254740993' }] } },
    { name: 'latency.summary', summary: { dataPoints: [{ timeUnixNano: nano(2000), count: '4', sum: 10, quantileValues: [{ quantile: 0.5, value: 2 }, { quantile: 0.99, value: 5 }] }] } },
    { name: 'latency.exp', exponentialHistogram: { aggregationTemporality: 2, dataPoints: [{ timeUnixNano: nano(2000), count: '6', sum: 9, scale: 0, zeroCount: '1', positive: { offset: 0, bucketCounts: ['2', '3'] } }] } },
  ]),
].join('\n');

const withSignals = (logs: string | null = LOGS, metrics: string | null = METRICS) =>
  makeSampleBundle({ extraFiles: { ...(logs === null ? {} : { 'logs.otlp.json': textBytes(logs) }), ...(metrics === null ? {} : { 'metrics.otlp.json': textBytes(metrics) }) } }).bytes;

async function read(bytes: Uint8Array): Promise<{ session: BundleSession; signals: SignalsSummary }> {
  const session = new BundleSession();
  session.openBundle('b.zip', bytes);
  return { session, signals: await session.readSignals() };
}

describe('Logs (RG-013, RG-ACC-014)', () => {
  it('puts every record with a trace and span id under that span, in the order of time', async () => {
    const { session, signals } = await read(withSignals());
    expect(signals.logs).toEqual({ records: 6, underSpans: 3, withoutSpan: 2, lost: 1, errors: 1 });
    const spans = session.trace(FLOW_1_TRACE_ID).spans;
    const logs = (id: string) => spans.find((s) => s.spanId === id)!.logs!;
    expect(logs(FLOW_1_READ_SPAN).map((l) => l.body)).toEqual([HOSTILE, 'profile read']);
    expect(logs(FLOW_1_READ_SPAN)[0]).toMatchObject({ severity: 17, severityText: 'ERROR', service: 'credit-orchestrator' });
    expect(logs(FLOW_1_READ_SPAN)[1]!.attributes).toEqual([{ key: 'credit.rows', value: '3', kind: 'number' }]);
    expect(logs(FLOW_1_ROOT_SPAN).map((l) => l.body)).toEqual(['{step: start}']);
    expect(session.trace(SHARED_TRACE_ID).spans[0]!.logs).toEqual([]);
  });

  it('lists apart, and drops nothing: a record with no span id, and one whose span is not in the traces', async () => {
    const { session } = await read(withSignals());
    const apart = session.logsApart(0, 10);
    expect(apart.total).toBe(3);
    expect(apart.records.map((l) => [l.body, l.apart])).toEqual([
      ['scheduler started', 'no span'],
      ['a trace and no span', 'no span'],
      ['its span was lost', 'span not there'],
    ]);
    expect(session.logsApart(2, 1).records.map((l) => l.body)).toEqual(['its span was lost']);
  });

  it('names the line that is no log record, and the traces stay open', async () => {
    for (const bad of ['{oops', 'null', '{"resourceLogs":[{"scopeLogs":5}]}']) {
      const { session, signals } = await read(withSignals(`${LOGS}\n${bad}`));
      expect(signals.problems.join(), bad).toMatch(/logs\.otlp\.json line 4/);
      expect(signals.logs).toBeNull();
      expect(signals.metrics).not.toBeNull();
      expect(session.trace(FLOW_1_TRACE_ID).spans.length).toBeGreaterThan(0);
    }
  });

  it('has nothing to say of a bundle without logs and metrics', async () => {
    const { session, signals } = await read(makeSampleBundle().bytes);
    expect(signals).toEqual({ logs: null, metrics: null, problems: [] });
    expect(session.trace(FLOW_1_TRACE_ID).spans[0]).not.toHaveProperty('logs');
  });
});

describe('Metrics and their exemplars (RG-013, RG-ACC-015)', () => {
  it('reads every kind of metric OpenTelemetry has', async () => {
    const { signals } = await read(withSignals());
    const m = Object.fromEntries(signals.metrics!.map((x) => [x.name, x]));
    expect(Object.keys(m)).toEqual(['gen_ai.client.operation.duration', 'latency.exp', 'latency.summary', 'queue.length', 'requests']);
    expect(m['gen_ai.client.operation.duration']).toMatchObject({ service: 'kyc-agent', unit: 's', kind: 'histogram' });
    const point = m['gen_ai.client.operation.duration']!.points[0]!;
    expect(point).toMatchObject({ count: '7', sum: 2.1, value: null });
    expect(point.buckets).toEqual([
      { from: null, to: 0.1, count: 0 },
      { from: 0.1, to: 0.25, count: 2 },
      { from: 0.25, to: 0.5, count: 5 },
      { from: 0.5, to: null, count: 0 },
    ]);
    expect(m['queue.length']!.points.map((p) => p.value)).toEqual(['12', '3.5']);
    // a whole number beyond what a double holds is not rounded
    expect(m.requests!.points[0]!.value).toBe('9007199254740993');
    expect(m['latency.summary']!.points[0]!.quantiles).toEqual([{ quantile: 0.5, value: 2 }, { quantile: 0.99, value: 5 }]);
    expect(m['latency.exp']!.points[0]!.buckets).toEqual([{ from: 0, to: 0, count: 1 }, { from: 1, to: 2, count: 2 }, { from: 2, to: 4, count: 3 }]);
  });

  it('says of every exemplar whether its span is there', async () => {
    const { signals } = await read(withSignals());
    const { exemplars } = signals.metrics!.find((m) => m.kind === 'histogram')!.points[0]!;
    expect(exemplars.map((e) => [e.value, e.spanId, e.found])).toEqual([['0.02', FLOW_1_READ_SPAN, true], ['0.4', 'e'.repeat(16), false]]);
  });
});

describe('Loose files and blind cases with logs and metrics (RG-002, RG-003, RG-017)', () => {
  async function* once(text: string): AsyncGenerator<Uint8Array> {
    const bytes = textBytes(text);
    for (let at = 0; at < bytes.length; at += 50) yield bytes.subarray(at, at + 50);
  }

  it('opens a loose file of logs, of metrics, and of all three in one, unsealed', async () => {
    const session = new BundleSession();
    const logs = await session.openTraces('logs.json', once(LOGS));
    expect(logs.head).toMatchObject({ sealed: false, signals: true, meta: { spanCount: 0 } });
    expect(await session.readSignals()).toMatchObject({ logs: { records: 6, underSpans: 0 }, metrics: null });
    expect(session.logsApart(0, 99).total).toBe(6);
    await session.openTraces('metrics.json', once(METRICS));
    expect(await session.readSignals()).toMatchObject({ logs: null });
    const traces = new TextDecoder().decode(makeSampleBundle().files['traces.otlp.json']!);
    await session.openTraces('all.json', once(`${LOGS}\n${traces}\n${METRICS}`));
    expect((await session.readSignals()).logs).toMatchObject({ underSpans: 3, lost: 1 });
    await expect(session.openTraces('x.json', once('{"a":1}'))).rejects.toThrow(/no spans, logs or metrics/);
  });

  it('reads the logs of the bundle that is open, not of the one before', async () => {
    const session = new BundleSession();
    session.openBundle('a.zip', withSignals());
    const reading = session.readSignals(() => new Promise((r) => setTimeout(r, 1)));
    session.openBundle('b.zip', makeSampleBundle().bytes);
    await expect(reading).rejects.toThrow(/another file/);
    expect(await session.readSignals()).toMatchObject({ logs: null });
  });
});

describe('Logs and metrics in the page (RG-013, RG-019, RG-021)', () => {
  afterEach(() => document.body.replaceChildren());
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const mount = async (open: (app: ReturnType<typeof mountRootgarden>) => Promise<void>) => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await open(app);
    await settle();
    const tab = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent === name)!;
    const section = (name: string) => host.querySelector<HTMLElement>(`[data-section="${name}"]`)!;
    const press = async (within: HTMLElement, name: RegExp) => {
      [...within.querySelectorAll('button')].find((b) => name.test(b.textContent!))!.click();
      await settle();
    };
    return { host, app, tab, section, press };
  };

  it('shows the logs of a span with their number, as text and nothing else (RG-ACC-014, RG-ACC-015)', async () => {
    const p = await mount((app) => app.loadBundleBytes('b.zip', withSignals()));
    p.host.querySelector<HTMLButtonElement>(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)!.click();
    await settle();
    p.host.querySelector<HTMLButtonElement>(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!.click();
    expect(p.section('span').textContent).toContain('Logs (2)');
    expect(p.section('span').textContent).toContain(HOSTILE);
    expect(p.host.querySelectorAll('script, img, .rg-workspace a')).toHaveLength(0);
    expect(p.host.querySelector(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!.textContent).toContain('log error');
    p.host.querySelector<HTMLButtonElement>(`[data-trace-id="${SHARED_TRACE_ID}"]`)!.click();
    await settle();
    expect(p.section('span').textContent).toContain('Logs (0)');
  });

  it('goes from an exemplar to its span, and says when the span is not there', async () => {
    const p = await mount((app) => app.loadBundleBytes('b.zip', withSignals()));
    p.tab('Signals').click();
    const signals = p.section('signals');
    expect(signals.textContent).toMatch(/6 log records/);
    await p.press(signals, /gen_ai\.client\.operation\.duration/);
    expect(signals.textContent).toContain('0.25 to 0.5 s');
    expect(signals.textContent).toContain('its span is not in the traces');
    await p.press(signals, /^Go to span/);
    expect(p.section('waterfall').textContent).toContain(FLOW_1_TRACE_ID);
    expect(p.host.querySelector(`[data-span-id="${FLOW_1_READ_SPAN}"]`)!.getAttribute('aria-pressed')).toBe('true');
    expect(p.tab('Signals').getAttribute('aria-selected')).toBe('true');
    // the records that are under no span
    await p.press(signals, /3 records under no span/);
    expect(signals.textContent).toContain('scheduler started');
    expect((await axe.run(p.host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations).toEqual([]);
  });

  it('offers no tab when there is nothing to show, and opens a loose file of logs on it', async () => {
    const plain = await mount((app) => app.loadBundleBytes('b.zip', makeSampleBundle().bytes));
    expect(plain.tab('Signals').hidden).toBe(true);
    expect(plain.section('span').textContent).not.toContain('Logs');
    const loose = await mount((app) => app.loadTracesBytes('logs.otlp.json', textBytes(LOGS)));
    expect(loose.tab('Signals').getAttribute('aria-selected')).toBe('true');
    expect(loose.section('signals').textContent).toContain('scheduler started');
    expect(loose.section('traces').textContent).toContain('holds no traces');
    expect(loose.host.querySelector('[data-unsealed]')!.closest('[hidden]')).toBeNull();
  });

  it('reads the logs of a blind case, still with no key', async () => {
    const sample = makeSampleBundle();
    const id = 'cccccccccccc';
    const files: SetFile[] = [
      { path: 'b/blind-index.json', file: textBytes(JSON.stringify({ blind_version: '0.1', projection: 'otlp', annotated: false, held_out: true, cases: [{ bundle_id: id, target_outcome: 'a.b=c' }] })) },
      { path: `b/cases/${id}/traces.otlp.json`, file: sample.files['traces.otlp.json']! },
      { path: `b/cases/${id}/logs.otlp.json`, file: textBytes(LOGS) },
    ];
    const p = await mount((app) => app.loadFolder('b', files));
    p.host.querySelector<HTMLButtonElement>(`[data-case="${id}"]`)!.click();
    await settle();
    expect(p.tab('Signals').hidden).toBe(false);
    expect(p.section('signals').textContent).toMatch(/6 log records/);
    expect([...p.host.querySelectorAll('[role="switch"]')].every((s) => s.closest('[hidden]'))).toBe(true);
  });
});
