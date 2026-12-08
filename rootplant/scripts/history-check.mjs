#!/usr/bin/env node
// The history check. It reads every commit that git holds, not only the files of today: a secret, a personal address or
// a path of someone's computer stays in the history after the file is corrected, and a published history cannot be taken
// back. Run it before the first push, before a pull request and before a release. It needs git and Node.js, and changes
// nothing.
//
//   node scripts/history-check.mjs                     every commit reachable from any branch
//   node scripts/history-check.mjs main..HEAD          only the commits of this branch
//   node scripts/history-check.mjs --require-signed    also fail a commit without a good signature
//                                                      (checked against .github/allowed_signers; a merge made
//                                                      by GitHub's merge button passes when it adds nothing)
//   --require-signoff                                  also fail a commit without a "Signed-off-by:" line for its
//                                                      author (the Developer Certificate of Origin). CI asks this
//                                                      of a pull request; a maintainer signs what lands on main.
//   --signers-from <ref>                               read the allowed signers from that commit, not from the
//                                                      working tree. CI passes the base branch for a pull request, so
//                                                      a pull request cannot add the key that its own commits use.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LOCAL_PATH, MAIL, MAIL_OK, SECRETS } from './patterns.mjs';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const args = process.argv.slice(2);
const requireSigned = args.includes('--require-signed');
const requireSignoff = args.includes('--require-signoff');
const signersAt = args.indexOf('--signers-from');
const signersRef = signersAt >= 0 ? args[signersAt + 1] : undefined;
if (signersAt >= 0 && !signersRef) {
  console.error('--signers-from needs a commit, such as origin/main.');
  process.exit(2);
}
const rangeArg = args.find((a, i) => !a.startsWith('--') && (signersAt < 0 || i !== signersAt + 1));
const range = rangeArg ? [rangeArg] : ['--all'];

let commits;
try {
  commits = git('log', ...range, '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%P%x1f%s%x1f%b%x1e')
    .split('\x1e')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [hash, an, ae, cn, ce, parents, subject, body] = c.split('\x1f');
      return { hash, an, ae, cn, ce, parents: parents ? parents.split(' ') : [], subject, body: body || '' };
    });
} catch {
  console.error('This folder has no git history that can be read.');
  process.exit(2);
}

// The allowed signers. From the working tree by default; from a given commit with --signers-from, because the working
// tree of a pull request is the pull request's own and could list its author's key.
let allowedSigners = '.github/allowed_signers';
if (signersRef) {
  let list;
  try {
    list = git('show', `${signersRef}:.github/allowed_signers`);
  } catch {
    console.error(`${signersRef} has no .github/allowed_signers to read.`);
    process.exit(2);
  }
  allowedSigners = path.join(mkdtempSync(path.join(tmpdir(), 'allowed-signers-')), 'allowed_signers');
  writeFileSync(allowedSigners, list);
}

// What must never be in a commit: the same definitions the file check uses (scripts/patterns.mjs)
const BIG = 1024 * 1024;

// A commit of more than this is hard to review as one change (the first commit of a repository is not counted)
const MANY_FILES = 40;
const MANY_LINES = 800;
const SKIP = ['.', ':(exclude)*package-lock.json', ':(exclude)*.woff2'];

const problems = [];
const notes = [];
const fail = (commit, why) => problems.push(`${commit.hash.slice(0, 7)}  ${why}`);

// A merge commit that GitHub's merge button made. It is accepted without a signature of an allowed signer when GitHub
// signed it, when it joins exactly two commits, and when it adds nothing to them: its files are the files that git itself
// gets from merging the two, so every line in it was written, and signed, in one of the two. Its author must still use a
// noreply address, like every author.
const GITHUB = /^GitHub <noreply@github\.com>$/;
const githubMerge = (c) => {
  if (c.parents.length !== 2 || !GITHUB.test(`${c.cn} <${c.ce}>`)) return false;
  if (!/^gpgsig /m.test(git('cat-file', 'commit', c.hash).split('\n\n')[0])) return false;
  try {
    return git('merge-tree', '--write-tree', ...c.parents).split('\n')[0] === git('rev-parse', `${c.hash}^{tree}`).trim();
  } catch {
    return false;
  }
};

// Published commits that break a rule and stay, each with the rule it may break and why. A published history cannot
// be changed without rewriting main, which is not done. A new exception is a change to this list, in a pull request.
const ACCEPTED = new Map([]);

