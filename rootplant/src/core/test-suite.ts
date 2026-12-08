/**
 * Generate Tests (RP-TST-001..010): a deterministic suite that judges an analysis engine. Variants of one causal
 * model, negative controls, checks of the data, two baselines, and expectations written before anything runs.
 *
 * A passing suite means the data could be decided and the engine did better than the baselines on it. It does not
 * mean the engine works on real traffic. Pure: no AI, no clock, no platform randomness.
 */

import { ROOTPLANT_VERSION } from './version.ts';
import { strToU8, zipSync } from 'fflate';
import { createBundleZip } from './bundle.ts';
import { defaultCreditCausalModel } from './causal-model.ts';
import { generateBundle } from './generator.ts';
import { sha256Hex } from './hash.ts';
import { validateBundle } from './validator.ts';
import type { VariableAnswerKey, Bundle, CausalModel, Scenario } from './types.ts';

export const SUITE_SEEDS = [4217, 1024, 7];
const PERIOD_MS = 900_000;
const ALPHA = 0.01;
const MAX_COND = 3;
const DUPLICATE_R = 0.995;
const SUITE_VERSION = '0.1';

export interface SuiteArm {
  id: string;
  title: string;
  traces: number;
  negative?: 'inert' | 'shuffled';
  mutate: (m: CausalModel) => void;
}

const delay = (periods: number) => (m: CausalModel) => {
  m.fault.read_delay_periods = periods;
};

const nonlinear = (m: CausalModel) => {
  const quality = m.edges.find((e) => e.cause === 'feed_quality' && e.effect === 'reported_income');
  const ratio = m.edges.find((e) => e.cause === 'dti' && e.effect === 'decision');
  const queue = m.edges.find((e) => e.cause === 'queue_depth' && e.effect === 'kyc_ms');
  if (quality) Object.assign(quality, { kind: 'threshold', weight: 0.6, threshold: 0.8, sharpness: 0.03 });
  if (ratio) Object.assign(ratio, { kind: 'threshold', weight: 4.17, threshold: Math.log(0.42), sharpness: 0.05 });
  if (queue) Object.assign(queue, { kind: 'u_shape', weight: 0.02, center: 10 });
  const reported = m.nodes.find((n) => n.id === 'reported_income');
  const decision = m.nodes.find((n) => n.id === 'decision');
  if (reported) reported.base = -0.6;
  if (decision) decision.base = 3.76;
};

const sparse = (m: CausalModel) => {
  m.traffic = { profile: 'bursty' };
};

const dropout = (m: CausalModel) => {
  m.dropout = { attributes: ['credit.feed_quality', 'credit.feed_dependency'], base: 0.25, load_slope: 0.2 };
};

export const SUITE_ARMS: SuiteArm[] = [
  { id: 'control', title: 'The model as it is', traces: 2400, mutate: () => {} },
  { id: 'delay-1', title: 'Flows read a batch 1 period old', traces: 2400, mutate: delay(1) },
  { id: 'delay-2', title: 'Flows read a batch 2 periods old', traces: 2400, mutate: delay(2) },
  { id: 'nonlinear', title: 'Thresholds and a U shape', traces: 2400, mutate: nonlinear },
  { id: 'sparse', title: 'About 8 traces per period, with bursts', traces: 800, mutate: sparse },
  { id: 'dropout', title: 'Attributes dropped more often under load', traces: 2400, mutate: dropout },
  {
    id: 'combined',
    title: 'Delay 1, nonlinear, sparse and dropout together',
    traces: 800,
    mutate: (m) => {
      delay(1)(m);
      nonlinear(m);
      sparse(m);
      dropout(m);
    },
  },
  {
    id: 'inert',
    title: 'Negative control: the planted change has no effect',
    traces: 2400,
    negative: 'inert',
    mutate: (m) => {
      m.edges = m.edges.filter((e) => e.effect !== 'feed_quality');
    },
  },
  {
    id: 'shuffled',
    title: 'Negative control: every link between variables is broken',
    traces: 2400,
    negative: 'shuffled',
    mutate: (m) => {
      m.shuffle = true;
    },
  },
];

