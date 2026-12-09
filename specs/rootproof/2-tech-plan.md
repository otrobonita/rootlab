# Technical plan: Rootproof (`rootproof/` and `adapters/`)

Implements [`../rootproof-spec.md`](../rootproof-spec.md) by the rules of [`../../schema/scoring.md`](../../schema/scoring.md)
(0.2) and the answer format [`../../schema/answer.schema.json`](../../schema/answer.schema.json) (0.1), without changing them.

## 1. What is there

- **Contracts read:**
  - [`schema/bundle-format.md`](../../schema/bundle-format.md) (0.2): `manifest.json`, `bundle_id`, flows and runs of shared
    state linked by span links, the `ordinance.*` attributes.
  - [`schema/ground-truth.schema.json`](../../schema/ground-truth.schema.json): `root_cause`, `chain`, `symptoms`, `decoys`,
    `affected_trace_ids`, `inert`.
  - [`schema/answer.schema.json`](../../schema/answer.schema.json) (0.1) and [`schema/scoring.md`](../../schema/scoring.md)
    (0.2).
  - [`rootplant/specs/cli-conventions.md`](../../rootplant/specs/cli-conventions.md) (`CLI-001..053`) and
    [`design-system/`](../../design-system/).
- **Rules of the repository** ([`AGENTS.md`](../../AGENTS.md)): Apache-2.0; DCO sign-off; commits signed on `main`; no action
  from another project in CI; exact versions with `ignore-scripts=true`; no secret, personal address or path of a computer;
  tools named as products under evaluation, their insides never described.

## 2. Files, by phase

| Phase | Path | Change | Does | Risk |
|---|---|---|---|---|
| A | `schema/scorecard.schema.json` and its copy in `rootplant/public/schemas/rootplant/v1/` | Add | The scorecard of `scoring.md` section 7, with the held-out rule | A format others will read |
| A | `rootproof/package.json`, `.npmrc`, `.nvmrc` | Add | TypeScript, Vite, Vitest; exact versions; `ignore-scripts=true` | Supply chain |
| A | `rootproof/scripts/compile-schemas.mjs` | Add | Compiled validators for answer, scorecard, ground truth and bundle index; no `eval` at run time | CSP |
| A | `rootproof/src/core/{archive,sha256}.ts` | Add | Reads archives with the limits of PRF-SEC-004; checks manifests and `index.json` (`SC-003`) | Untrusted archives |
| A | `rootproof/src/core/{wilson,scorer,canonical-json,markdown}.ts` | Add | `scoring.md` 0.2, intervals, RFC 8785 JSON, Markdown | Correct figures |
| A | `rootproof/src/core/blind.ts` | Add | The blind folder with the OTLP projection (`PRF-BLD-*`) | Leaking the answer key |
| A | `rootproof/src/core/compare.ts` | Add | Compatibility of scorecards and tiers of overlapping intervals (`RF-011`, `RF-012`) | False ranking |
| A | `rootproof/src/cli/*`, `bin/rootproof.mjs`, `scripts/build-cli.mjs` | Add | `list`, `prepare`, `score`, `compare`, `validate`; one file `dist-cli/rootproof.mjs` | CLI contract |
| A | `rootproof/scripts/{check,audit-check,version}.mjs` | Add | Static rules, known weaknesses, version from Git | Release gate |
| A | `.github/workflows/rootplant.yml` | Change | Steps for `rootproof/` in the job `check` | The required check |
| B | `schema/tabular.md`, `rootproof/src/core/{otlp,tabular}.ts` | Add | The tabular projection, versioned (§3.2 of the spec) | Part of what is measured |
| B | `rootproof/src/core/baseline.ts` | Add | The baseline on the blind folder (`SC-007`) | The yardstick |
| B | `adapters/{node,python}/*` | Add | Adapters in processes of their own | Isolation (`SC-005`) |
| C | `rootproof/src/{worker,ui}/*`, `index.html`, `public/*` | Add | The app with views 01 to 05; scorer and baseline in two workers | Accessibility, CSP |
| C | `rootproof/scripts/{postbuild,browser-tests}.mjs`, `security-headers.json`, `vercel.json` | Add | Licences and CycloneDX 1.6 bill of materials; a real browser under the headers | Release gate |

