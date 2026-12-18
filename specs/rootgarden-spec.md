# Rootgarden: the viewer

Step 3 of [next-steps.md](next-steps.md). Draft 0.2.

## What it is for

Rootplant plants a fault; Rootgarden shows what grew. It opens a bundle and shows its traces the way an observability tool does,
and then, on request, lays the answer key and a tool's answer over them: the planted cause, the path, the decoys, and the tool's
suspects. A person can then see what a benchmark holds and where a tool went wrong.

Rootgarden is also the place that **explains** a bundle. A ZIP of JSON and YAML files, each with its own schema, is new to most
readers. Rootgarden says what each file is, why it is there and what each field means, in plain language, next to the data
itself. It opens any OpenTelemetry trace file, and it knows Rootplant's bundles best.

General observability tools can import the same traces, and Rootplant's bundles load into one as they are. Most of them send the
data to a server, and none has a place for an answer key or a tool's answer. Rootgarden runs on the reader's computer, sends
nothing, and is built for this one job.

## Words

Three things in Rootlab are called blind. Rootgarden uses each word for one of them only.

| Word | Meaning | Defined in |
| --- | --- | --- |
| **blind bundle** | A bundle whose telemetry names nothing of the cause (`annotation_mode: blind`). Its answer key is still in the ZIP. | [bundle-format.md](../schema/bundle-format.md) §2 |
| **blind folder** | A folder made by `rootproof prepare`: the cases without `ground-truth.json`, listed in `blind-index.json`. | [rootproof-spec.md](rootproof-spec.md) §3 |
| **key hidden** | Rootgarden's view of a bundle whose answer key is present but not shown. | this spec |

Two more words that are easy to mix up. The screen and the help never say only "case".

| Word | Meaning |
| --- | --- |
| **trace** | Everything that happened to one order or one request, from start to finish. A bundle holds hundreds of them. |
| **test case** | One bundle: all of its traces, and the answer that belongs to them. |

## What it opens

| Input | Answer key | Can be scored |
| --- | --- | --- |
| A bundle `.zip` that follows [bundle-format.md](../schema/bundle-format.md), such as one made by Rootplant | yes, hidden at first | yes |
| A folder of bundles with its `index.json` | yes, hidden at first | yes |
| One bundle unzipped into a folder, with `manifest.json` at its top, checked as the `.zip` is | yes, hidden at first | yes |
| A blind folder from `rootproof prepare` | none | no |
| A loose OTLP/JSON file of traces, logs or metrics | none | no |

A loose file is shown as **unsealed**: there is no manifest to check it against, no answer key and nothing to score.

## Requirements (draft)

### Opening

| ID | Requirement |
| --- | --- |
| RG-001 | It MUST read a bundle with the same archive reader as Rootproof ([3-tasks.md](rootproof/3-tasks.md), task 2), under the browser limits: at most 50 MB, at most 2 000 entries, and at most 256 MiB inflated, counted while inflating. It MUST check every file against `manifest.json` and say which check failed. |
| RG-002 | It MUST open the inputs in the table above and nothing else. It MUST find out by itself what a file is, by what it holds and not by its name, and say what helps when it cannot open one. It reads OTLP/JSON only: no free-text logs, no vendor formats and no debug logs of a tool. A tool explains itself through its answer (RG-015). |
| RG-003 | It MUST show a loose file as unsealed, in words on screen, and offer no answer key or class for it. |
| RG-004 | It MUST parse in a Web Worker and keep the page responsive. The trace list MUST be virtual. It MUST open Rootplant's largest bundle (4 000 flows) and show the list within 10 seconds on the reference machine (open question 1). |

### Explaining

| ID | Requirement |
| --- | --- |
| RG-005 | On opening a bundle it MUST show an overview of the ZIP: each file, what it is for, whether the format requires it, its size, the result of its checksum check, and which schema it follows. The texts come from [bundle-format.md](../schema/bundle-format.md) §1. |
| RG-006 | It MUST show each JSON and YAML file of a bundle both as a readable view and as raw text. `ground-truth.json`, with the key on, reads as what happened (RG-024), and its fields are a view of their own. Where fields are shown, every field MUST have an info icon whose text is the field's `description` in its schema in `schema/`. The schemas are the one source of these texts; Rootgarden keeps no second copy. |
| RG-007 | It MUST inherit Rootplant's help: an info icon on every section that opens its help in a popover (RP-UX-024, RP-UX-025, RP-UX-028), texts in one content file (`help.en.yaml`, RP-UX-027), and a Help button in the header that opens one window with a table of contents, a guide and every help text (RP-UX-056). |
| RG-008 | Rootgarden's guide (`guide.en.yaml`) MUST explain, for a first-time reader: what a trace, a span and a span link are; what a bundle is and why it is a ZIP; what each file of a bundle is for; what an answer key is and why it starts hidden; what a tool's answer is and how it is classed; and the three meanings of blind. |
| RG-009 | Help texts and guide follow RP-UX-026: plain English, short sentences, at most 60 words per section, about what a thing does and why it matters. |

