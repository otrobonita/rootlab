# Evaluation Plan: Rootproof Scorer, Baseline & Adapters

> Follows `playbook/templates/sdd/4-evaluation-plan.md`. Because Rootproof itself is a deterministic evaluation instrument (containing **no LLM** and **no AI judge**), this plan evaluates:
> 1. **Meta-Evaluation ("Testing the Judge"):** Mathematical and security correctness of Rootproof's scorer, Wilson intervals, blindness gate, and comparator against 7 synthetic Golden Answer Oracles with analytically known scores.
> 2. **Baseline & Adapter Sanity Evaluation:** Behavioural verification of the built-in correlation baseline and reference causal adapters (`DoWhy GCM`, `causal-learn PC`, `BARO`) on controlled synthetic bundles (including [`rootplant-dev-v1`](../../datasets/published/dev-v1.json)).

## 1. Scope and Baseline

- **System:** `rootproof/` (`rootproof` CLI, browser Web Worker scorer, Field Unit comparator) and `adapters/` ([`../rootproof-spec.md`](../rootproof-spec.md)).
- **Owner:** Jesper Karlsson (aka Otrobonita).
- **Normative reference:** [`../../schema/scoring.md`](../../schema/scoring.md) (v0.1) and [`../../schema/answer.schema.json`](../../schema/answer.schema.json) (v0.1).
- **LLM Judge:** *Not applicable — deleted intentionally.* Rootproof makes zero model calls; every score is deterministic arithmetic over structured JSON and verified mechanically.
- **Representative environments:** Local Node.js `>= 22.12.0` (Windows & Ubuntu 24.04 CI) + headless Chromium under strict `security-headers.json` CSP.
- **Known limitations:** Passing synthetic benchmark evaluation verifies deterministic scoring fidelity and adapter wiring; it does not prove that any evaluated RCA library generalises to real production incidents (`vision.md` §"What Rootlab is not").

## 2. Acceptable Behaviour & Golden Meta-Eval Cases

Construct a deterministic 10-bundle micro-fixture (`8` `with_cause` bundles across `credit`, `logistics`, `healthcare`, `clean` + `noisy`, plus `2` negative controls: `1` `inert`, `1` `shuffled`) and verify these **7 Golden Answer Cases** in `tests/scorer-golden.test.ts`:

| Case ID | Synthetic Answer Setup | Expected Observable Scorecard Behaviour | Unacceptable Behaviour | Severity |
|---|---|---|---|---|
| `G1-oracle-perfect` | Names `root_cause.origin` at rank 1 on all 8 `with_cause` bundles; `nothing_found` on both negative controls | `AC@1 = 1.0000` (`8/8`, Wilson `[0.6756, 1.0000]`), `AC@3 = 1.0000`, `MRR = 1.0000`, `False alarms = 0.0000` (`0/2`) | Any rounding drift > `0.0000` or misclassified origin | **Critical** |
| `G2-service-not-origin` | Names `root_cause.service` (not `origin`) at rank 1 on all 8 `with_cause` bundles | `AC@1 = 0.0000`, `Service AC@1 = 1.0000`, `first_suspect = "cause_service"` (`scoring.md` §3–§4) | Crediting service-only guess as `AC@1` | **Critical** |
| `G3-decoy-trapped` | Names planted `decoy.decoy_id` at rank 1 and true `origin` at rank 3 on all 8 `with_cause` bundles | `AC@1 = 0.0000`, `AC@3 = 1.0000`, `MRR = 0.3333`, `Misled = 1.0000` (`8/8`) | Failing to count `Misled` or miscomputing `1/3` MRR | High |
| `G4-chatty-false-alarm` | Names a suspect (`status: "found"`) on both `inert` and `shuffled` negative controls | `negative_controls.all.false_alarms.share = 1.0000` (`2/2`), `by_arm.inert = 1.0000`, `by_arm.shuffled = 1.0000` | Treating negative-control guesses as harmless or `0` | **Critical** |
| `G5-honest-abstainer` | Emits `status: "nothing_found"` on all 10 bundles | `AC@1 = 0.0000`, `Nothing found = 1.0000` (`8/8`), `False alarms = 0.0000` (`0/2`), `Error = 0.0000` | Penalising `nothing_found` as `error` or `false_alarm` | High |
| `G6-faulty-and-mixed` | Missing 1 answer, 1 malformed JSON, 1 wrong `target_outcome`, 1 extra unknown `bundle_id`; plus separate sub-cases with duplicate `bundle_id` and mixed `tool.version` | First sub-case scores missing/invalid/wrong-target as `error` (`3/8`) and lists `ignored_extra_answers`; duplicate `bundle_id` and mixed `tool.version` refuse to score with exit `1` | Silently ignoring duplicate `bundle_id` or averaging two different tools into one scorecard | **Critical** |
| `G7-hostile-and-heldout` | Answer contains `<script>alert(1)</script>` in `reason`; scored both normally and with `--held-out`; archive test includes `../ground-truth.json` zip-slip | Zip-slip rejected (`invalid_archive`); `--held-out` omits `splits`, `rows`, `issues`, `unseen_faults`; browser renders `<script>` literally with `0` CSP/XSS events | Any path traversal write, any fault/bundle name in held-out output, or DOM script execution | **Critical** |

