/**
 * The scenario's causal model (RP-SCN-050..056, RP-GEN-060..066): values are computed from their causes, in causal
 * order, with noise at each step. Every noise term has its own named stream, so a replay without the fault uses the
 * same random numbers, and the difference between the two runs is the fault's measured effect.
 *
 * Pure and deterministic. The generator turns the values into spans; nothing here knows about OTLP.
 */

import { Xoshiro128StarStar } from './prng.ts';
import type { CausalEdge, CausalFault, CausalModel, CausalNode, GroundTruthEffect } from './types.ts';

export const PERIOD_MS = 900_000;
const BOOTSTRAP_ROUNDS = 200;
const LN = Math.log;

/** The credit template's model: a bad feed batch lowers income, which raises the debt ratio, which raises denials. */
export function defaultCreditCausalModel(): CausalModel {
  return {
    period_seconds: 900,
    report_outcome: true,
    absorbed_deviation: true,
    nodes: [
      { id: 'requests', component: 'loan_orchestrator', attribute: 'requests', scale: 'linear', base: 0, noise: 0, level: 'period', source: 'load' },
      { id: 'market_stress', component: 'intake_agent', attribute: 'market_stress', scale: 'linear', base: 0, noise: 0, level: 'period', logged: false, shock: { rho: 0.8, sd: 0.25 } },
      { id: 'thin_file', component: 'intake_agent', attribute: 'credit.thin_file', scale: 'bernoulli', base: -0.8, noise: 0, shock: { rho: 0.7, sd: 0.45 } },
      { id: 'declared_income', component: 'intake_agent', attribute: 'credit.declared_income', scale: 'log', base: LN(45000), noise: 0.25, round: 0 },
      { id: 'existing_debt', component: 'intake_agent', attribute: 'credit.existing_debt_payment', scale: 'log', base: LN(14000), noise: 0.25, round: 0 },
      { id: 'open_lines', component: 'bureau_agent', attribute: 'credit.open_credit_lines', scale: 'log', base: LN(3), noise: 0.3, round: 0 },
      { id: 'bureau_score', component: 'bureau_agent', attribute: 'credit.bureau_score', scale: 'linear', base: 720, noise: 30, round: 0 },
      { id: 'feed_error_rate', component: 'bureau_feed_sync', attribute: 'credit.feed_error_rate', scale: 'linear', base: 0, noise: 0.03, level: 'sync', min: 0, round: 4 },
      { id: 'feed_dependency', component: 'bureau_fetch', attribute: 'credit.feed_dependency', scale: 'linear', base: 0.25, noise: 0.12, min: 0, max: 1, round: 4 },
      { id: 'feed_quality', component: 'bureau_fetch', attribute: 'credit.feed_quality', scale: 'linear', base: 1, noise: 0.05, min: 0, max: 1.2, round: 4 },
      { id: 'reported_income', component: 'bureau_fetch', attribute: 'credit.reported_income', scale: 'log', base: -0.75, noise: 0.05, round: 0 },
      { id: 'verified_income', component: 'income_agent', attribute: 'credit.verified_monthly_income', scale: 'log', base: 0, noise: 0.03, round: 0 },
      { id: 'dti', component: 'affordability_agent', attribute: 'credit.dti_ratio', scale: 'log', base: 0, noise: 0.05, round: 4 },
      { id: 'risk_score', component: 'risk_agent', attribute: 'credit.risk_score', scale: 'linear', base: 350, noise: 15, round: 0 },
      { id: 'decision', component: 'policy_agent', attribute: 'credit.decision', scale: 'bernoulli', base: 8.3, noise: 0 },
      { id: 'queue_depth', component: 'loan_orchestrator', attribute: 'credit.queue_depth', scale: 'linear', base: 0, noise: 6, min: 0, round: 2 },
      { id: 'kyc_ms', component: 'kyc_agent', attribute: 'duration_ms', scale: 'log', base: LN(260), noise: 0.2, min: 120, round: 0 },
      { id: 'policy_ms', component: 'policy_agent', attribute: 'duration_ms', scale: 'log', base: LN(220), noise: 0.2, min: 120, round: 0 },
      // an effect of the decision, not a cause: a denial is followed up (a letter, a window to appeal). It moves with the outcome
      // more than most causes do, and a method that ranks by correlation names it (specs/causal-world-plan.md, step 4).
      { id: 'follow_up_minutes', component: 'loan_orchestrator', attribute: 'credit.follow_up_minutes', scale: 'linear', base: 4, noise: 4, min: 0, round: 1 },
    ],
    edges: [
      { cause: 'thin_file', effect: 'feed_dependency', weight: 0.45, kind: 'linear' },
      { cause: 'feed_error_rate', effect: 'feed_quality', weight: -1.6, kind: 'interaction', with: 'feed_dependency' },
      { cause: 'feed_quality', effect: 'reported_income', weight: 0.75, kind: 'linear' },
      { cause: 'declared_income', effect: 'reported_income', weight: 1, kind: 'linear' },
      { cause: 'reported_income', effect: 'verified_income', weight: 0.67, kind: 'linear' },
      { cause: 'declared_income', effect: 'verified_income', weight: 0.33, kind: 'linear' },
      { cause: 'market_stress', effect: 'existing_debt', weight: 0.35, kind: 'linear' },
      { cause: 'market_stress', effect: 'open_lines', weight: 0.35, kind: 'linear' },
      { cause: 'existing_debt', effect: 'dti', weight: 1, kind: 'linear' },
      { cause: 'verified_income', effect: 'dti', weight: -1, kind: 'linear' },
      { cause: 'dti', effect: 'risk_score', weight: -60, kind: 'linear' },
      { cause: 'bureau_score', effect: 'risk_score', weight: 0.5, kind: 'linear' },
      { cause: 'dti', effect: 'decision', weight: 2.6, kind: 'linear' },
      { cause: 'risk_score', effect: 'decision', weight: -0.008, kind: 'linear' },
      { cause: 'requests', effect: 'queue_depth', weight: 10, kind: 'linear' },
      { cause: 'queue_depth', effect: 'kyc_ms', weight: 0.06, kind: 'linear' },
      { cause: 'queue_depth', effect: 'policy_ms', weight: 0.05, kind: 'linear' },
      { cause: 'decision', effect: 'follow_up_minutes', weight: 5, kind: 'linear' },
    ],
    fault: { node: 'feed_error_rate', weight: 0.6, shape: 'intermittent', on_periods: [3, 8], off_periods: [6, 14], severity: [0.5, 1], read_delay_periods: 0 },
  };
}