### Looking

| ID | Requirement |
| --- | --- |
| RG-010 | It MUST show the traces as a list (flows and runs of shared state) and one trace as a waterfall of spans with their attributes, status, events and links. |
| RG-011 | It MUST follow a span link from a flow to the run of shared state it read, and back. |
| RG-012 | It MUST let the reader filter the flows by the outcome, by any attribute and by time. |
| RG-013 | It MUST show the logs of a span in its waterfall, matched by trace and span id, and the metrics of a bundle with their exemplars, each exemplar leading to its span. |

### Answer key and answers

| ID | Requirement |
| --- | --- |
| RG-014 | It MUST open with the key hidden: nothing of the answer key shows until the reader turns it on. The twin of a bundle is a part of the answer (bundle-format.md section 2), and its files stay closed until then. A look with the key hidden is how a person tests their own reading. With the key on, it MUST mark the origin of the cause, each hop of the chain, the symptom spans, the decoys with the `why_not_causal` of each, and the affected traces. |
| RG-022 | While the key is hidden, the reader MAY say which step they take for the root cause, or that there is nothing to find. Rootgarden MUST class the guess with Rootproof's scoring code, as it does a tool's suspect, and MUST say how near it is and nothing else of the key. A guess is not on offer without an answer key, and never for a held-out set. |
| RG-023 | It MUST have a legend that shows each mark of the screen as it looks and says what it means, beside the waterfall and in Help. The legend beside the waterfall names no mark of the answer key while the key is hidden. |
| RG-024 | With the key on, the answer key in plain words MUST stand under **Answer key** and as the readable view of `ground-truth.json`, and name that file. For a bundle with a twin it MUST also show what differs from the run without the fault: how many traces differ, the changed values of one trace step by step, and on each changed span the value as it happened beside the value without the fault. While the key is hidden it MUST show none of this; it MAY say that the bundle has a twin. |
| RG-015 | It MUST open an answer (`schema/answer.schema.json`) for the bundle and refuse one whose `bundle_id` differs. It MUST show every suspect with its rank, its `reason`, and its `span` as a link to that span. With the key on, it MUST class each suspect as cause, cause service, path, decoy or other with Rootproof's scoring code, so that Rootgarden and a scorecard never disagree. |
| RG-016 | It SHOULD open a scorecard and go from a row to that bundle and its answer. A held-out scorecard has no rows ([scoring.md](../schema/scoring.md) 0.2), so there is nothing to click in one. |

### Held-out sets

| ID | Requirement |
| --- | --- |
| RG-017 | When `blind-index.json` says `"held_out": true`, it MUST show no answer key and no class of a suspect, even if a `ground-truth.json` lies beside a case, and it MUST mark every view **held-out** so that a screenshot shows it. |

### Safety

| ID | Requirement |
| --- | --- |
| RG-018 | It MUST run in the browser, without a server, under the same security headers as Rootplant, and send nothing anywhere. |
| RG-019 | Every string from a file (attribute values, span and event names, `reason`, `error`, `extensions`) MUST be shown as text: never as HTML or Markdown, and no link in it opens by itself. A string longer than 2 000 characters MUST be cut, with a way to see it whole. |
| RG-020 | The address MAY name a view. It MUST NOT carry data from a file, a trace or span id, or whether the key is on. |

### Access

| ID | Requirement |
| --- | --- |
| RG-021 | It MUST be usable with the keyboard alone and pass the same accessibility checks as Rootplant. |

## Acceptance criteria

