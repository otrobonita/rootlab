# Security

## Reporting a vulnerability

Report a vulnerability through the private vulnerability report of this repository (the Security tab, "Report a
vulnerability"). Do not open a public issue for a vulnerability.

## What holds today

Each line names what enforces it: a rule of `npm run check` (`scripts/check.mjs`) or a test.

| Area | Fact | Enforced by |
|---|---|---|
| The answer key and the tool | `score` and `compare` start no process, load no adapter and open no connection. A tool reads a blind folder, which holds nothing of the answer key but `target_outcome`. | Rule `scorer-offline`, `tests/blind-folder.test.ts` |
| Hostile archives | An archive is refused (`invalid_archive`) when it is larger than 100 MB, holds more than 2,000 entries, a path with `..`, a leading `/` or a drive letter, or a link, or inflates to more than 1 GiB, counted while it inflates whatever its headers say. | `tests/archive-safety.test.ts` |
| Changed bundles | Every file of a bundle is checked against `manifest.json`, and every bundle against `index.json` when there is one, before an answer key is read and before anything is written. | `tests/archive-safety.test.ts`, `tests/scorer-golden.test.ts` |
| Held-out sets | `score --held-out` writes the totals only and prints nothing that names a bundle or a fault. | `tests/scorer-golden.test.ts`, `tests/cli.test.ts` |
| Code from strings | Code never parses HTML from a string and never runs a string as code. The schema validators are generated before the build, not compiled at run time. | Rules `no-html-strings` and `schemas-compiled` |
| Other servers | The code names no server outside this computer. | Rule `no-remote-urls` |
| Writing | The command writes only under `--out`, each file whole or not at all, and never over a file that exists unless `--force` is given. | `tests/cli.test.ts` |
| Secrets and personal data | No file holds a key, a token, a password, a personal email address or a path of someone's computer. | Rules `no-secrets`, `no-local-paths`, `no-personal-addresses` and `no-env-files` |
| Dependencies | Every dependency has one exact version and a lockfile. Installs run without install scripts. `npm audit` fails on a known moderate or worse weakness that is not accepted with a reason and a date. | Rule `exact-versions`, `.npmrc`, `scripts/audit-check.mjs` |
| Licences | `NOTICE.md` lists every bundled package. The one-file command holds every licence text. | Rule `notice-complete`, `scripts/build-cli.mjs` |

## What the browser stores

Phase A has no page, so nothing is stored. When the app comes (phase C), every key it keeps is listed here; `npm run check`
(rule `storage-documented`) fails when the code uses a key that this table does not list.

| Key | Where | What it holds | How long |
|---|---|---|---|