export function nodeFamily(n: CausalNode): string {
  return `${n.component}.${n.attribute}`;
}

/** The causes an edge really has: an interaction's second cause counts (RP-GEN-064). */
export function edgeCauses(e: CausalEdge): string[] {
  return e.kind === 'interaction' && e.with ? [e.cause, e.with] : [e.cause];
}

/** Semantic checks JSON Schema cannot express: known ids, order, no cycles (RP-SCN-052). Returns the problems. */
export function causalModelProblems(model: CausalModel): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const n of model.nodes) {
    if (ids.has(n.id)) out.push(`Node "${n.id}" is defined twice.`);
    ids.add(n.id);
  }
  const parents = new Map<string, Set<string>>();
  for (const e of model.edges) {
    for (const c of [...edgeCauses(e), e.effect]) {
      if (!ids.has(c)) out.push(`Edge ${e.cause} -> ${e.effect} names an unknown node "${c}".`);
    }
    if (e.kind === 'interaction' && !e.with) out.push(`Interaction edge ${e.cause} -> ${e.effect} needs "with".`);
    const set = parents.get(e.effect) ?? new Set<string>();
    edgeCauses(e).forEach((c) => set.add(c));
    parents.set(e.effect, set);
  }
  if (!ids.has(model.fault.node)) out.push(`The fault acts on an unknown node "${model.fault.node}".`);
  out.push(...interventionProblems(model, parents));
  const state = new Map<string, 1 | 2>();
  const visit = (id: string): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      out.push(`The model has a cycle through "${id}".`);
      return;
    }
    state.set(id, 1);
    for (const p of parents.get(id) ?? []) visit(p);
    state.set(id, 2);
  };
  ids.forEach(visit);
  return out;
}

