# Implementation Tasks: Rootproof Overnight Build

> Track progress directly in this file (`[ ]` pending, `[/]` in progress, `[x]` done).
> **Agent Non-Waiver Rule (`VERIFICATION.md` §7):** An agent executing this list MUST NOT weaken `check.mjs` rules, relax golden evaluation thresholds in [`4-evaluation-plan.md`](4-evaluation-plan.md), or skip failing tests. If interrupted or nearing context limits, write exact state, completed tasks, and next command to `CONTINUE.md` before stopping.

## Preparation

- [ ] Confirm `git status` is clean on a dedicated feature branch (`feat/rootproof`) off `main`.
- [ ] Confirm root `npm run check:repo` and `rootplant` `npm run check` pass before starting.
- [ ] Read [`../rootproof-spec.md`](../rootproof-spec.md), [`../../schema/scoring.md`](../../schema/scoring.md), and [`../../schema/answer.schema.json`](../../schema/answer.schema.json) in full.

---

## Ordered TDD Tasks

- [ ] **Task 1 · Scorecard Schema, Package Scaffold & Static Guardrails**
  - Scope: Add `schema/scorecard.schema.json` (§4.1 of `rootproof-spec.md`); scaffold `rootproof/` (`package.json` with exact pinned versions, `.npmrc`, `.nvmrc`, `tsconfig.json`, `LICENSE`, `NOTICE.md`, `SECURITY.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `security-headers.json`, `vercel.json`, `scripts/version.mjs`, `scripts/compile-schemas.mjs`, `scripts/check.mjs`, `scripts/audit-check.mjs`).
  - Boundaries: Do not modify `rootplant/` source code or existing `schema/answer.schema.json`.
  - [ ] Write `scripts/compile-schemas.mjs` and generate standalone Ajv validators in `src/cli/generated/`.
  - [ ] Implement `scripts/check.mjs` (including `scorer-offline`, `no-html-strings`, `no-remote-urls`, `storage-documented`, `exact-versions`, `schemas-compiled`, `headers-in-sync`, `version-from-git`).
  - Verification: `cd rootproof; npm ci --ignore-scripts; npm run typecheck; npm run check; cd ..; npm run check:repo`
  - Completion evidence: `check.mjs` and `check:repo` report `0` problems; precompiled validators pass schema smoke test.
  - Rollback: Revert commit / remove `rootproof/` and `schema/scorecard.schema.json`.

- [ ] **Task 2 · Safe ZIP Archive Reader & Manifest/Index Verifier (`SC-003`, `PRF-SEC-004`)**
  - Scope: `rootproof/src/core/{types,sha256,archive}.ts` and `rootproof/tests/archive-safety.test.ts`.
  - [ ] Write failing tests first: zip-slip (`../evil`), > 2,000 entries, > 25x compression ratio, tampered `traces.otlp.json` SHA-256 mismatch, missing file listed in `manifest.json`, and tampered `index.json` digest (`PRF-ACC-003`, `PRF-ACC-008`).
  - [ ] Implement isomorphic SHA-256 + `fflate` reader/writer with hard caps and manifest/index verification.
  - Verification: `cd rootproof; npm run verify:fast`
  - Completion evidence: All archive safety and manifest tamper tests pass.
  - Rollback: Revert Task 2 commit.

- [ ] **Task 3 · Normative `scoring.md` v0.1 Engine & 7 Golden Meta-Eval Tests (`SC-001..006`)**
  - Scope: `rootproof/src/core/{wilson,scorer,markdown}.ts` and `rootproof/tests/{wilson,name-matching,scorer-golden}.test.ts`.
  - [ ] Write failing tests first covering all **7 Golden Meta-Eval Cases** from [`4-evaluation-plan.md`](4-evaluation-plan.md) (`oracle-perfect`, `decoy-trapped`, `chatty-hallucinator`, `honest-abstainer`, `service-only`, `mixed-and-duplicate-errors`, `held-out-redacted`), exact Wilson 95 % intervals, 4-decimal rounding, and cross-timezone byte identity (`PRF-ACC-001`, `PRF-ACC-004..006`).
  - [ ] Implement `wilson.ts`, `scorer.ts`, and `markdown.ts`, validating every emitted scorecard against `scorecard.schema.json`.
  - Verification: `cd rootproof; npm run verify:fast`
  - Completion evidence: `scorer-golden.test.ts` passes 7/7 golden cases with exact 4-decimal matches and valid schema output.
  - Rollback: Revert Task 3 commit.

- [ ] **Task 4 · OTLP Parser, `own_duration_ms` Tabular/DAG Extractor & Blindness Gate (`PRF-BLD-001..004`)**
  - Scope: `rootproof/src/core/{otlp,tabular,blind}.ts` and `rootproof/tests/blind-projection.test.ts`.
  - [ ] Write failing tests first: assert `<blind-dir>` contains zero occurrences of `fault_type`, `scenario_name`, `ground-truth`, `decoys`, or `index.json` order; assert `own_duration_ms` subtracts merged overlapping child spans accurately; assert `otel_dag` builds acyclic `callee -> caller`, `sibling -> sibling`, and `SpanLink -> reader` edges (`PRF-ACC-002`).
  - [ ] Implement `otlp.ts`, `tabular.ts`, and `blind.ts` (`annotation_mode: "blind"` gate included).
  - Verification: `cd rootproof; npm run verify:fast`
  - Completion evidence: Zero-leak scan on `<blind-dir>` passes; `own_duration_ms` and `otel_dag` unit tests pass.
  - Rollback: Revert Task 4 commit.

- [ ] **Task 5 · Zero-Parameter Reference Baseline (`SC-007`)**
  - Scope: `rootproof/src/core/baseline.ts` and `rootproof/tests/baseline.test.ts`.
  - [ ] Write failing tests first: baseline runs strictly on `<blind-dir>`, emits `nothing_found` on `< 10` flows and on `inert`/`shuffled` negative controls, identifies clear single-variable shifts at `>= 60` flows, and produces schema-valid `answer.schema.json` outputs.
  - [ ] Implement tie-adjusted Spearman $\rho$, asymptotic two-sided $t$-test $p$-value, and Benjamini-Hochberg FDR (`q <= 0.10`).
  - Verification: `cd rootproof; npm run verify:fast`
  - Completion evidence: Baseline answers validate against `answer.schema.json` and pass false-alarm / attribution tests.
  - Rollback: Revert Task 5 commit.

- [ ] **Task 6 · Multi-Scorecard Comparator & Statistical Tiering (`RF-001..006`)**
  - Scope: `rootproof/src/core/compare.ts` and `rootproof/tests/compare-intervals.test.ts`.
  - [ ] Write failing tests first: reject mismatched `scoring_version` or `bundles_sha256` (`RF-012`); group overlapping 95 % Wilson intervals into shared tiers without `#1/#2` ranking (`PRF-ACC-007`); compute version-over-version deltas (`RF-006`).
  - [ ] Implement `compare.ts` and comparison Markdown serializer.
  - Verification: `cd rootproof; npm run verify:fast`
  - Completion evidence: Overlap non-ranking and mismatch-rejection tests pass.
  - Rollback: Revert Task 6 commit.

- [ ] **Task 7 · `rootproof` CLI & Single-File Bundle (`PRF-CLI-*`, `CLI-001..053`)**
  - Scope: `rootproof/src/cli/{args,banner,commands}.ts`, `bin/rootproof.mjs`, `scripts/build-cli.mjs`, `tests/{cli,cli-single-file}.test.ts`.
  - [ ] Write failing CLI tests first: every verb (`list`, `prepare`, `baseline`, `score`, `compare`, `validate`), `--json` determinism (`CLI-023`), atomic writes (`CLI-042`), `--force` protection (`CLI-041`), exit codes `0/1/2`, TTY banner suppression under `NO_COLOR`/`--json`, and byte-identical `dist-cli/rootproof.mjs` rebuild.
  - [ ] Implement CLI and single-file bundler with embedded third-party licences.
  - Verification: `cd rootproof; npm run verify:fast && npm run build:cli`
  - Completion evidence: All CLI and single-file bundle tests pass.
  - Rollback: Revert Task 7 commit.

- [ ] **Task 8 · Isolated External Adapters (`adapters/node/*` & `adapters/python/*`)**
  - Scope: `adapters/README.md`, `adapters/node/{cli-adapter,http-adapter}.mjs`, `adapters/python/{requirements.txt,run_adapter.py,tests/test_adapters.py}`, plus Node adapter contract tests in `rootproof/tests/external-adapters.test.ts`.
  - [ ] Write failing tests first: CLI timeout kills child and emits `status: "error"` (`PRF-ACC-009`); HTTP adapter rejects non-loopback URLs without `--allow-remote`; Python adapter (`dowhy-gcm`, `causallearn-pc`, `baro-scipy`, `--plugin`) emits valid `answer.schema.json` with pinned `seed` and `prior_mode`.
  - [ ] Implement Node and Python adapters in separate directories with zero imports from `scorer.ts`.
  - Verification: `cd rootproof; npm run verify:fast` (plus `pytest ../adapters/python/tests` if Python 3.11+ `.venv` with deps is available; record explicit skip reason if not).
  - Completion evidence: External adapter isolation, timeout, and schema validity tests pass.
  - Rollback: Revert Task 8 commit.

- [ ] **Task 9 · Field Unit Web Workbench (`01..05`) & Web Worker Scorer (`SC-008`, `RF-001..013`)**
  - Scope: `rootproof/index.html`, `public/{favicon.svg,sw.js}`, `src/worker/*`, `src/ui/*`, `scripts/postbuild.mjs`, `tests/ui-a11y.test.ts`.
  - [ ] Write failing UI & accessibility tests first (`jsdom` + `axe-core` WCAG 2.1 Level A): keyboard tab navigation across Views `01..05`, overlapping Wilson intervals never ranked, held-out scorecard hides Views `02` & `04` (`RF-013`), XSS payload in `reason` rendered safely as literal text (`PRF-ACC-008`), Rootgarden deep-link generation (`RF-007`), Web Worker scoring byte-identical to CLI (`PRF-ACC-010`), and responsive `390 px` List View.
  - [ ] Build the 5-view Field Unit panel importing `../../design-system/tokens.css` and `field-unit.css`, offline service worker, and `postbuild.mjs` (licences + CycloneDX 1.6 SBOM).
  - Verification: `cd rootproof; npm run verify:fast && npm run build`
  - Completion evidence: `ui-a11y.test.ts` passes with `0` axe violations; `dist/sbom.cdx.json` and `dist/licenses/` generated.
  - Rollback: Revert Task 9 commit.

- [ ] **Task 10 · Playwright CSP Browser Test, CI Workflow & Final Evaluation Gate**
  - Scope: `rootproof/scripts/browser-tests.mjs`, `.github/workflows/rootproof.yml`, `NOTICE.md` at repo root, and execution of [`4-evaluation-plan.md`](4-evaluation-plan.md).
  - [ ] Implement `scripts/browser-tests.mjs` serving `dist/` under `security-headers.json`, loading bundles + answers in the browser, scoring in the Web Worker, switching tabs, and failing on any CSP violation, console error, or external network request.
  - [ ] Add `.github/workflows/rootproof.yml` (zero third-party `uses:` actions, read-only token scoped to fetch step, runs `check:repo`, `audit-check`, `verify`, and `history-check`).
  - [ ] Run full verification across the entire repository and record evidence against [`4-evaluation-plan.md`](4-evaluation-plan.md).
  - Verification: `npm run check:repo; cd rootproof; npm run verify; node scripts/audit-check.mjs; cd ..; cd rootplant; npm run check`
  - Completion evidence: All gates green, `0` critical blockers, clean `git diff` review.
  - Rollback: Revert Task 10 commit.

---

## Final Release Gate

- [ ] Every acceptance criterion (`PRF-ACC-001..010`) has passing automated test evidence.
- [ ] All 7 Golden Meta-Eval Oracle Cases in `4-evaluation-plan.md` pass with exact expected numbers.
- [ ] `npm run check:repo`, `rootproof` `npm run verify`, `audit-check.mjs`, and `history-check.mjs` all exit `0`.
- [ ] `CONTINUE.md` (if created during intermediate steps) is deleted once all tasks are `[x]`.
