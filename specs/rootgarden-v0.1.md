# Rootgarden 0.1: the first slice

A brief for building the first, small version of Rootgarden, the viewer of [rootgarden-spec.md](rootgarden-spec.md). It names
which requirements of that spec are in 0.1, which wait, and the limits of the work. Where this brief and the spec disagree, the
spec wins; ask the owner.

## Goal

A person opens a Rootplant bundle in a browser, sees what is in the ZIP and what each file is for, looks at its traces, and
then, only when they ask, sees the answer key laid over them, and a tool's answer beside it. Nothing leaves the computer.

## In 0.1

| Spec | What 0.1 does |
| --- | --- |
| RG-001 | Opens a bundle `.zip` under the browser limits (50 MB, 2 000 entries, 256 MiB inflated, counted while inflating) and checks every file against `manifest.json`, saying which check failed. Use the reader Rootproof already has, `readArchive` and `BROWSER_LIMITS` in `rootproof/src/core/archive.ts`, by import, if it builds for the browser as it is. Do not change it. If it cannot be imported as it is, stop and ask the owner; do not copy it. |
| RG-002, RG-003 | Opens a bundle `.zip` and a loose OTLP/JSON traces file, and nothing else. A loose file is marked **unsealed** on screen, with no answer key. A folder of bundles and a blind folder wait. |
| RG-004 | Parses in a Web Worker; the page stays responsive. The trace list is virtual. Target: Rootplant's largest bundle (4 000 flows) lists within 10 seconds. |
| RG-005 | An overview of the ZIP: each file, what it is for, whether the format requires it, its size, its checksum result, and its schema. The texts come from `schema/bundle-format.md` §1, kept in one content file of Rootgarden. |
| RG-010, RG-011 | The flows and runs as a list; one trace as a waterfall of spans with their attributes, status, events and links; a span link followed from a flow to the run it read, and back. |
| RG-014 | Opens with the key **hidden**. Nothing of `ground-truth.json` is in the page (DOM, memory of the page's main thread, address) until the reader turns the key on. With it on: mark the origin of the cause, each hop of the chain, and the decoys with their `why_not_causal`. |
| RG-015, part | Opens an answer (`schema/answer.schema.json`) for the bundle, refuses one whose `bundle_id` differs, and lists every suspect with its rank, `reason` and `span` (as a link to that span). **No class** of a suspect in the brief; it was added before the release, see below. |
| RG-018 to RG-020 | Runs in the browser without a server, under the same security headers as Rootplant (`rootplant/vercel.json`, `rootplant/security-headers.json`), and sends nothing. Every string from a file is shown as text, never HTML or Markdown; strings over 2 000 characters are cut with a way to see them whole. The address never carries data from a file. |
| RG-021 | Usable with the keyboard alone. |

Acceptance in 0.1: RG-ACC-001, RG-ACC-003 (a bundle that inflates past the limit is refused with the reason), RG-ACC-004 and
RG-ACC-007, each as an automated test, and RG-ACC-008 measured once and written in the README.

## Not in 0.1

- The class of a suspect (cause, cause service, path, decoy, other) with Rootproof's scoring code (rest of RG-015) was left out
  of the brief and built afterwards, before the release: Rootgarden imports `rootproof/src/core/name-sets.ts`, the code the
  scorer and `rootlab inspect` use. The test of RG-ACC-005 on the golden cases G1 to G5 is not written.
- Logs and metrics (RG-013), filters (RG-012), scorecards (RG-016), held-out blind folders (RG-017).
- The help and guide system (RG-007 to RG-009) and info icons from the schemas (RG-006). A short "What is this?" paragraph per
  view is enough.
- Moving the archive reader, the scoring code or the design system into shared packages. That changes Rootplant and Rootproof
  and is done later, by the owner's decision.

## Limits of the work

- Write only in `rootgarden/`, plus: a job for it in `.github/workflows/` (no third-party actions, like `rootplant.yml`), its
  line in `scripts/check-repo.mjs` or the root `package.json` `verify` if needed, the Rootgarden rows of `README.md`,
  `docs/index.html` and `specs/next-steps.md`, `MAP` in `docs/system-map.html`, and a line under *Unreleased* in `CHANGELOG.md`.
  Nothing in `rootplant/`, `rootproof/`, `cli/`, `schema/` or `adapters/`.
- Stack as Rootplant's: TypeScript, Vite, Vitest, no framework, exact versions in `package.json`, `npm ci --ignore-scripts`.
  Every dependency is named in the PR with why; fewer is better.
- `rootgarden/` has its own `README.md`, `package.json`, `verify` script (typecheck, check, tests, build) and a browser test
  under the security headers, as `rootplant/scripts/browser-tests.mjs` does.
- Follow `AGENTS.md`: signed-off (`-s`) commits, one change each. A commit on a branch needs no signing key: a maintainer signs
  it when it lands on `main` ([CONTRIBUTING.md](../CONTRIBUTING.md)). The first line is under 72 characters and
  starts with a verb, and the message ends with `Assisted-by: <the tool>`. `npm run verify` and
  `node rootplant/scripts/history-check.mjs --require-signoff origin/main..HEAD` pass before any push.
- Never put a private email, a company name or a local path in the repository. The author is "Jesper Karlsson (aka Otrobonita)".
- Publishing is the owner's step: no push, PR, deploy or upload without the owner's yes.

## Done when

The branch passes verify and CI's checks, the four acceptance tests run in CI, the README of `rootgarden/` says how to start it
and what 0.1 leaves out, and the owner has been asked whether to push and open a PR.
