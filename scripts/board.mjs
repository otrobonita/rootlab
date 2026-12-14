#!/usr/bin/env node
// The reference board: docs/board.html, made from the scorecards and comparisons in results/ (specs/public-results-spec.md).
//
//   node scripts/board.mjs           writes docs/board.html
//   node scripts/board.mjs --check   fails when docs/board.html is not what results/ gives
//
// The page is one static file with no script, so GitHub Pages serves it under the same strict policy as the front page. It
// shows tiers of overlapping intervals, never a rank (RF-011), and every figure with its 95 % interval.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = path.join(root, 'results');
const target = path.join(root, 'docs', 'board.html');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (x) => `${(x * 100).toFixed(1)}`;

const registry = read(path.join(root, 'adapters', 'registry.json')).adapters;
const titleOf = (id) => registry.find((a) => a.id === id)?.title ?? id;

/** One figure with its interval: "45.3 % (38.9–51.8)", or a dash when there is none. */
function share(s) {
  if (!s || s.total === 0) return '<td class="num">–</td>';
  return `<td class="num"><b>${pct(s.share)} %</b><br><small>${s.count}/${s.total}, ${pct(s.wilson_95[0])}–${pct(s.wilson_95[1])}</small></td>`;
}

// What a split is called in a sentence
const SPLIT_TEXT = {
  by_fault_type: (k) => `the fault type <code>${esc(k)}</code>`,
  by_path_length: (k) => `a cause ${esc(k)} ${k === '1' ? 'step' : 'steps'} from the outcome`,
  by_noise: (k) => `${esc(k)} telemetry`,
  by_size: (k) => `${esc(k)} flows a bundle`,
  by_template: (k) => `the <code>${esc(k)}</code> template`,
};

// One method stands apart only where its interval lies wholly above, or below, every other's
function apart(rows, pick) {
  const xs = rows.map((r) => ({ r, s: pick(r.card) })).filter((x) => x.s && x.s.total > 0);
  if (xs.length < 2) return null;
  xs.sort((a, b) => b.s.count - a.s.count);
  const [top, ...rest] = xs;
  return rest.every((x) => top.s.wilson_95[0] > x.s.wilson_95[1]) ? top : null;
}

// "What it shows", made from the scorecards alone, so that it cannot say more than they do
function summary(rows, tiersAc1, scoringVersion, scope) {
  const name = (r) => esc(titleOf(r.id));
  const top = tiersAc1[0].labels.map((l) => rows.find((r) => r.label === l)).filter(Boolean);
  const baseline = rows.find((r) => r.id === 'rootproof-baseline');
  const lines = [];
  lines.push(
    top.length > 1
      ? `Over ${scope}, ${top.map(name).join(', ').replace(/, ([^,]*)$/, ' and $1')} share the top tier of AC@1: none is shown to find the cause more often than another.${baseline && top.includes(baseline) ? ' No method is shown to do better than the reference baseline.' : ''}`
      : `Over ${scope}, ${name(top[0])} alone is in the top tier of AC@1.`,
  );
  const splits = rows[0].card.splits;
  const standOut = [];
  const none = [];
  for (const [split, text] of Object.entries(SPLIT_TEXT)) {
    for (const key of Object.keys(splits[split] ?? {})) {
      const pick = (card) => card.splits[split]?.[key]?.with_cause?.ac_at_1;
      const n = pick(rows[0].card)?.total ?? 0;
      if (n === 0) continue;
      const won = apart(rows, pick);
      if (won) standOut.push(`${text(key)}: ${name(won.r)} ${won.s.count} of ${n}, every other method at most ${Math.max(...rows.filter((r) => r !== won.r).map((r) => pick(r.card)?.count ?? 0))}`);
      if ((split === 'by_fault_type' || split === 'by_path_length') && rows.every((r) => (pick(r.card)?.count ?? 0) === 0)) {
        none.push(split === 'by_fault_type' ? `<code>${esc(key)}</code>` : `a cause ${esc(key)} steps away`);
      }
    }
  }
  const misled = scoringVersion === '0.2' ? null : apart(rows, (card) => card.totals.with_cause.misled);
  const items = [
    ...(standOut.length ? [`<li>Where one method stands apart, its interval above every other's:<ul>${standOut.map((t) => `<li>${t}</li>`).join('')}</ul></li>`] : []),
    ...(none.length ? [`<li>Found by no method in any case: ${none.join(', ')}.</li>`] : []),
    ...(misled ? [`<li>${name(misled.r)} names a decoy first in ${misled.s.count} of ${misled.s.total} cases, more often than any other method.</li>`] : []),
  ];
  if (!standOut.length) items.unshift('<li>No method stands apart in any split: every interval overlaps another.</li>');
  return `<h3>What it shows</h3>
<p>${lines.join(' ')}</p>
<ul>
${items.join('\n')}
</ul>
<p><small>Made from the scorecards below by <code>scripts/board.mjs</code>. These are synthetic traces with a cause planted on purpose: the figures say how a method does on this set, not how a product does in production. A split has few cases, so only a difference whose intervals do not touch is named.</small></p>`;
}

