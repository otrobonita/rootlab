#!/usr/bin/env node
// The filters on real bundles: `npm run oracle [-- <folder of bundles>]` (RG-ACC-012, RG-ACC-013). Every answer of the index is
// compared with `tabular.json` as `rootlab prepare` makes it, for the outcome and for time, and with the reference oracle for
// attributes and text. Without a folder it makes two small bundles, one of them with noise. It needs rootplant/ and rootproof/
// installed (`npm run setup` at the root), and it is slow on purpose: the oracle goes through every span for every query.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { createServer } from 'vite';
import { referenceQuery, referenceTraces } from './reference-oracle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(path.join(tmpdir(), 'rootgarden-oracle-'));
const rootlab = (...args) => execFileSync(process.execPath, [path.join(root, '..', 'cli', 'bin', 'rootlab.mjs'), ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const text = (bytes) => new TextDecoder().decode(bytes);

let compared = 0;
const problems = [];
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
  const { ANY_TRACE } = await vite.ssrLoadModule('/src/core/query.ts');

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

    const same = (what, query, wanted) => {
      const got = [...session.query({ ...ANY_TRACE, ...query })].map((at) => traces[at].traceId);
      compared += 1;
      if (got.join() !== wanted.join()) problems.push(`${file}  ${what}: ${got.length} traces, the reference has ${wanted.length}`);
    };
    const rows = (test) => flows.filter((_, i) => test(i));
    if (flows.length !== table.flows) problems.push(`${file}  ${flows.length} flows, tabular.json has ${table.flows}`);

    // RG-ACC-012: the outcome and time, against the table
    same('outcome', { outcome: true }, rows((i) => table.y[i] === 1));
    const at = (share) => table.start_ms[Math.floor(share * (table.flows - 1))];
    for (const [fromMs, toMs] of [[0, 0], [at(0.25), null], [null, at(0.5)], [at(0.25), at(0.75)], [at(0.5) + 1, at(0.9) - 1]]) {
      same(`time ${fromMs} to ${toMs}`, { kind: 'flow', fromMs, toMs }, rows((i) => (fromMs === null || table.start_ms[i] >= fromMs) && (toMs === null || table.start_ms[i] <= toMs)));
    }
    // RG-ACC-013: every attribute and some text, against the reference script over traces.otlp.json
    const asked = (query) => same(JSON.stringify(query), query, referenceQuery(reference, { ...ANY_TRACE, ...query }, { targetOutcome: key.target_outcome, affected: key.affected_trace_ids }));
    for (const facet of session.attributes()) {
      const values = [...new Set(traces.flatMap((t) => t.spans.flatMap((s) => s.attributes.filter((a) => a.key === facet.key).map((a) => a.value))))].sort();
      const some = [values[0], values[values.length >> 1], values.at(-1)];
      for (const value of new Set(some)) for (const op of facet.numeric ? ['=', '>=', '<='] : ['=']) asked({ attributes: [{ key: facet.key, op, value }] });
    }
    for (const words of ['deny', 'AGENT', 'tool:', '0.', traces.at(-1).traceId.slice(3, 9), 'not there']) asked({ text: words });
    asked({ kind: 'affected', text: 'e' });
    console.log(`${problems.length ? '     ' : 'ok   '}${file}`);
  }
} finally {
  await vite.close();
  rmSync(work, { recursive: true, force: true });
}
for (const p of problems) console.log(`FAIL  ${p}`);
console.log(problems.length ? `\n${problems.length} of ${compared} queries differ` : `OK: ${compared} queries keep the traces that the references keep`);
process.exit(problems.length || compared === 0 ? 1 : 0);
