# Decisions: Rootproof

Rules that phases A and B of Rootproof follow and that no other document states. Each was decided while building the command, where
[`../rootproof-spec.md`](../rootproof-spec.md) and [`../../schema/scoring.md`](../../schema/scoring.md) left a gap. A rule here
holds until a change to this file says otherwise; a rule that belongs in `scoring.md` or a schema moves there, and its entry here
then points to it.

Status: **Kept** is in force and tested. **Done** has served its time. **Open** waits for a decision of the owner.

## D-001 The comparison file has a schema of its own (Kept)

`rootproof compare` writes `comparison.json` with `comparison_version`, `scoring_version`, `bundles_sha256`,
`dataset {name, kind}`, the Rootplant versions of the scorecards, and for each figure the direction that is better, each
scorecard's share with its Wilson interval, and the tiers.

- **Why:** the spec asks for a schema of the scorecard and says nothing of the comparison. A file that others read by machine
  needs a contract, and the schema also holds the rule that a tier has no rank: a tier with a rank is not valid.
- **Where:** [`../../schema/comparison.schema.json`](../../schema/comparison.schema.json) (0.1), published beside the other
  schemas. `compare` checks what it writes against it, as `score` checks the scorecard, and `validate` checks a comparison
  file. `rootproof/src/core/compare.ts`; `rootproof/tests/compare-intervals.test.ts`.

## D-002 Compare refuses scorecards of different kinds of set (Kept)

Besides a different `scoring_version` or `bundles_sha256`, `compare` refuses scorecards whose `dataset.kind` differs, with
`incompatible_scorecards`.

- **Why:** a share on a public set and a share on a held-out set do not mean the same thing, and laying them side by side tells
  something of the held-out set.
- **Where:** `compare.ts`; `rootproof/tests/compare-intervals.test.ts`.

## D-003 How releases are tagged (Kept)

Rootlab is released as a whole. A release is a signed tag `vX.Y.Z` on a commit of `main`, the GitHub default, and Rootplant and
Rootproof report the same version. There are no tags per program (`rootproof-v*`, `rootplant-v*`), and no tag for `compare` or for
the rules: the formats are versioned inside the data (`scoring_version`, `scorecard_version`, `answer_version`, `blind_version`) and
in the schema paths (`schemas/rootplant/v1/`).

- **Why:** one repository, one release line. `v1.0.0` already names a release of Rootlab, and a published tag is never moved or
  renamed. `v1.0.0` came before Rootproof, which is in every release from `v1.1.0` on.
- **Where:** `rootplant/scripts/version.mjs` and `rootproof/scripts/version.mjs` read only tags that match `v[0-9]*`, so another
  tag on a commit never becomes a version. `rootproof/tests/version.test.ts` checks it.
- **The release file:** `npm run release:cli` in `rootproof/` builds `rootproof.mjs` and `rootproof.mjs.sha256` at a release
  tag, and CI builds the same file for every pushed tag and shows its hash (`rootproof-spec.md` §7). The owner attaches both
  from `v1.1.0` on. The hash is not a second line of `SHA256SUMS`: that file names `rootplant.mjs` alone, and the
  check that Rootplant's README gives would fail on a file that was not downloaded.

## D-004 Negative controls in the splits (Kept; now in `scoring.md`)

A negative control has no fault type, no path length and is neither seen nor unseen: in `by_fault_type`, `by_path_length` and
`by_unseen` it goes in the group `none`. An answer that names a suspect on a negative control counts `first_suspect` as `other`
and is a false alarm.

- **Why:** each split then adds up to the same total as the scorecard, which anyone can check.
- **Now:** in [`scoring.md`](../../schema/scoring.md) sections 5 and 6, as a clarification of 0.2 that matches what the
  scorer did from the start.
- **Where:** `rootproof/src/core/scorer.ts`; `rootproof/tests/scorer-golden.test.ts`.

## D-005 A held-out set's name must not name a fault (Kept)

`score --kind held-out --set <name>` refuses a name that holds the name of a fault type in the set's answer keys, compared after
the names are normalised as in `scoring.md`, with `validation_failed` (exit 1).

- **Why:** a set called `held-out-stale-cache` tells what it holds by its name alone.
- **Where:** `scorer.ts`.

## D-006 A held-out set takes no list of unseen faults (Kept)

`score --kind held-out` with `--unseen` stops with `usage` (exit 2) before any work. The core refuses it too, with
`validation_failed`.

- **Why:** the split into seen and unseen faults would tell which faults the set holds.
- **Where:** `rootproof/src/cli/commands.ts`, `scorer.ts`.

## D-007 Annotated bundles stop `prepare` (Kept)

Without `--allow-annotated`, `prepare` refuses an annotated bundle with `invalid_bundle` (exit 1).

