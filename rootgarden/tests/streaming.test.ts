import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_LIMITS, readArchive } from '../../rootproof/src/core/archive.ts';
import { BundleSession } from '../src/core/bundle-session.ts';
import { LineReader } from '../src/core/line-reader.ts';
import { collectTraces } from '../src/core/traces.ts';
import { parseTracesOtlp, TraceCollector } from '../src/core/traces.ts';
import type { OpenedHead, TraceSummary } from '../src/core/types.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend, type OpenSink } from '../src/ui/worker-client.ts';
import {
  FLOW_1_TRACE_ID,
  makeLargeBundle,
  makeSampleAnswer,
  makeSampleBundle,
  SAMPLE_BUNDLE_ID,
  SHARED_TRACE_ID,
  textBytes,
} from './fixtures.ts';

const sampleTraces = (): Uint8Array => makeSampleBundle().files['traces.otlp.json']!;

/** The lines a reader gives when the bytes come in pieces of `size`. */
function linesOf(bytes: Uint8Array, size: number): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  const reader = new LineReader((text, no) => out.push([no, text]), (why) => new Error(why));
  for (let at = 0; at < bytes.length; at += size) reader.push(bytes.subarray(at, at + size));
  reader.end();
  return out;
}

async function* inPieces(bytes: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

function freshHost(): HTMLElement {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  return host;
}

afterEach(() => document.body.replaceChildren());

describe('LineReader: lines out of bytes that come in pieces (RG-004)', () => {
  it('gives the same lines whatever the size of the pieces, also when a character is cut in two', () => {
    const bytes = textBytes('{"a":"å🙂"}\n\n{"b":2}\r\n{"c":"ö"}');
    const whole = linesOf(bytes, bytes.length);
    expect(whole).toEqual([
      [1, '{"a":"å🙂"}'],
      [3, '{"b":2}\r'],
      [4, '{"c":"ö"}'],
    ]);
    for (let size = 1; size < bytes.length; size++) expect(linesOf(bytes, size)).toEqual(whole);
  });

  it('hands a line over as soon as its line feed has come, not at the end of the file', () => {
    const seen: string[] = [];
    const reader = new LineReader((text) => seen.push(text), (why) => new Error(why));
    reader.push(textBytes('{"a":1}\n{"b"'));
    expect(seen).toEqual(['{"a":1}']);
    reader.push(textBytes(':2}\n'));
    expect(seen).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('refuses a byte order mark and bytes that are not UTF-8, also one byte at a time', () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...textBytes('{}\n')]);
    const broken = new Uint8Array([...textBytes('{"a":"'), 0xff, ...textBytes('"}\n')]);
    for (const size of [1, 100]) {
      expect(() => linesOf(bom, size)).toThrow(/byte order mark/);
      expect(() => linesOf(broken, size)).toThrow(/not valid UTF-8/);
    }
  });
});

describe('TraceCollector: traces out of lines (RG-004, RG-010, RG-011)', () => {
  it('gives the same traces, links both ways included, whatever the size of the pieces', () => {
    const bytes = sampleTraces();
    const whole = parseTracesOtlp(bytes);
    expect(whole).toHaveLength(3);
    for (const size of [1, 7, 1000]) {
      const collector = new TraceCollector();
      for (let at = 0; at < bytes.length; at += size) collector.push(bytes.subarray(at, at + size));
      const found = collector.finish();
      expect(Array.from({ length: found.length }, (_, at) => found.record(at))).toEqual(whole);
    }
  });

  it('gives the rows without their spans, and a whole trace when it is asked for', () => {
    const bytes = readArchive(makeLargeBundle(500), BROWSER_LIMITS).find((e) => e.name === 'traces.otlp.json')!.bytes;
    const collector = new TraceCollector();
    collector.push(bytes);
    const found = collector.finish();
    expect(found.flowCount).toBe(500);
    expect(found.row(0)).not.toHaveProperty('spans');
    expect(found.record(0)).toEqual({ ...found.row(0), spans: expect.any(Array) });
  });

  it('names the line that is not an OTLP request', () => {
    const good = new TextDecoder().decode(sampleTraces()).split('\n')[0]!;
    for (const bad of ['{oops', 'null', '7', '{"resourceSpans":5}', '{"resourceSpans":[null]}']) {
      expect(() => parseTracesOtlp(textBytes(`${good}\n${bad}\n`))).toThrow(/line 2/);
    }
  });
});