function setSection(set) {
  const dir = path.join(results, set.id);
  const comparison = read(path.join(dir, 'comparison.json'));
  const methods = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(dir, d.name, 'scorecard.json')))
    .map((d) => ({ id: d.name, card: read(path.join(dir, d.name, 'scorecard.json')) }));
  const labelOf = (card) => `${card.tool.name} ${card.tool.version}${card.adapter ? ` via ${card.adapter.name} ${card.adapter.version}` : ''}`;
  const tierOf = (key, label) => {
    const t = comparison.figures[key].tiers.findIndex((tier) => tier.labels.includes(label));
    return t === -1 ? null : t + 1;
  };
  // Rows in the order of the tiers of AC@1, then by name: a tier is a group, not a place
  const rows = methods
    .map((m) => ({ ...m, label: labelOf(m.card) }))
    .sort((a, b) => (tierOf('ac_at_1', a.label) ?? 99) - (tierOf('ac_at_1', b.label) ?? 99) || (a.id < b.id ? -1 : 1));
  const tiersAc1 = comparison.figures.ac_at_1.tiers;
  const p = rows[0].card.bundles_provenance;
  const body = rows
    .map(({ id, card, label }) => {
      const w = card.totals.with_cause;
      const neg = card.totals.negative_controls.all;
      return `<tr>
  <td><b>${esc(titleOf(id))}</b><br><small><code>${esc(id)}</code> · ${esc(card.tool.name)} ${esc(card.tool.version)}</small></td>
  <td class="num">${tierOf('ac_at_1', label) ?? '–'}</td>
  ${share(w.ac_at_1)}
  ${share(w.ac_at_3)}
  <td class="num">${w.mrr === null ? '–' : w.mrr.toFixed(3)}</td>
  ${share(w.on_the_path)}
  ${share(w.misled)}
  ${share(w.nothing_found)}
  ${share(w.error)}
  ${share(neg.false_alarms)}
</tr>`;
    })
    .join('\n');
  const tierText = tiersAc1
    .map((t, i) => `<li>Tier ${i + 1}: ${t.labels.map((l) => esc(titleOf(rows.find((r) => r.label === l)?.id ?? l))).join(', ')}${t.overlapping ? ' (their intervals overlap, so none is above another)' : ''}</li>`)
    .join('\n');
  return `<section id="${esc(set.id)}">
<h2>${esc(set.title)}</h2>
<p>${set.about}</p>
<dl class="facts">
  <dt>Set</dt><dd><code>${esc(comparison.dataset.name)}</code>, ${esc(comparison.dataset.kind)}, ${p.bundle_count} bundles, made by Rootplant ${esc(p.generator_versions.join(', '))}</dd>
  <dt>Hash of the set</dt><dd><code>${esc(p.bundles_sha256)}</code></dd>
  <dt>Scored by</dt><dd>Rootproof ${esc(rows[0].card.scorer.version)}, scoring rules ${esc(comparison.scoring_version)}</dd>
  <dt>Manifest</dt><dd><a href="https://github.com/otrobonita/rootlab/blob/main/datasets/published/${esc(set.id)}.json"><code>datasets/published/${esc(set.id)}.json</code></a>, bytes on <a href="${esc(set.huggingface)}">Hugging Face</a></dd>
</dl>
${set.warning ? `<p class="note">${set.warning}</p>` : ''}
${summary(rows, tiersAc1, comparison.scoring_version, set.scope)}
<div class="wide"><table>
<thead><tr><th>Method</th><th class="num">Tier, AC@1</th><th class="num">AC@1 <span title="higher is better">↑</span></th><th class="num">AC@3 <span title="higher is better">↑</span></th><th class="num">MRR <span title="higher is better">↑</span></th><th class="num">On the path</th><th class="num">Misled <span title="lower is better">↓</span></th><th class="num">Nothing found <span title="lower is better">↓</span></th><th class="num">Error <span title="lower is better">↓</span></th><th class="num">False alarms <span title="lower is better">↓</span></th></tr></thead>
<tbody>
${body}
</tbody>
</table></div>
<p>Tiers of AC@1, from the top:</p>
<ul>
${tierText}
</ul>
<p>Every scorecard and the comparison: <a href="https://github.com/otrobonita/rootlab/tree/main/results/${esc(set.id)}"><code>results/${esc(set.id)}/</code></a>.</p>
</section>`;
}

