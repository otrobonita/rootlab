# Adapters

Step 4 of [next-steps.md](next-steps.md). The first adapters are built: [`adapters/README.md`](../adapters/README.md).

## What it is for

A root-cause library does not write answers in Rootlab's format. An adapter runs one library on one bundle, gives it what a fair
test allows, and turns what it says into an answer (`schema/answer.schema.json`) that the scorer can score.

## Requirements

| ID | Requirement |
| --- | --- |
| AD-001 | An adapter MUST give the library only what `bundle-format.md` section 2 allows: the telemetry and the outcome to explain. It MUST NOT read `ground-truth.json`, `scenario.yaml` or a file name that tells the fault. |
| AD-002 | It MUST write one valid answer per bundle, with the library's name and exact version in `tool`, and every setting that changes the result in `tool.settings`. |
| AD-003 | When the library fails or runs out of time it MUST write status `error` with what went wrong, never `nothing_found`. |
| AD-004 | It MUST say how it turns the library's output into components, so that a reader can check the mapping. |
| AD-005 | It MUST pin the library's version and install it without running install scripts where the ecosystem allows. |
| AD-006 | The same bundle, library version and settings SHOULD give the same answer. When a library is random, the adapter MUST fix its seed and say so. |
| AD-007 | An adapter MUST NOT be tuned on a held-out set. Its settings are chosen on the published sets and written down before a held-out set is scored. |
| AD-008 | An adapter MUST catch a time-out, an exit code other than 0, an HTTP status of 400 or above, and an exception on one case, write a valid answer with status `error` and a short reason for that case, and go on with the others. |
| AD-009 | It MUST write the exact version of the library or product in `tool.version` (from the package, its `--version`, or a `--tool-version` flag) and its own version in `adapter.version`. |
| AD-010 | An adapter for a hosted product sends telemetry off the computer. It MUST do so only with `--allow-remote`, MUST refuse a blind folder marked `held_out` (`rootproof-spec.md`, PRF-BLD-005), and MUST read the product's keys from the environment and never write them into an answer, a setting or a log. |
| AD-011 | It MUST send each case apart from the others, under a scope of its own in the product (an environment, a project or a tag with the `bundle_id`), so that one case's telemetry does not change another's answer. When the product refuses old times, the adapter shifts every time of a case by one offset, keeps the order and the gaps, and writes the shift in `adapter.settings`. |
| AD-012 | It MUST write down which of the product's features and API it reads, how long it waits for a finding, and how a finding becomes a suspect (AD-004). No finding within the wait is `nothing_found`; telemetry that was not taken in is `error`. |
| AD-013 | Every adapter MUST have an entry in `adapters/registry.json`, valid against `adapters/registry.schema.json`, with a stable `id`, its command, what it reads, its `prior_mode` and default settings, whether it is on by default, and what it may send off the computer. An entry that can send a case off the computer MUST be off by default and loopback only for a held-out folder. |

## Open questions

1. **Which libraries first.** Decided: DoWhy, causal-learn, EconML and SciPy, all under MIT or BSD licences that allow running
   them and publishing the result. A library under a licence that does not allow it may still be run privately.
2. **Where adapters live.** Decided: in `adapters/` of this repository, one folder each (`AGENTS.md`).
3. **Languages.** Many libraries are in Python. An adapter is then a Python program, run apart from the scorer, which only reads
   its answers.
4. **Variables or spans.** Decided: `rootproof prepare` writes one table for every library, by the rules of
   `rootproof-spec.md` section 3.2 (`schema/tabular.md` from phase B), and its version is in every answer.
5. **Hosted products.** Datadog, Grafana and Langfuse take in OTLP, so an adapter can send a case and read back what the product
   found. Three limits: a detector that learns a baseline over days may find nothing in one case of minutes, so the adapter may
   need to send healthy flows first; Langfuse traces and evaluates calls to models but has no search for causes of its own, so
   what is scored there is a method set up on top of it, named as such; and each product's terms may forbid publishing a
   benchmark (`AGENTS.md`).
