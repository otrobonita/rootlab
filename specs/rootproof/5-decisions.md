# Decisions: Rootproof

Rules that phase A of Rootproof follows and that no other document states. Each was decided while building the command, where
[`../rootproof-spec.md`](../rootproof-spec.md) and [`../../schema/scoring.md`](../../schema/scoring.md) left a gap. A rule here
holds until a change to this file says otherwise; a rule that belongs in `scoring.md` or a schema moves there, and its entry here
then points to it.

Status: **Kept** is in force and tested. **Open** waits for a decision of the owner.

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

## D-003 How releases are tagged (Open)

A tag names a release of a program, and only a program that is released gets one: `rootplant`, `rootproof`, later `rootgarden`.
`compare` is a verb of `rootproof` and gets no tag of its own. The formats are versioned inside the data
(`scoring_version`, `scorecard_version`, `answer_version`, `blind_version`) and in the schema paths
(`schemas/rootplant/v1/`), never by a tag.

- **Now:** Rootproof is tagged `rootproof-vX.Y.Z`, the name of its folder, package and command
  (`rootproof/scripts/version.mjs`). Rootplant is tagged `vX.Y.Z`; `v1.0.0` is a Rootplant release.
- **A fault to fix whatever is decided:** Rootplant's `scripts/version.mjs` reads any tag on the commit
  (`git describe --tags --exact-match`, without `--match`). A commit that carries only `rootproof-v0.1.0` would make Rootplant
  report its version as `rootproof-v0.1.0`. It must read only its own tags.
- **Open:** whether Rootplant's next releases are tagged `rootplant-vX.Y.Z`, so that every program is tagged by its own name.
  `v1.0.0` stays as it is: a published tag is never moved or renamed.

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

## D-008 `list baselines` exists and is empty in phase A (Kept)

`rootproof list baselines` prints that the baseline comes in phase B, and `--json` gives `items: []`.

- **Why:** the command keeps the same shape when the baseline comes; an empty list says more than an unknown word.
- **Where:** `commands.ts`.

## D-009 `prepare --force` removes what an earlier run left in `cases/` (Kept; test missing)

With `--force`, files under `<out>/cases/` that this run does not write are removed. Nothing outside `<out>/cases/` and
`<out>/blind-index.json` is touched. Without `--force`, `prepare` refuses a folder that is not empty (`exists`, exit 2).

- **Why:** otherwise a case of an earlier set stays in the blind folder and the tool answers it as part of this one.
- **Where:** `commands.ts`.
- **Open:** no test covers the removal yet; one belongs in `rootproof/tests/cli.test.ts`.

## D-010 The banner (Kept)

The help shows `ROOTPROOF` and the line "Answers scored by public rules" only on a terminal that takes colour and is 59
columns wide or more. A pipe, a file, `--json`, `NO_COLOR`, `TERM=dumb` and every agent get plain text.

- **Why:** as Rootplant's banner (CLI-022): it never reaches a machine that reads the output.
- **Where:** `rootproof/src/cli/banner.ts`, `rootproof/bin/shell.mjs`.