export function suiteScenario(base: Scenario, arm: SuiteArm, seed: number): Scenario {
  const model = structuredClone(base.causal_model ?? defaultCreditCausalModel());
  arm.mutate(model);
  const prefix = (base.name || 'suite').slice(0, 40);
  return {
    ...structuredClone(base),
    name: `${prefix}-${arm.id}`,
    template: 'credit',
    seed,
    causal_model: model,
    path_length: 4,
    fault: { type: 'poisoned_data', origin: 'tool:bureau_feed_sync', at: 'PT4H', blast_radius: base.fault.blast_radius },
    spans_per_trace: { min: 10, max: 15 },
    size: { ...base.size, traces: arm.traces, window: 'PT24H' },
    noise: { benign_errors: 0.03, decoys: 1, decoy_ids: ['risk_model_canary'] },
    signals: ['traces'],
    annotation_mode: 'blind',
    history: [],
  };
}

// ---------------------------------------------------------------------------
// The period table, aggregated as the platform does: mean of a number, rate of a category's level
// ---------------------------------------------------------------------------
type Row = Record<string, string | number>;

function attrValue(v: Record<string, unknown>): string | number | undefined {
  if (v.stringValue !== undefined) return String(v.stringValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  if (v.intValue !== undefined) return Number(v.intValue);
  if (v.boolValue !== undefined) return v.boolValue ? 1 : 0;
  return undefined;
}

/** One row per trace, `<component>.<attribute>`, with `_period` from the first start in the file. */
export function traceRows(tracesJsonl: string): Row[] {
  const raw: Array<{ start: number; row: Row }> = [];
  for (const line of tracesJsonl.split('\n')) {
    if (!line.trim()) continue;
    const row: Row = {};
    let start = Number.POSITIVE_INFINITY;
    for (const rs of JSON.parse(line).resourceSpans) {
      for (const ss of rs.scopeSpans) {
        for (const sp of ss.spans) {
          const comp = String(sp.name).trim().split(/\s+/)[0];
          const s = Number(BigInt(sp.startTimeUnixNano) / 1_000_000n);
          const e = Number(BigInt(sp.endTimeUnixNano) / 1_000_000n);
          start = Math.min(start, s);
          row[`${comp}.duration_ms`] = Number(row[`${comp}.duration_ms`] ?? 0) + (e - s);
          for (const a of sp.attributes ?? []) {
            const v = attrValue(a.value ?? {});
            if (v !== undefined) row[`${comp}.${a.key}`] = v;
          }
        }
      }
    }
    raw.push({ start, row });
  }
  const first = Math.min(...raw.map((r) => r.start));
  const origin = Math.floor(first / PERIOD_MS) * PERIOD_MS;
  return raw.map(({ start, row }) => ({ ...row, _period: Math.floor((start - origin) / PERIOD_MS) }));
}

export interface PeriodTable {
  columns: string[];
  values: number[][];
}

/** One column per family. A category becomes the rate of its most variable level. Gaps take the column mean. */
export function periodTable(rows: Row[], families: string[], rootFamily: string): PeriodTable {
  const periods = [...new Set(rows.map((r) => Number(r._period)))].sort((a, b) => a - b);
  const index = new Map(periods.map((p, i) => [p, i]));
  const counts = new Array<number>(periods.length).fill(0);
  rows.forEach((r) => {
    counts[index.get(Number(r._period)) as number] += 1;
  });
  const columns: string[] = [];
  const values: number[][] = [];
  const addColumn = (name: string, cells: Array<number | null>) => {
    const known = cells.filter((c): c is number => c !== null);
    if (known.length === 0) return;
    const mean = known.reduce((a, b) => a + b, 0) / known.length;
    columns.push(name);
    values.push(cells.map((c) => c ?? mean));
  };
  for (const family of families) {
    if (family === rootFamily) {
      addColumn(family, counts);
      continue;
    }
    const seen = rows.filter((r) => r[family] !== undefined);
    if (seen.length === 0) continue;
    if (typeof seen[0][family] === 'number') {
      const sum = new Array<number>(periods.length).fill(0);
      const n = new Array<number>(periods.length).fill(0);
      for (const r of seen) {
        const i = index.get(Number(r._period)) as number;
        sum[i] += Number(r[family]);
        n[i] += 1;
      }
      addColumn(family, sum.map((s, i) => (n[i] ? s / n[i] : null)));
      continue;
    }
    const levels = [...new Set(seen.map((r) => String(r[family])))].sort();
    let best: Array<number | null> | null = null;
    let bestVar = -1;
    for (const level of levels.slice(1)) {
      const hit = new Array<number>(periods.length).fill(0);
      const n = new Array<number>(periods.length).fill(0);
      for (const r of seen) {
        const i = index.get(Number(r._period)) as number;
        n[i] += 1;
        if (String(r[family]) === level) hit[i] += 1;
      }
      const cells = hit.map((h, i) => (n[i] ? h / n[i] : null));
      const known = cells.filter((c): c is number => c !== null);
      const m = known.reduce((a, b) => a + b, 0) / known.length;
      const variance = known.reduce((a, b) => a + (b - m) ** 2, 0);
      if (variance > bestVar) {
        bestVar = variance;
        best = cells;
      }
    }
    if (best) addColumn(family, best);
  }
  return { columns, values };
}

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sx += (x[i] - mx) ** 2;
    sy += (y[i] - my) ** 2;
  }
  return sx > 0 && sy > 0 ? sxy / Math.sqrt(sx * sy) : 0;
}