/** The checks of an intervention's kind, edge, conditions and share (specs/causal-world-plan.md, section 3). */
function interventionProblems(model: CausalModel, parents: Map<string, Set<string>>): string[] {
  const out: string[] = [];
  const f = model.fault;
  const kind = f.kind ?? 'shift';
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const target = byId.get(f.node);
  // the nodes that a node depends on, directly or not
  const ancestors = (id: string, seen = new Set<string>()): Set<string> => {
    for (const p of parents.get(id) ?? []) {
      if (!seen.has(p)) {
        seen.add(p);
        ancestors(p, seen);
      }
    }
    return seen;
  };
  if (kind === 'rewire' || kind === 'drop' || kind === 'stale') {
    const e = f.edge ? model.edges.find((x) => x.cause === f.edge?.cause && x.effect === f.edge?.effect) : undefined;
    if (!e) out.push(`A ${kind} needs "edge", an edge of the model.`);
    else if (e.effect !== f.node) out.push(`A ${kind} acts on the effect of its edge: "node" must be "${e.effect}".`);
    if (kind === 'rewire' && f.to !== undefined) {
      if (!byId.has(f.to)) out.push(`A rewire reads an unknown node "${f.to}".`);
      else if (f.to === f.node || ancestors(f.to).has(f.node)) out.push(`A rewire cannot read "${f.to}", which depends on "${f.node}".`);
    }
    if (kind === 'stale' && f.lag !== undefined && (!Number.isInteger(f.lag) || f.lag < 1)) out.push('A stale read needs a "lag" of 1 or more.');
  } else if (f.edge || f.to !== undefined || f.fallback !== undefined || f.lag !== undefined) {
    out.push(`A ${kind} acts on a node, not on an edge: leave out "edge", "to", "fallback" and "lag".`);
  }
  if (kind === 'repeat' && f.factor !== undefined && !(f.factor > 0)) out.push('A repeat needs a "factor" above 0.');
  const onSync = target?.level === 'sync' || target?.level === 'period';
  if (onSync && (kind !== 'shift' || f.share !== undefined || (f.when ?? []).length)) {
    out.push(`The fault on "${f.node}", a node of the sync runs or the periods, can only be a shift without "share" or "when".`);
  }
  if (f.share !== undefined && !(f.share > 0 && f.share <= 1)) out.push('"share" must be above 0 and at most 1.');
  for (const c of f.when ?? []) {
    if (!byId.has(c.node)) out.push(`A condition names an unknown node "${c.node}".`);
    // a condition is computed before the fault's node (causalOrder), so it must not depend on it
    else if (c.node === f.node || ancestors(c.node).has(f.node)) out.push(`A condition on "${c.node}" cannot depend on "${f.node}", the node the fault acts on.`);
  }
  return out;
}

function causalOrder(model: CausalModel): CausalNode[] {
  const parents = new Map<string, string[]>();
  for (const e of model.edges) parents.set(e.effect, [...(parents.get(e.effect) ?? []), ...edgeCauses(e)]);
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const done = new Set<string>();
  const out: CausalNode[] = [];
  const visit = (id: string): void => {
    if (done.has(id)) return;
    done.add(id);
    for (const p of parents.get(id) ?? []) visit(p);
    const node = byId.get(id);
    if (node) out.push(node);
  };
  // the fault's conditions first, so that they are known when the fault's node is computed; without conditions the order is as before
  (model.fault.when ?? []).forEach((c) => visit(c.node));
  model.nodes.forEach((n) => visit(n.id));
  return out;
}

/** The nodes on a directed path from `from` to `to`, both included, in causal order: the chain a fault of `from` can take. */
export function nodesBetween(model: CausalModel, from: string, to: string): CausalNode[] {
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const e of model.edges) {
    for (const c of edgeCauses(e)) {
      children.set(c, [...(children.get(c) ?? []), e.effect]);
      parents.set(e.effect, [...(parents.get(e.effect) ?? []), c]);
    }
  }
  const reach = (start: string, next: Map<string, string[]>): Set<string> => {
    const seen = new Set<string>([start]);
    const stack = [start];
    while (stack.length > 0) {
      for (const m of next.get(stack.pop() as string) ?? []) {
        if (seen.has(m)) continue;
        seen.add(m);
        stack.push(m);
      }
    }
    return seen;
  };
  const down = reach(from, children);
  const up = reach(to, parents);
  return causalOrder(model).filter((n) => down.has(n.id) && up.has(n.id));
}