### Packages of `rootproof/package.json`

The versions Rootplant pins, so that the repository has one set to audit:

- `dependencies`: `ajv` 8.20.0, `fflate` 0.8.3, `yaml` 2.9.1; from phase C `@fontsource/barlow-condensed` 5.3.0 and
  `@fontsource/ibm-plex-mono` 5.3.0.
- `devDependencies`: `@types/node` 22.20.5, `typescript` 5.9.3, `vite` 8.3.5, `vitest` 5.0.5; from phase C `axe-core` 4.14.0,
  `jsdom` 28.1.0 and `playwright` 1.64.1.

## 3. Security and failure

| Threat or failure | Control | Checked by |
|---|---|---|
| The answer key reaches a tool (`CLI-003`) | `score` and `compare` have no process, network or adapter code (`check.mjs` rule `scorer-offline`); adapters get a blind folder only | `tests/blind-folder.test.ts` (PRF-ACC-002) |
| A hostile archive (zip slip, zip bomb) | `archive.ts` refuses `..`, a leading `/`, a drive letter, links, more than 2,000 entries, and inflated bytes past the limit, counted while inflating | `tests/archive-safety.test.ts` (PRF-ACC-008) |
| Script in `reason`, `tool.name` or `error` | `check.mjs` rule `no-html-strings`; CSP `default-src 'none'; script-src 'self'` | `tests/ui-a11y.test.ts`, `scripts/browser-tests.mjs` (PRF-ACC-011) |
| A changed bundle | Every file checked against `manifest.json` and `index.json` before `ground-truth.json` is read | `tests/scorer-golden.test.ts` (PRF-ACC-003) |
| An adapter hangs or crashes | A time limit per case stops the process and writes `error` (`AD-003`, `AD-008`); files are written whole or not at all (`CLI-042`) | `adapters/python/tests/test_adapters.py`, `tests/external-adapters.test.ts` (PRF-ACC-009) |
| A held-out set leaves the computer | `prepare --held-out` marks the folder; adapters refuse addresses that are not loopback for it (`PRF-BLD-005`, `AD-010`) | `tests/external-adapters.test.ts` (PRF-ACC-010) |
| A held-out scorecard names faults | `--held-out` leaves out splits, rows, issues, unseen faults and `index_args`, in the schema and in the writer | `tests/scorer-golden.test.ts` (PRF-ACC-006) |
| Ranking by noise | `compare.ts` groups tools whose intervals overlap into one tier (`RF-011`) | `tests/compare-intervals.test.ts` (PRF-ACC-007) |

## 4. Checks

| Level | Command (in `rootproof/`) | Aim | When |
|---|---|---:|---|
| Fast | `npm run verify:fast` (`tsc --noEmit`, `node scripts/check.mjs`, `vitest run`) | < 15 s | After each task |
| Full | `npm run verify` (fast, then `npm run build:cli`; from phase C also `npm run build` and `npm run test:browser`) | < 60 s | Before each commit and at the end of a phase |
| Security | `node scripts/audit-check.mjs` and, at the root, `npm run check:repo` | < 15 s | Before a pull request or a release |
| Adapters | `pytest adapters/python/tests` with a `.venv`; without Python it reports that it skipped, never in silence | < 20 s | When `tabular.ts` or `adapters/python/` changes |

## 5. Order

The tasks of [`3-tasks.md`](3-tasks.md), one phase at a time, each phase on its own branch and merged before the next starts:

- **Phase A** (tasks 1 to 6): schema and scaffold, archive and bundle checks, scorer and golden cases, blind folder, compare,
  command and CI.
- **Phase B** (tasks 7 to 9): tabular projection, baseline, adapters.
- **Phase C** (tasks 10 and 11): app and workers, browser test and accessibility.