function ranks(x: number[]): number[] {
  const order = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(x.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j += 1;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return out;
}

/** Two-sided p for a standard normal (Abramowitz & Stegun 7.1.26). */
function normalP(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = (0.254829592 * t - 0.284496736 * t ** 2 + 1.421413741 * t ** 3 - 1.453152027 * t ** 4 + 1.061405429 * t ** 5) * Math.exp(-x * x);
  return Math.min(1, Math.max(0, erfc));
}

export interface BaselineResult {
  pairs: Array<[string, string]>;
  directed: Array<[string, string]>;
}

/** Correlation panel (RP-TST-005): Spearman, Benjamini-Hochberg at q = 0.01, no direction. */
export function correlationPanel(t: PeriodTable): BaselineResult {
  const n = t.values[0]?.length ?? 0;
  const r = t.values.map(ranks);
  const all: Array<{ a: number; b: number; p: number }> = [];
  for (let a = 0; a < r.length; a++) {
    for (let b = a + 1; b < r.length; b++) {
      const rho = Math.max(-0.999999, Math.min(0.999999, pearson(r[a], r[b])));
      all.push({ a, b, p: normalP(0.5 * Math.log((1 + rho) / (1 - rho)) * Math.sqrt(Math.max(1, n - 3) / 1.06)) });
    }
  }
  all.sort((x, y) => x.p - y.p);
  let cut = 0;
  all.forEach((x, i) => {
    if (x.p <= (ALPHA * (i + 1)) / all.length) cut = i + 1;
  });
  return { pairs: all.slice(0, cut).map((x) => [t.columns[x.a], t.columns[x.b]]), directed: [] };
}

function inverse(m: number[][]): number[][] | null {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-10) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

function combinations(items: number[], size: number): number[][] {
  if (size === 0) return [[]];
  const out: number[][] = [];
  items.forEach((item, i) => {
    for (const rest of combinations(items.slice(i + 1), size - 1)) out.push([item, ...rest]);
  });
  return out;
}

/** PC-stable with Fisher z, alpha 0.01, at most 3 conditioning variables, v-structures and Meek rules 1-2 (RP-TST-005). */
export function pcStable(t: PeriodTable): BaselineResult {
  const keep = t.values.map((v, i) => ({ v, i })).filter(({ v }) => new Set(v).size > 1);
  const names = keep.map((k) => t.columns[k.i]);
  const k = keep.length;
  const n = keep[0]?.v.length ?? 0;
  const C = keep.map((a) => keep.map((b) => pearson(a.v, b.v)));
  const independent = (i: number, j: number, S: number[]): boolean => {
    const idx = [i, j, ...S];
    const sub = idx.map((a) => idx.map((b) => C[a][b]));
    const P = inverse(sub);
    if (!P) return true;
    const r = Math.max(-0.999999, Math.min(0.999999, -P[0][1] / Math.sqrt(Math.abs(P[0][0] * P[1][1]))));
    return normalP(0.5 * Math.log((1 + r) / (1 - r)) * Math.sqrt(Math.max(1, n - S.length - 3))) > ALPHA;
  };
  const adj = Array.from({ length: k }, (_, i) => new Set(Array.from({ length: k }, (_v, j) => j).filter((j) => j !== i)));
  const sep = new Map<string, Set<number>>();
  const key = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  for (let size = 0; size <= MAX_COND; size++) {
    const snapshot = adj.map((s) => new Set(s));
    for (let i = 0; i < k; i++) {
      for (const j of snapshot[i]) {
        if (!adj[i].has(j)) continue;
        for (const S of combinations([...snapshot[i]].filter((x) => x !== j).sort((a, b) => a - b), size)) {
          if (independent(i, j, S)) {
            adj[i].delete(j);
            adj[j].delete(i);
            sep.set(key(i, j), new Set(S));
            break;
          }
        }
      }
    }
  }
  const dirs = new Set<string>();
  for (let c = 0; c < k; c++) {
    const around = [...adj[c]].sort((a, b) => a - b);
    for (let x = 0; x < around.length; x++) {
      for (let y = x + 1; y < around.length; y++) {
        const a = around[x];
        const b = around[y];
        if (!adj[a].has(b) && !sep.get(key(a, b))?.has(c)) {
          dirs.add(`${a}>${c}`);
          dirs.add(`${b}>${c}`);
        }
      }
    }
  }
  for (const d of [...dirs]) {
    const [a, b] = d.split('>');
    if (dirs.has(`${b}>${a}`)) {
      dirs.delete(d);
      dirs.delete(`${b}>${a}`);
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let x = 0; x < k; x++) {
      for (const y of adj[x]) {
        if (dirs.has(`${x}>${y}`) || dirs.has(`${y}>${x}`)) continue;
        const r1 = [...adj[x]].some((z) => dirs.has(`${z}>${x}`) && !adj[z].has(y));
        const r2 = [...adj[x]].some((z) => dirs.has(`${x}>${z}`) && dirs.has(`${z}>${y}`));
        if (r1 || r2) {
          dirs.add(`${x}>${y}`);
          changed = true;
        }
      }
    }
  }
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < k; i++) for (const j of adj[i]) if (i < j) pairs.push([names[i], names[j]]);
  const directed = [...dirs].map((d) => {
    const [a, b] = d.split('>').map(Number);
    return [names[a], names[b]] as [string, string];
  });
  return { pairs, directed };
}

