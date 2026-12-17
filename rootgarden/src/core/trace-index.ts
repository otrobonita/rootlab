/**
 * The index of an open file, in the worker (RG-004, RG-012). It gives the page summary rows only: the spans stay here, and
 * one trace goes out whole when it is opened. A query is answered with the places of the rows it keeps, without going through
 * the spans again: every text is kept once with the traces that hold it, and every attribute as a column.
 * `scripts/reference-oracle.mjs` says what the answers have to be.
 */

import { normaliseName } from '../../../rootproof/src/core/name-sets.ts';
import type { AttributeClause, AttributeFacet, QueryKey, TraceQuery } from './query.ts';
import type { CollectedTraces } from './traces.ts';
import type { TraceRecord, TraceSummary } from './types.ts';

/** An attribute with more values than this is typed, not chosen from a list. */
const MAX_CHOICES = 50;

/** Every place an attribute is found, in the order of the traces: three lists of one length. */
interface Column {
  at: number[];
  component: string[];
  value: string[];
  /** The number it holds (1 or 0 for a boolean), or NaN. */
  number: number[];
  kind: Array<'string' | 'number' | 'boolean' | 'complex'>;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** A component as the outcome names it, with or without its kind (tabular.md section 5). */
const bareName = (name: string): string => normaliseName(name).replace(/^(tool|agent):/, '');

export class TraceIndex {
  private readonly traces: CollectedTraces;
  private readonly starts: number[] = [];
  private readonly shared: boolean[] = [];
  /** Each text in lower case, with the traces that hold it, in order. */
  private readonly texts = new Map<string, number[]>();
  /** All those texts as one, a line each, with where each starts: one search through it beats a hundred thousand small ones. */
  private allText = '';
  private textStarts = new Uint32Array(0);
  private textPlaces: number[][] = [];
  private readonly columns = new Map<string, Column>();
  /** The flows with one outcome: the file does not change, so they are worked out once. */
  private readonly outcomes = new Map<string, Uint8Array>();

  /** Rows and whole traces can be had at once; a query waits for `build`. */
  constructor(traces: CollectedTraces) {
    this.traces = traces;
  }

  get length(): number {
    return this.traces.length;
  }

  /** The summary rows from one place in the list up to another. */
  rows(from: number, to: number): TraceSummary[] {
    return Array.from({ length: Math.min(to, this.length) - from }, (_, i) => this.traces.row(from + i));
  }

  /** One trace with its spans, or null when the file does not hold it. */
  trace(traceId: string): TraceRecord | null {
    const at = this.traces.placeOf(traceId);
    return at === undefined ? null : this.traces.record(at);
  }

  hasSpan(traceId: string, spanId: string): boolean {
    return this.traces.hasSpan(traceId, spanId);
  }

  /** Where the clock of the page is 0, in nanoseconds; null when the file holds no trace. */
  get zero(): bigint | null {
    return this.traces.zero;
  }

  /** Takes every trace into the index, so that it can be filtered. */
  build(): this {
    for (let at = 0; at < this.length; at++) {
      const row = this.traces.row(at);
      this.starts.push(row.startMs);
      this.shared.push(row.kind === 'shared');
      this.addText(row.traceId, at);
      for (const span of this.traces.spans(at)) {
        this.addText(span.spanId, at);
        this.addText(span.name, at);
        this.addText(span.component, at);
        this.addText(span.service, at);
        for (const { key, value, kind } of span.attributes) {
          this.addText(key, at);
          this.addText(value, at);
          let column = this.columns.get(key);
          if (!column) this.columns.set(key, (column = { at: [], component: [], value: [], number: [], kind: [] }));
          column.at.push(at);
          column.component.push(span.component);
          column.value.push(value);
          column.number.push(kind === 'number' ? Number(value) : kind === 'boolean' ? Number(value === 'true') : Number.NaN);
          column.kind.push(kind);
        }
      }
    }
    const texts = [...this.texts.keys()];
    this.allText = texts.join('\n');
    this.textPlaces = [...this.texts.values()];
    this.textStarts = new Uint32Array(texts.length);
    for (let i = 1; i < texts.length; i++) this.textStarts[i] = this.textStarts[i - 1]! + texts[i - 1]!.length + 1;
    this.texts.clear();
    return this;
  }

  private addText(text: string, at: number): void {
    const lower = text.toLowerCase();
    const held = this.texts.get(lower);
    if (!held) this.texts.set(lower, [at]);
    else if (held[held.length - 1] !== at) held.push(at);
  }

  /** The attributes of the file by name. */
  facets(): AttributeFacet[] {
    return [...this.columns]
      .map(([key, column]) => {
        const values = new Set(column.value);
        return { key, numeric: column.kind.includes('number'), values: values.size > MAX_CHOICES ? [] : [...values].sort(byText) };
      })
      .sort((a, b) => byText(a.key, b.key));
  }

