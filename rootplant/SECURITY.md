# Security

## Reporting a vulnerability

Report a vulnerability through the private vulnerability report of this repository (the Security tab, "Report a
vulnerability"). Do not open a public issue for a vulnerability.

No time for an answer is promised yet.

## What holds today

Each line names what enforces it: a rule of `npm run check` (`scripts/check.mjs`), the history check
(`scripts/history-check.mjs`), the browser test (`scripts/browser-tests.mjs`) or a unit test.

| Area | Fact | Enforced by |
|---|---|---|
| Code from strings | Browser code never parses HTML from a string and never runs a string as code. The schema validators are generated before the build, not compiled in the browser. | Rules `no-html-strings` and `schemas-compiled` |
| Other servers | The app loads nothing from another server, and its styles use no `data:` URLs. | Rules `no-remote-urls` and `no-data-urls`, the browser test |
| Headers | `security-headers.json` holds the Content-Security-Policy and the other headers. That includes HSTS and a Permissions-Policy that turns off device and tracking features. `vite preview` sends exactly that list, and so does the host, from `vercel.json`. The built app works under it with no violation. | The browser test, rule `host-headers` |
| Where data goes | A dataset leaves the browser only when the user presses Send, and only to an http address on this computer (`127.0.0.1` or `localhost`), checked again when the request is made. Besides the app's own origin (`'self'`), the policy's `connect-src` allows only those two hosts. The app calls the network from one module only. Embedded in a host's frame (`?host=ordinance`), it also posts a dataset to its parent window when the user presses Analyse in Ordinance, on the same origin only; that dataset stays in the browser. | `tests/analysis-targets.test.ts`, `tests/host-link.test.ts`, rule `network-in-one-place`, the policy's `connect-src` |
| Command line | The `rootplant` command opens no network connection and starts no server that listens. It reads only the files the caller names and writes only under `--out`, never over a file that exists unless `--force` is given. It shares the core with the app and nothing else. Built as one file (`npm run build:cli`), it imports nothing but Node and holds the licence text of every package in it. The file a release carries is built from the signed tag with nothing changed (`npm run release:cli`), with its SHA-256 in `SHA256SUMS`; CI builds it again for the tag and shows its hash, so the two can be compared. | Rule `cli-apart`, `tests/cli.test.ts`, `tests/cli-bundles.test.ts`, `tests/cli-single-file.test.ts` |
| Secrets and personal data | No file, no commit and no commit message holds a key, a token, a password, a personal email address or a path of someone's computer. Every file is checked except known binary kinds, including files without an extension. No environment file is in the repository. | Rules `no-secrets`, `no-local-paths`, `no-personal-addresses` and `no-env-files`, the history check |
| Commits | Each commit uses a noreply address and has a clear message. With `--require-signed`, each commit and tag signature is verified against `.github/allowed_signers`. A merge commit from GitHub's merge button passes when GitHub signed it and it adds nothing to its two parents. One published merge commit with a personal address is listed as an accepted exception in the check. CI checks the whole history on every push, and the commits of a pull request. | The history check |
| Dependencies | Every dependency has one exact version and a lockfile. Installs run without install scripts. `.npmrc` makes `npm install` skip install scripts by default. `npm audit` runs on every push and pull request, and fails on a known moderate or worse vulnerability. | Rule `exact-versions`, `.npmrc`, `npm audit` in CI |
| Licences | `NOTICE.md` lists every bundled package. The build ships every licence text in `dist/licenses/`. | Rule `notice-complete` |
| Bill of materials | The build writes `dist/sbom.cdx.json` (CycloneDX 1.6) from the lockfile, with a SHA-512 per package. The same lockfile gives the same file. | `scripts/postbuild.mjs` |
| Claims | Text for readers claims no conformity. | Rule `no-claims` |

## What the browser stores

Everything Rootplant keeps in the browser is listed here. All of it is functional: none of it is personal data, none of
it tracks anyone, and none of it leaves the browser. `npm run check` (rule `storage-documented`) fails when the code uses
a key that this table does not list, or the table lists a key the code no longer uses.

| Key | Where | What it holds | How long |
|---|---|---|---|
| `rootplant.about.hidden` | `localStorage` | Whether About shows at start | Until the user clears it |
| `rootplant.about.shownThisSession` | `sessionStorage` | That About was shown in this tab | Until the tab closes |
| `rootplant.ui.advanced` | `localStorage` | Simple or Advanced view | Until the user clears it |
| `rootplant.analysis.v1` | `localStorage` | The chosen Send target and its addresses on this computer | Until the user clears it |
| `rootplant.quote` | `localStorage` | Which of two quotes was shown last | Until the user clears it |
| `rootplant.quote.session` | `sessionStorage` | The quote shown in this tab | Until the tab closes |
| `rootplant-shell-<version>` | Cache Storage (`public/sw.js`) | The app's own files, for offline use | Until a new version replaces it |

## Host and release controls

In place on GitHub (`otrobonita/rootlab`):

- **Branch ruleset on `main`:** deletions restricted, force pushes blocked, signed commits required, changes require a pull request (`Merge` only), and the CI job `check` must pass before a merge.
- **Sign-off:** commits made on GitHub's website must be signed off, as every other commit is (DCO).
- **Private vulnerability reporting:** enabled, so a report reaches the maintainers without being public.
- **Secret Protection & push protection:** enabled to scan commits and block pushes that contain supported secrets.
- **Dependabot:** dependency graph, Dependabot alerts, and security updates enabled alongside `npm audit` in CI.
- **Signed release tags:** a release is a signed tag `vX.Y.Z` on a commit of `main`. The `rootplant` command is attached to the release with its `SHA256SUMS`, built from the tag by `npm run release:cli`.

Not in place yet:

- A time within which a report is answered.
- A required second-person review before merge (currently `0` approvals).
- A deploy that waits for the check. The host deploys on its own; until it is set to wait for a green check, a deploy can come from a commit the check has not passed.
- Send to a server that needs a login. It is designed in [specs/analysis-targets.md](specs/analysis-targets.md), and
  not built.