describe('A loose traces file (RG-002, RG-003, RG-ACC-007)', () => {
  it('is read from a stream and is unsealed: no key and no answer', async () => {
    const session = new BundleSession();
    const bytes = sampleTraces();
    const progress: number[] = [];
    const { head, index } = await session.openTraces('traces.otlp.json', inPieces(bytes, 64), (read) => progress.push(read));
    expect(head.sealed).toBe(false);
    expect(head.meta).toEqual({ fileName: 'traces.otlp.json', fileBytes: bytes.length, flowCount: 2, sharedRunCount: 1, spanCount: expect.any(Number) });
    expect(index.rows(0, index.length)).toEqual(parseTracesOtlp(bytes).map(({ spans: _, ...row }) => row));
    expect(progress.at(-1)).toBe(bytes.length);
    expect(() => session.setKeyVisible(true)).toThrow(/no answer key/);
    expect(() => session.openAnswer(makeSampleAnswer(SAMPLE_BUNDLE_ID))).toThrow(/bundle/);
    expect(session.readAnswer()).toBeNull();
  });

  it('takes the key of the bundle that was open before with it', async () => {
    const session = new BundleSession();
    session.openBundle('sample.zip', makeSampleBundle().bytes);
    session.setKeyVisible(true);
    await session.openTraces('traces.otlp.json', inPieces(sampleTraces(), 4096));
    expect(() => session.setKeyVisible(true)).toThrow(/no answer key/);
  });

  it('is refused past the limit while it is read, and the rest of the file is never asked for', async () => {
    const session = new BundleSession({ ...BROWSER_LIMITS, maxInflatedBytes: 1000 });
    let asked = 0;
    async function* endless(): AsyncGenerator<Uint8Array> {
      for (;;) {
        asked += 1;
        yield new Uint8Array(400).fill(0x20);
      }
    }
    await expect(session.openTraces('big.json', endless())).rejects.toThrow(/more than 1000 bytes/);
    expect(asked).toBe(3);
  });

  it('is refused with the reason when it holds nothing of OpenTelemetry', async () => {
    const session = new BundleSession();
    const open = (text: string) => session.openTraces('x.json', inPieces(textBytes(text), 50));
    await expect(open('{"answer_version":"0.1"}')).rejects.toThrow(/no spans, logs or metrics/);
    await expect(open('')).rejects.toThrow(/no spans, logs or metrics/);
    await expect(open('{\n  "resourceSpans": []\n}')).rejects.toThrow(/no spans, logs or metrics/);
  });

  it('opens the ways in which other programs write OTLP/JSON, however the bytes come (RG-002)', async () => {
    const at = (ms: number) => 1_790_000_000_000_000_000n + BigInt(ms) * 1_000_000n;
    const span = (trace: string, id: string, ms: number, more: object = {}) => ({ traceId: trace.repeat(32), spanId: id.repeat(16), name: `GET /${id} {"å": [}`, startTimeUnixNano: String(at(ms)), endTimeUnixNano: String(at(ms + 40)), ...more });
    const request = (...spans: object[]) => ({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop "å" }' } }] }, scopeSpans: [{ spans }] }] });
    const one = request(span('a', '1', 0), span('a', '2', 5, { parentSpanId: '1'.repeat(16), status: { code: 2 } }));
    const two = request(span('b', '3', 900));
    const byNumber = request(span('a', '1', 0), span('a', '2', 5, { parentSpanId: '1'.repeat(16), startTimeUnixNano: Number(at(5)), endTimeUnixNano: Number(at(45)), status: { code: 'STATUS_CODE_ERROR' } }));
    const ways: Record<string, string> = {
      'one request on each line': `${JSON.stringify(one)}\n${JSON.stringify(two)}\n`,
      'with the line ends of Windows': `${JSON.stringify(one)}\r\n${JSON.stringify(two)}\r\n`,
      'requests over many lines, one after another': `${JSON.stringify(one, null, 2)}\n${JSON.stringify(two, null, 2)}`,
      'a list over many lines': JSON.stringify([one, two], null, 2),
      'a list on one line': JSON.stringify([one, two]),
      'a list on one line, ended': `${JSON.stringify([one, two])}\n`,
      'a byte order mark': `\uFEFF${JSON.stringify(one)}\n${JSON.stringify(two)}`,
      'times as numbers, codes by name': `${JSON.stringify(byNumber)}\n${JSON.stringify(two)}`,
    };
    for (const [way, text] of Object.entries(ways)) {
      for (const size of [1, 7, 64, 1_000_000]) {
        const { head, index } = await new BundleSession().openTraces('x.json', inPieces(textBytes(text), size));
        index.build();
        expect({ spans: head.meta.spanCount, rows: index.rows(0, 9).map((r) => [r.rootComponent, r.rootSpanName, r.spanCount, r.errorCount, r.startMs]) }, `${way}, ${size} bytes at a time`).toEqual({
          spans: 3,
          rows: [['shop "å" }', 'GET /1 {"å": [}', 2, 1, 0], ['shop "å" }', 'GET /3 {"å": [}', 1, 0, 900]],
        });
      }
    }
    const open = (text: string) => new BundleSession().openTraces('x.json', inPieces(textBytes(text), 50));
    await expect(open(JSON.stringify(one, null, 2).slice(0, -9))).rejects.toThrow(/not valid JSON/);
    await expect(open(`${JSON.stringify(one)}\n{"resourceSpans": [`)).rejects.toThrow(/part 2/);
    await expect(open('[1, null]')).rejects.toThrow(/not an OTLP request|no spans/);
  });

  it('reads the traces of a bundle as strictly as its format says (bundle-format.md section 4)', () => {
    const pretty = JSON.stringify(JSON.parse(new TextDecoder().decode(sampleTraces()).split('\n')[0]!), null, 2);
    expect(() => collectTraces(textBytes(pretty))).toThrow(/one request per line/);
    expect(() => collectTraces(textBytes(`\uFEFF${pretty}`))).toThrow(/byte order mark/);
  });

  it('RG-ACC-007: opens, is marked unsealed in words, and offers no key', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const shown = (el: Element | null) => el !== null && el.closest('[hidden]') === null;
    const tab = (name: string) => [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name)!;

    await app.loadTracesBytes('traces.otlp.json', sampleTraces());
    expect(host.querySelector(`[data-trace-id="${FLOW_1_TRACE_ID}"]`)).not.toBeNull();
    expect(shown(host.querySelector('[data-unsealed]'))).toBe(true);
    expect(host.querySelector('[data-unsealed]')!.textContent).toMatch(/unsealed/i);
    expect(shown(host.querySelector('[role="switch"]'))).toBe(false);
    expect(shown(tab('Answer key'))).toBe(false);
    expect(shown(tab("Tool's answer"))).toBe(false);
    await app.setKeyVisible(true);
    expect(host.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');

    // a bundle after it is sealed again, with its key on offer
    await app.loadBundleBytes('sample.zip', makeSampleBundle().bytes);
    expect(shown(host.querySelector('[data-unsealed]'))).toBe(false);
    expect(shown(host.querySelector('[role="switch"]'))).toBe(true);
    expect(shown(tab('Answer key'))).toBe(true);
  });

  it('RG-014: the key of an open bundle leaves the page when a loose file opens', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('sample.zip', makeSampleBundle().bytes);
    await app.setKeyVisible(true);
    expect(host.outerHTML).toContain('SECRET_CANARY_CAUSE');
    await app.loadTracesBytes('traces.otlp.json', sampleTraces());
    expect(host.outerHTML).not.toContain('SECRET_CANARY');
  });
});