const SETS = [
  {
    id: 'dev-v3',
    title: 'The whole set: rootplant-dev-v3',
    scope: 'the whole set',
    about: '432 bundles: three templates, 24 fault types, each three times clean at 400 flows, once with noise at 400 and once clean at 800, so 360 cases with a cause, and 72 negative controls with no cause. Sized so that methods 10 points apart can fall in different tiers.',
  },
  {
    id: 'dev-v3-sample',
    title: 'The fixed sample: rootplant-dev-v3-sample',
    scope: 'the sample',
    about: '30 bundles of <code>rootplant-dev-v3</code>, chosen by the published seed 2027 with <code>scripts/fixed-sample.mjs</code>: for each template, eight fault types and one negative control of each arm. Small enough to run in a few minutes, to try a method before the whole set.',
    warning: 'The intervals are wide. With 24 cases that have a cause, an AC@1 near one third has a 95 % interval of about ±18 percentage points, so the sample shows whether a method runs and roughly where it lands. It cannot tell close methods apart.',
  },
  {
    id: 'dev-v2',
    title: 'The earlier set: rootplant-dev-v2',
    scope: 'the whole set',
    about: '234 bundles: three templates, 24 fault types, two sizes, clean and noisy telemetry, and negative controls with no cause. Kept so that earlier results can be checked; its 216 cases with a cause are too few to part close methods.',
  },
  {
    id: 'dev-v2-sample',
    title: 'The fixed sample of the earlier set: rootplant-dev-v2-sample',
    scope: 'the sample',
    about: '30 bundles of <code>rootplant-dev-v2</code>, chosen by the published seed 2026 with <code>scripts/fixed-sample.mjs</code>: for each template, eight fault types and one negative control of each arm. Small enough to run in a minute, to try a method before the whole set.',
    warning: 'The intervals are wide. With 24 cases that have a cause, an AC@1 near one third has a 95 % interval of about ±18 percentage points, so the sample shows whether a method runs and roughly where it lands. It cannot tell close methods apart.',
  },
].map((s) => ({ ...s, huggingface: read(path.join(root, 'datasets', 'published', `${s.id}.json`)).huggingface }));

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>Rootlab reference board: rootplant-dev-v3</title>
<meta name="description" content="Scorecards of the reference baseline and four causal libraries on the public sets rootplant-dev-v3 and rootplant-dev-v2, in tiers, with the commands to make each one again.">
<!--
  Made by scripts/board.mjs from results/. Do not edit by hand: change results/ and run the script. No script runs on this page.
