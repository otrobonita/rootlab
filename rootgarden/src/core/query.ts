/**
 * What the reader asks of the trace list (RG-012). Every part must hold for a trace to stay. README.md says what each part
 * means, and `scripts/reference-oracle.mjs` works the same rules out the slow way.
 */

export type AttributeOp = '=' | '>=' | '<=';

/** A span of the trace itself has the attribute, with this value or a number on this side of it. */
export interface AttributeClause {
  key: string;
  op: AttributeOp;
  value: string;
}

export interface TraceQuery {
  /** `affected` is a part of the answer key, and is answered only while the key shows (RG-014). */
  kind: 'all' | 'flow' | 'shared' | 'affected';
  /** Text in an id, a name, a component, a service, or the key or value of an attribute. Case does not count. */
  text: string;
  attributes: AttributeClause[];
  /** The start of the trace, in whole milliseconds after the first flow, both ends included. */
  fromMs: number | null;
  toMs: number | null;
  /** Only flows with the target outcome of the answer key; answered only while the key shows. */
  outcome: boolean;
}

export const ANY_TRACE: Readonly<TraceQuery> = Object.freeze({
  kind: 'all',
  text: '',
  attributes: [],
  fromMs: null,
  toMs: null,
  outcome: false,
});

/** Whether a query lets every trace through, so that nothing has to be asked. */
export function isAnyTrace(q: TraceQuery): boolean {
  return q.kind === 'all' && q.text.trim() === '' && q.attributes.length === 0 && q.fromMs === null && q.toMs === null && !q.outcome;
}

/** What a query may use of the answer key while it shows. */
export interface QueryKey {
  targetOutcome: string | null;
  affected: readonly string[];
}

/** An attribute the reader can filter on. */
export interface AttributeFacet {
  key: string;
  /** Some value of it is a number, so that `>=` and `<=` have a meaning. */
  numeric: boolean;
  /** Its values, when they are few enough to choose from; none when they are not. */
  values: string[];
}
