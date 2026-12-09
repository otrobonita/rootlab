# Rootproof: the app

Step 5 of [next-steps.md](next-steps.md). Draft.

## What it is for

Once several tools have scorecards, the question is how they compare: which finds the cause more often, which is misled by decoys,
which raises false alarms, how each does on faults it was not built for, and how a tool changes from one version to the next. The
Rootproof app reads scorecards written by the scorer (step 2) and shows them side by side. It draws nothing it cannot trace back to
a scorecard, and it scores nothing by rules of its own.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| RF-001 | It MUST read scorecards as the scorer writes them, and refuse to compare two whose `scoring_version` differs. |
| RF-002 | It MUST compare only scorecards of the same set of bundles, and say which set, which kind of set, and which Rootplant version made it. |
| RF-003 | It MUST show every share with its count and interval, as the scorecard has it. Two figures whose intervals overlap MUST NOT be shown as a ranking. |
| RF-004 | It MUST show the splits of `scoring.md` section 6 side by side, so a reader sees where each tool fails, not only how often. |
| RF-005 | It MUST show a baseline's scorecard beside the others when one exists for the set. |
| RF-006 | It MUST show the scorecards of one tool over its versions on the same set. |
| RF-007 | It MUST go from a split or a row to the bundle in Rootgarden (step 3), with each tool's answer laid over it. |
| RF-008 | For a held-out set it MUST show the totals only. |
| RF-009 | It MUST run in the browser, without a server, and send nothing anywhere. |

## Open questions

1. **Naming other libraries.** `AGENTS.md` says that no other company's product is named as a comparison in this repository.
   A table of libraries side by side is a comparison. Either the rule is changed for open-source libraries scored by these public
   rules, or the app ships without results and each user loads their own scorecards. The same question holds for step 6.
2. **One app with Rootgarden or two.** Rootproof and Rootgarden read the same bundles and answers. They may be two views of one
   app.
