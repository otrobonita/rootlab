#!/usr/bin/env node
// `npm run release:cli`: builds the files of Rootproof that are attached to a release (specs/rootproof-spec.md §7).
//
// It runs only on a commit that carries a release tag `vX.Y.Z`, with nothing changed, so the file says that tag as its version
// and anyone who builds the same tag gets the same bytes. It writes dist-cli/rootproof.mjs and dist-cli/rootproof.mjs.sha256,
// and publishes nothing: attaching them to the release is the owner's step, and the script prints how.
//
// The hash has a file of its own, not a line in `SHA256SUMS`: a release holds Rootplant's `SHA256SUMS` too, which names
// rootplant.mjs alone, and two files of one name cannot be attached to one release.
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

const tag = git(['describe', '--tags', '--exact-match', '--match', 'v[0-9]*', 'HEAD']);
if (!/^v\d+\.\d+\.\d+$/.test(tag)) fail('HEAD carries no release tag vX.Y.Z. Check out the tag first: git checkout vX.Y.Z');
if (git(['status', '--porcelain']) !== '') fail('the checkout has changes. Build a release from a clean checkout of the tag.');

// The version must come from the tag, not from the environment (scripts/version.mjs reads ROOTPROOF_VERSION first)
const env = { ...process.env };
delete env.ROOTPROOF_VERSION;
execFileSync(process.execPath, ['scripts/build-cli.mjs'], { cwd: root, env, stdio: 'inherit' });

const file = path.join(root, 'dist-cli', 'rootproof.mjs');
const bytes = readFileSync(file);
const version = tag.slice(1);
if (!bytes.includes(`"${version}"`)) fail(`dist-cli/rootproof.mjs does not carry the version ${version}`);
const sha256 = createHash('sha256').update(bytes).digest('hex');
// The format of sha256sum, so `sha256sum -c rootproof.mjs.sha256` checks the file
writeFileSync(path.join(root, 'dist-cli', 'rootproof.mjs.sha256'), `${sha256}  rootproof.mjs\n`);

console.log(`\nrootproof.mjs ${version}  ${bytes.length} bytes`);
console.log(`sha256 ${sha256}`);
console.log("\nAttach both files to the release (the owner's step), from rootproof/:");
console.log(`  gh release upload ${tag} dist-cli/rootproof.mjs dist-cli/rootproof.mjs.sha256`);
