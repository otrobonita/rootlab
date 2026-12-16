#!/usr/bin/env node
// The filters on real bundles: `npm run oracle [-- <folder of bundles>]`. Each requirement passes or fails by itself:
//   RG-ACC-012 outcome    the flows a filter on the outcome keeps are the rows with `y = 1` in `tabular.json`
//   RG-ACC-012 time       the flows a filter on time keeps are the rows that `start_ms` in `tabular.json` selects
//   RG-ACC-013 attribute  the traces a filter on an attribute keeps are those of the brute force over `traces.otlp.json`
//   RG-012 text           the same for text and for the affected traces of the key
// `tabular.json` is made by `rootlab prepare`, and the brute force is `reference-oracle.mjs`; neither shares code with
// Rootgarden. Which attributes there are is read from `traces.otlp.json` too, so one that the index forgets is found.
// Without a folder it makes two small bundles, one of them with noise. It needs rootplant/ and rootproof/ installed
// (`npm run setup` at the root), and it is slow on purpose: the brute force goes through every span for every query.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { createServer } from 'vite';
import { referenceAttributes, referenceQuery, referenceTraces } from './reference-oracle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(path.join(tmpdir(), 'rootgarden-oracle-'));
const rootlab = (...args) => execFileSync(process.execPath, [path.join(root, '..', 'cli', 'bin', 'rootlab.mjs'), ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const text = (bytes) => new TextDecoder().decode(bytes);

const ANY_TRACE = { kind: 'all', text: '', attributes: [], fromMs: null, toMs: null, outcome: false };
const checks = Object.fromEntries(
  ['RG-ACC-012 outcome', 'RG-ACC-012 time', 'RG-ACC-013 attribute', 'RG-012 text'].map((name) => [name, { queries: 0, kept: 0, telling: 0, problems: [] }]),
);
let bundles = 0;
const vite = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  let folder = process.argv[2] && path.resolve(process.argv[2]);
  if (!folder) {
    folder = path.join(work, 'bundles');
    const make = (...args) => rootlab('generate', '--seed', '7', '--traces', '120', '--out', folder, '--quiet', ...args);
    make('--template', 'credit', '--fault', 'stale_cache');
    make('--template', 'logistics', '--fault', 'lossy_handoff', '--realism', 'dropped_links=0.15,dropped_attributes=0.1,retries=0.1');
  }
  rootlab('prepare', '--bundles', folder, '--out', path.join(work, 'blind'), '--projection', 'tabular', '--quiet');
  const { BundleSession } = await vite.ssrLoadModule('/src/core/bundle-session.ts');

  for (const file of readdirSync(folder).filter((f) => f.endsWith('.zip')).sort()) {
    const zip = new Uint8Array(readFileSync(path.join(folder, file)));
    const files = unzipSync(zip);
    const key = JSON.parse(text(files['ground-truth.json']));
    const session = new BundleSession();
    const { meta, traces } = session.openBundle(file, zip);
    session.setKeyVisible(true);
    const table = JSON.parse(readFileSync(path.join(work, 'blind', 'cases', meta.bundleId, 'tabular.json'), 'utf8'));
    const reference = referenceTraces(text(files['traces.otlp.json']));
    const flows = reference.filter((t) => !t.run).map((t) => t.id);

    bundles += 1;

    /** One query: the index has to keep the traces of `wanted`, in the same order. */
    const same = (name, what, query, wanted) => {
      const check = checks[name];
      check.queries += 1;
      check.kept += wanted.length;
      if (wanted.length > 0 && wanted.length < reference.length) check.telling += 1;
      let got;
      try {
        got = [...session.query({ ...ANY_TRACE, ...query })].map((at) => traces[at].traceId);
      } catch (err) {
        check.problems.push(`${file}  ${what}: ${err.message}`);
        return;
      }
      if (got.join() === wanted.join()) return;
      const missing = wanted.filter((id) => !got.includes(id)).length;
      const extra = got.filter((id) => !wanted.includes(id)).length;
      check.problems.push(`${file}  ${what}: ${missing} missing, ${extra} too many${missing + extra === 0 ? ', another order' : ''}`);
    };

    // RG-ACC-012, against the table: its rows are the flows in the order of their start
    if (flows.length !== table.flows) checks['RG-ACC-012 outcome'].problems.push(`${file}  ${flows.length} flows, tabular.json has ${table.flows}`);
    const rows = (test) => flows.filter((_, i) => test(i));
    same('RG-ACC-012 outcome', key.target_outcome, { outcome: true }, rows((i) => table.y[i] === 1));
    const at = (share) => table.start_ms[Math.floor(share * (table.flows - 1))];
    const last = at(1);
    const windows = [[0, 0], [0, last], [last, last], [last + 1, null], [at(0.25), null], [null, at(0.5)], [at(0.75), at(0.25)]];
    // from one row to another, both ends included, and the same without its ends
    for (const share of [0.1, 0.3, 0.5, 0.7]) windows.push([at(share), at(share + 0.2)], [at(share) + 1, at(share + 0.2) - 1]);
    for (const [fromMs, toMs] of windows) {
      const wanted = rows((i) => (fromMs === null || table.start_ms[i] >= fromMs) && (toMs === null || table.start_ms[i] <= toMs));
      same('RG-ACC-012 time', `${fromMs} to ${toMs} ms`, { kind: 'flow', fromMs, toMs }, wanted);
    }

    // RG-ACC-013, against the brute force: the smallest, the middle and the largest value of every attribute, every comparison
    const ask = (name, query) =>
      same(name, JSON.stringify(query), query, referenceQuery(reference, { ...ANY_TRACE, ...query }, { targetOutcome: key.target_outcome, affected: key.affected_trace_ids }));
    for (const [name, values] of referenceAttributes(reference)) {
      const some = new Set([values[0], values[values.length >> 1], values.at(-1)]);
      for (const value of some) for (const op of ['=', '>=', '<=']) ask('RG-ACC-013 attribute', { attributes: [{ key: name, op, value }] });
    }
    for (const words of ['deny', 'AGENT', 'tool:', '0.', reference.at(-1).id.slice(3, 9), 'not there']) ask('RG-012 text', { text: words });
    ask('RG-012 text', { kind: 'affected', text: 'e' });
    process.stdout.write(process.stdout.isTTY ? `\r${bundles} bundles` : '');
  }
} finally {
  await vite.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`${process.stdout.isTTY ? '\r' : ''}${bundles} bundles, against tabular.json of rootlab prepare and a brute force over traces.otlp.json\n`);
let failed = 0;
for (const [name, { queries, kept, telling, problems }] of Object.entries(checks)) {
  // a check that asked nothing, or only what keeps every trace or none, has shown nothing
  const passed = problems.length === 0 && telling > 0;
  if (!passed) failed += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name.padEnd(21)} ${String(queries).padStart(5)} queries, ${String(kept).padStart(7)} traces to keep${problems.length ? `, ${problems.length} wrong` : ''}`);
  for (const p of problems.slice(0, 3)) console.log(`        ${p.slice(0, 220)}`);
  if (problems.length > 3) console.log(`        and ${problems.length - 3} more`);
}
console.log(failed ? `\nFAIL: ${failed} of ${Object.keys(checks).length} checks` : '\nOK: every filter keeps the traces that the references keep');
process.exit(failed ? 1 : 0);
