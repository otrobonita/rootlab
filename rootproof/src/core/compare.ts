/**
 * Compares scorecards of one set (spec §7, RF-001..006, RF-011, RF-012). Only scorecards scored by the same rules on the
 * same bundles are laid side by side. A figure is never ranked by its share alone: tools whose 95 % intervals overlap,
 * directly or through another tool, share a tier, and a tier has names and no rank number.
 *
 * Pure, like the scorer: it reads the scorecards it is given and returns the comparison.
 */

import { canonicalJson } from './canonical-json.ts';
import { mdText, shareText } from './markdown.ts';
import type { Named, Scorecard, Share, Validators } from './types.ts';
import { r4 } from './wilson.ts';

export const COMPARISON_VERSION = '0.2';

export class CompareError extends Error {
  readonly code: 'invalid_scorecard' | 'incompatible_scorecards';
  readonly subject: string | null;

  constructor(code: 'invalid_scorecard' | 'incompatible_scorecards', message: string, subject: string | null = null) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}

/**
 * The figures compared, each with the direction that is better. MRR has no interval, so it is shown but never tiered. Nor is
 * on the path: it says where a tool points when it does not name the cause, and a tool that always names the cause has 0.
 */
export const COMPARED = [
  { key: 'ac_at_1', title: 'AC@1', better: 'higher' },
  { key: 'ac_at_3', title: 'AC@3', better: 'higher' },
  { key: 'service_ac_at_1', title: 'Service AC@1', better: 'higher' },
  { key: 'service_ac_at_3', title: 'Service AC@3', better: 'higher' },
  { key: 'on_the_path', title: 'On the path', better: 'neither' },
  { key: 'misled', title: 'Misled', better: 'lower' },
  { key: 'nothing_found', title: 'Nothing found', better: 'lower' },
  { key: 'error', title: 'Error', better: 'lower' },
  { key: 'false_alarms', title: 'False alarms', better: 'lower' },
] as const;
export type ComparedKey = (typeof COMPARED)[number]['key'];

export interface Tier {
  /** Labels of the scorecards in the tier, sorted by text. */
  labels: string[];
  /** True when the tier holds more than one scorecard: their intervals overlap, so none is above another. */
  overlapping: boolean;
}

export interface FigureComparison {
  better: 'higher' | 'lower' | 'neither';
  shares: Record<string, Share>;
  /** Tiers from the better end; scorecards with no figure (n = 0) are in none, and a figure without a better end has none. */
  tiers: Tier[];
}

export interface VersionStep {
  from: string;
  to: string;
  /** The change in share, later minus earlier, or null where either has no figure. */
  deltas: Record<ComparedKey, number | null>;
}

export interface Comparison {
  comparison_version: string;
  scoring_version: string;
  bundles_sha256: string;
  dataset: { name: string | null; kind: string };
  generator_versions: string[];
  scorecards: Array<{ label: string; tool: Named; adapter: Named | null; scorer: Named }>;
  mrr: Record<string, number | null>;
  figures: Record<ComparedKey, FigureComparison>;
  /** For every tool with more than one version here: each version against the one before it. */
  versions: Array<{ tool: string; steps: VersionStep[] }>;
}

export interface CompareResult {
  comparison: Comparison;
  json: string;
  markdown: string;
}

/** Compares two versions as people write them: digit runs by number, the rest by text. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.match(/\d+|\D+/g) ?? [];
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null && nx !== ny) return nx - ny;
    if ((nx === null || ny === null) && x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function shareOf(card: Scorecard, key: ComparedKey): Share {
  if (key === 'false_alarms') return card.totals.negative_controls.all.false_alarms;
  return card.totals.with_cause[key];
}

/**
 * Tiers of overlapping intervals (RF-011): the connected groups of the graph in which two scorecards are joined when their
 * intervals overlap, touching ends included. Sorted from the better end.
 */
export function tiers(shares: Record<string, Share>, better: 'higher' | 'lower'): Tier[] {
  const items = Object.entries(shares)
    .filter((e): e is [string, NonNullable<Share>] => e[1] !== null)
    .map(([label, s]) => ({ label, lo: s.wilson_95[0], hi: s.wilson_95[1] }))
    .sort((a, b) => a.lo - b.lo || a.hi - b.hi || (a.label < b.label ? -1 : 1));
  // on a line, the connected groups of overlapping intervals are the runs of a sweep by lower bound
  const groups: Array<{ labels: string[]; lo: number; hi: number }> = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && item.lo <= last.hi) {
      last.labels.push(item.label);
      last.hi = Math.max(last.hi, item.hi);
    } else {
      groups.push({ labels: [item.label], lo: item.lo, hi: item.hi });
    }
  }
  if (better === 'higher') groups.reverse();
  return groups.map((g) => ({ labels: [...g.labels].sort(), overlapping: g.labels.length > 1 }));
}

