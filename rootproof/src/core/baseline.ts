/**
 * The reference baseline (spec §6.1, SC-007): the yardstick every other score is read against. For each variable of a component
 * upstream of the outcome in `otel_dag`, it takes Spearman's rank correlation with the outcome, and names the components whose
 * strongest variable stands out after Benjamini-Hochberg. It knows no cause, and is given the blind folder only.
 */

import { TABULAR_VERSION, type Tabular } from './tabular.ts';
import type { Answer } from './types.ts';
import { r4 } from './wilson.ts';

export const BASELINE_NAME = 'rootproof-baseline-rank-corr';
export const MIN_FLOWS = 10;
export const ALPHA_FDR = 0.1;
/** The most suspects an answer may hold (answer.schema.json). */
const MAX_SUSPECTS = 20;

/** Twice the rank of each value, so that the mean rank of a tie stays a whole number. */
export function doubledRanks(values: readonly number[]): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!);
  const ranks = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && values[order[j + 1]!] === values[order[i]!]) j += 1;
    for (let k = i; k <= j; k += 1) ranks[order[k]!] = i + j + 2;
    i = j + 1;
  }
  return ranks;
}

/** Spearman's rho with ties ranked by their mean, or null when either side has one value. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length;
  const rx = doubledRanks(x);
  const ry = doubledRanks(y);
  const mean = n + 1; // of doubled ranks, always
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = rx[i]! - mean;
    const dy = ry[i]! - mean;
    xy += dx * dy;
    xx += dx * dx;
    yy += dy * dy;
  }
  if (xx === 0 || yy === 0) return null;
  return Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
}

/** ln of the gamma function of x > 0 (Lanczos, g = 7, 9 terms). */
function logGamma(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let sum = c[0]!;
  for (let i = 1; i < 9; i += 1) sum += c[i]! / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** The regularised incomplete beta function I_x(a, b), by its continued fraction (Lentz). */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaInc(1 - x, b, a);
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  const guard = (v: number) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let f = d;
  for (let m = 1; m <= 500; m += 1) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / guard(1 + even * d);
    c = guard(1 + even / c);
    f *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / guard(1 + odd * d);
    c = guard(1 + odd / c);
    const step = d * c;
    f *= step;
    if (Math.abs(step - 1) < 1e-15) break;
  }
  return Math.min(1, front * f);
}

/**
 * The two-sided p-value of rho over n rows, from t = rho * sqrt((n - 2) / (1 - rho^2)) with n - 2 degrees of freedom. It is
 * I_x((n - 2) / 2, 1/2) at x = (n - 2) / (n - 2 + t^2), which is 1 - rho^2: nothing is divided by 1 - rho^2, and p is 0 at
 * |rho| = 1 (D-011).
 */
export function spearmanP(rho: number, n: number): number {
  return betaInc(1 - rho * rho, (n - 2) / 2, 0.5);
}

/** The q-values of Benjamini-Hochberg, in the order of the p-values. */
export function benjaminiHochberg(p: readonly number[]): number[] {
  const m = p.length;
  const order = p.map((_, i) => i).sort((a, b) => p[a]! - p[b]!);
  const q = new Array<number>(m);
  let least = 1;
  for (let k = m - 1; k >= 0; k -= 1) {
    least = Math.min(least, (p[order[k]!]! * m) / (k + 1));
    q[order[k]!] = least;
  }
  return q;
}

interface Tested {
  component: string;
  column: string;
  rho: number;
  n: number;
  q: number;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The components with a path to the outcome's component in `otel_dag`, which ran before it. A component without one cannot
 * have caused the outcome, and one that runs after it may only repeat it (D-014).
 */
export function upstreamOf(table: Tabular): Set<string> {
  const upstream = new Set<string>();
  if (table.outcome_component === null) return upstream;
  const reached = [table.outcome_component];
  while (reached.length > 0) {
    const effect = reached.pop()!;
    for (const edge of table.otel_dag.edges) {
      if (edge.effect !== effect || upstream.has(edge.cause) || edge.cause === table.outcome_component) continue;
      upstream.add(edge.cause);
      reached.push(edge.cause);
    }
  }
  return upstream;
}

/** The components that stand out, the strongest first. */
export function rankComponents(table: Tabular): Tested[] {
  if (table.flows < MIN_FLOWS || table.outcome_component === null) return [];
  const upstream = upstreamOf(table);
  const tests: Array<Omit<Tested, 'q'> & { p: number }> = [];
  for (const column of table.columns) {
    if (!upstream.has(column.component)) continue;
    const x: number[] = [];
    const y: number[] = [];
    column.values.forEach((value, i) => {
      const outcome = table.y[i];
      if (value === null || outcome === null || outcome === undefined) return;
      x.push(value);
      y.push(outcome);
    });
    if (x.length < MIN_FLOWS) continue;
    const rho = spearman(x, y);
    if (rho === null) continue;
    tests.push({ component: column.component, column: column.name, rho, n: x.length, p: spearmanP(rho, x.length) });
  }
  const q = benjaminiHochberg(tests.map((t) => t.p));
  const stronger = (a: Tested, b: Tested) => Math.abs(b.rho) - Math.abs(a.rho) || a.q - b.q;
  const best = new Map<string, Tested>();
  tests.forEach(({ component, column, rho, n }, i) => {
    const test: Tested = { component, column, rho, n, q: q[i]! };
    if (test.q > ALPHA_FDR) return;
    const held = best.get(component);
    if (!held || (stronger(test, held) || byText(column, held.column)) < 0) best.set(component, test);
  });
  return [...best.values()].sort((a, b) => stronger(a, b) || byText(a.component, b.component));
}

/** The baseline's answer to one case. */
export function baselineAnswer(table: Tabular, version: string): Answer {
  const suspects = rankComponents(table)
    .slice(0, MAX_SUSPECTS)
    .map((t) => ({
      component: t.component.slice(0, 200),
      score: r4(Math.abs(t.rho)),
      attribute: t.column.slice(0, 200),
      reason: `Spearman's rho ${t.rho.toFixed(4)} with the outcome over ${t.n} flows, q ${t.q < 0.0001 ? 'below 0.0001' : t.q.toFixed(4)}.`,
    }));
  return {
    answer_version: '0.1',
    bundle_id: table.bundle_id,
    target_outcome: table.target_outcome,
    tool: {
      name: BASELINE_NAME,
      version,
      settings: { method: 'spearman_abs_max', min_flow_traces: MIN_FLOWS, alpha_fdr: ALPHA_FDR, prior_mode: 'otel_dag', tabular_version: TABULAR_VERSION },
    },
    status: suspects.length > 0 ? 'found' : 'nothing_found',
    suspects,
  };
}
