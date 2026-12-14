// The version of Rootgarden comes from Git and from nowhere else (AGENTS.md). A commit that carries a release tag `vX.Y.Z` is
// that version, without the v; any other commit is its short id.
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
  const given = env.ROOTGARDEN_VERSION?.trim();
  if (given && SAFE.test(given)) return given;
  const tag = git(['describe', '--tags', '--exact-match', '--match', 'v[0-9]*', 'HEAD']).replace(/^v/, '');
  const commit = git(['rev-parse', '--short=7', 'HEAD']);
  const version = tag || commit;
  if (!version || !SAFE.test(version)) return 'unversioned';
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  return dirty ? `${version}-dirty` : version;
}
