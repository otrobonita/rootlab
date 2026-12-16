import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { referenceOutcome, referenceQuery, referenceTraces } from '../scripts/reference-oracle.mjs';
import { BundleSession } from '../src/core/bundle-session.ts';
import { formatClock, parseClock } from '../src/core/clock.ts';
import { ANY_TRACE, type AttributeClause, type TraceQuery } from '../src/core/query.ts';
import { TraceIndex } from '../src/core/trace-index.ts';
import { collectTraces } from '../src/core/traces.ts';
import type { TraceRecord } from '../src/core/types.ts';
import { mountRootgarden } from '../src/ui/app.ts';
import { SessionBackend } from '../src/ui/worker-client.ts';
import { FLOW_1_TRACE_ID, makeLargeBundle, makeSampleBundle, SHARED_TRACE_ID, textBytes } from './fixtures.ts';

const query = (part: Partial<TraceQuery>): TraceQuery => ({ ...ANY_TRACE, ...part });

/** Numbers that come out the same on every run, so that a failure can be run again by its seed. */
function random(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((s ^ (s >>> 13)) >>> 0) / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(list: readonly T[]): T => list[below(list.length)]!, chance: (p: number) => next() < p };
}

const KEYS = ['credit.decision', 'decision', 'credit.age_h', 'late', 'tags', 'gen_ai.usage.input_tokens'];
const VALUES = [
  { stringValue: 'deny' }, { stringValue: 'Deny' }, { stringValue: 'approve' }, { stringValue: '3' }, { stringValue: '' },
  { intValue: '3' }, { intValue: 27 }, { doubleValue: 27.1 }, { doubleValue: 3 }, { doubleValue: -1.5 },
  { boolValue: true }, { boolValue: false }, { arrayValue: { values: [{ stringValue: 'deny' }, { intValue: '3' }] } }, {},
];
const COMPONENTS = ['policy-agent', 'policy_agent', 'feed', ''];

/** A small file of traces with everything that can go wrong: lost parents and links, ties, runs after their flows. */
function randomTraces(seed: number): string {
  const r = random(seed);
  const traces = Array.from({ length: 2 + r.below(8) }, (_, t) => ({
    id: (t * 7 + 1).toString(16).padStart(32, r.pick(['0', 'a'])),
    spans: Array.from({ length: 1 + r.below(4) }, (_, s) => `${t}${s}`.padStart(16, 'b')),
  }));
  return traces
    .map(({ id, spans }) =>
      JSON.stringify({
        resourceSpans: [
          {
            resource: { attributes: r.chance(0.8) ? [{ key: 'service.name', value: { stringValue: r.pick(['policy-agent', 'Feed-Service']) } }] : [] },
            scopeSpans: [
              {
                spans: spans.map((spanId, s) => {
                  const start = 1_700_000_000_000_000_000n + BigInt(r.below(6)) * 700_000n + BigInt(r.below(3));
                  const agent = r.pick(COMPONENTS);
                  const target = r.pick(traces);
                  return {
                    traceId: id,
                    spanId,
                    ...(s > 0 && r.chance(0.8) ? { parentSpanId: r.pick([...spans, 'ffffffffffffffff']) } : {}),
                    name: r.pick(['decide', 'Read Feed', '']),
                    startTimeUnixNano: String(start),
                    endTimeUnixNano: String(start + BigInt(r.below(5)) * 100_000n),
                    attributes: [
                      ...(r.chance(0.8) ? [{ key: r.pick(['gen_ai.agent.name', 'gen_ai.tool.name']), value: { stringValue: agent } }] : []),
                      ...KEYS.filter(() => r.chance(0.5)).map((key) => ({ key, value: r.pick(VALUES) })),
                    ],
                    links: r.chance(0.3) ? [{ traceId: target.id, spanId: r.chance(0.8) ? r.pick(target.spans) : 'dead' }] : [],
                  };
                }),
              },
            ],
          },
        ],
      }),
    )
    .join('\n');
}