| ID | Criterion |
| --- | --- |
| RG-ACC-001 | A bundle opens with the key hidden, and no text of `ground-truth.json` is in the page until the key is turned on. |
| RG-ACC-002 | A blind folder with `"held_out": true` and a `ground-truth.json` placed beside a case shows no key and no class, and every view says held-out. |
| RG-ACC-003 | The bundle archive of Rootproof's golden case G7, which inflates past the limit, is refused with the reason, and the page stays responsive. |
| RG-ACC-004 | Attribute values and a `reason` holding `<script>`, `<img onerror>` and Markdown links stay text. |
| RG-ACC-005 | For the answers of golden cases G1 to G5 ([4-evaluation-plan.md](rootproof/4-evaluation-plan.md)), the class of every suspect equals the scorer's. |
| RG-ACC-006 | Every field of `manifest.json`, `ground-truth.json` and `scenario.yaml` has an info icon whose text equals its schema's `description`, and every section has a working info icon. |
| RG-ACC-007 | A loose traces file opens, is marked unsealed and offers no key. |
| RG-ACC-008 | Rootplant's largest bundle meets RG-004. |
| RG-ACC-009 | A first-time reader can say what each file of a bundle is for after reading the overview and the guide. |
| RG-ACC-010 | Made on the computer, with no network: the bundles of `dev-v3-sample`, the baseline's answers from `rootlab baseline`, and their scorecard from `rootlab score`. For every row of that scorecard, opening the row opens the bundle whose `bundle_id` the row names, and the baseline's answer for it; with the key on, the rank, the service rank and the first suspect shown equal the row's `rank`, `service_rank` and `first_suspect` (RG-016). The answers of the other methods on the board are not published, so their scorecards cannot be checked this way. |
| RG-ACC-011 | A row whose bundle or answer is not in the opened folder says which file is missing, and opens nothing else. A held-out scorecard shows its totals, no rows, and says held-out (RG-016, RG-017). |
| RG-ACC-012 | On a bundle of `dev-v3-sample`, the flows left by a filter on the outcome are the same flows, by trace id, as the rows with `y = 1` in the `tabular.json` that `rootlab prepare` makes from that bundle; a filter on time equals the rows selected by `start_ms` (RG-012). |
| RG-ACC-013 | A filter on an attribute gives the same flows as a reference script over `traces.otlp.json`. On Rootplant's largest bundle a filter meets RG-004, and the address holds no value of a filter (RG-012, RG-020). |
| RG-ACC-014 | On a bundle made with logs and metrics, every log record with a trace and span id shows under that span, and the number shown per span equals the number in `logs.otlp.json`; a record with no span id is listed apart, not dropped (RG-013). |
| RG-ACC-015 | Every exemplar in `metrics.otlp.json` leads to the span with its trace and span id; an exemplar whose span is not in the traces says so and leads nowhere. Log bodies holding `<script>` and Markdown links stay text (RG-013, RG-019). |
| RG-ACC-016 | A blind folder with `"held_out": true` has a `ground-truth.json` beside every case, each string in it a unique canary. After the folder is opened and every view, filter and scorecard row has been used, no canary appears in the page, in any message between the page and the worker, on the console, in the address, or in the browser's storage (IndexedDB, OPFS, `localStorage`): in held-out mode the file is never read (RG-017). |

## Decided

1. **An app of its own** (owner, 2026-12-09). Rootgarden lives in `rootgarden/` and keeps Rootplant a generator. Its own job is
   to explain: it is open to any trace file and a specialist in Rootplant's bundles. It shares the archive reader, Rootproof's
   scoring code and the design system with Rootplant and Rootproof as packages, and the Rootproof app opens a case in it.
2. **Logs and metrics are in version 1.** They are part of the bundle format and tied to spans by trace and span id (RG-013).
3. **Large bundles** are a requirement, not a question (RG-004).
4. **OpenTelemetry only.** A tool's debug logs stay out. Its answer already carries `reason`, `span` and `chain`; how a tool works
   inside is not Rootlab's to describe ([AGENTS.md](../AGENTS.md)); and a free-form log could quote a held-out case.
5. **Help as in Rootplant** (owner, 2026-12-09): info icons on every section, one Help window, texts in content files (RG-007).

## Open questions

1. **Reference machine.** RG-004 needs a named machine and browser. Answered 2026-12-17: the machine and the figures are in
   [`rootgarden/README.md`](../rootgarden/README.md#speed-on-the-reference-machine-rg-acc-008). Rootproof's evaluation plan
   names none yet; the same machine should serve both.
2. **Translations.** Help texts are English first, kept under keys so that other languages can follow.
