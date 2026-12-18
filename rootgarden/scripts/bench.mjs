#!/usr/bin/env node
// The benchmark: `npm run bench` (after `npm run build`). It opens Rootplant's largest bundle (4,000 flows) of every template in
// a real browser and times each thing a reader does, from the click or the key to just after the next paint. It fails when the
// 95th percentile of any of them is 50 ms or more, or when a bundle takes 10 seconds to open (RG-004). The bundles are made once,
// in tmp/ at the root, which Git ignores; that needs rootplant/ installed. Run it on a computer that does nothing else.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const LIMIT_MS = 50;
const OPEN_LIMIT_MS = 10_000;
const PORT = 4476;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, '..', 'tmp', 'bench-4000');
const zips = () => (existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.zip')).sort() : []);
for (const template of ['credit', 'healthcare', 'logistics']) {
  if (zips().some((f) => f.includes(`-${template}-`))) continue;
  console.log(`making a bundle of 4,000 flows: ${template}`);
  const args = ['generate', '--template', template, '--fault', 'stale_cache', '--seed', '31', '--traces', '4000', '--signals', 'traces,logs,metrics', '--out', folder, '--quiet'];
  execFileSync(process.execPath, [path.join(root, '..', 'cli', 'bin', 'rootlab.mjs'), ...args], { stdio: 'inherit' });
}

const preview = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('vite preview did not start')), 20_000);
  preview.stdout.on('data', (d) => {
    if (!String(d).includes(String(PORT))) return;
    clearTimeout(timer);
    resolve();
  });
});

async function launch() {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // try the next browser
    }
  }
  throw new Error('No browser found: install Chrome or Edge, or run npx playwright install chromium');
}

