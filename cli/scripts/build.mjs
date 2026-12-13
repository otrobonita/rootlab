#!/usr/bin/env node
// `npm run build` in cli/: fills dist/ with what the package runs (specs/rootlab-cli-spec.md RLC-030..033).
//
// It builds the one-file command of each part (Rootplant's and Rootproof's build:cli), copies the two files, the published
// schemas that the dispatcher prints, the licence and the notice, and writes the version. With --release it runs only on a
// clean checkout of a release tag vX.Y.Z whose version is the package's, so the package holds the same bytes as the release
// files of that tag. It publishes nothing: `npm publish` is the owner's step.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(pkg, '..');
const dist = path.join(pkg, 'dist');
const release = process.argv.includes('--release');
const fail = (message) => {
  console.error(`build: ${message}`);
  process.exit(1);
};
const git = (args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

let version;
if (release) {
  const tag = git(['describe', '--tags', '--exact-match', 'HEAD']);
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) fail('HEAD carries no release tag vX.Y.Z. Check out the tag first: git checkout vX.Y.Z');
  if (git(['status', '--porcelain']) !== '') fail('the checkout has changes. Build a release from a clean checkout of the tag.');
  version = tag.slice(1);
  const own = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  if (own !== version) fail(`cli/package.json says ${own}, the tag says ${version}. Set the version in the release change.`);
}

// The parts read their version from the environment first; a release must take it from the tag
const env = { ...process.env };
delete env.ROOTPLANT_VERSION;
delete env.ROOTPROOF_VERSION;
for (const part of ['rootplant', 'rootproof']) {
  execFileSync(process.execPath, ['scripts/build-cli.mjs'], { cwd: path.join(root, part), env, stdio: 'inherit' });
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(path.join(dist, 'schemas'), { recursive: true });
const sums = [];
for (const part of ['rootplant', 'rootproof']) {
  const from = path.join(root, part, 'dist-cli', `${part}.mjs`);
  const bytes = readFileSync(from);
  if (release && !bytes.includes(`"${version}"`)) fail(`${part}.mjs does not carry the version ${version}`);
  copyFileSync(from, path.join(dist, `${part}.mjs`));
  sums.push(`${createHash('sha256').update(bytes).digest('hex')}  ${part}.mjs`);
}
for (const name of ['answer', 'scorecard', 'comparison', 'tabular']) {
  copyFileSync(path.join(root, 'schema', `${name}.schema.json`), path.join(dist, 'schemas', `${name}.schema.json`));
}
copyFileSync(path.join(root, 'LICENSE'), path.join(dist, 'LICENSE'));
copyFileSync(path.join(root, 'NOTICE.md'), path.join(dist, 'NOTICE.md'));
// Outside a release, the version is the one the parts were built with (scripts/version.mjs of each)
version ??= execFileSync(process.execPath, [path.join(dist, 'rootplant.mjs'), '--version'], { encoding: 'utf8' }).trim();
writeFileSync(path.join(dist, 'version.txt'), `${version}\n`);

console.log(`\nrootlab ${version}`);
for (const line of sums) console.log(`sha256 ${line}`);
console.log(release
  ? '\nThe two hashes must match the release files of the tag. Then publish, from cli/ (the owner\'s step):\n  npm publish --access public'
  : '\nNot a release build. npm publish runs the release build itself and stops unless HEAD is a clean release tag.');
