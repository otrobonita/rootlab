# Instructions for a change

The rules of the repository ([../AGENTS.md](../AGENTS.md)) apply here. These add what is particular to Rootproof.

## What Rootproof is

The scorer of Rootlab: it checks bundles, writes a blind folder for a tool to read, scores a tool's answers by
[`../schema/scoring.md`](../schema/scoring.md) and compares scorecards. It has no server, no accounts and no AI. The normative
spec is [`../specs/rootproof-spec.md`](../specs/rootproof-spec.md); the order of work is
[`../specs/rootproof/3-tasks.md`](../specs/rootproof/3-tasks.md).

## Read first

1. [`../schema/scoring.md`](../schema/scoring.md): every figure is defined there and nowhere else (`SC-001`).
2. [ARCHITECTURE.md](ARCHITECTURE.md), for where the code lives.
3. [SECURITY.md](SECURITY.md), for what must keep holding.
4. [`../specs/rootproof/5-decisions.md`](../specs/rootproof/5-decisions.md), for the rules decided while building that no
   other document states.

## Work

- Run `npm run verify` before every commit: typecheck, the file check, the tests and the one-file command. The tests
  make bundles with Rootplant's command, so `../rootplant/` must be installed too (`npm ci --ignore-scripts` there).
- A test first, then the code. Never weaken a rule of `scripts/check.mjs`, loosen a gate of
  [`../specs/rootproof/4-evaluation-plan.md`](../specs/rootproof/4-evaluation-plan.md), or skip a failing test.
- The scorer runs no tool, starts no process and opens no connection (`SC-005`, rule `scorer-offline`). An adapter is a
  program of its own, in `../adapters/`.
- The core (`src/core/`) imports nothing from Node, so that it runs in a browser too (`SC-008`). It imports nothing from
  Rootplant (`SC-010`).
- After changing a file in `../schema/`, run `node scripts/compile-schemas.mjs`.
- After adding or upgrading a package, update `NOTICE.md`. Use one exact version, and install with `npm ci --ignore-scripts`.
- When work stops before a task is done, the state goes in `CONTINUE.md`, which is never committed.

## Never commit

- A held-out set, an answer key of one, or a scorecard of one that names a fault or a bundle.
- A secret, an environment file, build output (`dist-cli/`) or `node_modules/`.
- A path of someone's computer, or the email address of a person.

## Versions

- The version of Rootproof comes from Git: a commit that carries a release tag `vX.Y.Z` of Rootlab is that version, any other commit
  is its short id (`scripts/version.mjs`). `package.json` stays at `0.0.0`.
- The versions of the formats stay in the data: `scorecard_version`, `scoring_version`, `answer_version`, `blind_version`.
