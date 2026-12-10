# Contributing

The rules are in [AGENTS.md](AGENTS.md). This page is the set-up and the steps.

## Set up

You need Node.js 22.12 or later (`.nvmrc` says 22) and git.

```bash
npm ci --ignore-scripts
```

`--ignore-scripts` keeps packages from running code at install time. `.npmrc` makes that the default for every
`npm install` in this folder too, and `engine-strict` refuses a Node.js version the project doesn't support. The browser
test uses Chrome or Edge if one is installed; otherwise install a browser for it once with
`npx playwright install chromium`.

### Signed commits (maintainers)

Every commit and tag on `main` is signed with an SSH key by a maintainer. A contributor only signs off (`git commit -s`;
see the root [CONTRIBUTING.md](../CONTRIBUTING.md)). A maintainer sets this up once per clone:

```bash
git config user.email "<your-id>+<your-name>@users.noreply.github.com"
git config commit.gpgsign true
git config tag.gpgsign true
git config gpg.format ssh
git config user.signingkey <path to your signing public key>
git config gpg.ssh.allowedSignersFile .github/allowed_signers
```

A new maintainer's noreply address and public key go as one line into `.github/allowed_signers`, in a commit signed by
an existing maintainer. Then
`git log --show-signature` shows "Good signature" for your commits.

If your key has a passphrase, load it into your SSH agent before you commit, so git can sign without asking each time.
On Windows, point git at the Windows OpenSSH, which uses the Windows ssh-agent service:

```bash
git config gpg.ssh.program "C:/Windows/System32/OpenSSH/ssh-keygen.exe"
```

### Check before every push

```bash
git config core.hooksPath rootplant/.githooks
```

The path counts from the top of the repository, where git runs a hook. The `pre-push` hook in `.githooks/` runs the
check of the whole repository, `npm run check` of this folder and the history check with signatures before every push.
After a change in `rootproof/`, run its `npm run verify` yourself: the hook does not.

### Sharing the repository

To give someone a copy (a reviewer, an auditor), use `git archive`. It takes only the tracked files. Don't zip the
folder: `.git/config` holds local settings, such as the path to your signing key, and ignored files may hold anything.

## A change

1. Make a branch from `main`.
2. Make the change, with its spec and tests.
3. Run `npm run verify`.
4. Commit one change at a time (see [AGENTS.md](AGENTS.md)).
5. Run `node scripts/history-check.mjs --require-signoff main..HEAD`.
6. Open a pull request and fill in the template.
7. A maintainer lands it: they rebase its commits onto `main` with their own signature
   (`git rebase -S --committer-date-is-author-date main`), which keeps the author and the sign-off, run
   `node scripts/history-check.mjs --require-signed main..HEAD`, push to `main` and close the pull request with a comment that names the commits and says that the change has landed.
   A closed pull request otherwise reads as a refusal.
   A maintainer's own pull request may instead be merged with the button **Merge pull request** (a merge commit), not
   squash or rebase: the history check accepts a merge commit that GitHub signed and that adds nothing to its two
   parents, when both parents are signed.

## The history

`node scripts/history-check.mjs` reads every commit, not only today's files. A secret, a personal address or a
local path stays in the history after the file is corrected, and a published history can't be taken back. Run it
before every push; the `pre-push` hook does it for you.

## Keys

The signing key is personal, one per person, and registered as a Signing Key on the code host.

- **Lost or exposed key:** remove it from the code host and from `.github/allowed_signers` at once, in a commit signed
  with a new key, and say in the message why. Commits made with the old key stay valid in the history, because they
  were good when they were made.
- **A new key** gets its own commit adding it to `.github/allowed_signers`.
- **Rotation:** replace a key at least every two years, or when a computer that held it leaves your hands.
