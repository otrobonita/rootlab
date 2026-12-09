# Real traces

Step 7 of [next-steps.md](next-steps.md). Draft.

## What it is for

Rootplant's bundles are synthetic: the systems, the faults and the noise were written by people. A tool that does well on them may
still fail on real systems. Real traces with a cause that people have reviewed are the check that synthetic data cannot give.

This is a question of research, licences and privacy more than of code, and it is last for that reason.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| RT-001 | A real bundle MUST use the bundle format, so that the same scorer, Rootgarden and the Rootproof app read it. |
| RT-002 | Its cause MUST be known from evidence outside the traces, such as an incident report or a change record, and reviewed by more than one person. The review MUST be written down. |
| RT-003 | It MUST hold no personal data and no content of prompts or answers, and its owner MUST have agreed in writing to publish it under a licence that allows it. |
| RT-004 | Its answer key MUST say how sure the reviewers are, because a cause found after the fact is less certain than a planted one. |
| RT-005 | Scorecards on real bundles MUST be kept apart from scorecards on synthetic ones. |

## Open questions

1. **Where real traces come from.** Public incident write-ups rarely come with traces. Partners who share their own would need an
   agreement.
2. **Removing what identifies a system** without removing what shows the cause.
3. **How the answer key changes.** A real incident has no replay without the fault, so `affected_traces` and the effect may be
   estimates.