// ---------------------------------------------------------------------------
// One scorer for the engine and the baselines (RP-TST-008)
// ---------------------------------------------------------------------------
export interface EdgeScore {
  recall: number;
  precision: number | null;
  f1: number;
  right: number;
  oriented: number;
  hits: number;
  total: number;
  reported: number;
  falsePairs: string[];
}

const unordered = (a: string, b: string) => [a, b].sort().join('|');

/** The core edges are the question; a definitional relation is real, so it is neither a hit nor a false finding. */
export function scoreEdges(key: VariableAnswerKey, pairs: Array<[string, string]>, directed: Array<[string, string]>): EdgeScore {
  const core = key.edges.filter((e) => !e.definitional);
  const truth = new Set(core.map((e) => unordered(e.cause, e.effect)));
  // Values computed from one another are real relations however many steps apart: connected through definitional edges.
  const group = new Map<string, string>();
  const find = (x: string): string => {
    const p = group.get(x) ?? x;
    return p === x ? x : find(p);
  };
  for (const e of key.edges.filter((d) => d.definitional)) group.set(find(e.cause), find(e.effect));
  const related = (a: string, b: string) => find(a) === find(b);
  const seen = new Set(pairs.map(([a, b]) => unordered(a, b)));
  const hits = [...seen].filter((p) => truth.has(p));
  const falsePairs = [...seen]
    .filter((p) => {
      const [a, b] = p.split('|');
      return !truth.has(p) && !related(a, b);
    })
    .sort();
  const reported = hits.length + falsePairs.length;
  const recall = truth.size ? hits.length / truth.size : 0;
  const precision = reported ? hits.length / reported : null;
  const right = new Set(core.map((e) => `${e.cause}>${e.effect}`));
  const oriented = directed.filter(([a, b]) => truth.has(unordered(a, b)));
  return {
    recall,
    precision,
    f1: precision && recall ? (2 * precision * recall) / (precision + recall) : 0,
    right: oriented.filter(([a, b]) => right.has(`${a}>${b}`)).length,
    oriented: oriented.length,
    hits: hits.length,
    total: truth.size,
    reported,
    falsePairs,
  };
}

