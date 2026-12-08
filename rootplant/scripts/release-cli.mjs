#!/usr/bin/env node
// `npm run release:cli`: builds the files that are attached to a release (specs/cli-spec.md RP-CLI-039).
//
// It runs only on a commit that carries a release tag `vX.Y.Z`, with nothing changed, so the file says that tag as its version
// and anyone who builds the same tag gets the same bytes. It writes dist-cli/rootplant.mjs and dist-cli/SHA256SUMS, and
// publishes nothing: attaching them to the release is the owner's step, and the script prints how.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (message) => {
  console.error(`release-cli: ${message}`);
  process.exit(1);
};
const git = (args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

const tag = git(['describe', '--tags', '--exact-match', 'HEAD']);
if (!/^v\d+\.\d+\.\d+$/.test(tag)) fail('HEAD carries no release tag vX.Y.Z. Check out the tag first: git checkout vX.Y.Z');
if (git(['status', '--porcelain']) !== '') fail('the checkout has changes. Build a release from a clean checkout of the tag.');

// The version must come from the tag, not from the environment (scripts/version.mjs reads ROOTPLANT_VERSION first)
const env = { ...process.env };
delete env.ROOTPLANT_VERSION;
execFileSync(process.execPath, ['scripts/build-cli.mjs'], { cwd: root, env, stdio: 'inherit' });

const file = path.join(root, 'dist-cli', 'rootplant.mjs');
const bytes = readFileSync(file);
const version = tag.slice(1);
if (!bytes.includes(`"${version}"`)) fail(`dist-cli/rootplant.mjs does not carry the version ${version}`);
const sha256 = createHash('sha256').update(bytes).digest('hex');
// The format of sha256sum, so `sha256sum -c SHA256SUMS` checks the file
writeFileSync(path.join(root, 'dist-cli', 'SHA256SUMS'), `${sha256}  rootplant.mjs\n`);

console.log(`\nrootplant.mjs ${version}  ${bytes.length} bytes`);
console.log(`sha256 ${sha256}`);
console.log('\nAttach both files to the release (the owner\'s step), from rootplant/:');
console.log(`  gh release upload ${tag} dist-cli/rootplant.mjs dist-cli/SHA256SUMS`);