/** Compares scorecards; `files` name them in errors. Throws a `CompareError` when they cannot be laid side by side. */
export function compare(inputs: Array<{ file: string; value: unknown }>, validators: Validators): CompareResult {
  if (inputs.length < 2) throw new CompareError('incompatible_scorecards', 'A comparison needs two scorecards or more.');
  // RF-012 first: a scorecard of other rules is not valid against this schema, and the error should say why
  const versionOf = (v: unknown) =>
    typeof v === 'object' && v !== null && typeof (v as { scoring_version?: unknown }).scoring_version === 'string'
      ? (v as { scoring_version: string }).scoring_version
      : null;
  const firstVersion = versionOf(inputs[0]!.value);
  for (const input of inputs.slice(1)) {
    const version = versionOf(input.value);
    if (firstVersion !== null && version !== null && version !== firstVersion) {
      throw new CompareError(
        'incompatible_scorecards',
        `scoring_version differs: ${firstVersion} in ${inputs[0]!.file}, ${version} in ${input.file}. Scorecards are compared only on one set scored by one version of the rules.`,
        input.file,
      );
    }
  }
  const cards: Array<{ file: string; card: Scorecard }> = [];
  for (const input of inputs) {
    if (!validators.scorecard(input.value)) {
      const first = validators.scorecard.errors?.[0];
      throw new CompareError(
        'invalid_scorecard',
        `It is not valid against scorecard.schema.json${first ? ` at ${first.instancePath || '/'}: ${first.message ?? first.keyword}` : ''}.`,
        input.file,
      );
    }
    cards.push({ file: input.file, card: input.value as Scorecard });
  }

  // RF-001, RF-012: one set of rules, one set of bundles, one kind of set
  const base = cards[0]!;
  for (const other of cards.slice(1)) {
    const differs = (what: string, a: string, b: string) =>
      new CompareError(
        'incompatible_scorecards',
        `${what} differs: ${a} in ${base.file}, ${b} in ${other.file}. Scorecards are compared only on one set scored by one version of the rules.`,
        other.file,
      );
    if (other.card.scoring_version !== base.card.scoring_version) {
      throw differs('scoring_version', base.card.scoring_version, other.card.scoring_version);
    }
    if (other.card.bundles_provenance.bundles_sha256 !== base.card.bundles_provenance.bundles_sha256) {
      throw differs('bundles_sha256', base.card.bundles_provenance.bundles_sha256, other.card.bundles_provenance.bundles_sha256);
    }
    if (other.card.dataset.kind !== base.card.dataset.kind) throw differs('The kind of set', base.card.dataset.kind, other.card.dataset.kind);
  }

  // Labels: tool and version, the adapter when there is one, and a number when two scorecards would share a label
  const counts = new Map<string, number>();
  const labelled = cards.map(({ file, card }) => {
    let label = `${card.tool.name} ${card.tool.version}${card.adapter ? ` via ${card.adapter.name} ${card.adapter.version}` : ''}`;
    const seen = (counts.get(label) ?? 0) + 1;
    counts.set(label, seen);
    if (seen > 1) label = `${label} (${seen})`;
    return { file, card, label };
  });

  const figures = {} as Record<ComparedKey, FigureComparison>;
  for (const f of COMPARED) {
    const shares = Object.fromEntries(labelled.map((l) => [l.label, shareOf(l.card, f.key)]));
    figures[f.key] = { better: f.better, shares, tiers: f.better === 'neither' ? [] : tiers(shares, f.better) };
  }

  // RF-006: the versions of one tool, through one adapter, in version order
  const byTool = new Map<string, typeof labelled>();
  for (const l of labelled) {
    const key = `${l.card.tool.name}${l.card.adapter ? ` via ${l.card.adapter.name}` : ''}`;
    byTool.set(key, [...(byTool.get(key) ?? []), l]);
  }
  const versions: Comparison['versions'] = [];
  for (const [tool, group] of [...byTool].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const sorted = [...group].sort((a, b) => compareVersions(a.card.tool.version, b.card.tool.version) || (a.label < b.label ? -1 : 1));
    if (new Set(sorted.map((l) => l.card.tool.version)).size < 2) continue;
    const steps: VersionStep[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const from = sorted[i - 1]!;
      const to = sorted[i]!;
      const deltas = {} as Record<ComparedKey, number | null>;
      for (const f of COMPARED) {
        const a = shareOf(from.card, f.key);
        const b = shareOf(to.card, f.key);
        deltas[f.key] = a === null || b === null ? null : r4(b.share - a.share);
      }
      steps.push({ from: from.label, to: to.label, deltas });
    }
    versions.push({ tool, steps });
  }

  const comparison: Comparison = {
    comparison_version: COMPARISON_VERSION,
    scoring_version: base.card.scoring_version,
    bundles_sha256: base.card.bundles_provenance.bundles_sha256,
    dataset: { name: base.card.dataset.name, kind: base.card.dataset.kind },
    generator_versions: [...new Set(cards.flatMap((c) => c.card.bundles_provenance.generator_versions))].sort(),
    scorecards: labelled.map((l) => ({ label: l.label, tool: l.card.tool, adapter: l.card.adapter, scorer: l.card.scorer })),
    mrr: Object.fromEntries(labelled.map((l) => [l.label, l.card.totals.with_cause.mrr])),
    figures,
    versions,
  };
  if (!validators.comparison(comparison)) {
    const first = validators.comparison.errors?.[0];
    throw new Error(
      `The comparison is not valid against comparison.schema.json${first ? ` at ${first.instancePath || '/'}: ${first.message ?? first.keyword}` : ''}. This is a fault of Rootproof.`,
    );
  }
  return { comparison, json: `${canonicalJson(comparison)}\n`, markdown: comparisonMarkdown(comparison) };
}