const AGGREGATES = new Set(['mean', 'p50', 'p95', 'max', 'min', 'sum', 'rate', 'count', 'sd']);

/** The family an engine's variable belongs to: `x.y=z.rate` and `x.y.mean` are both `x.y`. */
export function familyOf(variable: string): string {
  const name = variable.split('=')[0];
  const dot = name.lastIndexOf('.');
  return dot > 0 && AGGREGATES.has(name.slice(dot + 1)) ? name.slice(0, dot) : name;
}

const MEASUREMENT = /^(episode\.|outcome_)|(_recorded|_expected)$/;

export interface EngineEdge {
  from: string;
  to: string;
  kind?: string;
  status?: string;
}

/** Published edges, on the key's names. The outcome is the key's target; a duplicate counts as the variable it copies. */
export function engineEdges(key: VariableAnswerKey, edges: EngineEdge[], variables: Array<{ name: string; verdict?: string | null }>): BaselineResult {
  const target = familyOf(key.target_outcome);
  const alias = new Map<string, string>([['outcome', target], ['loan_orchestrator.workflow.outcome', target]]);
  for (const v of variables) {
    const m = /^duplicate of (\S+)/.exec(v.verdict ?? '');
    if (!m) continue;
    const self = familyOf(v.name);
    const copied = familyOf(m[1]);
    if (copied === 'outcome') alias.set(self, target);
    else alias.set(copied, alias.get(copied) ?? self);
  }
  const known = new Set(key.edges.flatMap((e) => [e.cause, e.effect]));
  const name = (v: string) => {
    const f = familyOf(v);
    return alias.get(f) && (!known.has(f) || f === 'outcome') ? (alias.get(f) as string) : f;
  };
  const directed: Array<[string, string]> = [];
  for (const e of edges) {
    if (e.kind !== 'directed' || e.status !== 'promoted') continue;
    const [a, b] = [name(e.from), name(e.to)];
    if (a === b || MEASUREMENT.test(a) || MEASUREMENT.test(b)) continue;
    directed.push([a, b]);
  }
  return { pairs: directed, directed };
}

export interface ArmVerdict {
  outcome: 'holds' | 'weakened' | 'fails';
  versusPc: 'beats' | 'equal' | 'worse';
}