function randomQuery(seed: number): TraceQuery {
  const r = random(seed ^ 0x5bd1e995);
  const clause = (): AttributeClause => ({ key: r.pick([...KEYS, 'no.such.key']), op: r.pick(['=', '=', '>=', '<='] as const), value: r.pick(['deny', '3', '3.0', '27', 'true', '', 'x', '[deny, 3]', '-1.5']) });
  return {
    kind: r.pick(['all', 'all', 'flow', 'shared', 'affected'] as const),
    text: r.chance(0.4) ? r.pick(['deny', ' DENY ', 'policy', 'bbb', 'feed', '27.', 'zz', 'credit.', 'read f', '0000001']) : '',
    attributes: Array.from({ length: r.below(3) }, clause),
    fromMs: r.chance(0.3) ? r.below(5) - 2 : null,
    toMs: r.chance(0.3) ? r.below(5) - 1 : null,
    outcome: r.chance(0.3),
  };
}

const OUTCOMES = ['policy_agent.credit.decision=deny', 'agent:policy-agent.decision=approve', 'credit.decision=deny', 'late=true', 'tool:feed.late=false', 'credit.age_h=3', 'gone=1', 'late'];

describe('The reference oracle, checked by hand', () => {
  const line = (traceId: string, startMs: number, attributes: unknown[], links: unknown[] = []) =>
    JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId, spanId: `${traceId}s`, name: 'n', startTimeUnixNano: `${1_000_000 * startMs + 900_000}`, endTimeUnixNano: `${1_000_000 * (startMs + 1)}`, attributes, links }] }] }] });
  const agent = { key: 'gen_ai.agent.name', value: { stringValue: 'policy-agent' } };
  const decision = (stringValue: string) => ({ key: 'credit.decision', value: { stringValue } });
  const file = [
    line('run', 1, [{ key: 'age_h', value: { doubleValue: 27.1 } }]),
    line('f1', 10, [agent, decision('deny')], [{ traceId: 'run', spanId: 'runs' }]),
    line('f2', 20, [agent, decision('approve')]),
    line('f3', 30, [agent]),
  ].join('\n');
  const traces = referenceTraces(file);

  it('orders the traces, counts time from the first flow and tells runs from flows', () => {
    expect(traces.map((t) => [t.id, t.startMs, t.run])).toEqual([['run', -9, true], ['f1', 0, false], ['f2', 10, false], ['f3', 20, false]]);
  });

  it('keeps what each filter says', () => {
    const ids = (part: Partial<TraceQuery>) => referenceQuery(traces, query(part), { targetOutcome: 'policy_agent.credit.decision=deny', affected: ['f3'] });
    expect(ids({})).toEqual(['run', 'f1', 'f2', 'f3']);
    expect(ids({ kind: 'shared' })).toEqual(['run']);
    expect(ids({ kind: 'affected' })).toEqual(['f3']);
    expect(ids({ outcome: true })).toEqual(['f1']);
    expect(ids({ fromMs: 0, toMs: 10 })).toEqual(['f1', 'f2']);
    expect(ids({ attributes: [{ key: 'age_h', op: '>=', value: '27' }] })).toEqual(['run']);
    expect(ids({ attributes: [{ key: 'credit.decision', op: '=', value: 'approve' }] })).toEqual(['f2']);
    expect(ids({ text: 'DENY' })).toEqual(['f1']);
    expect([...referenceOutcome(traces, 'credit.decision=approve')]).toEqual(['f2']);
  });
});