- **Why:** an annotated bundle's telemetry may name the cause, so it is not a fair test. It is a fault of the input, not of
  the flags, so the exit code is 1, not 2.
- **Where:** `rootproof/src/core/blind.ts`; `rootproof/tests/blind-folder.test.ts`.

## D-008 `list baselines` exists and is empty in phase A (Done)

From phase B on it names the baseline. In phase A:

`rootproof list baselines` prints that the baseline comes in phase B, and `--json` gives `items: []`.

- **Why:** the command keeps the same shape when the baseline comes; an empty list says more than an unknown word.
- **Where:** `commands.ts`.

## D-009 `prepare --force` removes what an earlier run left in `cases/` (Kept)

With `--force`, files under `<out>/cases/` that this run does not write are removed. Nothing outside `<out>/cases/` and
`<out>/blind-index.json` is touched. Without `--force`, `prepare` refuses a folder that is not empty (`exists`, exit 2).

- **Why:** otherwise a case of an earlier set stays in the blind folder and the tool answers it as part of this one.
- **Where:** `commands.ts`. Tested in `rootproof/tests/cli.test.ts` (PRF-ACC-002): a set of ten cases, then `--force` with one,
  leaves only that one's files under `cases/`.

## D-010 The banner (Kept)

The help shows `ROOTPROOF` and the line "Answers scored by public rules" only on a terminal that takes colour and is 59
columns wide or more. A pipe, a file, `--json`, `NO_COLOR`, `TERM=dumb` and every agent get plain text.

- **Why:** as Rootplant's banner (CLI-022): it never reaches a machine that reads the output.
- **Where:** `rootproof/src/cli/banner.ts`, `rootproof/bin/shell.mjs`.

## D-011 The p-value of the baseline at |ρ| = 1 (Kept)

The p-value is taken from the incomplete beta function at `1 − ρ²`, the same figure as from `t`, and is 0 at |ρ| = 1.

- **Why:** the formula of spec §6.1 divides by `1 − ρ²`, which is 0 for a variable that follows the outcome exactly.
- **Where:** `rootproof/src/core/baseline.ts`; `rootproof/tests/baseline.test.ts`.

## D-012 A value that was not seen is empty, never 0 (Kept)

In the table, a column of an attribute, and the outcome, are `null` in a flow where the component ran without the attribute.

- **Why:** the spec said only what a component that did not run gives. Bundles with `dropped_attributes` lose values, and a 0 there
  would say that the outcome did not happen.
- **Where:** [`../../schema/tabular.md`](../../schema/tabular.md) sections 4 and 5; `rootproof/tests/tabular.test.ts`.

## D-013 The table has a schema of its own (Kept)

`tabular.json` is valid against `schema/tabular.schema.json` (0.1), and `baseline` checks it before it reads it.

- **Why:** as D-001: a file that others read by machine needs a contract.
- **Where:** [`../../schema/tabular.schema.json`](../../schema/tabular.schema.json); `rootproof/src/cli/commands.ts`.

## D-014 The baseline looks upstream, and its gate counts the `shuffled` controls (Kept)

The baseline tests only the components with a path to the outcome's component in `otel_dag`, and writes `"prior_mode":
"otel_dag"`. Its gate counts the false alarms on the `shuffled` controls; those on the `inert` controls are reported, and do not
block.

- **Why:** built as first specified, the baseline answered `found` on all 18 negative controls of the development set, against a
  ceiling of 0.15, and its AC@1 was 0 of 216. Two causes:
  1. Components that run after the outcome repeat it. `credit.final_decision` of the orchestrator is the decision again, so it
     had |ρ| = 1 in every bundle and was always the first suspect. Looking upstream only leaves it out.
  2. In an `inert` control the healthy relations between variables are still there: a high debt ratio does lead to a refusal.
     A method that looks for correlation finds them, and should. Only a `shuffled` control has none, so only there is a
     suspect a false alarm of the method rather than a true relation.
- **Measured** on the development set, through `prepare`, `baseline` and `score`: AC@1 75 of 216, AC@3 127 of 216, false
  alarms 0 of 9 on `shuffled` and 9 of 9 on `inert`. The micro-fixture still gives `nothing_found` on both its controls.
- **The set:** `rootplant-dev-v1` was made before `bundle_id` was added to the manifest, so `prepare` and `score` refuse it. The
  figures are from the same command and seeds, run by today's generator. Publishing that set is a later step of its own.
- **Where:** [`../rootproof-spec.md`](../rootproof-spec.md) §6.1; [`4-evaluation-plan.md`](4-evaluation-plan.md) §5;
  `rootproof/src/core/baseline.ts`; `rootproof/tests/baseline.test.ts`.