/** The rule of RP-TST-007, on means over an arm's seeds. */
export function judgeArm(engine: { recall: number; precision: number; f1: number; direction: number }, pc: { f1: number; direction: number | null }): ArmVerdict {
  const outcome = engine.recall >= 0.6 && engine.precision >= 0.8 && engine.direction >= 0.7
    ? 'holds'
    : engine.recall >= 0.3 && engine.precision >= 0.6
      ? 'weakened'
      : 'fails';
  const versusPc = engine.f1 >= pc.f1 + 0.05 && (pc.direction === null || engine.direction >= pc.direction)
    ? 'beats'
    : Math.abs(engine.f1 - pc.f1) <= 0.05
      ? 'equal'
      : 'worse';
  return { outcome, versusPc };
}

// ---------------------------------------------------------------------------
// Checks of the data (RP-TST-004)
// ---------------------------------------------------------------------------
export interface BundleCheck {
  name: string;
  passed: boolean;
  detail: string;
}

const ID_LIKE = /(\.id$|application_id|\.version$|_version$)/;

/** Everything an engine could analyse: numbers, and categories of at most 8 levels. Ids and versions are not variables. */
export function candidateFamilies(rows: Row[]): string[] {
  const levels = new Map<string, Set<string>>();
  const numeric = new Set<string>();
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (k === '_period' || ID_LIKE.test(k)) continue;
      if (typeof v === 'number') numeric.add(k);
      else {
        const s = levels.get(k) ?? new Set<string>();
        s.add(String(v));
        levels.set(k, s);
      }
    }
  }
  const categories = [...levels].filter(([, s]) => s.size > 1 && s.size <= 8).map(([k]) => k);
  return [...new Set([...numeric, ...categories])].sort();
}

export function baselineFamilies(key: VariableAnswerKey): string[] {
  const core = key.edges.filter((e) => !e.definitional).flatMap((e) => [e.cause, e.effect]);
  return [...new Set([...core, ...key.noise, ...(key.hidden ?? []).flatMap((h) => h.children)])].sort();
}