-->
<style>
  :root { --ink: #1b1f1d; --ink-2: #414744; --ink-3: #6a706d; --line: #bab2a2; --hair: #ddd7cb; --paper: #fbfaf6; --wash: #f1eee7; --room: #d2cdc2; --orange: #c63f13; --orange-hover: #a9320c;
    --label: 'Barlow Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif; --mono: 'IBM Plex Mono', ui-monospace, Consolas, 'Cascadia Mono', monospace; }
  * { box-sizing: border-box; }
  html { color-scheme: light; background: var(--room); }
  body { margin: 0; color: var(--ink); font: 16px/1.55 system-ui, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  .page { max-width: 70rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  .sheet { background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: clamp(1.25rem, 4vw, 2.75rem); }
  a { color: var(--orange); text-underline-offset: 0.18em; }
  a:hover { color: var(--orange-hover); }
  h1, h2 { font-family: var(--label); text-transform: uppercase; letter-spacing: 0.04em; line-height: 1.05; margin: 0; }
  h1 { font-size: clamp(2.2rem, 7vw, 3.4rem); font-weight: 600; }
  h2 { font-size: 1.45rem; font-weight: 600; margin-top: 2.5rem; padding-bottom: 0.35rem; border-bottom: 2px solid var(--ink); }
  .lede { font-size: 1.15rem; color: var(--ink-2); max-width: 46rem; }
  code, pre { font-family: var(--mono); font-size: 0.86em; }
  pre { background: var(--wash); border: 1px solid var(--hair); border-radius: 4px; padding: 0.8rem 1rem; overflow-x: auto; line-height: 1.45; }
  .wide { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.92rem; }
  th, td { text-align: left; vertical-align: top; padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--hair); }
  th { font-family: var(--label); text-transform: uppercase; letter-spacing: 0.03em; border-bottom: 2px solid var(--ink); white-space: nowrap; }
  .num { text-align: right; white-space: nowrap; }
  td:first-child { min-width: 12rem; }
  small { color: var(--ink-3); }
  .facts { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; font-size: 0.92rem; }
  .facts dt { color: var(--ink-3); }
  .facts dd { margin: 0; overflow-wrap: anywhere; }
  .note { border-left: 4px solid var(--orange); background: var(--wash); padding: 0.6rem 0.9rem; }
  footer { margin-top: 2.5rem; color: var(--ink-3); font-size: 0.9rem; }
</style>
</head>
<body>
<div class="page"><main class="sheet">
<p><a href="./">Rootlab</a></p>
<h1>Reference board</h1>
<p class="lede">How the reference baseline and four causal libraries do on the public set <code>rootplant-dev-v3</code>, and on the earlier <code>rootplant-dev-v2</code>, scored by
Rootproof against the answer key that none of them saw. Every row can be made again with the commands below.</p>

<h2>How to read it</h2>
<ul>
  <li><b>AC@1</b>, accuracy at 1: the share of cases with a cause where the method's first suspect is the planted origin.
  <b>AC@3</b>: the origin is among its first three suspects.</li>
  <li><b>MRR</b>, mean reciprocal rank: the mean of one over the origin's place in the method's list. First place gives 1,
  second 0.5, fourth 0.25, and an origin not named gives 0.</li>
  <li>↑ higher is better: AC@1, AC@3 and MRR. ↓ lower is better: misled, nothing found, error and false alarms. On a negative
  control no suspect is the right answer, so it is counted there as no false alarm.</li>
  <li><b>Nothing found</b>: the method named no suspect. <b>Error</b>: the method failed or ran out of time on the case.</li>
  <li><b>On the path</b>: the first suspect is a step of the chain between the cause and the outcome, not the cause itself.
  Near, but not it; it has no arrow, because it says where a method looks, not how well. <b>Misled</b>: the first suspect is a
  decoy, a component made to look wrong on purpose in the same window, that did not cause the outcome.</li>
  <li><b>False alarms</b> count the negative controls, which have no cause, where the method still named a suspect.</li>
  <li>Small text is the count and the 95 % Wilson interval: the range the true share most likely lies in, given how few cases
  there are. It stays right when cases are few or a share is near 0 or 100 %. Methods whose intervals of AC@1 overlap share a <b>tier</b>: none
  of them is shown to be better than another. The order inside a tier means nothing.</li>
  <li>These are methods run through Rootlab's adapters with the settings in each scorecard, on synthetic traces. They say how a
  method does on this set, not how a product does in production.</li>
</ul>

${SETS.map(setSection).join('\n\n')}

<h2>Make it again</h2>
<p>With Node.js 22.12 or later and the packages of <a href="https://github.com/otrobonita/rootlab/blob/main/adapters/python/requirements.txt"><code>adapters/python/requirements.txt</code></a>,
from a checkout of the repository. <a href="https://github.com/otrobonita/rootlab/blob/main/results/README.md"><code>results/README.md</code></a>
has every command; for one method on the fixed sample:</p>
<pre><code>npm install -g rootlab
node scripts/fixed-sample.mjs --manifest datasets/published/dev-v3-sample.json --from dev-v3 --copy-to dev-v3-sample
rootlab prepare --bundles dev-v3-sample --out blind
python adapters/python/run_adapter.py --method baro-scipy --blind blind --out answers
rootlab score --bundles dev-v3-sample --answers answers --set rootplant-dev-v3-sample --out card</code></pre>
<p>The libraries in <code>dowhy-gcm</code> and <code>econml-dml</code> fit models, so a figure can move by a case on another
system or another version of a package. Each scorecard names the versions it was made with.</p>

<footer>Rootlab · Apache-2.0 · maintained by Jesper Karlsson (aka Otrobonita) · <a href="https://github.com/otrobonita/rootlab">github.com/otrobonita/rootlab</a></footer>
</main></div>
</body>
</html>
`;

if (process.argv.includes('--check')) {
  const now = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (now !== html) {
    console.error('board: docs/board.html is not what results/ gives. Run: node scripts/board.mjs');
    process.exit(1);
  }
  console.log('OK: docs/board.html matches results/');
} else {
  writeFileSync(target, html);
  console.log(`Wrote ${path.relative(root, target)} from ${SETS.length} sets.`);
}
