#!/usr/bin/env node
// The fixed sample of a published set (specs/ui-spec.md UI-020..023): about 30 bundles chosen by a published seed, with every
// template, several fault types and negative controls of both arms. It is a set of its own, with a manifest of its own.
//
//   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2.json --seed 2026 --out-manifest datasets/published/dev-v2-sample.json
//   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2-sample.json --from <folder of the set> --copy-to <folder>
//   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2.json --seed 2026 --check datasets/published/dev-v2-sample.json
//
// The choice reads only the file names and hashes of the manifest, never a bundle, so anyone can make it again without the
// bytes. For each template it takes `--faults-per-template` fault types (8 unless given), one bundle of each, and one negative
// control of each arm. Among candidates, the one with the smallest SHA-256 of "<seed>:<name>" wins: no random numbers, no order
// of a file system. With --copy-to it copies the chosen bundles out of a folder of the set (flat, or in the set's sub-folders),
// checks each one's SHA-256 against the manifest, and writes nothing else.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const fail = (message) => {
  console.error(`fixed-sample: ${message}`);
  process.exit(2);
};
const sha = (text) => createHash('sha256').update(text).digest('hex');

const manifestPath = flag('manifest');
if (!manifestPath) fail('give --manifest <published manifest>.');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

if (args.includes('--copy-to')) {
  const from = flag('from');
  const to = flag('copy-to');
  if (!from || !to) fail('give --from <folder of the set> and --copy-to <folder>.');
  if (existsSync(to)) fail(`${to} exists; give a folder that does not.`);
  mkdirSync(to, { recursive: true });
  for (const [file, want] of Object.entries(manifest.files)) {
    const name = path.basename(file);
    const source = [path.join(from, file), path.join(from, name)].find((p) => existsSync(p));
    if (!source) fail(`${name} is not in ${from}.`);
    const got = createHash('sha256').update(readFileSync(source)).digest('hex');
    if (got !== want) fail(`${name} has SHA-256 ${got}, the manifest says ${want}.`);
    copyFileSync(source, path.join(to, name));
  }
  console.log(`Copied ${Object.keys(manifest.files).length} bundles to ${to}, each checked against ${manifestPath}.`);
  process.exit(0);
}

const seed = flag('seed');
if (!/^\d+$/.test(seed ?? '')) fail('give --seed <number>.');
const perTemplate = Number(flag('faults-per-template', '8'));
const out = flag('out-manifest');

// rootplant-<template>-<fault>-<size>-<seed>-<id>.zip, and rootplant-<template>-negative-<arm>-<size>-<seed>-<id>.zip
const NAME = /^rootplant-([a-z]+)-(.+)-(\d+)-(\d+)-([0-9a-f]{12})\.zip$/;
const bundles = Object.entries(manifest.files).map(([file, sha256]) => {
  const m = NAME.exec(path.basename(file));
  if (!m) fail(`${file} is not named the way Rootplant names a bundle.`);
  return { file, sha256, template: m[1], fault: m[2], rank: sha(`${seed}:${path.basename(file)}`) };
});
const byRank = (a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0);
const first = (list) => [...list].sort(byRank)[0];

const chosen = [];
for (const template of [...new Set(bundles.map((b) => b.template))].sort()) {
  const mine = bundles.filter((b) => b.template === template);
  for (const arm of ['negative-inert', 'negative-shuffled']) {
    const pick = first(mine.filter((b) => b.fault === arm));
    if (!pick) fail(`${template} has no ${arm} control.`);
    chosen.push(pick);
  }
  const faults = [...new Set(mine.filter((b) => !b.fault.startsWith('negative-')).map((b) => b.fault))]
    .map((fault) => ({ fault, rank: sha(`${seed}:${template}:${fault}`) }))
    .sort(byRank)
    .slice(0, perTemplate);
  if (faults.length < perTemplate) fail(`${template} has only ${faults.length} fault types.`);
  for (const { fault } of faults) chosen.push(first(mine.filter((b) => b.fault === fault)));
}
chosen.sort((a, b) => (a.file < b.file ? -1 : 1));

const sample = {
  id: `${manifest.id}-sample`,
  sample_of: manifest.id,
  rootplant: manifest.rootplant,
  seed: Number(seed),
  rule: `For each template: one negative control of each arm, and ${perTemplate} fault types with one bundle each. Among candidates, the smallest SHA-256 of "<seed>:<file name>" wins; fault types are ranked by the SHA-256 of "<seed>:<template>:<fault>".`,
  command: `node scripts/fixed-sample.mjs --manifest ${manifestPath.replaceAll('\\', '/')} --seed ${seed} --faults-per-template ${perTemplate}`,
  bundles: chosen.length,
  files: Object.fromEntries(chosen.map((b) => [b.file, b.sha256])),
  huggingface: manifest.huggingface,
  licence: manifest.licence,
};
const text = `${JSON.stringify(sample, null, 2)}\n`;
const check = flag('check');
if (check) {
  // The published sample must be what its seed gives (specs/public-results-spec.md PR-008)
  if (!existsSync(check) || readFileSync(check, 'utf8') !== text) fail(`${check} is not what seed ${seed} gives. Run: ${sample.command} --out-manifest ${check}`);
  console.log(`OK: ${check} is what seed ${seed} gives`);
} else if (out) {
  writeFileSync(out, text);
  console.log(`Wrote ${out}: ${chosen.length} bundles from ${manifest.id}, seed ${seed}.`);
} else process.stdout.write(text);
