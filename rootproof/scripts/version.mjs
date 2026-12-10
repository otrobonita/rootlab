// The version of Rootproof comes from Git and from nowhere else (AGENTS.md). A commit that carries a release tag `vX.Y.Z` is
// that version, without the v; any other commit is its short id. Every release tag names a release of all of Rootlab, Rootplant
// and Rootproof alike, and other tags are not read.
// Nothing in the repository holds a version number that a person typed.
//
// The command reads it once (bin/rootproof.mjs) and the build writes it into the one-file command (scripts/build-cli.mjs).
// Where there is no Git (a build from an archive), ROOTPROOF_VERSION is used, and failing that the word "unversioned".
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAFE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/;

const git = (args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** The version of this checkout. `env` is the environment to read; tests pass their own. */
export function gitVersion(env = process.env) {
  const given = env.ROOTPROOF_VERSION?.trim();
  if (given && SAFE.test(given)) return given;
  const tag = git(['describe', '--tags', '--exact-match', '--match', 'v[0-9]*', 'HEAD']).replace(/^v/, '');
  const commit = git(['rev-parse', '--short=7', 'HEAD']);
  const version = tag || commit;
  if (!version || !SAFE.test(version)) return 'unversioned';
  // a build with changes that are not committed is not that commit
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  return dirty ? `${version}-dirty` : version;
}
