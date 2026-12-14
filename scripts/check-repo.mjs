#!/usr/bin/env node
// The check of the whole repository: `node scripts/check-repo.mjs` (or `npm run check:repo`).
// It guards what the rules in AGENTS.md promise and that no package's own check can see: the held-out folder, the datasets, the
// licence. It needs git and Node.js, and changes nothing.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const read = (f) => readFileSync(path.join(root, f), 'utf8');

const HELD_OUT_ALLOWED = new Set(['datasets/held-out/README.md', 'datasets/held-out/sets.json', 'datasets/held-out/ACCESS.md']);
const BUNDLE_FILE = /\.(zip|gz|otlp\.json)$|(^|\/)ground-truth\.json$|(^|\/)scenario\.ya?ml$/i;

const RULES = {
  'held-out-is-information': {
    what: 'datasets/held-out/ holds the three information files and nothing else.',
    run: () => files.filter((f) => f.startsWith('datasets/held-out/') && !HELD_OUT_ALLOWED.has(f)).map((f) => `${f}  does not belong in held-out`),
  },
  'held-out-lists-no-answers': {
    what: 'sets.json names no component, fault or answer: only ids, sizes, domains, dates and hashes.',
    run: () => {
      const allowed = new Set(['id', 'bundles', 'domain', 'made', 'sha256']);
      const data = JSON.parse(read('datasets/held-out/sets.json'));
      return (data.sets ?? []).flatMap((s, i) => Object.keys(s).filter((k) => !allowed.has(k)).map((k) => `sets.json  set ${i} has the field ${k}`));
    },
  },
  'datasets-are-manifests': {
    what: 'No bundle or answer key is committed under datasets/: the bytes of a set are on Hugging Face.',
    run: () => files.filter((f) => f.startsWith('datasets/') && BUNDLE_FILE.test(f)).map((f) => `${f}  is data, not a manifest`),
  },
  'licence-is-apache': {
    what: 'The repository and every package state Apache-2.0.',
    run: () => {
      const out = [];
      if (!/Apache License\s+Version 2\.0/.test(read('LICENSE'))) out.push('LICENSE  is not the Apache License 2.0');
      for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x) && !x.includes('node_modules'))) {
        const license = JSON.parse(read(f)).license;
        if (license !== 'Apache-2.0') out.push(`${f}  license is ${license}`);
      }
      return out;
    },
  },
  'no-private-notes': {
    what: 'No working notes, held-out notes or scorer reports are committed.',
    run: () => files.filter((f) => /(^|\/)(fable|notes-[^/]*|held-out-notes[^/]*|scorecard-held-out[^/]*)(\/|$)/i.test(f)).map((f) => `${f}  is a private note`),
  },
  'one-direction': {
    what: 'Rootplant, Rootgarden and Rootproof import nothing from adapters/, where the tools under evaluation run (AGENTS.md, One direction).',
    run: () => files.filter((f) => /^(rootplant|rootgarden|rootproof)\/src\/.*\.(ts|js|mjs)$/.test(f) && /\bfrom\s+['"][^'"]*\badapters\//.test(read(f))).map((f) => `${f}  imports from adapters/`),
  },
};

let failed = 0;
for (const [id, rule] of Object.entries(RULES)) {
  const out = rule.run();
  if (out.length === 0) console.log(`ok    ${id}`);
  else {
    failed += out.length;
    console.log(`FAIL  ${id}: ${rule.what}`);
    for (const line of out) console.log(`        ${line}`);
  }
}
console.log(`\n${files.length} files read, ${Object.keys(RULES).length} rules.`);
if (failed) {
  console.log('FAILED');
  process.exit(1);
}
console.log('OK');
