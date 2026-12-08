import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_SETTINGS_STORAGE_KEY,
  GATEWAY_BATCH,
  gatewayBatches,
  normaliseEndpoint,
  normaliseOpenUrl,
  readAnalysisSettings,
  sendFileName,
  sendToAnalysisTarget,
  tracesOnlyZip,
  writeAnalysisSettings,
} from '../src/ui/analysis-targets.ts';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('Send targets (RP-UX-070)', () => {
  it('accepts only plain http endpoints on this computer, and drops a trailing slash', () => {
    expect(normaliseEndpoint(' http://127.0.0.1:4426/ ')).toBe('http://127.0.0.1:4426');
    expect(normaliseEndpoint('http://localhost:9000/api')).toBe('http://localhost:9000/api');
    // The Content-Security-Policy allows http on loopback only, so https is refused here too
    expect(normaliseEndpoint('https://localhost:8443')).toBeNull();
    // A Content-Security-Policy source cannot name an IPv6 literal, so neither can an endpoint
    expect(normaliseEndpoint('http://[::1]:4426')).toBeNull();
    expect(normaliseEndpoint('https://rca.example.test/api')).toBeNull();
    expect(normaliseEndpoint('http://10.0.0.5:8766')).toBeNull();
    expect(normaliseEndpoint('http://127.0.0.1.example.test')).toBeNull();
    expect(normaliseEndpoint('ftp://example.test')).toBeNull();
    expect(normaliseEndpoint('javascript:alert(1)')).toBeNull();
    expect(normaliseEndpoint('http://user:pw@example.test')).toBeNull();
    expect(normaliseEndpoint('http://example.test/?key=1')).toBeNull();
    expect(normaliseEndpoint('')).toBeNull();
  });

  it('defaults to the gateway, round-trips through storage, and ignores bad saved values', () => {
    const storage = new MemoryStorage();
    expect(readAnalysisSettings(storage)).toEqual({
      target: 'gateway',
      endpoints: { gateway: 'http://127.0.0.1:4318', ordinance: 'http://127.0.0.1:8766' },
    });
    // A host's default goes through the same check: one on another computer is ignored
    expect(readAnalysisSettings(storage, { ordinance: 'http://localhost:9100' }).endpoints.ordinance).toBe('http://localhost:9100');
    expect(readAnalysisSettings(storage, { ordinance: 'http://10.0.0.5:8766' }).endpoints.ordinance).toBe('http://127.0.0.1:8766');

    writeAnalysisSettings({ target: 'ordinance', endpoints: { gateway: 'http://localhost:5001', ordinance: 'http://127.0.0.1:5002' } }, storage);
    expect(readAnalysisSettings(storage).target).toBe('ordinance');
    expect(readAnalysisSettings(storage).endpoints.gateway).toBe('http://localhost:5001');

    storage.setItem(ANALYSIS_SETTINGS_STORAGE_KEY, JSON.stringify({ target: 'elsewhere', endpoints: { ordinance: 'ftp://127.0.0.1/x' } }));
    expect(readAnalysisSettings(storage)).toEqual(readAnalysisSettings(new MemoryStorage()));
    storage.setItem(ANALYSIS_SETTINGS_STORAGE_KEY, '{not json');
    expect(readAnalysisSettings(storage).target).toBe('gateway');
    // a choice saved before the gateway replaced the earlier default is not a target any more: the default stands
    storage.setItem(ANALYSIS_SETTINGS_STORAGE_KEY, JSON.stringify({ target: 'rootproof', endpoints: { rootproof: 'http://127.0.0.1:4426' } }));
    expect(readAnalysisSettings(storage)).toEqual(readAnalysisSettings(new MemoryStorage()));
  });

  const req = {
    endpoint: 'http://127.0.0.1:4426/',
    filename: 'rootplant-credit-x-4217.zip',
    zipBytes: new Uint8Array([1, 2, 3]),
    seed: 4217,
  };

  /** A dataset as Send holds it: the traces, one export per line, beside the answer key. */
  const exportOf = (n: number) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: String(n).padStart(32, '0'), spanId: '1'.padStart(16, '0'), name: 'step' }] }] }] });
  const dataset = (traces: number) =>
    zipSync({
      'traces.otlp.json': strToU8(Array.from({ length: traces }, (_, n) => JSON.stringify(exportOf(n))).join('\n') + '\n'),
      'ground-truth.json': strToU8(JSON.stringify({ root_cause: { origin: 'the answer, which must not leave' } })),
      'scenario.yaml': strToU8('fault: the type of the fault, which must not leave either\n'),
      'manifest.json': strToU8('{}'),
    });

  it('sends the traces to a gateway as OTLP/JSON, a number of them in each request, and never the answer key', async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const traces = GATEWAY_BATCH * 2 + 5;
    const result = await sendToAnalysisTarget({ ...req, target: 'gateway', endpoint: 'http://127.0.0.1:4318/', zipBytes: dataset(traces), token: ' the-token ' }, fakeFetch);
    expect(calls.map((c) => c[0])).toEqual(Array.from({ length: 3 }, () => 'http://127.0.0.1:4318/v1/traces'));
    for (const [, init] of calls) {
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer the-token' });
    }
    const sent = calls.map((c) => JSON.parse(c[1]!.body as string) as { resourceSpans: unknown[] });
    expect(sent.map((b) => b.resourceSpans.length)).toEqual([GATEWAY_BATCH, GATEWAY_BATCH, 5]);
    expect(sent.flatMap((b) => b.resourceSpans)).toEqual(Array.from({ length: traces }, (_, n) => exportOf(n).resourceSpans[0]));
    expect(calls.map((c) => c[1]!.body as string).join('')).not.toContain('the answer');
    // nothing is opened afterwards: the result is read in Ordinance
    expect(result).toEqual({ detail: `${traces} traces in 3 requests` });
    // without a token no Authorization header is sent
    calls.length = 0;
    await sendToAnalysisTarget({ ...req, target: 'gateway', endpoint: 'http://127.0.0.1:4318', zipBytes: dataset(1) }, fakeFetch);
    expect(calls[0]![1]?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('cuts a dataset into requests, and says so when it holds no traces file', () => {
    expect(gatewayBatches(dataset(3), 2)).toMatchObject({ traces: 3, bodies: { length: 2 } });
    expect(gatewayBatches(dataset(0))).toEqual({ traces: 0, bodies: [] });
    expect(() => gatewayBatches(zipSync({ 'manifest.json': strToU8('{}') }))).toThrow('the dataset has no traces.otlp.json');
    expect(() => gatewayBatches(new Uint8Array([1, 2, 3]))).toThrow('the dataset has no traces.otlp.json');
  });

  it('says that the gateway refused the token, and which request failed', async () => {
    const refused = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
    await expect(sendToAnalysisTarget({ ...req, target: 'gateway', endpoint: 'http://127.0.0.1:4318', zipBytes: dataset(1) }, refused)).rejects.toThrow('the gateway refused the token');
    let n = 0;
    const second = (async () => new Response('no', { status: ++n === 2 ? 503 : 200 })) as unknown as typeof fetch;
    await expect(sendToAnalysisTarget({ ...req, target: 'gateway', endpoint: 'http://127.0.0.1:4318', zipBytes: dataset(GATEWAY_BATCH + 1) }, second)).rejects.toThrow('the gateway answered HTTP 503 for request 2 of 2');
  });

  it('names a sent dataset by its bundle id alone, so the name says nothing of the fault', () => {
    expect(sendFileName('3f2a9c41b7e0')).toBe('rootplant-3f2a9c41b7e0.zip');
  });

  it("posts the traces to Ordinance's inbox, never the answer key or the scenario, and opens Ordinance", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const sent = dataset(3);
    const result = await sendToAnalysisTarget({ ...req, target: 'ordinance', endpoint: 'http://127.0.0.1:8766', zipBytes: sent }, fakeFetch);
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe('http://127.0.0.1:8766/api/inbox?dataset=rootplant-credit-x-4217&filename=rootplant-credit-x-4217.zip');
    expect(result.openUrl).toBe('http://127.0.0.1:8766/');

    // what left is a zip with the traces file alone, byte for byte the traces of the dataset
    const body = calls[0]![1]!.body as Uint8Array;
    const files = unzipSync(body);
    expect(Object.keys(files)).toEqual(['traces.otlp.json']);
    expect(strFromU8(files['traces.otlp.json']!)).toBe(strFromU8(unzipSync(sent)['traces.otlp.json']!));
    // and the answer is nowhere in the bytes, in a file or outside one
    const raw = strFromU8(body, true);
    for (const secret of ['which must not leave', 'ground-truth', 'scenario.yaml', 'manifest']) expect(raw).not.toContain(secret);
  });

  it('makes the same zip of the same traces, and refuses a dataset without traces', () => {
    expect(tracesOnlyZip(dataset(2))).toEqual(tracesOnlyZip(dataset(2)));
    expect(() => tracesOnlyZip(zipSync({ 'ground-truth.json': strToU8('{}') }))).toThrow('the dataset has no traces.otlp.json');
    expect(() => tracesOnlyZip(new Uint8Array([1, 2, 3]))).toThrow('the dataset has no traces.otlp.json');
  });

  it('turns an HTTP error into a readable message', async () => {
    const fakeFetch = (async () => new Response('no', { status: 503 })) as unknown as typeof fetch;
    await expect(sendToAnalysisTarget({ ...req, target: 'ordinance', zipBytes: dataset(1) }, fakeFetch)).rejects.toThrow('Ordinance answered HTTP 503');
  });

  it('checks the endpoint when it sends, whatever path the address came by', async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const base = { filename: 'x.zip', zipBytes: new Uint8Array([1]), seed: 1 };
    for (const endpoint of ['https://rca.example.test', 'http://10.0.0.5:4426', 'https://localhost:8443', '/api']) {
      await expect(sendToAnalysisTarget({ ...base, target: 'gateway', endpoint }, fakeFetch)).rejects.toThrow(
        'is not an http address on this computer',
      );
    }
    expect(called).toBe(false);
  });

  it('opens only a page on this computer after a send', async () => {
    expect(normaliseOpenUrl('http://127.0.0.1:4425/?session=s1')).toBe('http://127.0.0.1:4425/?session=s1');
    expect(normaliseOpenUrl('https://localhost:8443/')).toBe('https://localhost:8443/');
    for (const bad of ['javascript:alert(1)', 'https://evil.example.test/', 'file:/etc/passwd', 'http://u:p@localhost/', '', undefined]) {
      expect(normaliseOpenUrl(bad)).toBeNull();
    }
    // a gateway answers with nothing to open, whatever its answer holds
    const fakeFetch = (async () => new Response(JSON.stringify({ url: 'javascript:alert(1)' }), { status: 200 })) as unknown as typeof fetch;
    const result = await sendToAnalysisTarget({ target: 'gateway', endpoint: 'http://127.0.0.1:4318', filename: 'x.zip', zipBytes: dataset(1), seed: 1 }, fakeFetch);
    expect(result.openUrl).toBeUndefined();
  });
});