/** Runs in the page: does each thing many times, and gives the milliseconds of each time. */
async function measure() {
  const out = {};
  const $ = (selector) => document.querySelector(selector);
  const field = (label) => $(`[aria-label="${label}"]`);
  const button = (name) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent) && !b.closest('[hidden]'));
  const list = $('.rg-trace-viewport');
  const painted = () =>
    new Promise((done) =>
      requestAnimationFrame(() => {
        const after = new MessageChannel();
        after.port1.onmessage = done;
        after.port2.postMessage(0);
      }),
    );
  const busy = () => $('.rg-pane[aria-busy="true"], .rg-trace-viewport[aria-busy="true"]') !== null;
  const turn = () =>
    new Promise((done) => {
      const next = new MessageChannel();
      next.port1.onmessage = done;
      next.port2.postMessage(0);
    });
  const time = async (what, act, until = () => !busy()) => {
    await painted();
    const start = performance.now();
    act();
    while (!until()) await turn();
    await painted();
    (out[what] ??= []).push(performance.now() - start);
  };
  const type = (label, value) => () => {
    field(label).value = value;
    field(label).dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clear = async () => {
    button(/^Clear filters$/)?.click();
    await painted();
  };

  for (const word of ['deny', 'policy_agent', 'zzzz-no-match', 'gen_ai.usage']) {
    for (let i = 1; i <= word.length; i++) await time('type in the filter', type('Filter traces', word.slice(0, i)));
  }
  await clear();
  $('.rg-filters').open = true;
  const keys = [...field('Attribute').options].map((o) => o.value);
  for (const key of keys) {
    field('Attribute').value = key;
    field('Attribute').dispatchEvent(new Event('change', { bubbles: true }));
    field('Value').value = $('.rg-filters datalist option')?.value ?? '1';
    await time('filter by an attribute', () => button(/^Add$/).click());
    await clear();
  }
  for (let i = 0; i < 30; i++) {
    await time('filter by time', type(i % 2 ? 'To' : 'From', `${i % 2 ? 12 - (i >> 3) : i >> 2}h${i}m`));
  }
  await clear();
  for (let i = 0; i < 40; i++) {
    list.scrollTop = (i * 5231) % list.scrollHeight;
    await painted();
    const rows = document.querySelectorAll('.rg-trace-row');
    await time('open a trace', () => rows[i % rows.length].click());
  }
  for (let i = 0; i < 40; i++) {
    await time('scroll the list', () => {
      list.scrollTop = (i * 7919) % list.scrollHeight;
    });
  }
  for (let i = 0; i < 30; i++) {
    const spans = document.querySelectorAll('button[data-span-id]');
    await time('choose a span', () => spans[i % spans.length].click());
  }
  for (let i = 0; i < 30; i++) await time('flows, runs or all', () => button([/^Flows \(/, /^Shared state \(/, /^All \(/][i % 3]).click());
  const key = $('[role="switch"]');
  for (let i = 0; i < 30; i++) {
    const wanted = String(i % 2 === 0);
    await time('answer key on or off', () => key.click(), () => key.getAttribute('aria-checked') === wanted && !busy());
  }
  key.click();
  while (key.getAttribute('aria-checked') !== 'true') await turn();
  // the files of the bundle, with the key shown so that all of them can be read
  const drawn = (what) => () => $(`[data-section="overview"] ${what}`) !== null;
  [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Files').click();
  for (const name of ['manifest.json', 'ground-truth.json', 'scenario.yaml', 'traces.otlp.json', 'ground-truth.json', 'logs.otlp.json'].flatMap((n) => [n, n, n])) {
    const read = $(`[data-file="${name}"]`);
    if (!read) continue;
    await time(/otlp/.test(name) ? 'read a file of telemetry' : 'read a file of the bundle', () => read.click(), drawn('.rg-fields li'));
    await time('raw text of a file', () => button(/^Raw text$/).click(), () => $('.rg-raw')?.textContent.length > 0);
    button(/^← All files$/).click();
    await painted();
  }
  for (let i = 0; i < 30; i++) await time('filter by the outcome', () => field('Only flows with the target outcome').click());
  return out;
}

/** A scorecard of as many cases as `rootplant-dev-v3` has bundles, for the list of cases. */
function longScorecard(count) {
  const share = (k, n) => ({ count: k, total: n, share: Math.round((k / n) * 1e4) / 1e4, wilson_95: [0, 1] });
  const kinds = [{ rank: 1, service_rank: 1, first_suspect: 'cause' }, { rank: 3, service_rank: 2, first_suspect: 'path' }, { rank: null, service_rank: null, first_suspect: 'other' }, { rank: null, service_rank: null, first_suspect: 'decoy' }];
  const rows = Array.from({ length: count }, (_, i) => ({ file: `${i}.zip`, bundle_id: i.toString(16).padStart(12, '0'), kind: 'with_cause', negative_arm: null, ...kinds[i % 4] }));
  const some = share(1, 2);
  const cause = { n: count, ac_at_1: some, ac_at_3: some, mrr: 0.5, service_ac_at_1: some, service_ac_at_3: some, service_mrr: 0.5, on_the_path: some, misled: some, other: some, nothing_found: some, error: some };
  return {
    scorecard_version: '0.1', scoring_version: '0.3', answer_version: '0.1', tool: { name: 'bench', version: '1' }, adapter: null, scorer: { name: 'rootproof', version: 'bench' },
    bundles_provenance: { bundle_count: count, bundles_sha256: 'a'.repeat(64), generator_versions: [], index_version: null, index_args: null },
    dataset: { name: null, kind: 'public', fair_test_assumed: true },
    totals: { with_cause: cause, negative_controls: { all: { n: 0, false_alarms: null, error: null }, by_arm: {} } },
    unseen_faults: null, splits: { by_template: {}, by_fault_type: {}, by_path_length: {}, by_size: {}, by_noise: {} },
    issues: { missing_answers: [], invalid_answers: [], ignored_extra_answers: [] }, rows,
  };
}

/** Runs in the page: goes through the filters of the list of cases. */
async function measureCases() {
  const painted = () =>
    new Promise((done) =>
      requestAnimationFrame(() => {
        const after = new MessageChannel();
        after.port1.onmessage = done;
        after.port2.postMessage(0);
      }),
    );
  const out = [];
  for (let i = 0; i < 90; i++) {
    const filters = document.querySelectorAll('.rg-cases .rg-filter-bar button');
    // now and then while the lines of the filter before are still being drawn
    if (i % 3) for (let n = 0; n < 15; n++) await painted();
    await painted();
    const start = performance.now();
    filters[i % filters.length].click();
    await painted();
    out.push(performance.now() - start);
  }
  return { 'filter 432 cases': out };
}

const percentile = (list, share) => [...list].sort((a, b) => a - b)[Math.ceil(list.length * share) - 1];
const all = {};
const opened = [];
const browser = await launch();
try {
  for (const file of zips()) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => localStorage.setItem('rootgarden.about.hidden', 'true'));
    await page.goto(`http://127.0.0.1:${PORT}`);
    const start = performance.now();
    await page.locator('input[type="file"]').nth(0).setInputFiles(path.join(folder, file));
    await page.locator('.rg-trace-row').first().waitFor({ timeout: 60_000 });
    const rows = performance.now() - start;
    await page.getByRole('status').filter({ hasText: 'Verified bundle' }).waitFor({ timeout: 60_000 });
    opened.push({ rows, whole: performance.now() - start });
    for (const [what, times] of Object.entries(await page.evaluate(measure))) (all[what] ??= []).push(...times);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => localStorage.setItem('rootgarden.about.hidden', 'true'));
  await page.goto(`http://127.0.0.1:${PORT}`);
  await page.locator('input[type="file"]').last().setInputFiles({ name: 'scorecard.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(longScorecard(432))) });
  await page.getByRole('status').filter({ hasText: '432 test cases' }).waitFor({ timeout: 20_000 });
  Object.assign(all, await page.evaluate(measureCases));
  await page.close();
} finally {
  await browser.close();
  preview.kill();
}

const ms = (n) => `${n.toFixed(0).padStart(5)} ms`;
const slowest = Math.max(...opened.map((o) => o.whole));
console.log(`open 4,000 flows       first rows ${opened.map((o) => ms(o.rows)).join(',')}   ready to filter ${opened.map((o) => ms(o.whole)).join(',')}   limit ${OPEN_LIMIT_MS} ms\n`);
let failed = slowest >= OPEN_LIMIT_MS ? 1 : 0;
for (const [what, times] of Object.entries(all)) {
  const p95 = percentile(times, 0.95);
  if (!(p95 < LIMIT_MS)) failed += 1;
  console.log(`${p95 < LIMIT_MS ? 'ok   ' : 'FAIL '} ${what.padEnd(24)} n ${String(times.length).padStart(3)}   p50 ${ms(percentile(times, 0.5))}   p95 ${ms(p95)}   max ${ms(Math.max(...times))}`);
}
const every = Object.values(all).flat();
console.log(`\n${failed ? `FAIL: ${failed} over the limit` : 'OK'}: p95 of all ${every.length} is ${percentile(every, 0.95).toFixed(0)} ms, limit ${LIMIT_MS} ms for each`);
process.exit(failed ? 1 : 0);
