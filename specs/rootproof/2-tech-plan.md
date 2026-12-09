# Technical Plan: Rootproof (`rootproof/` & `adapters/`)

> Implements [`../rootproof-spec.md`](../rootproof-spec.md) without changing [`../../schema/scoring.md`](../../schema/scoring.md) (v0.1) or [`../../schema/answer.schema.json`](../../schema/answer.schema.json) (v0.1). Follows the Playbook SDD & Verification Contract.

## 1. Existing System & Constraints

- **Inspected upstream contracts:**
  - [`schema/bundle-format.md`](../../schema/bundle-format.md) (`v0.2` — `manifest.json`, `bundle_id` / `rootplant.bundle.id`, OTLP JSONL flows vs. shared-state sync runs linked by `SpanLink`).
  - [`schema/ground-truth.schema.json`](../../schema/ground-truth.schema.json) (`root_cause`, `chain`, `symptoms`, `decoys`, `affected_trace_ids`, `inert`, `variable_answer_key`).
  - [`schema/answer.schema.json`](../../schema/answer.schema.json) (`v0.1` — `answer_version`, `bundle_id`, `target_outcome`, `tool`, `adapter`, `status`, `suspects`).
  - [`schema/scoring.md`](../../schema/scoring.md) (`v0.1` — name normalisation, priority sets, `AC@1`, `AC@3`, `MRR`, `Service AC@1/3/MRR`, `False alarms` by arm, 95 % Wilson intervals, 4-decimal shares, 6 splits, held-out redaction).
  - [`rootplant/specs/cli-conventions.md`](../../rootplant/specs/cli-conventions.md) (`CLI-001..053`) and [`design-system/`](../../design-system/) (`tokens.css`, `field-unit.css`).
- **Repository rules ([`AGENTS.md`](../../AGENTS.md)):**
  - Apache-2.0 licence, copyright `Jesper Karlsson (aka Otrobonita)`, DCO sign-off, SSH-signed commits on `main`, zero third-party GitHub Actions, exact pinned npm versions (`ignore-scripts=true`), zero secrets/personal addresses/local paths, zero vendor internals or commercial competitor comparisons.

## 2. Proposed Architecture & File Table

| Component / Path | Change | Responsibility | Risk / Owner |
|---|---|---|---|
| `schema/scorecard.schema.json` | Add | Draft 2020-12 JSON Schema for `scoring.md` §7 scorecards (including `held-out` redaction rule) | Schema break risk · Maintainer |
| `rootproof/package.json` & `.npmrc` | Add | Isomorphic TS/Vite/Vitest/Playwright package (`version: "0.0.0"`, exact pinned deps, `ignore-scripts=true`) | Supply chain · Maintainer |
| `rootproof/scripts/compile-schemas.mjs` | Add | Precompile Ajv standalone validators for `answer`, `scorecard`, `ground-truth`, `bundle-index` (no runtime `eval`) | CSP rule |
| `rootproof/src/core/{archive,sha256}.ts` | Add | Safe `fflate` ZIP extraction (zip-slip/bomb caps) + manifest SHA-256 & byte-length verifier (`SC-003`) | Untrusted archive handling |
| `rootproof/src/core/{otlp,tabular,blind}.ts` | Add | OTLP JSONL parser, exclusive `own_duration_ms`, `VariableTable`, `otel_dag`, and blind challenge builder (`PRF-BLD-*`) | Blindness leak risk |
| `rootproof/src/core/{wilson,scorer,markdown,compare}.ts` | Add | Exact `scoring.md` v0.1 engine, 95 % Wilson intervals, overlap-aware statistical tiering (`RF-003`), `.md` output | Scoring correctness |
| `rootproof/src/core/baseline.ts` | Add | Zero-parameter Spearman + BH-FDR reference baseline running strictly on `<blind-dir>` (`SC-007`) | Reference yardstick |
| `rootproof/src/cli/*` & `bin/rootproof.mjs` | Add | CLI (`list`, `prepare`, `baseline`, `score`, `compare`, `validate`) + single-file `dist-cli/rootproof.mjs` | CLI contract (`CLI-001..053`) |
| `rootproof/src/{worker,ui}/*` | Add | Dedicated Web Worker + 5-view Field Unit browser workbench (`01..05`) with Rootgarden deep links (`RF-001..013`) | Accessibility & CSP |
| `rootproof/scripts/{check,postbuild,browser-tests}.mjs` | Add | 16+ static hygiene rules, CycloneDX 1.6 SBOM + licence texts, Playwright headless CSP end-to-end check | Release gate |
| `adapters/{node,python}/*` | Add | Separate-process adapters (`dowhy-gcm`, `causallearn-pc`, `baro-scipy`, `--plugin`, `cli-adapter`, `http-adapter`) | Process isolation (`SC-005`) |
| `.github/workflows/rootproof.yml` | Add | Zero-third-party-action CI workflow running `check:repo`, `audit-check`, `verify`, and `history-check` | CI security |

