# Tasks: Rootproof

Progress is kept in this file: `[ ]` to do, `[/]` under way, `[x]` done.

Whoever works through this list, person or agent, does not weaken a rule of `check.mjs`, loosen a threshold of
[`4-evaluation-plan.md`](4-evaluation-plan.md), or skip a failing test. When work stops before a task is done, the state, the
tasks done and the next command go in `CONTINUE.md`, which is never committed.

## Before each phase

- [ ] `git status` is clean, on a branch of its own off `main`: `feat/rootproof-scorer` (A), `feat/rootproof-baseline` (B),
  `feat/rootproof-app` (C).
- [ ] At the root `npm run check:repo` passes, and in `rootplant/` `npm run verify`.
- [ ] [`../rootproof-spec.md`](../rootproof-spec.md), [`../../schema/scoring.md`](../../schema/scoring.md) and
  [`../../schema/answer.schema.json`](../../schema/answer.schema.json) are read in full.

---

## Phase A: the scorer (step 2)

- [x] **Task 1. Scorecard schema, package and static checks**
  - Scope: `schema/scorecard.schema.json` (spec §4.1) with its copy in `rootplant/public/schemas/rootplant/v1/` and a line in
    `rootplant/tests/published-schemas.test.ts`; `rootproof/` with `package.json` (exact versions), `.npmrc`, `.nvmrc`,
    `tsconfig.json`, `LICENSE`, `NOTICE.md`, `README.md`, `SECURITY.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`,
    `scripts/version.mjs`, `scripts/compile-schemas.mjs`, `scripts/check.mjs`, `scripts/audit-check.mjs`.
  - Not: Rootplant's source, or `schema/answer.schema.json`.
  - [x] `compile-schemas.mjs` writes the validators to `src/cli/generated/`.
  - [x] `check.mjs` rules: `scorer-offline`, `no-html-strings`, `no-remote-urls`, `storage-documented`, `exact-versions`,
    `schemas-compiled`, `version-from-git`.
  - Check: `cd rootproof; npm ci --ignore-scripts; npm run typecheck; npm run check; cd ..; npm run check:repo; cd rootplant; npm test`
  - Done when: both checks report no problem, the published-schemas test passes, and the compiled validator accepts a valid
    scorecard and refuses a held-out one with `index_args`.

- [x] **Task 2. Archive reader and bundle checks (`SC-003`, `PRF-SEC-004`)**
  - Scope: `src/core/{types,sha256,archive}.ts`, `tests/archive-safety.test.ts`.
  - [x] Failing tests first: zip slip (`../evil`), a link, more than 2,000 entries, inflated bytes past the limit with headers
    that lie, a changed `traces.otlp.json`, a file listed in `manifest.json` that is missing, an entry not listed, a changed
    `index.json` digest, an extra archive beside `index.json` (PRF-ACC-003, PRF-ACC-008).
  - [x] A largest Rootplant bundle (800 flows, noisy) reads without hitting a limit.
  - [x] SHA-256 for Node and the browser; `fflate` reader with the limits; manifest and index checks.
  - Check: `npm run verify:fast`

- [x] **Task 3. Scorer, canonical JSON and golden cases (`SC-001..006`)**
  - Scope: `src/core/{wilson,scorer,canonical-json,markdown}.ts`, `tests/{wilson,name-matching,canonical-json,scorer-golden}.test.ts`.
  - [x] Failing tests first: the golden cases G1 to G8 of [`4-evaluation-plan.md`](4-evaluation-plan.md), Wilson intervals,
    rounding, RFC 8785 output, and the same bytes under other time zones and line endings (PRF-ACC-001, PRF-ACC-004..006).
  - [x] Every scorecard written is validated against `scorecard.schema.json` before it is written.
  - Check: `npm run verify:fast`
  - Done when: G1 to G8 pass with the exact four-decimal figures.

- [x] **Task 4. Blind folder with the OTLP projection (`PRF-BLD-001..006`)**
  - Scope: `src/core/blind.ts`, `tests/blind-folder.test.ts`.
  - [x] Failing tests first: no fault type, scenario name, decoy or answer-key key anywhere under the folder; cases sorted by
    `bundle_id`; annotated bundles refused without `--allow-annotated`; `held_out` written; OTLP copied byte for byte
    (PRF-ACC-002).
  - Check: `npm run verify:fast`

- [x] **Task 5. Compare (`RF-001..006`, `RF-011`, `RF-012`)**
  - Scope: `src/core/compare.ts`, `tests/compare-intervals.test.ts`.
  - [x] Failing tests first: refuse a different `scoring_version` or `bundles_sha256`; overlapping intervals share a tier,
    also through a third tool, with no rank number (PRF-ACC-007); deltas between versions of one tool.
  - Check: `npm run verify:fast`

