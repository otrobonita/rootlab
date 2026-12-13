# Public results

Step 6 of [next-steps.md](next-steps.md). Draft 0.2, 2026-12-13: the first board is published, for `rootplant-dev-v2`.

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

Published on 2026-12-13 with Rootlab `v2.1.0`, and scored again on 2026-12-14 with `v2.2.0` (scoring rules 0.3): the reference baseline, `baro-scipy`, `causallearn-pc`, `dowhy-gcm` and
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

## Next: `rootplant-dev-v3` (planned, not made)

A larger development set, sized for the board. Proposed:

| | `dev-v2` | `dev-v3`, proposed |
| --- | --- | --- |
| Flows per bundle | 200 and 800 | 400, and 800 for a part, to keep the effect of size in view |
| Seeds per fault type and template | 1 clean (two sizes) and 1 noisy | 3 clean at 400, 1 noisy at 400, 1 clean at 800 |
| Cases with a cause | 216 | 288 at 400 flows, 72 at 800: 360 in all, about ±5 points near 35 % |
| Negative controls | 18 | 72: 12 of each arm per template, about ±12 points on false alarms |
| Decoys | the templates' defaults | the same, with scoring rules that count them (open question 4) |
| Made by | Rootplant `v2.0.0` | the release that brings the new scoring rules, if they change |

Steps, each with the owner's yes: the scoring question first; then the commands written into a manifest and the set made;
the owner uploads it to Hugging Face; then the board is run on it. With 64 cores and the cases split over processes,
`dowhy-gcm` and `econml-dml` take about an hour each on 432 cases.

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
