# The Rootplant bundle format

Version 0.3 of the format. Licensed under the Apache License, Version 2.0 (`LICENSE`, `NOTICE` in this folder).

A bundle is one test case for a tool that looks for causes in telemetry: the traces of a system of agents with one planted cause, and the answer. This document says how a bundle is written down, so that anyone can read one, score a tool against one, or write one of their own. It does not say how Rootplant makes a bundle.

The words MUST, SHOULD and MAY are used as in RFC 2119.

## 1. A bundle is a ZIP file

A bundle is a ZIP archive with these files at its top level.

| File | Needed | What it is | Schema |
| --- | --- | --- | --- |
| `manifest.json` | yes | What the bundle holds, which program made it, and the checksum of every other file | `manifest.schema.json`, section 3 |
| `traces.otlp.json` | yes | The traces, in the OpenTelemetry format | section 4 |
| `ground-truth.json` | yes | The answer key | `ground-truth.schema.json` |
| `scenario.yaml` | yes | The scenario the bundle was made from | `scenario.schema.json` |
| `edge.yaml` | no | The attribute keys of the bundle's template: the list that a trace gateway may let through | none |
| `actions.yaml` | no | The tools of the template, each with its kind and whether what it does can be undone | none |
| `logs.otlp.json`, `metrics.otlp.json` | no | Logs and metrics, when the scenario asks for those signals | none |

Two folders may hold optional copies. They take exactly these names, and no others:

| File | What it is |
| --- | --- |
| `twin/traces.otlp.json`, `twin/logs.otlp.json`, `twin/metrics.otlp.json` | The twin: the same test case without the fault |
| `exports/traces.zipkin.json`, `exports/traces.jaeger.json`, `exports/traces.chrome.json` | The traces in another format, with the same trace and span ids |
| `exports/twin/traces.zipkin.json` and so on | The same, for the twin |

Rules:

- The archive MUST NOT hold a file that the manifest does not list, apart from `manifest.json` itself.
- A reader MUST refuse any other folder, and any other name in `twin/` or `exports/`.
- Every file is UTF-8 without a byte order mark.
- The same scenario and the same version of the program that made it MUST give the same bytes. A bundle therefore holds no wall-clock time: `generated_at` is derived from the scenario.

## 2. What a tool under test may read

A bundle is **blind** when its scenario says `annotation_mode: blind`. Nothing in the telemetry of a blind bundle names the cause: no attribute, span name, status or event.

A fair test gives the tool:

- `traces.otlp.json`, and the logs and metrics if present;
- the outcome to explain: the string `target_outcome` of the answer key, and nothing else from it.

It does not give the tool `ground-truth.json`, `scenario.yaml`, or the name of the bundle file when that name tells the fault. Nor does it give the twin, or anything made from it: comparing the twin with the traces shows where the fault is, so the twin is a part of the answer.

## 3. `manifest.json`

One JSON object, described by `manifest.schema.json`.

| Field | Type | Meaning |
| --- | --- | --- |
| `manifest_version` | string | Version of this layout: `"0.3"` |
| `rootplant_version`, `generator_version` | string | The version of the program that made the bundle: a release tag, or the short id of a commit, with `-dirty` when it was made from changed files |
| `bundle_name` | string | The file name the bundle was written under: `rootplant-<scenario name>-<seed>-<bundle id>.zip` |
| `bundle_id` | string | 12 hexadecimal digits: the start of the SHA-256 of `generator_version`, a line break and `scenario.yaml`. Every resource of the telemetry carries it as `rootplant.bundle.id` |
| `scenario_name`, `template`, `organization`, `seed` | | Copied from the scenario |
| `semconv_version` | string | The version of the OpenTelemetry semantic conventions the traces follow |
| `annotation_mode` | string | `blind` or `annotated` |
| `generated_at` | string | A time derived from the scenario, in ISO 8601 |
| `schema_versions` | object | The versions of the scenario, the answer key, the template and the Level 2 profile of the validator |
| `counts` | object | Numbers of traces and spans, for flows and for shared state, and `traces_id`: `otlp-` and the first 12 hexadecimal digits of the SHA-256 of `traces.otlp.json` |
| `files` | object | For every other file of the archive: `sha256`, `bytes` and `format` |

A reader SHOULD check every `sha256` and `bytes` before it trusts a bundle.

## 4. `traces.otlp.json`

One OTLP/JSON `ExportTraceServiceRequest` per line (JSON Lines), one line per trace. Identifiers are hexadecimal, times are nanoseconds since the Unix epoch as strings.

Two kinds of trace:

