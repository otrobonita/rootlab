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
| AD-009 | It MUST write the exact version of the library or platform in `tool.version` (from the package, its `--version`, or a `--tool-version` flag) and its own version in `adapter.version`. |
| AD-010 | An adapter for a hosted platform sends telemetry off the computer. It MUST do so only with `--allow-remote`, MUST refuse a blind folder marked `held_out` (`rootproof-spec.md`, PRF-BLD-005), and MUST read the platform's keys from the environment and never write them into an answer, a setting or a log. |
| AD-011 | It MUST send each case apart from the others, under a scope of its own in the platform (an environment, a project or a tag with the `bundle_id`), so that one case's telemetry does not change another's answer. When the platform refuses old times, the adapter shifts every time of a case by one offset, keeps the order and the gaps, and writes the shift in `adapter.settings`. |
| AD-012 | It MUST write down which of the platform's features and API it reads, how long it waits for a finding, and how a finding becomes a suspect (AD-004). No finding within the wait is `nothing_found`; telemetry that was not taken in is `error`. |
| AD-013 | Every adapter MUST have an entry in `adapters/registry.json`, valid against `adapters/registry.schema.json`, with a stable `id`, its command, what it reads, its `prior_mode` and default settings, whether it is on by default, and what it may send off the computer. An entry that can send a case off the computer MUST be off by default and loopback only for a held-out folder. |

## Platform adapters

An **observability platform** (a platform for short) takes in traces and shows or analyses them, hosted by its maker or run on
the user's own computer: Langfuse, Grafana, Datadog, Honeycomb or Arize Phoenix, for example. All of them take in OTLP, so an
adapter can send a case and read back what the platform found. What is scored is one of two things:

- **the platform's own feature for causes,** where it has one, named by the platform and the feature;
- **a method set up on top of it,** where it has none (Langfuse traces and evaluates calls to models, and has no search for
  causes): the method is the tool under evaluation, named as such, and the platform is where it ran.

**A module to point at your own platform.** Rootlab has no account with any platform and runs nothing against one. It ships a
module that a user points at the platform they already run, hosted or on their own computer, with their own keys: a common part
that sends a case, keeps cases apart, waits and reads back, and a thin part for each platform that names its OTLP intake and
the API its findings come from. The question it answers is the user's own: how often does the platform we run find a planted
cause, and how often does it raise a false alarm? The scorecard stays with the user unless they choose to publish it.

Three limits hold for every platform. A detector that learns what is normal over days may find nothing in one case of minutes.
A platform's terms may forbid publishing a benchmark (`AGENTS.md`). And a hosted platform takes the case off the computer.

| ID | Requirement |
| --- | --- |
| AD-014 | A platform adapter MUST live in `adapters/platforms/<name>/` and have an entry of kind `platform` in the registry, off by default and with `needs_configuration` set (AD-013). |
| AD-015 | When the platform can run on the user's computer, the adapter MUST support an address on loopback and use it unless told otherwise. A hosted address needs `--allow-remote` (AD-010). |
| AD-016 | A scorecard made with a platform adapter is private unless the user publishes it. Its registry entry MUST say whether the platform's terms allow publishing a result: `allowed`, `not_allowed` or `unknown`, with the address of the terms and the date they were read. A result marked `not_allowed` or `unknown` is kept private. |
| AD-017 | When what is scored is a method on top of the platform, `tool.name` and `tool.version` MUST name the method, and `adapter.settings.platform` the platform and its version. A method that asks a language model MUST name the model and its version, and keep its prompt beside the adapter. |
| AD-018 | When the platform's detector needs to see normal traffic first, the adapter MAY send the case's flows without the outcome before the rest, from the same case only, and MUST write in `adapter.settings` how many it sent and how long it waited. |
| AD-019 | After a case the adapter SHOULD remove the case's scope in the platform (AD-011) where its API allows, and MUST say in `adapter.settings` when it cannot. |
| AD-020 | The names of the environment variables that hold the platform's keys MUST be listed in the entry's `requirements`. The keys themselves are never in the registry. |
| AD-021 | The common part MUST live in `adapters/platforms/common/` and hold everything that is the same for every platform: the cases one by one (AD-011), the wait for a finding, the time shift, `--allow-remote`, the refusal of a held-out folder off loopback, and the answer. A platform's own part MUST hold only its addresses, its API calls and how a finding becomes a suspect (AD-012). |

The order: **the common part with Langfuse first,** run on the user's computer in Docker, because its core is open source, it
takes OTLP, it has a documented API, and nothing leaves the computer and no account is needed: Langfuse is the reference that
tests the common part. Then **thin parts for Grafana and Datadog,** which users point at their own instance. Each is a task of
its own.

## Open questions

1. **Which libraries first.** Decided: DoWhy, causal-learn, EconML and SciPy, all under MIT or BSD licences that allow running
   them and publishing the result. A library under a licence that does not allow it may still be run privately.
2. **Where adapters live.** Decided: in `adapters/` of this repository, one folder each (`AGENTS.md`).
3. **Languages.** Many libraries are in Python. An adapter is then a Python program, run apart from the scorer, which only reads
   its answers.
4. **Variables or spans.** Decided: `rootproof prepare` writes one table for every library, by the rules of
   `rootproof-spec.md` section 3.2 (`schema/tabular.md` from phase B), and its version is in every answer.
5. **Observability platforms.** Decided: they get adapters of their own, by the rules in *Platform adapters* above.
