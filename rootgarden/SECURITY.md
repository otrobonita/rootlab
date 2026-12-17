# Security

## Reporting a vulnerability

Report a vulnerability through the private vulnerability report of this repository (the Security tab, "Report a
vulnerability"). Do not open a public issue for a vulnerability.

## What holds today

Each line names what enforces it: a rule of `npm run check` (`scripts/check.mjs`) or a test.

| Area | Fact | Enforced by |
|---|---|---|
| Local and offline | Rootgarden runs in the browser, sends nothing anywhere. It asks only for its own files, from the place it was opened from: the app, and the two files of the example. | Rules `no-network`, `no-remote-urls`, `host-headers`, `scripts/browser-tests.mjs` |
| Hostile archives | A bundle `.zip` is read in a Web Worker under the browser limits: at most 50 MB, at most 2,000 entries, and at most 256 MiB inflated, counted while inflating whatever its headers say. Paths with `..`, leading `/`, drive letters, links and folders are refused. A file over 50 MB is refused by its size, before it is read. A loose file of traces is read as a stream and refused past 256 MiB. A folder may hold at most 50,000 files; a JSON file in it over 20 MB is not read. | `tests/archive.test.ts`, `tests/streaming.test.ts` |
| Changed bundles | Every entry of a bundle is checked against `manifest.json` (`bytes` and `sha256`), and any extra or missing file is refused with the reason. | `tests/archive.test.ts` |
| Answer key hidden | A bundle opens with the answer key hidden: no text of `ground-truth.json` enters the page DOM until the reader turns the key on. `scenario.yaml`, and the two names in `manifest.json` that can tell the fault, stay in the worker until then too. | `tests/ui.test.ts`, `tests/files.test.ts`, `scripts/browser-tests.mjs` |
| Code from strings | Browser code never parses HTML or Markdown from a string and never runs a string as code. Strings from files are rendered as text and cut at 2,000 characters with a control to expand. Precompiled schema validators avoid runtime code generation. | Rules `no-html-strings` and `schemas-compiled`, `tests/ui.test.ts` |
| Browser address | The address never carries data from a file, a trace or span id, or whether the key is on. | Rule `no-url-state`, `tests/ui.test.ts` |
| Secrets and personal data | No file holds a key, a token, a password, a personal email address or a path of someone's computer. | Rules `no-secrets`, `no-local-paths`, `no-personal-addresses` and `no-env-files` |
| Dependencies | Every dependency has one exact version and a lockfile. Installs run without install scripts. `npm audit` fails on an unaccepted moderate or worse weakness. | Rule `exact-versions`, `.npmrc`, `scripts/audit-check.mjs` |
| Licences | `NOTICE.md` lists every bundled package. The build copies every licence text into `dist/licenses/` and writes `dist/sbom.cdx.json`. | Rule `notice-complete`, `scripts/postbuild.mjs` |

## What the browser stores

`npm run check` (rule `storage-documented`) fails when the code uses a key that this table does not list.

| Key | Where | What it holds | How long |
|---|---|---|---|
| `rootgarden-shell-<version>` | Cache Storage | The app's own HTML, CSS, JS, fonts, icons and example for offline use | Until a newer build replaces it |
| `rootgarden.about.hidden` | `localStorage` | Whether About shows at start | Until the user clears it |
| `rootgarden.about.shownThisSession` | `sessionStorage` | That About was shown in this session, so a reload does not show it again | Until the tab closes |