describe('TraceIndex against the reference oracle (RG-012, RG-ACC-013)', () => {
  it('keeps the same traces in the same order, on 400 random files with 12 queries each', () => {
    let kept = 0;
    let some = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const file = randomTraces(seed);
      const index = new TraceIndex(collectTraces(textBytes(file))).build();
      const records = index.rows(0, index.length);
      const reference = referenceTraces(file);
      expect(records.map((t) => [t.traceId, t.startMs, t.kind === 'shared']), `seed ${seed}`).toEqual(reference.map((t) => [t.id, t.startMs, t.run]));
      for (let n = 0; n < 12; n++) {
        const q = randomQuery(seed * 100 + n);
        const key = { targetOutcome: random(seed + n).pick(OUTCOMES), affected: records.filter((_, i) => i % 2 === n % 2).map((t) => t.traceId) };
        const got = [...index.match(q, key)].map((at) => records[at]!.traceId);
        expect(got, `seed ${seed}, ${JSON.stringify(q)}, ${JSON.stringify(key)}`).toEqual(referenceQuery(reference, q, key));
        kept += got.length;
        if (got.length > 0 && got.length < records.length) some += 1;
      }
    }
    // the queries must be worth asking: many that keep some traces and leave some out
    expect(kept).toBeGreaterThan(1000);
    expect(some).toBeGreaterThan(500);
  });

  it('gives a row the same figures as the whole trace, which has the spans besides', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const index = new TraceIndex(collectTraces(textBytes(randomTraces(seed))));
      for (const row of index.rows(0, index.length)) {
        const { spans, ...rest } = index.trace(row.traceId)!;
        expect(rest, `seed ${seed}`).toEqual(row);
        const roots = spans.filter((s) => s.depth === 0);
        expect([row.spanCount, row.errorCount, row.outgoingLinkCount, row.incomingLinkCount, row.rootSpanName, row.rootComponent], `seed ${seed}`).toEqual([
          spans.length,
          spans.filter((s) => s.statusCode === 2).length,
          spans.reduce((n, s) => n + s.links.length, 0),
          spans.reduce((n, s) => n + s.backLinks.length, 0),
          roots[0]!.name,
          roots[0]!.component,
        ]);
      }
      expect(index.trace('no such trace')).toBeNull();
    }
  });

  it('lists the attributes that can be filtered on, with their values when they are few', () => {
    const session = new BundleSession();
    session.openBundle('large.zip', makeLargeBundle(30));
    const late = session.attributes().find((a) => a.key === 'logistics.late')!;
    expect(late).toEqual({ key: 'logistics.late', numeric: false, values: ['false', 'true'] });
  });
});

describe('Summary rows only: the spans stay in the worker (RG-004)', () => {
  it('sends no span with the rows, only the first trace whole, and another when it is asked for', async () => {
    const marker = 'ONLY-IN-A-SPAN';
    const backend = new SessionBackend();
    const rows: unknown[] = [];
    let first: TraceRecord | null = null;
    await backend.open('bundle', 'b.zip', makeSampleBundle({ extraAttributeValue: marker }).bytes, {
      opened: (_, trace) => (first = trace),
      rows: (batch) => rows.push(...batch),
    });
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows)).not.toMatch(new RegExp(`${marker}|"spans"|"attributes"`));
    expect(first!.traceId).toBe(SHARED_TRACE_ID);
    expect(JSON.stringify(first)).not.toContain(marker);
    expect(JSON.stringify(await backend.trace(FLOW_1_TRACE_ID))).toContain(marker);
    // what the page does not hold can still be found
    expect([...(await backend.query(query({ text: marker })))]).toEqual([1]);
    await expect(backend.trace('nope')).rejects.toThrow(/does not hold/);
  });
});

describe('What the key adds to a query stays behind the key (RG-014)', () => {
  it('refuses the outcome and the affected traces while the key is hidden', () => {
    const session = new BundleSession();
    session.openBundle('sample.zip', makeSampleBundle().bytes);
    for (const q of [query({ outcome: true }), query({ kind: 'affected' })]) expect(() => session.query(q)).toThrow(/answer key/);
    session.setKeyVisible(true);
    expect(session.query(query({ kind: 'affected' }))).toHaveLength(1);
    expect(session.query(query({ outcome: true })).length).toBeGreaterThan(0);
    session.setKeyVisible(false);
    expect(() => session.query(query({ outcome: true }))).toThrow(/answer key/);
  });
});

describe('The clock of the list and of the time filter', () => {
  it('reads what a person types, and refuses the rest', () => {
    expect(['5h20m', ' 5h 20m 3.5s ', '90s', '250ms', '0', '-4m', '−4m'].map(parseClock)).toEqual([19_200_000, 19_203_500, 90_000, 250, 0, -240_000, -240_000]);
    for (const bad of ['', '5', 'h', '5h20', '20m5h', '5 apples', '1e3s', '5h5h']) expect(parseClock(bad), bad).toBeNull();
  });

  it('writes a time that it reads back to the millisecond', () => {
    expect([0, 250, 1500, 90_000, 19_203_120, -240_000].map(formatClock)).toEqual(['0s', '0.25s', '1.5s', '1m 30s', '5h 20m 3.12s', '−4m 0s']);
    for (const ms of [0, 1, 999, 60_000, 3_600_000, 86_399_999, -1, -59_999]) expect(parseClock(formatClock(ms)), String(ms)).toBe(ms);
  });
});

