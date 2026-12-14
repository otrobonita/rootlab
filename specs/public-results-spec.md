# Public results

Step 6 of [next-steps.md](next-steps.md). Draft 0.3, 2026-12-14: the board is published for `rootplant-dev-v3`, with `rootplant-dev-v2` below it.

## What it is for

A published set becomes a benchmark when results on it are published too, and anyone can make them again. This step publishes
versioned sets with the scorecards of the baseline and of the tools that were run on them, and everything needed to repeat each
run.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| PR-001 | Every published scorecard MUST name everything that `next-steps.md`, "What makes a result reproducible", lists. |
| PR-002 | A published set MUST have the baseline's scorecard beside any other. |
| PR-003 | The runs MUST be written down as commands that anyone can repeat on the published set and get the same scorecard. |
| PR-004 | A result on a held-out set MUST be published as totals only, with the hash of the set it was made on. |
| PR-005 | A tool's authors MAY submit a scorecard. It is published only when the run can be repeated from what was submitted. |
| PR-006 | The scorecards and comparisons of a published set MUST live in `results/<set id>/`, one folder per method named by its id in `adapters/registry.json`, with `comparison.json` and `comparison.md` beside them. `results/README.md` MUST hold the commands that made them. |
| PR-007 | The reference board, `docs/board.html`, MUST be made from `results/` by `scripts/board.mjs`, and `npm run verify` MUST fail when the page is not what `results/` gives. It MUST show tiers of overlapping intervals and no rank (`RF-011`). |
| PR-008 | Each published set MUST have a fixed sample (`UI-020..023`), made by `scripts/fixed-sample.mjs` from the set's manifest and a published seed, with a manifest of its own in `datasets/published/<set id>-sample.json`. The board MUST show it apart from the whole set, and say that its intervals are wide. |
| PR-009 | Only registered methods with their default settings are on the board. A method that is tuned on a set MUST NOT be shown on that set. |

## The board for `rootplant-dev-v2`

Published on 2026-12-13 with Rootlab `v2.1.0`, and scored again on 2026-12-14 with `v2.2.0` (scoring rules 0.3) and with `v2.2.1`, which counts the arms of the negative controls: the reference baseline, `baro-scipy`, `causallearn-pc`, `dowhy-gcm` and
`econml-dml`, on the whole set (234 bundles) and on its fixed sample (30 bundles, seed 2026). The page is
[`docs/board.html`](../docs/board.html), at `https://otrobonita.github.io/rootlab/board.html`.

What it showed, and what the next set must fix:

- **Too few cases to part close methods.** With 216 cases that have a cause, an AC@1 near 35 % has an interval of about ±6
  points, so the baseline, `baro-scipy` and `dowhy-gcm` share a tier although `dowhy-gcm` is 13 points above the baseline. Two
  methods 10 points apart need about 350 to 400 cases each to fall in different tiers.
- **Too few negative controls.** 18 give false alarms an interval of about ±23 points.
- **Size matters.** Most methods find the cause more often with 800 flows than with 200 (the baseline 28 % against 49 %).
- **Misled and on the path read 0 under scoring rules 0.2.** They matched a decoy or a hop of the chain by its service name,
  while every method names components as `kind:name`. Scoring rules 0.3 match both forms (open question 4), and the board shows
  both again: `econml-dml` names a decoy first in 59 of 216 cases, the others in 2 or fewer.

## The board for `rootplant-dev-v3`

Made and answered on 2026-12-14 with Rootlab `v2.2.0`, and scored with `v2.2.1` (scoring rules 0.3): the same five methods, on the whole set (432
bundles) and its fixed sample (30 bundles, seed 2027). The board shows it above `rootplant-dev-v2`.

| | `dev-v2` | `dev-v3` |
| --- | --- | --- |
| Flows per bundle | 200 and 800 | 400, and 800 for a part, to keep the effect of size in view |
| Seeds per fault type and template | 1 clean (two sizes) and 1 noisy | 3 clean at 400 (3031 to 3033), 1 noisy at 400 (3042), 1 clean at 800 (3051) |
| Cases with a cause | 216 | 288 at 400 flows, 72 at 800: 360 in all, about ±5 points near 40 % |
| Negative controls | 18 | 72: 12 of each arm per template (seeds 3101 to 3112), about ±11 points on false alarms |
| Decoys | the templates' defaults | the same, counted by scoring rules 0.3 |
| Made by | Rootplant `v2.0.0` | Rootlab `v2.2.0` |

What it showed:

- **The tiers part.** AC@1 has four tiers where `dev-v2` had two: `dowhy-gcm` alone (209 of 360, 52.9 to 63.0 %), then the
  baseline and `baro-scipy` (about 40 %), then `econml-dml` (26 %), then `causallearn-pc` (17 %).
