import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { LOOK_AT, whatIsIt } from '../src/core/what-is-it.ts';
import { textBytes } from './fixtures.ts';

const json = (value: unknown, indent = 0): Uint8Array => textBytes(JSON.stringify(value, null, indent));
const file = (path: string): Uint8Array => new Uint8Array(readFileSync(path));

describe('what a file is, by what it holds (RG-002)', () => {
  it('knows everything that can be opened, whatever it is called', () => {
    expect(whatIsIt(file('public/example/medicine-orders.zip')).kind).toBe('zip');
    expect(whatIsIt(file('public/example/simple-tool.answer.json')).kind).toBe('answer');
    for (const field of ['resourceSpans', 'resourceLogs', 'resourceMetrics']) {
      for (const indent of [0, 2]) expect(whatIsIt(json({ [field]: [] }, indent)).kind).toBe('otel');
      expect(whatIsIt(json([{ [field]: [] }])).kind).toBe('otel');
    }
    expect(whatIsIt(textBytes('﻿\r\n {"resourceSpans": []}')).kind).toBe('otel');
    expect(whatIsIt(json({ scorecard_version: '0.1', answer_version: '0.1' })).kind).toBe('scorecard');
    const inside = unzipSync(file('public/example/medicine-orders.zip'));
    for (const name of ['traces.otlp.json', 'logs.otlp.json', 'metrics.otlp.json']) expect(whatIsIt(inside[name]!.subarray(0, LOOK_AT)).kind, name).toBe('otel');
    // the rest of a bundle is of no use alone, and the key least of all
    for (const name of ['manifest.json', 'ground-truth.json', 'scenario.yaml', 'actions.yaml', 'edge.yaml']) expect(whatIsIt(inside[name]!.subarray(0, LOOK_AT)), name).toMatchObject({ kind: 'unknown', help: expect.stringContaining('one file of a test case') });
  });

  it('says what helps with a file that it cannot open', () => {
    const help = (bytes: Uint8Array) => {
      const found = whatIsIt(bytes);
      expect(found.kind).toBe('unknown');
      return found.help;
    };
    expect(help(new Uint8Array(0))).toMatch(/empty/);
    expect(help(new Uint8Array([0x1f, 0x8b, 8, 0]))).toMatch(/Unpack it first/);
    expect(help(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf]))).toMatch(/another kind than ZIP/);
    expect(help(new Uint8Array([0xff, 0xfe, 0x7b, 0]))).toMatch(/UTF-8/);
    expect(help(json({ data: [{ traceID: 'a', spans: [] }] }))).toMatch(/Jaeger/);
    expect(help(json([{ traceId: 'a', id: 'b', timestamp: 1, duration: 2, localEndpoint: {} }]))).toMatch(/Zipkin/);
    expect(help(json({ hello: 1 }))).toMatch(/not one that Rootgarden knows/);
    expect(help(textBytes('time,level,message\n1,INFO,x'))).toMatch(/does not know/);
    expect(help(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toMatch(/does not know/);
  });
});
