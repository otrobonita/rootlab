# Public results

Step 6 of [next-steps.md](next-steps.md). Draft.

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

## Open questions

1. **Where.** On the card of the dataset on Hugging Face, in this repository, in the Rootproof app, or all three.
2. **Naming other tools.** Decided in `AGENTS.md`: tools are named as products under evaluation. Before a result for a
   product is published, its terms are checked for a clause against publishing benchmarks.
3. **When a set is retired.** A set whose answers are widely known stops measuring. Held-out sets exist for that; how often a new
   one is made is open.
