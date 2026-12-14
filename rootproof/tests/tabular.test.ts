import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/core/canonical-json.ts';
import { componentOf, readSpans } from '../src/core/otlp.ts';
import { acyclic, ownTime, tabular, type Tabular } from '../src/core/tabular.ts';
import { otlpLines, validators, type SpanSpec } from './fixtures.ts';

// schema/tabular.md 0.2, section by section.
const T = (n: number) => String(n).padStart(32, '0');
const S = (n: number) => String(n).padStart(16, '0');
const OUTCOME = 'judge.case.verdict=no';

const table = (spans: SpanSpec[], targetOutcome = OUTCOME): Tabular => tabular({ bundleId: '0123456789ab', targetOutcome, traces: otlpLines(spans) });
const column = (t: Tabular, name: string) => t.columns.find((c) => c.name === name)?.values;

/** A flow of a desk (root) and the judge, whose verdict is the outcome. */
const flow = (n: number, verdict: string | null, extra: SpanSpec[] = []): SpanSpec[] => [
  { trace: T(n), span: S(1), service: 'desk', start: n * 100, end: n * 100 + 50 },
  {
    trace: T(n),
    span: S(2),
    parent: S(1),
    service: 'bench',
    start: n * 100 + 30,
    end: n * 100 + 50,
    attributes: { 'gen_ai.agent.name': 'judge', ...(verdict === null ? {} : { 'case.verdict': verdict }) },
  },
  ...extra,
];

describe('section 1: the component of a span', () => {
  it('takes the first name in the stated order', () => {
    const all = [
      ['gen_ai.tool.name', 'b'],
      ['gen_ai.agent.name', 'c'],
    ] as const;
    expect([0, 1, 2].map((i) => componentOf(new Map(all.slice(i)), 'd'))).toEqual(['tool:b', 'agent:c', 'd']);
    expect(componentOf(new Map(), undefined)).toBe('unknown');
    expect(componentOf(new Map([['gen_ai.tool.name', '']]), 'd')).toBe('d');
  });

  it('keeps nanoseconds whole and reads an integer written as a string', () => {
    const [span] = readSpans(otlpLines([{ trace: T(1), span: S(1), service: 's', start: 0.000001, end: 1, attributes: { n: 7, half: 0.5, yes: true } }]));
    expect(span!.start % 10n).toBe(1n);
    expect([...span!.attributes]).toEqual([['n', 7], ['half', 0.5], ['yes', true]]);
  });
});

describe('section 2: flows and runs', () => {
  const run: SpanSpec = { trace: T(90), span: S(1), service: 'feed', start: 0, end: 10, attributes: { rows: 3 } };
  const older: SpanSpec = { trace: T(91), span: S(1), service: 'older', start: 0, end: 10 };
  it('makes a row of each flow only, by the start of its root, and brings in the run it links to but not the run before that', () => {
    const spans = [...flow(2, 'yes'), ...flow(1, 'no'), { ...run, links: [[T(91), S(1)]] as Array<[string, string]> }, older];
    spans[0]!.links = [[T(90), S(1)]];
    const t = table(spans);
    expect(t.flows).toBe(2);
    expect(t.y).toEqual([1, 0]);
    expect(column(t, 'feed.rows')).toEqual([null, 3]);
    expect(column(t, 'feed.present')).toEqual([0, 1]);
    expect(column(t, 'older.present')).toBeUndefined();
  });

  it('gives the start of each row in whole milliseconds after the first, rounded down (0.2)', () => {
    const late = flow(3, 'no').map((s) => ({ ...s, start: s.start - 49.3, end: s.end - 49.3 }));
    const t = table([...flow(2, 'yes'), ...late, ...flow(1, 'no')]);
    expect(t.start_ms).toEqual([0, 100, 150]);
    expect(t.start_ms).toHaveLength(t.flows);
    expect(table([]).start_ms).toEqual([]);
  });

  it('ignores a link to a span that is not there, and keeps a run no flow read as a row with no outcome', () => {
    const spans = [...flow(1, 'no'), run];
    spans[0]!.links = [[T(77), S(7)]];
    expect(table(spans).y).toEqual([null, 1]);
  });
});

describe('section 3: own time', () => {
  it('merges children that overlap, clips them to the span, and never goes below 0', () => {
    const spans = (parts: Array<[number, number]>) =>
      readSpans(otlpLines([[0, 100] as [number, number], ...parts].map(([start, end], i) => ({ trace: T(1), span: S(i + 1), service: 's', start, end }))));
    const own = (parts: Array<[number, number]>) => {
      const [parent, ...children] = spans(parts);
      return Number(ownTime(parent!, children)) / 1e6;
    };
    expect(own([])).toBe(100);
    expect(own([[10, 40], [30, 60], [35, 38]])).toBe(50);
    expect(own([[90, 150], [-20, 10]])).toBe(80);
    expect(own([[-20, 150]])).toBe(0);
    expect(own([[200, 300]])).toBe(100);
  });
});

