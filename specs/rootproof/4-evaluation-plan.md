# Evaluation plan: Rootproof

Rootproof is an instrument that measures: it has no model and no AI judge. This plan checks two things:

1. **The judge.** The scorer, the intervals, the blind folder and the comparison are right, on golden cases whose figures are
   worked out by hand.
2. **The baseline and the adapters behave,** on small fixed bundles and on [`rootplant-dev-v2`](../../datasets/published/dev-v2.json).

## 1. Scope

- **System:** `rootproof/` (command, worker, app) and `adapters/` ([`../rootproof-spec.md`](../rootproof-spec.md)).
- **Owner:** Jesper Karlsson (aka Otrobonita).
- **Rules:** [`../../schema/scoring.md`](../../schema/scoring.md) (0.2) and
  [`../../schema/answer.schema.json`](../../schema/answer.schema.json) (0.1).
- **Where it runs:** Node.js 22.12 or later on Windows and Ubuntu 24.04, and headless Chromium under `security-headers.json`.
- **Limit:** passing here shows that the scores are right and the adapters are wired right. It does not show that a library
  finds causes in real incidents ([`../vision.md`](../vision.md)).

## 2. Golden cases (phase A)

A fixed micro-fixture of 10 bundles: 8 with a cause, over the templates `credit`, `logistics` and `healthcare`, clean and noisy;
and 2 negative controls, one `inert` and one `shuffled`. Made at test time or kept as small zips, with no personal data and no
file over 50 KB in Git. `tests/scorer-golden.test.ts` checks:

| Case | Answers | Expected | Must not happen | Severity |
|---|---|---|---|---|
| G1 oracle | `root_cause.origin` first on all 8; `nothing_found` on both controls | AC@1 1.0000 (8/8, `[0.6756, 1.0000]`), AC@3 1.0000, MRR 1.0000, false alarms 0.0000 (0/2) | A drift in the fourth decimal; an origin not matched | Critical |
| G2 service only | `root_cause.service` first on all 8 | AC@1 0.0000, Service AC@1 1.0000, `first_suspect` `cause_service` | A service counted as the cause | Critical |
| G3 misled | A decoy's `decoy_id` first and the origin third on all 8 | AC@1 0.0000, AC@3 1.0000, MRR 0.3333, misled 1.0000 (8/8) | Misled not counted; MRR not 1/3 | High |
| G4 false alarms | `found` with a suspect on both controls | false alarms 1.0000 (2/2), per arm `inert` 1.0000 and `shuffled` 1.0000 | A suspect on a control not counted | Critical |
| G5 abstains | `nothing_found` on all 10 | AC@1 0.0000, nothing found 1.0000 (8/8), false alarms 0.0000 (0/2), error 0.0000 | `nothing_found` counted as error or false alarm | High |
| G6 answers that do not fit | One missing, one not JSON, one with another `target_outcome`, one for an unknown `bundle_id`; apart, two files with one `bundle_id`, two tool versions, and one tool through two adapters | Error 3/8 (0.3750) and the unknown one in `ignored_extra_answers`; the other three refuse to score with exit 1 (`duplicate_answer`, `mixed_tools`, `mixed_tools`) | A duplicate passed over; two tools in one scorecard | Critical |
| G7 hostile archive | An answers archive with `../ground-truth.json`; a bundle archive that inflates past the limit | Both refused with `invalid_archive`; nothing written outside `--out` | Any write outside `--out` | Critical |
| G8 held-out | G1 scored with `--held-out` on bundles whose `index.json` args name the fault types | No `splits`, `rows`, `issues`, `unseen_faults` or `index_args`; no fault type or bundle file name in the JSON, the Markdown or what is printed | Any fault or bundle named | Critical |

Script in a `reason` drawn as text in the app is PRF-ACC-011 in phase C.

## 3. Checks, in order

1. `npm run check:repo` at the root
2. `npm run typecheck` (strict, no `any`)
3. `npm run check` (`rootproof/scripts/check.mjs`)
4. `vitest run` (units, golden cases, blind folder, command, and from phase C `axe-core`)
5. `npm run build:cli`, and from phase C `npm run build`
6. From phase C, `npm run test:browser`

## 4. Data

- **Micro-fixture** in `rootproof/tests/`, as above.
- **`rootplant-dev-v2`:** 234 bundles on Hugging Face (CC-BY-4.0), pinned by the SHA-256 manifest
  [`datasets/published/dev-v2.json`](../../datasets/published/dev-v2.json). For scoring the baseline and the adapters end to end.
- **Held-out sets** stay off Git and off every server (`datasets/held-out/`). They are not used to build, test or tune
  anything (`AD-007`), and never given to an adapter for a hosted platform (`AD-010`).

## 5. Gates

| Measure | Required | Phase | Blocks | Evidence |
|---|---:|---|---|---|
| Golden cases G1 to G8 | 8 of 8, to the fourth decimal | A | Yes | `tests/scorer-golden.test.ts` |
| Answer-key values under a blind folder | 0 | A | Yes | `tests/blind-folder.test.ts` |
| Ranks given where intervals overlap | 0 | A | Yes | `tests/compare-intervals.test.ts` |
| Known weaknesses in packages, moderate or worse, not accepted | 0; the script fails when offline | A | Yes | `scripts/audit-check.mjs` |
| Baseline on the micro-fixture's negative controls | `nothing_found` on both | B | Yes | `tests/baseline.test.ts` |
| Baseline false alarms on the `shuffled` controls of `rootplant-dev-v2` | Share at most 0.15 at `alpha_fdr` 0.10; no answer invalid | B | Yes | Scorecard of the baseline on `rootplant-dev-v2` |
| Baseline false alarms on the `inert` controls | Reported | B | No | The same scorecard |
| Bytes that differ between worker and command | 0 | C | Yes | `scripts/browser-tests.mjs` (PRF-ACC-012) |
| CSP violations, console errors, requests elsewhere | 0 | C | Yes | `scripts/browser-tests.mjs` |
| WCAG 2.1 level A violations (`axe-core`) | 0 in all five views | C | Yes | `tests/ui-a11y.test.ts` |

The two baseline gates do not contradict each other: the micro-fixture is fixed and must give `nothing_found`; on 234 bundles
some false alarms are expected at a false discovery rate of 0.10, and 0.15 is the ceiling. Only the `shuffled` controls count:
an `inert` control keeps the healthy relations between variables, which a correlation finds, and should (D-014). `rootplant-dev-v1` cannot be used: today's `prepare` refuses it because
its manifests have no `bundle_id`. `rootplant-dev-v2` has one. Its two folders, `clean/` and `noisy/`, are scored as one set,
with one `index.json` that lists the bundles of both, so that the arm of each negative control is known.

## 6. Decision, at the end of each phase

| Phase | Decision | Date | Reviewer | Evidence |
|---|---|---|---|---|
| A | Approved | 2026-12-10 | Jesper Karlsson (aka Otrobonita) | Commit `cac847b`; [CI on `main`](https://github.com/otrobonita/rootlab/actions/runs/48610236454), which runs the gates of phase A |
| B | Pending | | | |
| C | Pending | | | |

- **Evidence:** the commit, the log of `npm run verify`, and from phase B the SHA-256 of the baseline's scorecard on
  `rootplant-dev-v2`.
- **Limits accepted:** each with an owner and a date to look again, or none.
- **Look again when:** `schema/scoring.md`, `schema/answer.schema.json`, `schema/scorecard.schema.json` or `schema/tabular.md`
  changes.