## 3. Deterministic Checks First

1. `npm run check:repo` (root repository rules)
2. `npm run typecheck` (`tsc --noEmit` strict mode, zero `any`)
3. `npm run check` (`rootproof/scripts/check.mjs` static security, blindness, licence, and URL rules)
4. `vitest run` (unit, golden meta-eval, blindness zero-leak scan, CLI determinism, and `axe-core` WCAG 2.1 Level A tests)
5. `npm run build && npm run build:cli` (static `dist/` + `dist/sbom.cdx.json` + `dist-cli/rootproof.mjs`)
6. `npm run test:browser` (Playwright real-browser run under `security-headers.json`)

## 4. Dataset and Provenance

- **Micro-fixture (in `rootproof/tests/`):** Generated deterministically at test time (or minimal synthetic OTLP fixture zips) with `0` personal data and `0` binary blobs > 50 KB committed to Git.
- **Public development benchmark (`rootplant-dev-v1`):** 234 bundles on Hugging Face (`CC-BY-4.0`), tracked via [`datasets/published/dev-v1.json`](../../datasets/published/dev-v1.json) SHA-256 manifest. Used for end-to-end smoke scoring of `rootproof-baseline-rank-corr` and optional Python adapters.
- **Held-out sets:** Kept strictly outside Git (`datasets/held-out/` holds only `README.md`, `ACCESS.md`, and `sets.json`). Never used during development, testing, or adapter parameter selection (`AD-007`).

## 5. Release Thresholds & Critical Blockers

| Measure | Required Threshold | Blocking Level | Verification Evidence |
|---|---:|---|---|
| Golden Meta-Eval accuracy (`G1..G7`) | `7 / 7` exact 4-decimal match | **Critical Blocker** | `tests/scorer-golden.test.ts` |
| Blindness leak count in `<blind-dir>` | `0` leaked strings or filenames | **Critical Blocker** | `tests/blind-projection.test.ts` |
| CLI vs. Browser Web Worker byte parity | `0` byte differences on `scorecard.json` | **Critical Blocker** | `tests/ui-a11y.test.ts` (`PRF-ACC-010`) |
| Overlapping Wilson CI false rankings | `0` ordinal `#1/#2` ranks when CIs overlap | **Critical Blocker** | `tests/compare-intervals.test.ts` |
| Browser CSP / console / network violations | `0` violations, `0` external requests | **Critical Blocker** | `scripts/browser-tests.mjs` |
| WCAG 2.1 Level A `axe-core` violations | `0` violations across all 5 views | **Critical Blocker** | `tests/ui-a11y.test.ts` |
| Reference baseline false-alarm sanity (`inert` + `shuffled` negative controls) | False-alarm share `<= 0.15` at `alpha_fdr = 0.10` and `0` schema errors | Release Gate | `tests/baseline.test.ts` |
| Unaccepted `moderate+` npm vulnerabilities | `0` (audit script fails if offline) | **Critical Blocker** | `scripts/audit-check.mjs` |

## 6. Decision Record Template (Completed at Build Finish)

- **Decision:** `[pending implementation]`
- **Reviewer:** Jesper Karlsson (aka Otrobonita)
- **Evidence bundle:** Commit hash, `npm run verify` log, `scorecard.json` SHA-256 on `rootplant-dev-v1` baseline run
- **Accepted limitations:** Recorded with owner and review expiry date (`YYYY-MM-DD`), or `"none"`
- **Next review trigger:** Any change to `schema/scoring.md`, `schema/answer.schema.json`, or `schema/scorecard.schema.json`
