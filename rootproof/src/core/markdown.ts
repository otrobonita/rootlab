/**
 * A scorecard as Markdown, for a person (scoring.md section 7): the same figures as the JSON, with line feeds only and the
 * same bytes for the same scorecard. Every value from an answer or a file name is written as text, never as Markdown or
 * HTML, since a tool chooses its own name.
 */

import type { NegativeFigures, Scorecard, Share, SplitFigures } from './types.ts';

/** Text from outside, safe in a table cell: no line break, and no character that Markdown or HTML would act on. */
export function mdText(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\\`*_[\]<>|#&!{}()~]/g, (ch) => `\\${ch}`)
    .trim();
}

const fixed = (x: number) => x.toFixed(4);

/** A share as "0.3750 (3 of 8) [0.1368, 0.6943]", or a dash over no bundles. */
export function shareText(s: Share): string {
  if (s === null) return '–';
  return `${fixed(s.share)} (${s.count} of ${s.total}) [${fixed(s.wilson_95[0])}, ${fixed(s.wilson_95[1])}]`;
}

const valueText = (x: number | null) => (x === null ? '–' : fixed(x));

function withCauseTable(f: SplitFigures): string[] {
  const w = f.with_cause;
  const rows: Array<[string, string]> = [
    ['AC@1', shareText(w.ac_at_1)],
    ['AC@3', shareText(w.ac_at_3)],
    ['MRR', valueText(w.mrr)],
    ['Service AC@1', shareText(w.service_ac_at_1)],
    ['Service AC@3', shareText(w.service_ac_at_3)],
    ['Service MRR', valueText(w.service_mrr)],
    ['On the path', shareText(w.on_the_path)],
    ['Misled', shareText(w.misled)],
    ['Other', shareText(w.other)],
    ['Nothing found', shareText(w.nothing_found)],
    ['Error', shareText(w.error)],
  ];
  return [`With a cause, n = ${w.n}:`, '', '| Figure | Share (count) [95 % Wilson] |', '|---|---|', ...rows.map(([a, b]) => `| ${a} | ${b} |`)];
}

function negativeTable(f: SplitFigures): string[] {
  const line = (arm: string, n: NegativeFigures) => `| ${mdText(arm)} | ${n.n} | ${shareText(n.false_alarms)} | ${shareText(n.error)} |`;
  return [
    `Negative controls, n = ${f.negative_controls.all.n}:`,
    '',
    '| Arm | n | False alarms | Error |',
    '|---|---:|---|---|',
    line('all', f.negative_controls.all),
    ...Object.entries(f.negative_controls.by_arm).map(([arm, n]) => line(arm, n)),
  ];
}

const SPLIT_TITLES: Record<string, string> = {
  by_template: 'By template',
  by_fault_type: 'By fault type',
  by_path_length: 'By path length',
  by_size: 'By size (flow traces)',
  by_noise: 'By noise',
  by_unseen: 'Seen and unseen fault types',
};

/** The scorecard as Markdown, ended by one line feed. */
export function scorecardMarkdown(card: Scorecard): string {
  const named = (n: { name: string; version: string } | null) => (n === null ? 'none' : `${mdText(n.name)} ${mdText(n.version)}`);
  const p = card.bundles_provenance;
  const lines: string[] = [
    `# Scorecard: ${named(card.tool)}`,
    '',
    '| | |',
    '|---|---|',
    `| Tool | ${named(card.tool)} |`,
    `| Adapter | ${named(card.adapter)} |`,
    `| Set | ${card.dataset.name === null ? 'not named' : mdText(card.dataset.name)} (${card.dataset.kind}) |`,
    `| Bundles | ${p.bundle_count} |`,
    `| Hash of the set | \`${p.bundles_sha256}\` |`,
    `| Made by Rootplant | ${p.generator_versions.length ? p.generator_versions.map(mdText).join(', ') : 'not stated'} |`,
    `| Index | ${p.index_version === null ? 'none' : mdText(p.index_version)} |`,
    `| Rules | scoring.md ${card.scoring_version}, answer format ${card.answer_version}, scorecard ${card.scorecard_version} |`,
    `| Scorer | ${named(card.scorer)} |`,
    '',
    'The scorer assumes a fair test: the tool read the telemetry and the outcome to explain, and nothing else of the answer key.',
    '',
    '## Totals',
    '',
    ...withCauseTable(card.totals),
    '',
    ...negativeTable(card.totals),
  ];

  if (card.splits) {
    lines.push('', '## Splits', '');
    if (card.unseen_faults) lines.push(`Unseen fault types: ${card.unseen_faults.map(mdText).join(', ') || 'none'}.`, '');
    for (const [key, values] of Object.entries(card.splits)) {
      lines.push(`### ${SPLIT_TITLES[key] ?? mdText(key)}`, '', '| Value | n | AC@1 | AC@3 | MRR | Misled | Negative controls | False alarms |', '|---|---:|---|---|---|---|---:|---|');
      for (const [value, f] of Object.entries(values)) {
        const w = f.with_cause;
        lines.push(
          `| ${mdText(value)} | ${w.n} | ${shareText(w.ac_at_1)} | ${shareText(w.ac_at_3)} | ${valueText(w.mrr)} | ${shareText(w.misled)} | ${f.negative_controls.all.n} | ${shareText(f.negative_controls.all.false_alarms)} |`,
        );
      }
      lines.push('');
    }
  }

  if (card.issues) {
    const i = card.issues;
    lines.push('## Answers that do not fit', '');
    if (i.missing_answers.length + i.invalid_answers.length + i.ignored_extra_answers.length === 0) lines.push('None.', '');
    if (i.missing_answers.length) lines.push(`No answer, scored as error: ${i.missing_answers.map(mdText).join(', ')}.`, '');
    if (i.invalid_answers.length) {
      lines.push('Not valid, scored as error when their bundle is in the set:', '', '| File | Bundle | Why |', '|---|---|---|');
      for (const a of i.invalid_answers) lines.push(`| ${mdText(a.file)} | ${a.bundle_id === null ? '–' : mdText(a.bundle_id)} | ${mdText(a.reason)} |`);
      lines.push('');
    }
    if (i.ignored_extra_answers.length) lines.push(`For a bundle not in the set, ignored: ${i.ignored_extra_answers.map(mdText).join(', ')}.`, '');
  }

  if (card.rows) {
    lines.push('## Bundles', '', '| File | Bundle | Kind | Arm | Rank | Service rank | First suspect |', '|---|---|---|---|---:|---:|---|');
    for (const r of card.rows) {
      lines.push(
        `| ${mdText(r.file)} | ${r.bundle_id} | ${r.kind} | ${r.negative_arm ?? '–'} | ${r.rank ?? '–'} | ${r.service_rank ?? '–'} | ${r.first_suspect} |`,
      );
    }
    lines.push('');
  }

  while (lines[lines.length - 1] === '') lines.pop();
  return `${lines.join('\n')}\n`;
}