- [x] **Task 6. The command, one file, and CI**
  - Scope: `src/cli/{args,banner,commands}.ts`, `bin/rootproof.mjs`, `scripts/build-cli.mjs`, `tests/{cli,cli-single-file}.test.ts`,
    steps for `rootproof/` in the job `check` of `.github/workflows/rootplant.yml`.
  - [x] Failing tests first: `list`, `prepare`, `score`, `compare`, `validate`; `--json` the same bytes (`CLI-023`); files whole
    or not at all (`CLI-042`); `--force` (`CLI-041`); exit codes 0, 1 and 2; `--held-out` with `--unseen` refused; the banner
    left out under `NO_COLOR`, a pipe and `--json`; `dist-cli/rootproof.mjs` the same bytes when built twice.
  - Check: `npm run verify`
  - Done when: the job `check` runs the steps of `rootproof/` on the pull request and passes.

**End of phase A:** PRF-ACC-001..008 pass; `npm run check:repo`, `npm run verify` in `rootproof/` and in `rootplant/`, and the
history check pass. A pull request for phase A is opened, reviewed and merged before phase B starts.

---

## Phase B: baseline and adapters (steps 2 and 4)

- [x] **Task 7. Tabular projection (spec §3.2)**
  - Scope: `schema/tabular.md` (0.1), `src/core/{otlp,tabular}.ts`, `prepare --projection tabular|both`, `tests/tabular.test.ts`.
  - [x] Failing tests first: component of a span by the order of §3.2; runs told from flows by links; own time with
    overlapping children merged; columns sorted and left out as §3.2 says; the graph acyclic by the stated order; the same
    table from the same bundle, twice.
  - Check: `npm run verify:fast`

- [x] **Task 8. Baseline (`SC-007`)**
  - Scope: `src/core/baseline.ts`, `rootproof baseline`, `tests/baseline.test.ts`.
  - [x] Failing tests first: reads a blind folder only; `nothing_found` under 10 flows and when the outcome has one value;
    `nothing_found` on the negative controls of the micro-fixture; finds a clear shift in one variable at 60 flows; Spearman
    with ties, the t p-value and Benjamini-Hochberg against figures worked by hand; answers valid against the schema.
  - Check: `npm run verify:fast`

- [x] **Task 9. Adapters (`AD-001..013`)**
  - Scope: `adapters/README.md`, `adapters/node/{cli-adapter,http-adapter,common}.mjs`,
    `adapters/python/{requirements.txt,run_adapter.py,tests/test_adapters.py}`, `adapters/registry{,.schema}.json`,
    `rootproof/tests/{external-adapters,adapter-registry}.test.ts`.
  - [x] Failing tests first: a time-out stops the child and writes `error` (PRF-ACC-009); the HTTP adapter refuses an address
    that is not loopback without `--allow-remote`, and any such address for a held-out folder (PRF-ACC-010); the Python methods
    write valid answers with a fixed seed, `prior_mode` and `tabular_version`.
  - [x] No adapter imports `rootproof/src/core/scorer.ts`, nor anything else of `rootproof/src`.
  - [x] Added by the owner: a fourth method, `econml-dml`, and a registry that an interface reads to turn each adapter on
    or off (AD-013).
  - Check: `npm run verify:fast`, and `pytest ../adapters/python/tests` with Python 3.11+ and the packages, or the reason it
    was skipped.

The baseline meets its gate on `rootplant-dev-v2`: 0 of 9 false alarms on the `shuffled` controls, and no answer invalid
(D-014 in [`5-decisions.md`](5-decisions.md)). On the same set it finds the cause first in 75 of 216 bundles and among the first
three in 127; it raises an alarm on all 9 `inert` controls, as D-014 expects.

**End of phase B:** PRF-ACC-009..010 pass; the baseline meets the gate of [`4-evaluation-plan.md`](4-evaluation-plan.md) on
`rootplant-dev-v2`. Adapters for hosted products (Datadog, Grafana, Langfuse) are tasks of their own after phase B, each once
the product's terms are read (`AD-010..012`).

---

## Phase C: the app (step 5)

- [ ] **Task 10. App and workers (`SC-008`, `RF-001..013`, `PRF-SEC-006`)**
  - Scope: `index.html`, `public/{favicon.svg,sw.js}`, `src/worker/*`, `src/ui/*`, `scripts/postbuild.mjs`, `security-headers.json`,
    `vercel.json`, `tests/ui-a11y.test.ts`.
  - [ ] Failing tests first (`jsdom`, `axe-core`, WCAG 2.1 level A): keys across views 01 to 05; overlapping intervals never
    ranked; a held-out scorecard turns views 02 and 04 off (RF-013); script in `reason` drawn as text (PRF-ACC-011); the
    Rootgarden link; the baseline worker never given the answer key; one column at 390 px.
  - Check: `npm run verify:fast; npm run build`
  - Done when: no axe violation; `dist/sbom.cdx.json` and `dist/licenses/` are written.

- [ ] **Task 11. Browser test**
  - Scope: `scripts/browser-tests.mjs`, and its step in the job `check`.
  - [ ] Serves `dist/` under `security-headers.json`, loads bundles and answers, scores in the worker, compares the bytes with
    `rootproof score` (PRF-ACC-012), switches views, and fails on any CSP violation, console error or request elsewhere.
  - Check: `npm run verify`

**End of phase C:** PRF-ACC-011..012 pass, and every gate of [`4-evaluation-plan.md`](4-evaluation-plan.md) is met.