const signed = (x: number | null) => (x === null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(4)}`);

/** The comparison as Markdown: tiers by name, never a rank number (RF-011). */
export function comparisonMarkdown(c: Comparison): string {
  const lines: string[] = [
    '# Comparison',
    '',
    `Set: ${c.dataset.name === null ? 'not named' : mdText(c.dataset.name)} (${c.dataset.kind}), hash \`${c.bundles_sha256}\`, made by Rootplant ${c.generator_versions.map(mdText).join(', ') || 'not stated'}; scoring.md ${c.scoring_version}.`,
    '',
    'Tools whose 95 % intervals overlap, directly or through another tool, share a tier: the data cannot tell them apart, so they have no order within it.',
    '',
    '| Scorecard | Tool | Adapter | Scorer | MRR |',
    '|---|---|---|---|---|',
    ...c.scorecards.map(
      (s) =>
        `| ${mdText(s.label)} | ${mdText(s.tool.name)} ${mdText(s.tool.version)} | ${s.adapter ? `${mdText(s.adapter.name)} ${mdText(s.adapter.version)}` : 'none'} | ${mdText(s.scorer.name)} ${mdText(s.scorer.version)} | ${c.mrr[s.label] === null || c.mrr[s.label] === undefined ? '–' : c.mrr[s.label]!.toFixed(4)} |`,
    ),
  ];
  for (const f of COMPARED) {
    const fig = c.figures[f.key];
    if (f.better === 'neither') {
      lines.push('', `## ${f.title}`, '', 'Neither end is better, so there are no tiers: it says where a tool points when it does not name the cause.');
    } else {
      lines.push('', `## ${f.title}`, '', `${f.better === 'higher' ? 'Higher' : 'Lower'} is better. Tiers from the better end:`, '');
      if (fig.tiers.length === 0) lines.push('No scorecard has this figure.');
    }
    for (const tier of fig.tiers) {
      lines.push(`- ${tier.labels.map(mdText).join(', ')}${tier.overlapping ? ' (overlapping)' : ''}`);
    }
    lines.push('', '| Scorecard | Share (count) [95 % Wilson] |', '|---|---|');
    for (const s of c.scorecards) lines.push(`| ${mdText(s.label)} | ${shareText(fig.shares[s.label] ?? null)} |`);
  }
  if (c.versions.length) {
    lines.push('', '## Versions', '', 'The change in share from each version to the next; a change within the intervals may be noise.', '');
    lines.push(`| From | To | ${COMPARED.map((f) => f.title).join(' | ')} |`, `|---|---|${COMPARED.map(() => '---:').join('|')}|`);
    for (const v of c.versions) {
      for (const s of v.steps) lines.push(`| ${mdText(s.from)} | ${mdText(s.to)} | ${COMPARED.map((f) => signed(s.deltas[f.key])).join(' | ')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}
