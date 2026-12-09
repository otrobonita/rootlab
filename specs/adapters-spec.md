# Adapters

Step 4 of [next-steps.md](next-steps.md). Draft.

## What it is for

A root-cause library does not write answers in Rootlab's format. An adapter runs one library on one bundle, gives it what a fair
test allows, and turns what it says into an answer (`schema/answer.schema.json`) that the scorer can score.

## Requirements (draft)

| ID | Requirement |
| --- | --- |
| AD-001 | An adapter MUST give the library only what `bundle-format.md` section 2 allows: the telemetry and the outcome to explain. It MUST NOT read `ground-truth.json`, `scenario.yaml` or a file name that tells the fault. |
| AD-002 | It MUST write one valid answer per bundle, with the library's name and exact version in `tool`, and every setting that changes the result in `tool.settings`. |
| AD-003 | When the library fails or runs out of time it MUST write status `error` with what went wrong, never `nothing_found`. |
| AD-004 | It MUST say how it turns the library's output into components, so that a reader can check the mapping. |
| AD-005 | It MUST pin the library's version and install it without running install scripts where the ecosystem allows. |
| AD-006 | The same bundle, library version and settings SHOULD give the same answer. When a library is random, the adapter MUST fix its seed and say so. |
| AD-007 | An adapter MUST NOT be tuned on a held-out set. Its settings are chosen on the published sets and written down before a held-out set is scored. |

## Open questions

1. **Which libraries first.** The first adapters should cover libraries whose licence lets us run them and publish the result.
   A library under a licence that does not allow it may still be run privately.
2. **Where adapters live.** In this repository, one folder each, or each in its own repository that depends on the format.
3. **Languages.** Many libraries are in Python. An adapter is then a Python program, run apart from the scorer, which only reads
   its answers.
4. **Variables or spans.** Some libraries work on time series of variables, not on traces. Their adapter turns a bundle into a
   table first. That turn is part of what is measured and must be written down.