function normal(g: Xoshiro128StarStar): number {
  const u = Math.max(1e-12, g.nextFloat());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * g.nextFloat());
}

/** Marsaglia-Tsang, for bursty traffic. */
function gamma(g: Xoshiro128StarStar, shape: number): number {
  if (shape < 1) return gamma(g, shape + 1) * Math.max(1e-12, g.nextFloat()) ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(g);
    const v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(Math.max(1e-12, g.nextFloat())) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

function ar1(seed: number, label: string, n: number, rho: number, sd: number): number[] {
  const g = Xoshiro128StarStar.fromSeedAndLabel(seed, label);
  const out = new Array<number>(n).fill(0);
  for (let t = 1; t < n; t++) out[t] = rho * out[t - 1] + sd * normal(g);
  return out;
}

function draws(seed: number, label: string, n: number, kind: 'normal' | 'uniform'): Float64Array {
  const g = Xoshiro128StarStar.fromSeedAndLabel(seed, label);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = kind === 'normal' ? normal(g) : g.nextFloat();
  return out;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function clip(v: number, n: CausalNode): number {
  let x = v;
  if (n.min !== undefined) x = Math.max(n.min, x);
  if (n.max !== undefined) x = Math.min(n.max, x);
  return x;
}

function round(v: number, digits: number | undefined): number {
  if (digits === undefined) return v;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Fault severity per period: 0 before `fault.at`, then windows by shape (RP-SCN-053). Independent of the replay. */
export function faultSeverity(fault: CausalFault, seed: number, periods: number, firstPeriod: number): number[] {
  const g = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cm:fault');
  const out = new Array<number>(periods).fill(0);
  const between = (r: [number, number] | undefined, fallback: [number, number]) => {
    const [lo, hi] = r ?? fallback;
    return g.nextRange(lo, hi);
  };
  const severity = () => between(fault.severity, [1, 1]);
  if (fault.shape === 'step') {
    const s = severity();
    for (let t = firstPeriod; t < periods; t++) out[t] = s;
    return out;
  }
  let t = firstPeriod;
  while (t < periods) {
    const d = Math.max(1, Math.round(between(fault.on_periods, [3, 8])));
    const s = severity();
    for (let k = t; k < Math.min(periods, t + d); k++) out[k] = s;
    t += d + Math.max(1, Math.round(between(fault.off_periods, [6, 14])));
  }
  return out;
}

/** Periods in which the absorbed format change runs (RP-GEN-066). Its own windows, not the fault's. */
export function absorbedWindows(seed: number, periods: number): boolean[] {
  const g = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cm:absorbed');
  const out = new Array<boolean>(periods).fill(false);
  let t = Math.round(g.nextRange(8, 20));
  while (t < periods) {
    const d = Math.round(g.nextRange(3, 8));
    for (let k = t; k < Math.min(periods, t + d); k++) out[k] = true;
    t += d + Math.round(g.nextRange(8, 20));
  }
  return out;
}

/** Flow start times: exactly `traces` of them, shared out over the periods by the traffic profile (RP-SCN-054). */
export function flowOffsets(model: CausalModel, seed: number, traces: number, windowMs: number): number[] {
  const periods = Math.max(1, Math.floor(windowMs / PERIOD_MS));
  const profile = model.traffic?.profile ?? 'diurnal';
  const load = ar1(seed, 'cm:load', periods, 0.6, 0.12);
  const burstPrng = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cm:burst');
  const weights = load.map((a, p) => {
    const day = profile === 'flat' ? 0 : 0.3 * Math.sin((2 * Math.PI * p) / 96);
    return Math.exp(day + a) * (profile === 'bursty' ? gamma(burstPrng, 0.5) * 2 : 1);
  });
  const total = weights.reduce((s, w) => s + w, 0);
  const place = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cm:place');
  const out: number[] = [];
  let p = 0;
  let cum = weights[0] / total;
  for (let i = 0; i < traces; i++) {
    const u = (i + 0.5) / traces;
    while (u > cum && p < periods - 1) {
      p += 1;
      cum += weights[p] / total;
    }
    const ms = p * PERIOD_MS + place.nextFloat() * PERIOD_MS * 0.97;
    out.push(Math.round(Math.min(windowMs - 25_000, Math.max(30_000, ms))));
  }
  return out.sort((a, b) => a - b);
}

export interface CausalRun {
  /** Values by node id, in the unit the telemetry shows. Index: flow trace. */
  values: Record<string, Float64Array>;
  /** Values on the sync runs, by node id. Index: sync run. */
  syncValues: Record<string, Float64Array>;
  /** P(target outcome) per trace. */
  probability: Float64Array;
  twinProbability: Float64Array;
  /** The replay's values by node id: what each flow would have shown without the fault (RP-GEN-061). */
  twinValues: Record<string, Float64Array>;
  /** The replay's values on the sync runs. */
  twinSyncValues: Record<string, Float64Array>;
  /** Traces whose decision differs from the replay (RP-GEN-061). */
  flipped: number[];
  effect: GroundTruthEffect;
  dropped: Array<Set<string>>;
}

interface EvalInput {
  model: CausalModel;
  seed: number;
  /** Severity per sync run, read by the fault's node. */
  runSeverity: number[];
  /** Period of each trace, and of each run. */
  tracePeriod: number[];
  /** Index of the sync run each trace read. */
  traceRun: number[];
  periods: number;
  outcomeNode: string;
  /**
   * The runs of each other sync flow, by the component of its nodes: how many there are, and which one each trace read.
   * A sync node of a component not named here reads the runs of `runSeverity` and `traceRun`: the fault's own clock.
   */
  syncClocks?: Record<string, { runs: number; traceRun: number[] }>;
}

/** One pass over the model. `scale` is the fault's size: 1 in the world, 0 in the replay. */
function pass(input: EvalInput, scale: number): { raw: Record<string, Float64Array>; shown: Record<string, Float64Array>; syncShown: Record<string, Float64Array>; probability: Float64Array } {
  const { model, seed, runSeverity, tracePeriod, traceRun, periods, outcomeNode } = input;
  const n = tracePeriod.length;
  const runs = runSeverity.length;
  const counts = new Array<number>(periods).fill(0);
  tracePeriod.forEach((p) => {
    counts[p] += 1;
  });
  const meanCount = Math.max(1e-9, n / Math.max(1, periods));
  const incoming = new Map<string, CausalEdge[]>();
  for (const e of model.edges) incoming.set(e.effect, [...(incoming.get(e.effect) ?? []), e]);

  const raw: Record<string, Float64Array> = {};
  const rawSync: Record<string, Float64Array> = {};
  const rawPeriod: Record<string, Float64Array> = {};
  const shown: Record<string, Float64Array> = {};
  const syncShown: Record<string, Float64Array> = {};
  let probability = new Float64Array(n);

  /** A parent's value on the working scale, for trace i; `lag` reads it that many traces, runs or periods earlier. */
  const clockOf = (n: CausalNode) => input.syncClocks?.[n.component] ?? { runs, traceRun };
  const syncRunOf: Record<string, number[]> = {};
  const parentAt = (id: string, i: number, lag = 0): number => {
    if (rawPeriod[id]) return rawPeriod[id][Math.max(0, tracePeriod[i] - lag)];
    if (rawSync[id]) return rawSync[id][Math.max(0, syncRunOf[id][i] - lag)];
    return raw[id][Math.max(0, i - lag)];
  };
  /** A node's shown value for trace i: what a condition of the fault is judged on. */
  const shownAt = (id: string, i: number): number => {
    if (rawPeriod[id]) return rawPeriod[id][tracePeriod[i]];
    if (syncShown[id]) return syncShown[id][syncRunOf[id][i]];
    return shown[id][i];
  };

  // The intervention (specs/causal-world-plan.md, section 3). Its own streams, so that a model without a share draws nothing new.
  const fault = model.fault;
  const kind = fault.kind ?? 'shift';
  const shareU = fault.share !== undefined ? draws(seed, 'cm:share', n, 'uniform') : null;
  const severityAt = (i: number): number => runSeverity[traceRun[i]] ?? 0;
  const holds = (i: number): boolean =>
    (fault.when ?? []).every((c) => {
      const v = shownAt(c.node, i);
      return (c.above === undefined || v > c.above) && (c.below === undefined || v < c.below) && (c.equals === undefined || v === c.equals);
    });
  /** Whether the intervention acts on flow i in this pass: never in the replay. */
  const activeAt = (i: number): boolean => scale > 0 && severityAt(i) > 0 && (!shareU || shareU[i] < (fault.share as number)) && holds(i);
  const onEdge = (e: CausalEdge): boolean => Boolean(fault.edge) && e.cause === fault.edge?.cause && e.effect === fault.edge?.effect;

  const term = (e: CausalEdge, i: number): number => {
    let z = parentAt(e.cause, i);
    if (kind !== 'shift' && kind !== 'repeat' && onEdge(e) && activeAt(i)) {
      if (kind === 'rewire') {
        if (fault.to === undefined) return 0;
        z = parentAt(fault.to, i);
      } else if (kind === 'drop') z = fault.fallback ?? 0;
      else if (kind === 'stale') z = parentAt(e.cause, i, fault.lag ?? 1);
    }
    if (e.kind === 'threshold') return e.weight * sigmoid((z - (e.threshold ?? 0)) / (e.sharpness ?? 0.05));
    if (e.kind === 'u_shape') return e.weight * (z - (e.center ?? 0)) ** 2;
    if (e.kind === 'interaction') return e.weight * z * parentAt(e.with as string, i);
    return e.weight * z;
  };

  for (const node of causalOrder(model)) {
    const edges = incoming.get(node.id) ?? [];
    if (node.level === 'period') {
      const shock = node.shock ? ar1(seed, `cm:shock:${node.id}`, periods, node.shock.rho, node.shock.sd) : null;
      const v = new Float64Array(periods);
      for (let p = 0; p < periods; p++) {
        // Load is on a log scale: a burst must not make the queue, and with it every latency, explode together.
        v[p] = node.source === 'load' ? Math.log1p(counts[p]) / Math.log1p(meanCount) : node.base + (shock ? shock[p] : 0);
      }
      rawPeriod[node.id] = v;
      continue;
    }
    if (node.level === 'sync') {
      const clock = clockOf(node);
      syncRunOf[node.id] = clock.traceRun;
      const noise = draws(seed, `cm:noise:${node.id}`, clock.runs, 'normal');
      const v = new Float64Array(clock.runs);
      for (let r = 0; r < clock.runs; r++) {
        const fault = model.fault.node === node.id && kind === 'shift' ? model.fault.weight * runSeverity[r] * scale : 0;
        v[r] = clip(Math.abs(node.base + fault + node.noise * noise[r]), node);
      }
      rawSync[node.id] = v;
      syncShown[node.id] = v.map((x) => round(x, node.round));
      continue;
    }
    const noise = node.noise > 0 ? draws(seed, `cm:noise:${node.id}`, n, 'normal') : null;
    const shock = node.shock ? ar1(seed, `cm:shock:${node.id}`, periods, node.shock.rho, node.shock.sd) : null;
    const u = node.scale === 'bernoulli' ? draws(seed, `cm:u:${node.id}`, n, 'uniform') : null;
    const r = new Float64Array(n);
    const s = new Float64Array(n);
    const p = new Float64Array(n);
    const target = fault.node === node.id && (kind === 'shift' || kind === 'repeat');
    for (let i = 0; i < n; i++) {
      let x = node.base + (noise ? node.noise * noise[i] : 0) + (shock ? shock[tracePeriod[i]] : 0);
      for (const e of edges) x += term(e, i);
      // a shift or a repeat on a node of the flows: before the node's scale is applied, as the sync node's shift is
      if (target && activeAt(i)) {
        if (kind === 'shift') x += fault.weight * severityAt(i);
        else if (node.scale === 'linear') x *= fault.factor ?? 2;
        else x += Math.log(fault.factor ?? 2);
      }
      if (node.scale === 'bernoulli') {
        p[i] = sigmoid(x);
        r[i] = (u as Float64Array)[i] < p[i] ? 1 : 0;
        s[i] = r[i];
      } else if (node.scale === 'log') {
        s[i] = round(clip(Math.exp(x), node), node.round);
        r[i] = x;
      } else {
        r[i] = clip(x, node);
        s[i] = round(r[i], node.round);
      }
    }
    raw[node.id] = r;
    shown[node.id] = s;
    if (node.id === outcomeNode) probability = p;
  }
  return { raw, shown, syncShown, probability };
}

function bootstrapInterval(diff: Float64Array, seed: number): [number, number] {
  const n = diff.length;
  if (n === 0) return [0, 0];
  const g = Xoshiro128StarStar.fromSeedAndLabel(seed, 'cm:bootstrap');
  const means: number[] = [];
  for (let b = 0; b < BOOTSTRAP_ROUNDS; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += diff[Math.floor(g.nextFloat() * n)];
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(BOOTSTRAP_ROUNDS * 0.025)], means[Math.floor(BOOTSTRAP_ROUNDS * 0.975)]];
}

/** The world and its replay (RP-GEN-060..063). `disableFault` returns the replay as the emitted values. */
export function evaluateCausalModel(input: EvalInput, disableFault: boolean, outcomeKey: string, twinSeed: number): CausalRun {
  const { model, seed, tracePeriod } = input;
  const world = pass(input, 1);
  const twin = pass(input, 0);
  const n = tracePeriod.length;
  const outcome = input.outcomeNode;
  const flipped: number[] = [];
  const diff = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    diff[i] = world.probability[i] - twin.probability[i];
    if (world.shown[outcome][i] !== twin.shown[outcome][i]) flipped.push(i);
  }
  const shuffled = Boolean(model.shuffle);
  const shown = disableFault ? twin.shown : world.shown;
  const values: Record<string, Float64Array> = {};
  for (const [id, v] of Object.entries(shown)) {
    if (!shuffled) {
      values[id] = v;
      continue;
    }
    // Negative control: each variable keeps its distribution, and every link between variables is broken.
    const g = Xoshiro128StarStar.fromSeedAndLabel(seed, `cm:shuffle:${id}`);
    const c = Float64Array.from(v);
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(g.nextFloat() * (i + 1));
      const t = c[i];
      c[i] = c[j];
      c[j] = t;
    }
    values[id] = c;
  }
  const dropped: Array<Set<string>> = Array.from({ length: n }, () => new Set<string>());
  if (model.dropout) {
    const { attributes, base, load_slope: slope } = model.dropout;
    const counts = new Array<number>(input.periods).fill(0);
    tracePeriod.forEach((p) => {
      counts[p] += 1;
    });
    const mean = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length);
    const sd = Math.max(1, Math.sqrt(counts.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, counts.length)));
    const u = draws(seed, 'cm:dropout', n, 'uniform');
    for (let i = 0; i < n; i++) {
      const z = (counts[tracePeriod[i]] - mean) / sd;
      if (u[i] < Math.min(0.45, Math.max(0.1, base + slope * z))) attributes.forEach((a) => dropped[i].add(a));
    }
  }
  const noEffect = shuffled || disableFault;
  const excess = noEffect ? 0 : diff.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const ci: [number, number] = noEffect ? [0, 0] : bootstrapInterval(diff, seed);
  return {
    values,
    syncValues: disableFault ? twin.syncShown : world.syncShown,
    probability: disableFault ? twin.probability : world.probability,
    twinProbability: twin.probability,
    twinValues: twin.shown,
    twinSyncValues: twin.syncShown,
    flipped: noEffect ? [] : flipped,
    effect: {
      outcome: outcomeKey,
      affected_share: noEffect ? 0 : flipped.length / Math.max(1, n),
      excess: Number(excess.toFixed(6)),
      ci: [Number(ci[0].toFixed(6)), Number(ci[1].toFixed(6))],
      twin_seed: twinSeed,
    },
    dropped,
  };
}