- A **flow** is one case: one request that runs through the steps of the system and ends in an outcome.
- A **run of shared state** is something that many flows read: a feed sync, a model release, a policy deploy. It is a trace of its own. A step of a flow that read a run says so with a **span link** to the span of that run. A run may link to the run before it.

Every resource, in the traces and in the logs and metrics, carries `rootplant.bundle.id`, the `bundle_id` of the manifest. Once the files are loaded into a tool, where the file name is gone, it tells one bundle from another. It says nothing of the fault, and a blind bundle carries it too.

Attributes follow the OpenTelemetry semantic conventions for generative AI (`gen_ai.*`) where one exists. The organisation's own values are under the template's prefix (`credit.*`, `logistics.*`, `clinical.*`). The outcome is one of those.

A reader ignores an attribute it does not know.

The traces hold no content of a prompt or an answer and no personal data.

## 5. `ground-truth.json`: the answer key

Defined by `ground-truth.schema.json`. In short:

| Field | Meaning |
| --- | --- |
| `schema_version` | `"0.2"` |
| `scenario_name`, `template`, `seed`, `fault_type`, `path_length` | Which case this is |
| `target_outcome` | The outcome to explain, as `component.attribute=value`, such as `policy_agent.credit.decision=deny` |
| `root_cause` | Where the fault began: `traceId` and `spanId` of the span, its `service`, its `origin` (`tool:<name>` or `agent:<name>`), the `signal` that shows it, the time, and a description in words. `null` in a negative control |
| `chain` | The path from the cause to the outcome, hop by hop: for each the step, the span, the `mechanism` (`data`, `state`, `message`, `config` or `model`), whether the hop crosses to another trace, and an explanation |
| `symptoms` | The spans where the outcome shows |
| `decoys` | What looks guilty and is not: the span, a description, and why it is not the cause |
| `affected_trace_ids` | The traces that the fault harmed |
| `affected_traces` | For each of those: the span where the fault enters that trace, the spans of its hops, and the span of its symptom |
| `variable_answer_key` | The same answer in terms of variables, for an engine that works on variables: `target_outcome`, the `variables` on the path, the `edges` between them with their direction, the variables that were `randomized` or are `hidden` from the telemetry, the variables that are `noise`, and `aliases`: other names an engine may use for the outcome |
| `inert` | `true` in a negative control whose fault was planted and whose effect was cut |

Scoring rules that follow from the key:

- A tool has named the cause when the component it names first is the component of `root_cause.origin`.
- A tool that names a component of `chain` has named a step on the path: the place where the harm shows, not where it began.
- A tool that names the component of a decoy has been misled.
- In a negative control (`root_cause` is `null`) there is nothing to find. Any cause named there is a false alarm.

How a tool writes its answer, which names match, and the figures of a set are in `scoring.md`.

## 6. `scenario.yaml`

Defined by `scenario.schema.json`: the template, the seed, the number of traces, the window, the fault (its type, when it starts, where it begins), the decoys, the share of harmless errors, the signals, the annotation mode, and `realism`, the real-world noise (links and attributes left out, calls tried twice, slow or cut-off model answers).

## 7. A folder of bundles and its `index.json`

A folder of bundles MAY hold an `index.json`, defined by `bundle-index.schema.json`: the version of the index, the tool and version that made the folder, the arguments it was made with, one entry per bundle (`file`, `sha256`, `bytes`, `template`, `fault`, `negative`, `seed`, `traces`, counts and `origin`), and the combinations that were asked for and left out, with the reason.

`fault` is `null` and `negative` is `inert` or `shuffled` for a negative control.

## 8. Versions

- Each format carries its own version in the data (`manifest_version`, `schema_version`, `index_version`, `rootplant.causal.profile_version`), because whoever reads a file later has no repository to ask.
- Below 1.0 a name may still change. On 2026-12-01, before the format was first published, the names of an earlier project were replaced, and the answer for a causal engine uses generic names. On 2026-12-12 format 0.3 removed an optional profile of attributes for an outside platform, with its scenario field and its manifest field. A scenario saved before then that sets the field to `false` still loads, with a warning; one that sets it to `true` is refused.
- From 1.0 on a version of the same major number only adds: no field is renamed or removed, and no meaning changes.

## 9. Writing a bundle of your own

Anyone may write bundles in this format. To be useful as a test, a bundle SHOULD keep the promises that make Rootplant's bundles fair:

- the cause is known because it was planted, not guessed afterwards;
- nothing in the telemetry names it;
- something harmless stands near it that a careless reader would blame, and the key lists it;
- some traces after the cause are not harmed, so that "everything after the change" is not the answer;
- negative controls are part of every set.