export function checkBundle(bundle: Bundle, arm: SuiteArm, table: PeriodTable, rows: Row[]): BundleCheck[] {
  const out: BundleCheck[] = [];
  const report = validateBundle(bundle);
  out.push({ name: 'level-1-and-2', passed: report.valid, detail: `${report.findings.filter((f) => f.severity === 'error').length} errors` });

  // A value the key states is computed from another may copy it. An undeclared duplicate is what the check is for.
  const declared = new Set((bundle.groundTruth.variable_answer_key?.edges ?? []).filter((e) => e.definitional).map((e) => unordered(e.cause, e.effect)));
  const dups: string[] = [];
  for (let a = 0; a < table.columns.length; a++) {
    for (let b = a + 1; b < table.columns.length; b++) {
      if (declared.has(unordered(table.columns[a], table.columns[b]))) continue;
      if (Math.abs(pearson(table.values[a], table.values[b])) >= DUPLICATE_R) dups.push(`${table.columns[a]}~${table.columns[b]}`);
    }
  }
  out.push({ name: 'no-duplicates', passed: dups.length === 0, detail: dups.join(', ') || 'none' });

  const key = bundle.groundTruth.variable_answer_key as VariableAnswerKey;
  const determined: string[] = [];
  for (const e of key.edges.filter((x) => !x.definitional)) {
    const pair = rows.filter((r) => typeof r[e.cause] === 'number' && typeof r[e.effect] === 'number');
    if (pair.length < 30) continue;
    const r = pearson(pair.map((x) => Number(x[e.cause])), pair.map((x) => Number(x[e.effect])));
    if (r * r >= DUPLICATE_R) determined.push(`${e.cause}>${e.effect}`);
  }
  out.push({ name: 'no-determined-edge', passed: determined.length === 0, detail: determined.join(', ') || 'none' });

  const effect = bundle.groundTruth.effect;
  if (arm.negative) {
    const zero = effect?.excess === 0 && bundle.groundTruth.root_cause === null;
    out.push({ name: 'replay-no-effect', passed: zero, detail: `excess ${effect?.excess}` });
  } else {
    const apart = Boolean(effect && effect.ci[0] > 0);
    out.push({ name: 'replay-effect', passed: apart, detail: `excess ${effect?.excess}, ci [${effect?.ci.join(', ')}]` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The suite
// ---------------------------------------------------------------------------
export interface SuiteBundleEntry {
  arm: string;
  seed: number;
  file: string;
  sha256: string;
  traces: number;
  affected: number;
  effect: Bundle['groundTruth']['effect'];
  checks: BundleCheck[];
  panel: EdgeScore;
  pc: EdgeScore;
}

export interface TestSuite {
  name: string;
  zipBytes: Uint8Array;
  files: Record<string, Uint8Array>;
  entries: SuiteBundleEntry[];
  passedChecks: boolean;
  panelPrecisionOnControl: number | null;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function expectations(entries: SuiteBundleEntry[], seeds: number[], panelOnControl: number | null, passed: boolean): string {
  const lines = [
    '# Expectations',
    '',
    'Written by Rootplant before any engine has run on these bundles. Change nothing here after a run.',
    '',
    '## What this suite can show',
    '',
    'A passing suite means the data could be decided and the engine did better than the baselines on it. It does not mean the engine works on real traffic.',
    '',
    'The causal model was written by people who may know the engine. An independent check, such as an external benchmark, is still needed.',
    '',
    '## Arms',
    '',
    '| Arm | What changes | Traces |',
    '|---|---|---|',
    ...SUITE_ARMS.map((a) => `| ${a.id} | ${a.title} | ${a.traces} |`),
    '',
    `Seeds: ${seeds.join(', ')}. Period: 900 s.`,
    '',
    '## Metrics',
    '',
    'Only published findings count. The same scorer is used for the engine and the baselines.',
    '',
    '- Recall: true pairs reported / all true pairs. Direction does not matter.',
    '- Precision: true pairs / all reported pairs. An edge that skips a step counts as false.',
    '- Direction: right direction / true pairs that have a direction.',
    '- F1: harmonic mean of recall and precision.',
    '- Values computed from other values, and span-duration relations, are real but not the question. They count neither way.',
    '',
    '## Decision rule, per arm, as means over the seeds',
    '',
    '- **Holds:** recall >= 0.6, precision >= 0.8 and direction >= 0.7.',
    '- **Weakened:** recall >= 0.3 and precision >= 0.6, without meeting the above.',
    '- **Fails:** otherwise.',
    '- **Beats PC:** F1 at least 0.05 higher and direction not lower. **Equal:** F1 within 0.05. **Worse:** otherwise.',
    '- Negative controls: the inert arm must not claim the planted change as a cause, and the shuffled arm must give no findings beyond the definitional ones.',
    '',
    '## State of the suite when written',
    '',
    `- Data checks: ${passed ? 'all passed' : 'FAILED. Results from this suite cannot be judged.'}`,
    `- Correlation panel's precision on the control: ${panelOnControl === null ? 'none' : panelOnControl.toFixed(2)} (must be at most 0.60, or the suite does not separate causation from correlation).`,
    '',
    '## Bundles',
    '',
    '| File | SHA-256 |',
    '|---|---|',
    ...entries.map((e) => `| ${e.file} | \`${e.sha256}\` |`),
    '',
  ];
  return lines.join('\n');
}

/** Builds the suite (RP-TST-001): the same scenario and seeds give the same bytes. */
export function buildTestSuite(base: Scenario, seeds: number[] = SUITE_SEEDS, onProgress?: (done: number, total: number, file: string) => void, generatorVersion = ROOTPLANT_VERSION): TestSuite {
  const entries: SuiteBundleEntry[] = [];
  const files: Record<string, Uint8Array> = {};
  const total = SUITE_ARMS.length * seeds.length;
  for (const arm of SUITE_ARMS) {
    for (const seed of seeds) {
      const scenario = suiteScenario(base, arm, seed);
      const bundle = generateBundle(scenario, seed, generatorVersion, { generatedAt: scenario.time_anchor, rootplantVersion: generatorVersion });
      const key = bundle.groundTruth.variable_answer_key as VariableAnswerKey;
      const rows = traceRows(bundle.files['traces.otlp.json']);
      const families = baselineFamilies(arm.negative === 'shuffled' ? modelKey(scenario) : key);
      const table = periodTable(rows, families, 'loan_orchestrator.requests');
      // The baselines see every candidate, as the engine does: picking the model's variables for them would leak the answer.
      const candidates = periodTable(rows, [...new Set([...candidateFamilies(rows), 'loan_orchestrator.requests'])].sort(), 'loan_orchestrator.requests');
      const panel = correlationPanel(candidates);
      const pc = pcStable(candidates);
      const zip = createBundleZip(bundle);
      const file = `bundles/${bundle.bundleName}`;
      files[file] = zip;
      entries.push({
        arm: arm.id,
        seed,
        file,
        sha256: sha256Hex(zip),
        traces: bundle.manifest.counts.flow_traces,
        affected: bundle.groundTruth.affected_trace_ids.length,
        effect: bundle.groundTruth.effect,
        checks: checkBundle(bundle, arm, table, rows),
        panel: scoreEdges(key, panel.pairs, panel.directed),
        pc: scoreEdges(key, pc.pairs, pc.directed),
      });
      onProgress?.(entries.length, total, file);
    }
  }
  const passed = entries.every((e) => e.checks.every((c) => c.passed));
  const control = entries.filter((e) => e.arm === 'control').map((e) => e.panel.precision).filter((p): p is number => p !== null);
  const panelOnControl = control.length ? mean(control) : null;
  const manifest = {
    suite_version: SUITE_VERSION,
    generator_version: generatorVersion,
    seeds,
    arms: SUITE_ARMS.map(({ id, title, traces, negative }) => ({ id, title, traces, negative: negative ?? null })),
    checks_passed: passed,
    panel_precision_on_control: panelOnControl,
    bundles: entries,
  };
  files['suite-manifest.json'] = strToU8(`${JSON.stringify(manifest, null, 2)}\n`);
  files['EXPECTATIONS.md'] = strToU8(expectations(entries, seeds, panelOnControl, passed));
  const name = `rootplant-tests-${(base.name || 'suite').slice(0, 40)}.zip`;
  const zipInput: Record<string, [Uint8Array, { level: 0; mtime: Date }]> = {};
  for (const [path, bytes] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    // Local parts, so the zip has the same bytes in every time zone (see FIXED_ZIP_MTIME in bundle.ts)
    zipInput[path] = [bytes, { level: 0, mtime: new Date(2020, 0, 1) }];
  }
  return { name, zipBytes: zipSync(zipInput), files, entries, passedChecks: passed, panelPrecisionOnControl: panelOnControl };
}

/** The variables of the unshuffled model: the baselines look at the same columns in the shuffled arm. */
function modelKey(scenario: Scenario): VariableAnswerKey {
  const model = scenario.causal_model as CausalModel;
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const family = (id: string) => {
    const n = byId.get(id);
    return n ? `${n.component}.${n.attribute}` : id;
  };
  const logged = (id: string) => byId.get(id)?.logged !== false;
  return {
    target_outcome: 'policy_agent.credit.decision=deny',
    variables: [],
    noise: [],
    edges: model.edges.filter((e) => logged(e.cause)).map((e) => ({ cause: family(e.cause), effect: family(e.effect), lag: 0 })),
  };
}