### Pinned Dependencies (`rootproof/package.json`)

Align exact versions with `rootplant/package.json` so the monorepo carries one audited set of packages:
- `dependencies`: `@fontsource/barlow-condensed` (`5.3.0`), `@fontsource/ibm-plex-mono` (`5.3.0`), `ajv` (`8.20.0`), `fflate` (`0.8.3`), `yaml` (`2.9.1`).
- `devDependencies`: `@types/node` (`22.20.5`), `axe-core` (`4.14.0`), `jsdom` (`28.1.0`), `playwright` (`1.64.1`), `typescript` (`5.9.3`), `vite` (`8.3.5`), `vitest` (`5.0.5`).

## 3. Security & Failure Design (`GUARDRAILS.md` Mapping)

| Threat / Failure Mode | Deterministic Control | Verification Case |
|---|---|---|
| Answer key leak to tool/adapter (`CLI-003`) | `rootproof score` has zero child-process/network code (`check.mjs` rule `scorer-offline`); adapters accept only `<blind-dir>` named by 12-hex `bundle_id` | `tests/blind-projection.test.ts` (`PRF-ACC-002`) |
| Malicious `.zip` upload (zip-slip / zip-bomb) | `archive.ts` rejects `..`, leading `/`, drive prefixes, > 2,000 entries, > 25x ratio, > 50 MB browser / 100 MB CLI | `tests/archive-safety.test.ts` (`PRF-ACC-008`) |
| XSS via untrusted `reason` / `tool.name` / `error` | `check.mjs` rule `no-html-strings` bans `innerHTML` et al.; strict CSP `default-src 'none'; script-src 'self'` | `tests/ui-a11y.test.ts` + `scripts/browser-tests.mjs` |
| Corrupt or tampered bundle | `SC-003` checks every file's SHA-256 and byte count against `manifest.json` and `index.json` before reading `ground-truth.json` | `tests/scorer-golden.test.ts` (`PRF-ACC-003`) |
| Adapter hang, crash, or missing Python library | Per-case subprocess timeout kills child process and writes valid `status: "error"` answer (`AD-003`); atomic temp-file rename (`CLI-042`) prevents partial files | `adapters/python/tests/test_adapters.py` (`PRF-ACC-009`) |
| False precision / noisy leaderboard ranking | `compare.ts` and View `01` compute 95 % Wilson overlap graph and refuse ordinal `#1/#2` badges when intervals overlap (`RF-003`) | `tests/compare-intervals.test.ts` (`PRF-ACC-007`) |
| Held-out fault disclosure | `--held-out` omits `splits`, `rows`, `issues`, and `unseen_faults` at schema & serializer level (`SC-006`, `RF-008`) | `tests/scorer-golden.test.ts` (`PRF-ACC-006`) |

## 4. Verification Contract (`VERIFICATION.md`)

| Level | Command (inside `rootproof/`) | Target Duration | Required When |
|---|---|---:|---|
| **Fast** | `npm run verify:fast` (`tsc --noEmit && node scripts/check.mjs && vitest run`) | `< 15 s` | After every task in `3-tasks.md` |
| **Full** | `npm run verify` (`npm run verify:fast && npm run build && npm run build:cli && npm run test:browser`) | `< 60 s` | Before every commit & at final gate |
| **Security** | `node scripts/audit-check.mjs && node ../scripts/check-repo.mjs` | `< 15 s` | Before PR / release (fails if offline or unread JSON) |
| **Adapters** | `pytest adapters/python/tests` *(when Python `.venv` is present; must report explicit skip status if Python is absent, never silent)* | `< 20 s` | When changing `tabular.ts` or `adapters/python/` |

## 5. Delivery Sequence

Execute strictly in the 10-task bottom-up order of [`3-tasks.md`](3-tasks.md):
1. `schema/scorecard.schema.json` + package scaffold + `check.mjs` guardrails
2. Safe archive reader + manifest/index SHA-256 verifier (`SC-003`)
3. Normative Wilson 95 % math + `scoring.md` v0.1 scorer + 7 Golden Meta-Eval tests
4. OTLP parser + `own_duration_ms` tabular/DAG extractor + `blind` challenge builder
5. Built-in Spearman + BH-FDR reference baseline (`SC-007`)
6. Multi-scorecard comparator (`RF-001..003`) + deterministic Markdown reports
7. `rootproof` CLI + single-file `dist-cli/rootproof.mjs`
8. Isolated Node (`cli`, `http`) & Python (`dowhy-gcm`, `causallearn-pc`, `baro-scipy`, `--plugin`) adapters
9. Field Unit Web Workbench (`01..05`) + Web Worker browser scorer + Rootgarden deep-links
10. CI workflow, axe-core WCAG 2.1 A audit, Playwright CSP browser test & final evaluation gate ([`4-evaluation-plan.md`](4-evaluation-plan.md))