- **Distance decides.** Every method finds a cause one or two steps from the outcome; only `dowhy-gcm` finds one three steps away
  (34 of 45), and no method finds one four or more steps away, except `econml-dml` in 2 of 30 cases five steps away.
- **400 flows are enough here.** No method finds the cause more often with 800 flows than with 400 (the baseline 35 % against
  41 %). In `dev-v2` the step from 200 to 800 helped most methods.
- **False alarms stay high.** On the 72 negative controls the baseline, `baro-scipy` and `dowhy-gcm` name a suspect in about
  half, `econml-dml` in 62 and `causallearn-pc` in 69.
- **The noisy part scores higher than the clean one** for most methods (the baseline 50 % against 37 %). It is one seed, so this
  may say more about that seed than about noise.
- **One seed in two makes no noisy bundle at 400 flows.** With noise, seeds 3041, 3044, 3045 and 2027 give none: a dropped link
  can leave a flow that reads shared state with no link at all, and Rootplant refuses such a bundle (`RP-GEN-032`). The set uses
  seed 3042, which gives all 72. From `v2.2.1` such a flow is a warning (RP-GEN-075), and every seed gives its bundles.
- **Every method raises an alarm on every inert control**, 36 of 36, where the fault is planted but its effect is cut. On the
  shuffled controls, where the outcome is moved at random among the flows, the baseline (2 of 36), BARO-style tests (1) and
  DoWhy GCM (4) mostly stay quiet, while PC (33) and Double ML (26) do not. `dev-v2` shows the same pattern. Before `v2.2.1`,
  a folder without `index.json` counted every control as `inert`, so the scorecards could not show this; the totals were
  right.

## Next: a set with traces, logs and metrics (tried, not published)

Measured on 2026-12-14 on bundles made with `--signals traces,logs,metrics`, before anything is built:

- **The logs repeat the traces.** There is one log record per span, with its `traceId` and `spanId`. Its body is the step's
  name with `_completed`. Its severity is `ERROR` exactly when the span has status code 2. Its attributes are the template's
  name and the operation's name. Nothing in them is missing from the traces.
- **The metrics are totals.** Each service has one cumulative histogram of `gen_ai.client.operation.duration` over the whole
  window, with a few exemplars. It says nothing about one flow, and nothing about before and after the fault.
- **The noise leaves logs and metrics as they were** (`rootplant/specs/realism-spec.md`). The tabular projection reads
  `traces.otlp.json` only (`schema/tabular.md`).

So a set made today with all three signals gives every method the same table, and the same scores, as one with traces alone.
This was tried on 2026-12-14 with `rootlab` 2.2.0: `dev-v3` made again with `--signals traces,logs,metrics` and the same
seeds, kept on the maintainer's computer and not published. All 432 bundles are valid, and all 432 tables are the same as those
of `dev-v3`, apart from the bundle id. Each of the five methods gave the same AC@1, AC@3, MRR, misled and false alarms as on
`dev-v3`. It measures nothing new. Three steps make it worth making, each a change of its own with the owner's yes:

1. **Rootplant: evidence that only logs or metrics carry.**
   - Under noise, a signal attribute left out of a span stays in the log record of that span, as when an instrumentation
     logs more than it traces.
   - Metrics become time series per service, in buckets of a few minutes, so a fault shows as a change at its start.
   - Without noise, the bundles stay byte for byte as they are.
2. **The tabular projection 0.2.**
   - Columns from the log records of each flow, joined by `traceId`: their attributes and severities, by the rules of
     section 4 of `schema/tabular.md`.
   - Columns from the metrics of the bucket in which each flow starts.
   - A change of version, since the table is part of what is measured.
3. **A set and a board.**
   - The same design as `dev-v3`, made with all three signals, and run on the board beside a copy with traces alone.
   - The difference between the two boards is what the extra signals are worth to each method.

## Open questions

1. **Where.** Decided for now: in this repository (`results/`) and on GitHub Pages (`docs/board.html`). The card of the dataset on
   Hugging Face and the Rootproof app may link to it later.
2. **Naming other tools.** Decided in `AGENTS.md`: tools are named as what is evaluated. Before a result for a
   platform is published, its terms are checked for a clause against publishing benchmarks.
3. **When a set is retired.** A set whose answers are widely known stops measuring. Held-out sets exist for that; how often a new
   one is made is open.
4. **Matching a decoy and a hop of the chain.** Decided in scoring rules 0.3, as proposed below. Scoring rules 0.2 put `service` and `decoy_id` of a decoy, and `agent`, `step`
   and `service` of a hop, in their sets, but compare a suspect's name whole. A suspect `agent:kyc_agent` matches neither.
   Proposed for scoring rules 0.3: match the part after the colon too, as for the cause. It changes `misled`, `on_the_path` and
   `other`, not AC@1, AC@3 or MRR, and needs its own change and changelog line under *Formats and rules*.