describe('Traces reach the page in batches (RG-004)', () => {
  const recordingSink = () => {
    const calls: string[] = [];
    let head: OpenedHead | null = null;
    const traces: TraceSummary[] = [];
    const sink: OpenSink = {
      opened: (h) => {
        head = h;
        calls.push('opened');
      },
      rows: (batch) => {
        traces.push(...batch);
        calls.push(`rows ${batch.length}`);
      },
    };
    return { calls, traces, sink, head: () => head };
  };

  it('gives the head with its counts first, then every trace once and in order', async () => {
    const zip = makeLargeBundle(1600);
    const got = recordingSink();
    await new SessionBackend().open('bundle', 'large.zip', zip, got.sink);
    expect(got.calls[0]).toBe('opened');
    expect(got.calls.length).toBeGreaterThan(3);
    expect(got.head()!.meta.flowCount).toBe(1600);
    const whole = new BundleSession().openBundle('large.zip', zip).traces;
    expect(got.traces).toEqual(whole.map(({ spans: _, ...row }) => row));
  });

  it('RG-001: gives no trace of a bundle whose last file fails its checksum', async () => {
    const sample = makeSampleBundle({ unlistedFiles: { 'zz-last.txt': textBytes('x') } });
    const got = recordingSink();
    await expect(new SessionBackend().open('bundle', 'bad.zip', sample.bytes, got.sink)).rejects.toThrow(/not in manifest\.json/);
    expect(got.calls).toEqual([]);
  });

  it('RG-001: refuses a file over the limit by its size, without reading a byte of it', async () => {
    const file = new Blob([]);
    Object.defineProperty(file, 'size', { value: BROWSER_LIMITS.maxArchiveBytes + 1 });
    const read = vi.fn();
    Object.defineProperty(file, 'arrayBuffer', { value: read });
    Object.defineProperty(file, 'stream', { value: read });
    const got = recordingSink();
    await expect(new SessionBackend().open('bundle', 'huge.zip', file, got.sink)).rejects.toThrow(/more than 50000000/);
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the newest file when a second one is opened before the first has come', async () => {
    const host = freshHost();
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    const first = app.loadBundleBytes('large.zip', makeLargeBundle(300));
    const second = app.loadBundleBytes('sample.zip', makeSampleBundle().bytes);
    await Promise.all([first, second]);
    expect(host.querySelectorAll('.rg-trace-row')).toHaveLength(3);
    expect(host.querySelector(`[data-trace-id="${SHARED_TRACE_ID}"]`)).not.toBeNull();
    expect(host.querySelector('[role="status"]')!.textContent).toContain(`Verified bundle ${SAMPLE_BUNDLE_ID}`);
  });
});
