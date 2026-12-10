import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// scripts/version.mjs in a repository of its own: only a release tag `vX.Y.Z` of Rootlab names the version (D-003).
describe('the version from Git', () => {
  let repo = '';
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  const version = () =>
    execFileSync(process.execPath, ['--input-type=module', '-e', "import('./scripts/version.mjs').then((m) => console.log(m.gitVersion({})))"], { cwd: repo, encoding: 'utf8' }).trim();

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'rootproof-version-'));
    mkdirSync(join(repo, 'scripts'));
    copyFileSync('scripts/version.mjs', join(repo, 'scripts', 'version.mjs'));
    writeFileSync(join(repo, 'README.md'), 'test\n');
    git('init', '--quiet');
    git('add', '.');
    git('commit', '--quiet', '-m', 'one');
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('is the short id of an untagged commit', () => {
    expect(version()).toBe(git('rev-parse', '--short=7', 'HEAD'));
  });

  it('reads no tag but a release tag', () => {
    git('tag', 'rootproof-v0.1.0');
    git('tag', 'docs-snapshot');
    expect(version()).toBe(git('rev-parse', '--short=7', 'HEAD'));
  });

  it('is the release tag without its v', () => {
    git('tag', 'v1.2.3');
    expect(version()).toBe('1.2.3');
  });
});