for (const c of commits) {
  // The message: a reader of the history must see what changed without opening the change
  // GitHub writes the first line of its merge from the branch name, so that length is the branch's, not the author's
  if (!c.subject.trim()) fail(c, 'the commit has no message');
  else if (c.subject.length > 72 && !githubMerge(c)) fail(c, `the first line of the message has ${c.subject.length} characters; keep it under 72`);
  else if (/^(wip|fix|update|changes?|stuff|tmp|test)\.?$/i.test(c.subject.trim())) {
    fail(c, `the message "${c.subject}" does not say what changed`);
  }
  const message = `${c.subject}\n${c.body}`;
  // The Developer Certificate of Origin: the author states that they may submit the change under the licence
  if (requireSignoff && c.parents.length < 2) {
    const signoffs = [...c.body.matchAll(/^Signed-off-by: .* <([^>]+)>\s*$/gim)].map((m) => m[1].toLowerCase());
    if (!signoffs.includes(c.ae.toLowerCase())) fail(c, `the commit has no "Signed-off-by:" line for its author (git commit -s)`);
  }
  const byGitHub = githubMerge(c), accepted = ACCEPTED.get(c.hash);
  for (const address of byGitHub ? [c.ae] : [c.ae, c.ce]) {
    if (!MAIL_OK.test(address) && !accepted?.address) fail(c, 'the author or committer uses a personal address');
  }
  if (accepted) notes.push(`${c.hash.slice(0, 7)}  accepted as it is: ${accepted.why}`);
  // A message is part of the history too: no secret, no personal address and no local path in it
  for (const [re, what] of SECRETS) if (re.test(message)) fail(c, `the message holds ${what}`);
  for (const m of message.match(MAIL) || []) if (!MAIL_OK.test(m)) fail(c, 'the message holds the address of a person');
  if (LOCAL_PATH.test(message)) fail(c, "the message holds a path of someone's computer");

  if (c.parents.length === 1) {
    const stat = git('show', c.hash, '--format=', '--numstat', '--', ...SKIP)
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t'));
    const lines = stat.reduce((n, [add]) => n + (+add || 0), 0);
    if (stat.length > MANY_FILES || lines > MANY_LINES) {
      notes.push(`${c.hash.slice(0, 7)}  ${stat.length} files and ${lines} added lines: is this one change?`);
    }
  }
  if (c.parents.length > 1) notes.push(`${c.hash.slice(0, 7)}  ${byGitHub ? 'a merge commit by GitHub that adds nothing to its two parents' : 'a merge commit'}`);

  // The lines that the commit added
  let patch;
  try {
    patch = git('show', c.hash, '--format=', '--unified=0', '--no-color', '--text', '--', ...SKIP);
  } catch {
    fail(c, 'the change could not be read');
    continue;
  }
  let file = '';
  for (const line of patch.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.slice(6);
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    if (/^scripts\/(check|history-check|patterns)\.mjs$/.test(file)) continue;
    const text = line.slice(1);
    for (const [re, what] of SECRETS) if (re.test(text)) fail(c, `${file}: ${what}`);
    if (LOCAL_PATH.test(text)) fail(c, `${file}: a path of someone's computer`);
    for (const m of text.match(MAIL) || []) {
      if (!MAIL_OK.test(m) && !/\.(png|svg|woff2|json)$/.test(m)) fail(c, `${file}: the address ${m.replace(/^(.).*(@.*)$/, '$1…$2')} of a person`);
    }
  }

  // Signatures: verified against the allowed signers in the repository, so no code host is needed to trust them
  if (requireSigned && !byGitHub) {
    try {
      execFileSync('git', ['-c', `gpg.ssh.allowedSignersFile=${allowedSigners}`, 'verify-commit', c.hash], {
        cwd: root,
        stdio: 'ignore',
      });
    } catch {
      fail(c, 'the commit has no good signature from an allowed signer');
    }
  }
}

// Tags are signed too (tag.gpgsign), so each one is verified the same way as the commits
if (requireSigned) {
  for (const tag of git('tag', '--list').split('\n').filter(Boolean)) {
    try {
      execFileSync('git', ['-c', `gpg.ssh.allowedSignersFile=${allowedSigners}`, 'verify-tag', tag], {
        cwd: root,
        stdio: 'ignore',
      });
    } catch {
      problems.push(`${tag}  the tag has no good signature from an allowed signer`);
    }
  }
}

// Large files stay in the history for ever, and every copy of the repository carries them
const blobs = git('rev-list', '--objects', ...range).split('\n').filter(Boolean);
const sizes = execFileSync('git', ['cat-file', '--batch-check=%(objecttype) %(objectsize) %(objectname)'], {
  cwd: root,
  encoding: 'utf8',
  input: blobs.map((b) => b.split(' ')[0]).join('\n') + '\n',
  maxBuffer: 64 * 1024 * 1024,
}).split('\n');
const names = new Map(
  blobs.map((b) => {
    const i = b.indexOf(' ');
    return i < 0 ? [b, ''] : [b.slice(0, i), b.slice(i + 1)];
  }),
);
for (const s of sizes) {
  const [type, size, id] = s.split(' ');
  if (type === 'blob' && +size > BIG) problems.push(`${id.slice(0, 7)}  ${names.get(id)}: a file of ${(size / BIG).toFixed(1)} MB in the history`);
}

// Facts for a reader of the history
const signed = commits.filter((c) => /^gpgsig /m.test(git('cat-file', 'commit', c.hash).split('\n\n')[0])).length;
const people = new Set(commits.flatMap((c) => [`${c.an} <${c.ae}>`, `${c.cn} <${c.ce}>`]));

for (const p of new Set(problems)) console.log(`FAIL  ${p}`);
for (const n of notes) console.log(`NOTE  ${n}`);
console.log(`\n${commits.length} commits read. Commits that carry a signature: ${signed} of ${commits.length}.`);
console.log('Names and addresses in the history (they become public with the first push):');
for (const p of people) console.log(`  ${p.replace(/<(.).*(@.*)>/, '<$1…$2>')}`);
const count = new Set(problems).size;
console.log(
  `\n${count ? `${count} problems in the history` : 'OK: no secret, no path of a computer, no address of a person and no large file in the history'}`,
);
process.exit(count ? 1 : 0);
