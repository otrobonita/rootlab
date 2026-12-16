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
| RF-009 | It MUST run in the browser and send nothing anywhere. A server may serve the reference board beside it ([ui-spec.md](ui-spec.md) UI-050). |
| RF-010 | Every share in a chart or a table MUST show its count (`k/n`), the share, and its 95 % Wilson interval. |
| RF-011 | Tools whose intervals on a figure overlap MUST NOT get a rank number or a mark of winning. They are grouped in tiers: tools whose intervals overlap, directly or through another tool, share a tier, listed by name and marked as overlapping. A figure where neither end is better, which is on the path, is shown without tiers. |
| RF-012 | It MUST refuse to lay two scorecards over each other when their `scoring_version` or `bundles_sha256` differ, and say which differs. |
| RF-013 | For a held-out scorecard the views of splits and cases MUST be off; only the totals are shown (RF-008). |

## Open questions

1. **Naming other libraries.** Decided: a tool is named as what is evaluated, open-source or commercial (`AGENTS.md`,
   "Tools are named as what is evaluated"). A result for a platform is published only when the platform's terms allow it.
2. **One app with Rootgarden or two.** Rootproof and Rootgarden read the same bundles and answers. Proposed: one site with
   Rootplant, Rootgarden and Rootproof as three views, each with an entry of its own (`/plant`, `/garden`, `/proof`) and one
   core: reading archives within the limits, the schemas, the workers that keep the key apart, the design system and the
   security headers. A set then moves from Rootplant to Rootproof inside the browser, `RF-007` becomes a change of view, and
   Rootgarden still opens any OpenTelemetry file at its own entry. Rootplant is at `rootplant.vercel.app` today, so the site
   would move there or to an address shared by all three ([ui-spec.md](ui-spec.md)).