  /** The places in the list of the traces that a query keeps, in order. */
  match(query: TraceQuery, key: QueryKey): Uint32Array {
    const n = this.starts.length;
    // 1 while a trace holds every part so far
    const keep = new Uint8Array(n).fill(1);
    const and = (part: Uint8Array) => {
      for (let i = 0; i < n; i++) keep[i]! &= part[i]!;
    };
    if (query.kind === 'affected') and(this.mask(key.affected.map((id) => this.traces.placeOf(id))));
    for (let i = 0; i < n; i++) {
      const start = this.starts[i]!;
      if (
        (query.kind === 'flow' && this.shared[i]) ||
        (query.kind === 'shared' && !this.shared[i]) ||
        (query.fromMs !== null && start < query.fromMs) ||
        (query.toMs !== null && start > query.toMs)
      ) {
        keep[i] = 0;
      }
    }
    for (const clause of query.attributes) and(this.withAttribute(clause));
    if (query.outcome) {
      and(this.outcome(key.targetOutcome ?? ''));
    }
    const needle = query.text.trim().toLowerCase();
    if (needle !== '') and(this.withText(needle));

    const out = new Uint32Array(keep.reduce((sum, k) => sum + k, 0));
    let next = 0;
    for (let i = 0; i < n; i++) if (keep[i]) out[next++] = i;
    return out;
  }

  /** The flows with an outcome, worked out the first time. It can be asked for ahead of the filter. */
  outcome(target: string): Uint8Array {
    let flows = this.outcomes.get(target);
    if (!flows) this.outcomes.set(target, (flows = this.withOutcome(target)));
    return flows;
  }

  private mask(places: Iterable<number | undefined>): Uint8Array {
    const out = new Uint8Array(this.starts.length);
    for (const at of places) if (at !== undefined) out[at] = 1;
    return out;
  }

  private withText(needle: string): Uint8Array {
    const out = new Uint8Array(this.starts.length);
    let left = out.length;
    const { allText, textStarts, textPlaces } = this;
    let text = 0;
    for (let found = allText.indexOf(needle); found >= 0 && left > 0; ) {
      // the text that the place is in: the last one that starts at or before it
      let above = textStarts.length;
      while (above - text > 1) {
        const middle = (text + above) >> 1;
        if (textStarts[middle]! <= found) text = middle;
        else above = middle;
      }
      const end = above < textStarts.length ? textStarts[above]! - 1 : allText.length;
      // a needle with a line feed could run from one text into the next
      if (found + needle.length <= end) {
        for (const at of textPlaces[text]!) {
          if (out[at] === 0) {
            out[at] = 1;
            left -= 1;
          }
        }
        found = above < textStarts.length ? allText.indexOf(needle, end + 1) : -1;
      } else found = allText.indexOf(needle, found + 1);
    }
    return out;
  }

  private withAttribute({ key, op, value }: AttributeClause): Uint8Array {
    const out = new Uint8Array(this.starts.length);
    const column = this.columns.get(key);
    if (!column) return out;
    const wanted = value.trim() === '' ? Number.NaN : Number(value);
    for (let i = 0; i < column.at.length; i++) {
      const n = column.kind[i] === 'number' ? column.number[i]! : Number.NaN;
      if (op === '=' ? column.value[i] === value || n === wanted : op === '>=' ? n >= wanted : n <= wanted) out[column.at[i]!] = 1;
    }
    return out;
  }

  /** The flows with `y = 1` in the table of tabular.md section 5. A row holds the flow and the runs it links to. */
  private withOutcome(target: string): Uint8Array {
    const out = new Uint8Array(this.starts.length);
    const split = target.indexOf('=');
    if (split < 1) return out;
    const left = target.slice(0, split);
    const wanted = target.slice(split + 1);

    // which flows read a run matters only when a component that matches has run in one
    let readers: Map<number, number[]> | null = null;
    const readersOf = (run: number): readonly number[] => {
      if (!readers) {
        readers = new Map();
        for (let flow = 0; flow < this.length; flow++) {
          if (this.shared[flow]) continue;
          for (const read of this.traces.reads(flow)) {
            const held = readers.get(read);
            if (held) held.push(flow);
            else readers.set(read, [flow]);
          }
        }
      }
      return readers.get(run) ?? [];
    };
    const rowsOf = (at: number): readonly number[] => (this.shared[at] ? readersOf(at) : [at]);

    // of the components that match, the one named, then the one in most rows, then the first by name
    interface Row { text: boolean; hit: boolean; sum: number }
    const found: Array<{ named: boolean; component: string; key: string; rows: Map<number, Row> }> = [];
    for (const [key, column] of this.columns) {
      const named = left.endsWith(`.${key}`) ? bareName(left.slice(0, -key.length - 1)) : null;
      if (named === null && left !== key) continue;
      const byComponent = new Map<string, Map<number, Row>>();
      for (let i = 0; i < column.at.length; i++) {
        const component = column.component[i]!;
        const kind = column.kind[i]!;
        const number = column.number[i]!;
        if (kind === 'complex' || (kind !== 'string' && Number.isNaN(number))) continue;
        if (left !== key && bareName(component) !== named) continue;
        let rows = byComponent.get(component);
        if (!rows) byComponent.set(component, (rows = new Map()));
        for (const at of rowsOf(column.at[i]!)) {
          let row = rows.get(at);
          if (!row) rows.set(at, (row = { text: false, hit: false, sum: 0 }));
          if (kind === 'string') {
            row.text = true;
            row.hit ||= column.value[i] === wanted;
          } else row.sum += number;
        }
      }
      for (const [component, rows] of byComponent) if (rows.size > 0) found.push({ named: named === bareName(component), component, key, rows });
    }
    found.sort((a, b) => Number(b.named) - Number(a.named) || b.rows.size - a.rows.size || byText(a.component, b.component) || byText(a.key, b.key));
    const number = wanted === 'true' ? 1 : wanted === 'false' ? 0 : Number(wanted);
    for (const [at, row] of found[0]?.rows ?? []) if (row.text ? row.hit : row.sum === number) out[at] = 1;
    return out;
  }
}
