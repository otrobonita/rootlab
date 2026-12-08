import { describe, expect, it } from 'vitest';
import { summarizeFiles, summarizeTraces } from '../src/core/trace-summary';

const resource = (service: string) => ({
  attributes: [{ key: 'service.name', value: { stringValue: service } }],
});

const span = (traceId: string, spanId: string, name: string, start: number, extra: Record<string, unknown> = {}) => ({
  traceId,
  spanId,
  name,
  kind: 1,
  startTimeUnixNano: String(start),
  endTimeUnixNano: String(start + 1_000_000),
  attributes: [{ key: 'gen_ai.operation.name', value: { stringValue: name.split(' ')[1] } }],
  ...extra,
});

// Trace A: a 2-span sync trace. Trace B: a 3-span flow trace with a parent chain.
const traceA = {
  resourceSpans: [
    {
      resource: resource('bureau-agent'),
      scopeSpans: [
        {
          scope: { name: 'rootplant.generator', version: '0.4.0' },
          spans: [
            span('a', 'a1', 'bureau_agent invoke_agent', 0),
            span('a', 'a2', 'bureau_feed_sync execute_tool', 5_000_000, { parentSpanId: 'a1' }),
          ],
        },
      ],
    },
  ],
};

const traceB = {
  resourceSpans: [
    {
      resource: resource('loan-orchestrator'),
      scopeSpans: [
        {
          scope: { name: 'rootplant.generator', version: '0.4.0' },
          spans: [
            span('b', 'b1', 'loan_orchestrator invoke_agent', 0, {
              attributes: [
                { key: 'gen_ai.operation.name', value: { stringValue: 'invoke_agent' } },
                { key: 'credit.amount_sek', value: { intValue: '250000' } },
              ],
            }),
            span('b', 'b2', 'intake_agent invoke_agent', 100_000, { parentSpanId: 'b1' }),
            span('b', 'b3', 'bureau_fetch execute_tool', 200_000, { parentSpanId: 'b2' }),
          ],
        },
      ],
    },
  ],
};

const jsonl = [traceA, traceB].map((req) => JSON.stringify(req)).join('\n');

describe('summarizeTraces', () => {
  const summary = summarizeTraces(jsonl);

  it('counts traces and spans', () => {
    expect(summary.traces).toBe(2);
    expect(summary.spans).toBe(5);
  });

  it('groups traces by span count, smallest first', () => {
    expect(summary.spansPerTrace).toEqual([
      { spans: 2, traces: 1 },
      { spans: 3, traces: 1 },
    ]);
  });

  it('counts services and span names', () => {
    expect(summary.services).toEqual([
      { name: 'loan-orchestrator', count: 3 },
      { name: 'bureau-agent', count: 2 },
    ]);
    expect(summary.spanNames.find((n) => n.name === 'bureau_fetch execute_tool')?.count).toBe(1);
  });

  it('counts span-level attribute keys', () => {
    const keys = Object.fromEntries(summary.attributeKeys.map((k) => [k.name, k.count]));
    expect(keys['gen_ai.operation.name']).toBe(5);
    expect(keys['credit.amount_sek']).toBe(1);
  });

  it('gives one example per span count, with depth and formatted attributes', () => {
    expect(summary.examples.map((e) => e.spanCount)).toEqual([2, 3]);
    const flow = summary.examples[1];
    expect(flow.spans.map((s) => s.depth)).toEqual([0, 1, 2]);
    expect(flow.spans[0].attributes).toContainEqual({ key: 'credit.amount_sek', value: '250000' });
    expect(flow.spans[0].durationMs).toBeCloseTo(1, 5);
  });
});

describe('summarizeFiles', () => {
  it('reports bytes and non-empty lines per file', () => {
    expect(summarizeFiles({ 'a.json': 'x\ny\n', 'b.yaml': 'hello' })).toEqual([
      { name: 'a.json', bytes: 4, lines: 2 },
      { name: 'b.yaml', bytes: 5, lines: 1 },
    ]);
  });
});