describe('Filters in the page (RG-012, RG-014, RG-020)', () => {
  afterEach(() => document.body.replaceChildren());
  const settle = () => new Promise((r) => setTimeout(r, 15));
  const mount = async (bytes: Uint8Array) => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const app = mountRootgarden(host, { backend: new SessionBackend() });
    await app.loadBundleBytes('b.zip', bytes);
    const field = <T extends HTMLElement>(label: string) => host.querySelector<T>(`[aria-label="${label}"]`)!;
    const type = async (label: string, value: string) => {
      const input = field<HTMLInputElement>(label);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    const press = async (name: string) => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === name && !b.closest('[hidden]'))!.click();
      await settle();
    };
    return { host, app, field, type, press, count: () => host.querySelector('.rg-trace-count')!.textContent };
  };

  it('filters by an attribute and by time, says how many are left, and clears', async () => {
    const { host, field, type, press, count } = await mount(makeLargeBundle(30));
    const href = window.location.href;
    field<HTMLSelectElement>('Attribute').value = 'logistics.late';
    field<HTMLSelectElement>('Attribute').dispatchEvent(new Event('change', { bubbles: true }));
    await type('Value', 'true');
    await press('Add');
    expect(count()).toBe('Showing 10 of 30 traces');
    await type('From', '15ms');
    expect(count()).toBe('Showing 5 of 30 traces');
    await type('To', 'soon');
    expect(field('To').getAttribute('aria-invalid')).toBe('true');
    expect(count()).toBe('Showing 5 of 30 traces');
    await type('Filter traces', 'no such text');
    expect(count()).toBe('Showing 0 of 30 traces');
    await press('Clear filters');
    expect(count()).toContain('30 traces');
    expect(field<HTMLInputElement>('From').value + field<HTMLInputElement>('Filter traces').value).toBe('');
    expect(window.location.href).toBe(href);
    expect(host.querySelector('[data-clause]')).toBeNull();
  });

  it('offers the outcome only while the key shows, and drops it with the key', async () => {
    const { host, app, field, count } = await mount(makeSampleBundle().bytes);
    const offered = () => field('Only flows with the target outcome').closest('[hidden]') === null;
    expect(offered()).toBe(false);
    await app.setKeyVisible(true);
    expect(offered()).toBe(true);
    field('Only flows with the target outcome').click();
    await settle();
    expect(count()).toMatch(/^Showing 1 of 3/);
    await app.setKeyVisible(false);
    expect(offered()).toBe(false);
    expect(count()).toContain('3 traces');
    expect(host.querySelectorAll('.rg-trace-row')).toHaveLength(3);
  });

  it('RG-021: passes axe with every filter in use and one of them wrong', async () => {
    const { host, app, field, type, press } = await mount(makeSampleBundle().bytes);
    await app.setKeyVisible(true);
    host.querySelector<HTMLDetailsElement>('.rg-filters')!.open = true;
    await type('Value', 'invoke_agent');
    await press('Add');
    field('Only flows with the target outcome').click();
    await type('From', 'soon');
    expect(host.querySelectorAll('[data-clause]')).toHaveLength(1);
    const result = await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    expect(result.violations).toEqual([]);
  });

  it('RG-019: shows the key and value of a hostile attribute as text in the filters', async () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const { host, type, press } = await mount(makeSampleBundle({ extraAttributeValue: hostile }).bytes);
    await type('Value', hostile);
    await press('Add');
    expect(host.querySelector('[data-clause]')!.textContent).toContain(hostile);
    expect(host.querySelectorAll('img')).toHaveLength(0);
  });

  it('RG-011: a jump to a trace that a filter hides clears the filters and shows it', async () => {
    const { host, type } = await mount(makeSampleBundle().bytes);
    await type('Filter traces', FLOW_1_TRACE_ID);
    expect(host.querySelectorAll('.rg-trace-row')).toHaveLength(1);
    host.querySelector<HTMLButtonElement>('.rg-trace-row')!.click();
    await settle();
    host.querySelector<HTMLButtonElement>('[data-span-id="bbbb2222bbbb2222"]')!.click();
    [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Follow link to span'))!.click();
    await settle();
    expect(host.querySelector(`[data-trace-id="${SHARED_TRACE_ID}"]`)!.getAttribute('aria-pressed')).toBe('true');
  });
});
