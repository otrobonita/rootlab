# Rootproof: the scorer

Step 2 of [next-steps.md](next-steps.md). Draft.

## What it is for

Rootplant makes bundles with a planted cause and its answer key. The scorer reads a tool's answers to those bundles and says how
well it did, by the rules in `schema/scoring.md`. Anyone who applies those rules gets the same numbers; the scorer is the
reference program that applies them.

Rootproof starts as this command and later grows the app of step 5, which reads the scorecards it writes.

## Parts

| Part | Where | State |
| --- | --- | --- |
| The answer format | `schema/answer.schema.json` | Draft, version 0.1 |
| The scoring rules | `schema/scoring.md` | Draft, version 0.1 |
| The scorer: the `rootproof` command and its core | `rootproof/` | Not built |
| A baseline | `rootproof/` | Not built |

The format and the rules are normative. This file covers the program.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| SC-001 | The scorer MUST apply `schema/scoring.md` and nothing else: every figure it writes is defined there. |
| SC-002 | It MUST run as a command, offline, on a folder of bundles and a folder of answers, and write the scorecard as JSON and Markdown: `rootproof score <bundles> <answers>`. |
| SC-003 | It MUST check every bundle against its manifest and `index.json` before it reads an answer key, and refuse to score when a check fails. |
| SC-004 | The same bundles and answers MUST give the same bytes. |
| SC-005 | It MUST NOT run a tool. It reads answers that an adapter or the tool itself wrote (step 4), so the answer key and the tool are never in the same process. |
| SC-006 | With `--held-out` it MUST write the totals only, as `scoring.md` section 7 says, and print nothing that names a bundle. |
| SC-007 | It MUST ship one baseline, run as a tool that writes answers, and scored by the same code as any other tool. |
| SC-008 | Its core MUST run in a browser too, without a server, so that Rootgarden (step 3) and the Rootproof app (step 5) can score in the page. |
| SC-009 | It MUST write its own name and version into the scorecard. |
| SC-010 | It MUST NOT import Rootplant's generator. It reads bundles by the format alone, so that bundles made by any program can be scored. |

## Open questions

1. **Which baseline.** A ranked correlation between each component's values and the outcome is simple and has no parameters.
   Rootplant's test suites already compute a correlation panel and PC-stable on variables; one of them may serve.
2. **Name matching.** `scoring.md` matches the origin and, apart, the service. Should a span name also match, for tools that
   name spans?
3. **Partial credit for the chain.** Version 0.1 does not score `chain`. A later version may.
4. **One command or two.** Whether `rootproof` is its own command, released like `rootplant`, or a verb of it.