describe('section 4: columns', () => {
  const tool = (n: number, span: number, attributes: SpanSpec['attributes'], error = false): SpanSpec => ({
    trace: T(n), span: S(span), parent: S(1), service: 'x', start: n * 100 + 1, end: n * 100 + 3, attributes: { 'gen_ai.tool.name': 't', ...attributes }, error,
  });

  it('sums numbers, counts true as 1, gives a string a column per value, and leaves a missing value empty', () => {
    const t = table([
      ...flow(1, 'no', [tool(1, 3, { n: 2, ok: true, mode: 'a' }), tool(1, 4, { n: 5, ok: true, mode: 'b' }, true)]),
      ...flow(2, 'yes', [tool(2, 3, { ok: false, mode: 'a' })]),
      ...flow(3, 'yes', [tool(3, 3, {})]),
      ...flow(4, 'yes'),
    ]);
    expect(column(t, 'tool:t.n')).toEqual([7, null, null, null]);
    expect(column(t, 'tool:t.ok')).toEqual([2, 0, null, null]);
    expect(column(t, 'tool:t.mode=a')).toEqual([1, 1, null, null]);
    expect(column(t, 'tool:t.mode=b')).toEqual([1, 0, null, null]);
    expect(column(t, 'tool:t.error')).toEqual([1, 0, 0, null]);
    expect(column(t, 'tool:t.present')).toEqual([1, 1, 1, 0]);
    expect(column(t, 'tool:t.own_duration_ms')).toEqual([4, 2, 2, null]);
    const names = t.columns.map((c) => c.name);
    expect(names).toEqual([...names].sort());
    expect(validators.tabular(t)).toBe(true);
  });

  it('leaves out identifiers, hexadecimal strings, strings of many values and the outcome itself', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => flow(i + 1, i % 2 ? 'no' : 'yes', [tool(i + 1, 3, { wide: `v${i}`, hash: 'abcdef0123456789', 'case.id': 'c', my_trace_id: 'x', 'rootplant.x': 1 })])).flat();
    const names = (count: number) => table(many(count)).columns.map((c) => c.name);
    expect(names(17).filter((n) => /wide|hash|\.id|trace_id|rootplant|verdict/.test(n))).toEqual([]);
    expect(names(16).filter((n) => n.includes('wide'))).toHaveLength(16);
  });
});

describe('section 5: the outcome', () => {
  it('finds the component by the name rules, with or without its kind, and null where the attribute is lost', () => {
    const spans = [...flow(1, 'no'), ...flow(2, 'yes'), ...flow(3, null)];
    for (const target of [OUTCOME, 'agent:judge.case.verdict=no', 'Judge.case.verdict=no', 'case.verdict=no']) {
      const t = table(spans, target);
      expect([t.outcome_component, t.y], target).toEqual(['agent:judge', [1, 0, null]]);
    }
    expect(table(spans, 'other.case.verdict=no')).toMatchObject({ outcome_component: null, y: [null, null, null] });
  });
});

describe('section 6: the graph', () => {
  it('points from child to parent, from earlier to later sibling, and from run to flow', () => {
    const spans = flow(1, 'no', [{ trace: T(1), span: S(3), parent: S(1), service: 'early', start: 100, end: 130 }]);
    spans.push({ trace: T(90), span: S(1), service: 'feed', start: 0, end: 10 });
    spans[2]!.links = [[T(90), S(1)]];
    expect(table(spans).otel_dag.edges).toEqual([
      { cause: 'agent:judge', effect: 'desk', count: 1 },
      { cause: 'early', effect: 'agent:judge', count: 1 },
      { cause: 'early', effect: 'desk', count: 1 },
      { cause: 'feed', effect: 'early', count: 1 },
    ]);
  });

  it('keeps the most frequent edges and drops the one that would close a cycle', () => {
    const counts = (list: Array<[string, string, number]>) => {
      const map = new Map<string, Map<string, number>>();
      for (const [a, b, n] of list) map.set(a, (map.get(a) ?? new Map()).set(b, n));
      return map;
    };
    expect(acyclic(counts([['c', 'a', 1], ['b', 'c', 5], ['a', 'b', 9]])).map((e) => e.cause + e.effect)).toEqual(['ab', 'bc']);
    expect(acyclic(counts([['b', 'a', 2], ['a', 'b', 2]])).map((e) => e.cause + e.effect)).toEqual(['ab']);
  });
});

it('gives the same table from the same traces, whatever the order of the lines', () => {
  const lines = otlpLines([...flow(3, 'no'), ...flow(1, 'yes'), ...flow(2, 'no')]);
  const make = (traces: string) => canonicalJson(tabular({ bundleId: '0123456789ab', targetOutcome: OUTCOME, traces }));
  expect(make(lines)).toBe(make(lines));
  expect(make(lines.trim().split('\n').reverse().join('\n'))).toBe(make(lines));
});
