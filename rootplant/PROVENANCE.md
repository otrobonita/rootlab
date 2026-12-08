# Provenance

This repository starts from a clean import. Its first commit is the tracked content of the earlier Rootplant
repository at one commit, after that repository was cleaned for audit. No history was carried over: how the code got
here is recorded in the source repository, not in this one.

| | |
|---|---|
| Source repository | `otrobonita-studios/rootplant` (kept as the record of earlier work) |
| Source branch | `chore/pre-import-cleanup` |
| Source commit | `060e388` (the full hash is in the message of this repository's first commit) |
| Import date | 2026-11-15 |
| Copyright holder | Jesper Karlsson (aka Otrobonita) |

The first commit is the tree of the source commit, plus changes made before it after a code and security review:

- Send accepts only http on this computer, checks the address again when it sends, and opens only a returned page on
  this computer, with `noopener`.
- The checks are wider:
  - every non-binary file and every commit message is checked
  - local paths on any drive are caught
  - addresses are matched whole
  - network calls are allowed in one module only
  - the browser storage keys are tied to `SECURITY.md`
  - the app and cache versions are tied to `package.json`
  - signed tags are verified
- CI keeps its token in the fetch step, runs on a fixed runner image, and checks the whole history on every push.
- HSTS and a modern Permissions-Policy are added.
- `.npmrc` turns off install scripts by default, and a `pre-push` hook runs the checks.
- The service worker uses relative paths, fetches pages from the network first, and its version is checked.
- `SECURITY.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `README.md` and the specs now match the code.

## What was done before the import

In the source repository, on `chore/pre-import-cleanup`:

- **Features:** Send to a trace gateway or Ordinance (RP-UX-070), the simple view with an Advanced switch (RP-UX-072), the
  Inspector with Timeline and Traces tabs (RP-UX-073), and removal of the AI assistant, its advisor route and its model
  keys (spec §8, retired).
- **Left out:** historical working notes, the hosting-topology spec and a story.
- **Code:** HTML from strings, a `data:` texture and code compiled from strings at runtime were removed, and Send was
  limited to addresses on this computer.
- **Guardrails:**
  - dependencies pinned to exact versions
  - `NOTICE.md`, licence texts and an SBOM in the build
  - strict security headers and a browser test under them
  - the file and history checks
  - a CI pipeline with no third-party actions
  - `AGENTS.md`, `CONTRIBUTING.md` and `SECURITY.md`

## How the import was made

1. The tree of the source commit was taken as it is, so only tracked files came along. Ignored local files
   (environment files, build output, captures, logs) could not.
2. `npm ci --ignore-scripts` and `npm run verify` passed on it: typecheck, file check, unit tests, build with licences
   and SBOM, and the browser test under the security headers.
3. `gitleaks` found no leak in the files.
4. The first commit names the responsible person with the code host's noreply address, names no tool, and is signed.
