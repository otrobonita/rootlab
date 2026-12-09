# Rootplant — Specification

> **Rootplant: Causal traces with ground truth attached.**

| | |
|---|---|
| Status | Draft 0.6 |
| Date | 2026-11-03 |
| Owner | Jesper Karlsson (aka Otrobonita) |
| Language | US English |

Keywords MUST, MUST NOT, SHOULD, SHOULD NOT and MAY follow RFC 2119. Every requirement has a stable ID (`RP-<AREA>-<NNN>`). IDs are never reused; removed requirements are marked *withdrawn*.

---

## 1. Purpose

Rootplant is a standalone web app that generates synthetic OpenTelemetry (OTLP) telemetry for agentic AI systems, built around a **planted root cause**. Each generated dataset ships with a **ground truth file** that states the true causal chain, so a causal analysis (the analysis platform or anything else) can be scored against a known answer.

### 1.1 Positioning

Telemetry generators commonly produce realistic *traffic*, to test whether a backend can ingest and display data. They do not ship a known causal chain with an answer key. Rootplant's distinguishing features:

1. A planted root cause with downstream propagation and delay.
2. A ground truth file attached to every dataset.
3. Decoys: correlated-but-not-causal events that a naive analysis will mistake for causes.
4. Scenario design inside a locked structure.
5. Runs entirely in the browser; output is a downloadable file.

### 1.2 Relationship to the analysis platform

Rootplant is independent of the analysis platform. There are two couplings, both explicit:

1. The validator's Level 2 profile (§9.3), which checks compatibility with the platform's expected input.
2. The **Ordinance profile** (`ordinance_profile`, RP-SCN-022, RP-GEN-023). When on (the default), the telemetry also carries the `ordinance.*` attributes the platform uses for EU AI Act Art. 12 record-keeping and mandate checks. When off, the output is vendor-neutral OpenTelemetry with no `ordinance.*` keys at all.

The platform's causal discovery itself needs neither: it works on plain OTel and GenAI semantic conventions, including standard span links. The workflow is: generate in Rootplant → Send the traces to a trace gateway, as agents send theirs (the default), or the dataset to Ordinance (RP-UX-070), or download and upload by hand.

### 1.3 Ordinance

Rootplant runs standalone and as a plugin inside **Ordinance**, the hosted umbrella app at `ordinance.eu`. Users sign in to Ordinance, not to Rootplant; Rootplant itself has no accounts. Embedding uses `mountRootplant()` or the `<rootplant-panel>` element (RP-ARC-005), and the architecture MUST keep both working. Rootplant's own schemas and data are published under `rootplant.ordinance.eu`.

---

## 2. Scope

### 2.1 In scope (v1)

- Scenario editor with parameters (§5) on top of locked industry templates.
- Deterministic generation of traces, and optionally correlated logs and metrics.
- Ground truth file.
- Validator, Levels 1 and 2 (§9).
- Download of a bundle (§7).
- Sending a generated dataset to a target the user picks: the traces to a trace gateway by default, or the dataset to Ordinance (RP-UX-070).
- A simple view and an Advanced view of the same panel (RP-UX-072).

### 2.2 Non-goals (v1)

- Sending data to a live OTLP endpoint. Download only.
- Accounts, server-side storage, sharing.
- Desktop packaging.
- Load testing or high-volume benchmarking.
- Performing causal analysis itself. Rootplant creates the problem; it does not solve it.

---

## 3. Terms

| Term | Meaning |
|---|---|
| **Scenario** | A YAML document describing everything needed to generate a dataset. |
| **Template** | A locked, industry-specific skeleton: agent roles, tools, flows, domain vocabulary. |
| **Flow** | One kind of end-to-end request through the agent system; becomes one trace per occurrence. |
| **Flow trace** | One trace of the template's primary flow (for example, one loan application). Counted by `size.traces` and bound by `spans_per_trace`. |
| **Branch** | One variant of a flow, selected by its outcome (for example approve, refer or deny). Each branch has its own steps and span count (RP-SCN-042). |
| **Trace Garden** | The preview-only waterfall view of a generated trace. Not a tool, and never exported (RP-UX-029). |
| **Sync trace** | A small recurring trace that refreshes shared state (a data feed, a cache, a model or a config). Generated alongside flow traces at the template's cadence; not counted by `size.traces` and not bound by `spans_per_trace`. |
| **Root cause** | The planted fault: one change, carried in structured span data, at one span that starts the causal chain. |
| **Hop** | One step of the causal chain after the root cause. `path_length` is the number of hops. |
| **Target outcome** | The telemetry variable that represents the symptom, for example `policy_agent.credit.decision=deny`. |
| **Ordinance profile** | The optional set of `ordinance.*` attributes enabled by `ordinance_profile`. |
| **Symptom** | The observable failure that the chain eventually produces. |
| **Path length** | Number of steps between root cause and symptom. |
| **Decoy** | An anomaly that is correlated in time or location with the symptom but is not on the causal chain. |
| **Ground truth** | The answer key: root cause, chain, symptoms, decoys. |
| **Bundle** | The downloadable archive with telemetry, ground truth, scenario and manifest. |
| **Locked field** | A scenario field the user may not change in the editor. |
| **Causal model** | The part of a scenario that states what causes what: variables, edges, noise and the fault's intervention. The generator computes every value from it. |
| **Replay** | Running the same causal model with the same random numbers and the fault removed. The difference is the fault's measured effect. |
| **Test suite** | A set of bundles built to judge an analysis engine: variants of one causal model, negative controls, checks of the data, baselines, and expectations written before anything runs. |

---

## 4. Architecture

| ID | Requirement |
|---|---|
| RP-ARC-001 | Rootplant MUST be a static web app. Generation and validation MUST run client-side; no telemetry, scenario or ground truth leaves the browser except when the user presses Send (RP-UX-070). |
| RP-ARC-009 | **Command line.** The core MAY also be run from a shell, by the `rootplant` command ([cli-spec.md](cli-spec.md)). The command is a second shell around the same core as the UI: it holds no generation or validation of its own, shares no code with the UI or the worker, is not part of the built app, and opens no network connection. RP-ARC-001 stays true of the app. |
| RP-ARC-002 | Generation MUST be implemented in a core module separate from the UI, with a pure interface: `(scenario, seed, generatorVersion) → bundle`. |
| RP-ARC-003 | The validator MUST be a separate module, usable without the generator (e.g. to validate a hand-edited file). |
| RP-ARC-004 | The app MUST work offline after first load, except for Send (RP-UX-070). The offline service worker MUST be registered by the built app only; under the dev server it MUST NOT run, and one left from earlier MUST be removed, so an edit is never hidden by a cached copy. When a file is neither cached nor reachable, the worker MUST answer with a network error. |
| RP-ARC-005 | The UI MUST be embeddable (e.g. as a route or web component) without depending on global page state, so it can later run inside the platform. |
| RP-ARC-006 | The core (generator and validator) MUST be written in TypeScript and run in a Web Worker. Schema types MUST be shared between core, UI and validator. |
| RP-ARC-007 | The PRNG MUST be a documented, seedable algorithm with a fixed reference implementation (`xoshiro128**`, seeded via `splitmix64` from `seed`). |
| RP-ARC-008 | **Embedded in a host.** When the page is opened with `?host=ordinance`, or `mountRootplant` gets `host: 'ordinance'`: (a) Send to a service on this computer (RP-UX-070) MUST NOT be offered; (b) UI sounds MUST be off until the user switches Sound on in the header, and that choice MUST NOT be stored; (c) Rootplant MUST announce itself to `window.parent` with `{ source: 'rootplant', type: 'rootplant:hello', version }`, and MUST show **Analyse in Ordinance** only after the parent answers `{ source: 'ordinance', type: 'ordinance:ready', accepts: ['bundle'] }`; (d) that button posts `{ source: 'rootplant', type: 'rootplant:bundle', filename, zip }` once, with `zip` as a transferred `ArrayBuffer` of the downloadable zip and `filename` as `rootplant-<bundle id>.zip`, never a name that holds the scenario name (decision log, 2026-12-07); (e) the About modal MUST NOT open on startup (RP-UX-050): the panel is usable at once, About stays in the header, and the stored "Don't show" choice is neither read nor changed by this. Every message goes only to and from the parent window and only on the same origin; a message from any other source MUST be ignored. A dataset handed to the parent stays in the browser, so RP-ARC-001 holds. |

---

## 5. Scenario model

### 5.1 Parameters

| ID | Parameter | Type / range | Default | Locked? |
|---|---|---|---|---|
| RP-SCN-001 | `template` (industry) | `credit`, `logistics`, `healthcare`, `energy`, `public-sector` | — (required) | Locked after creation |
| RP-SCN-002 | `risk_class` | EU AI Act Annex III category, or `none` | from template | Editable |
| RP-SCN-003 | `size.agents` | 3–9 | from template | Editable within template bounds |
| RP-SCN-004 | `size.traces` | Flow traces only. UI: 10–5 000. Schema: 1–5 000, so small test fixtures validate | 200 | Editable |
| RP-SCN-005 | `size.window` | ISO 8601 duration, PT1H–P7D | PT6H | Editable |
| RP-SCN-006 | `spans_per_trace` | min/max, both within the template's span range (every installed template: **3–30**; the default is 10–12); applies to flow traces only | Auto (RP-SCN-041) | Bounds locked to the template's range; values editable inside them, or Auto, subject to RP-SCN-035 |
| RP-SCN-007 | `max_depth` | 2–6 | 4 | Editable |
| RP-SCN-008 | `fault.type` | `poisoned_data`, `model_drift`, `tool_timeout`, `prompt_injection`, `stale_cache`, `policy_misconfig`, `slow_dependency`, `context_bleed`, `duplicate_effect`, `handoff_race`, `lossy_handoff`, `contract_mismatch`, `misrouted_call`, `crossed_fields`, `partial_refresh`, `short_circuit`, `hot_swap`, `stand_in`, `renamed_setting`, `silent_refusal`, `reversed_grades`, `complement_ratio`, `paired_trigger`, `clipped_answer` | — (required) | Editable |
| RP-SCN-009 | `fault.at` | Time offset within the window, or `auto` | `auto` | Editable |
| RP-SCN-010 | `fault.origin` | Agent or tool ID from the template | `auto` | Editable |
| RP-SCN-011 | `fault.blast_radius` | Share of traces after `fault.at` that are affected, 0.01–1.0 | 0.2 | Editable |
| RP-SCN-012 | `path_length` | 1–6 hops; limited to the chain lengths the template offers for `fault.type` | from template | Editable within the template's offered lengths |
| RP-SCN-013 | `propagation_delay` | ISO 8601 duration, min/max; applies only to hops that cross from one trace into another (RP-GEN-017) | PT1M–PT10M | Editable |
| RP-SCN-014 | `noise.benign_errors` | Rate, 0–0.2 | 0.02 | Editable |
| RP-SCN-015 | `noise.decoys`, `noise.decoy_ids` | Count 0–5; optional list of decoy IDs from the template catalogue | 2 | Editable |
| RP-SCN-016 | `models` | List of model IDs with weights | from template | Editable |
| RP-SCN-017 | `signals` | Subset of `traces`, `logs`, `metrics` | `[traces, logs]` | Editable; `traces` mandatory |
| RP-SCN-018 | `annotation_mode` | `blind` or `annotated` (§6.5) | `blind` | Editable |
| RP-SCN-019 | `time_anchor` | ISO 8601 timestamp | `2026-01-01T00:00:00Z` | Editable |
| RP-SCN-020 | `seed` | Unsigned integer 0 to 2^53 − 1 (`Number.MAX_SAFE_INTEGER`), so it survives `JSON.parse` without rounding | random on creation | Editable |
| RP-SCN-021 | `semconv_version` | `1.37.0` or `1.40.0` | `1.37.0` | Editable from the fixed list |
| RP-SCN-022 | `ordinance_profile` | Boolean (§1.2, RP-GEN-023) | `true` | Editable |
| RP-SCN-023 | `history` | System-managed list of applied patches, each with timestamp and origin `user` | `[]` | Locked: written only by the app |

### 5.2 Scenario rules

| ID | Requirement |
|---|---|
| RP-SCN-030 | A scenario MUST validate against the published Rootplant scenario JSON Schema before generation. |
| RP-SCN-031 | `path_length` MUST be satisfiable by the template's flow graph; otherwise the editor MUST block generation and explain which hop is impossible. |
| RP-SCN-032 | The scenario MUST carry `schema_version`. Unknown major versions MUST be rejected. |
| RP-SCN-033 | The editor MUST visually distinguish locked from editable fields. |
| RP-SCN-034 | A scenario MUST be importable and exportable as YAML. |
| RP-SCN-035 | `spans_per_trace.max` MUST be at least the template's mandatory span count for the branches it can produce, plus any spans the chosen fault requires. Otherwise the editor MUST block generation and name the minimum. (Credit template: 10, or 12 when the refer branch occurs.) |
| RP-SCN-036 | `spans_per_trace.min ≤ spans_per_trace.max`, and `propagation_delay.min ≤ propagation_delay.max`. |
| RP-SCN-037 | If `fault.at` is not `auto`, it MUST lie inside `size.window`, leaving room for the cross-trace hops at `propagation_delay.max`. |
| RP-SCN-038 | Model weights MUST sum to 1.0 (± 1e-6). Model IDs MUST be fictional and MUST NOT start with a real vendor prefix (`gpt-`, `claude-`, `gemini-`, `llama-`, `qwen`, `mistral`). |
| RP-SCN-039 | `fault.type` MUST exist in the template's fault catalogue. If `fault.origin` is not `auto`, it MUST match that fault's origin in the template. |
| RP-SCN-040 | `noise.decoys` MUST NOT exceed the template's decoy catalogue. If `noise.decoy_ids` is given, its length MUST equal `noise.decoys` and every ID MUST be in the catalogue. |
| RP-SCN-041 | `spans_per_trace` MAY be set to **Auto** (the default). With Auto on, min and max are derived from the template's branches (RP-SCN-042) and the chosen fault (RP-SCN-035). With Auto off, the user sets min and max within the template's span range. |
| RP-SCN-042 | A template MUST declare its branches. Each branch names the outcome that selects it, its mandatory and optional steps, and its span count range. The template's span range MUST cover every branch it can produce. |

### 5.3 Example

The credit template's default patch:

```yaml
schema_version: "0.1"
name: credit-wrongful-denial-bureau-feed
template: credit
risk_class: annex-iii-5b-creditworthiness
size: { agents: 8, traces: 400, window: PT12H }
spans_per_trace: { min: 10, max: 12 }
max_depth: 3
fault:
  type: poisoned_data
  origin: tool:bureau_feed_sync
  at: PT5H20M
  blast_radius: 0.3
path_length: 4
propagation_delay: { min: PT1M, max: PT15M }
noise:
  benign_errors: 0.03
  decoys: 2
  decoy_ids: [risk_model_canary, kyc_latency_spike]
models:
  - { id: model-a-large, weight: 0.7 }
  - { id: model-b-small, weight: 0.3 }
signals: [traces, logs]
annotation_mode: blind
ordinance_profile: true
time_anchor: "2026-11-01T06:00:00Z"
seed: 4217
semconv_version: "1.37.0"
history: []
```

### 5.4 Causal model

A scenario without `causal_model` works as before: the outcome is drawn first and the values follow it. Such a dataset shows what telemetry looks like, not how it arises, and cannot tell a causal engine from a correlation panel.

| ID | Requirement |
|---|---|
| RP-SCN-050 | A scenario MAY carry `causal_model`. When present, the generator MUST compute the model's variables from their causes, in causal order, with noise at each step. Nothing in the model may be derived from a drawn outcome. |
| RP-SCN-051 | `causal_model.nodes` MUST name each variable's component and attribute, its scale (`linear`, `log`, `bernoulli`), base and noise. A node MAY be `logged: false` (a hidden common cause), sit on the sync span (`level: sync`), or carry a shared period shock. |
| RP-SCN-052 | `causal_model.edges` MUST form a directed acyclic graph over the nodes. Each edge has a weight and a kind: `linear`, `threshold`, `u_shape` or `interaction` (with a second cause). |
| RP-SCN-053 | `causal_model.fault` MUST state the intervention: the node it acts on, its weight, its shape (`step` or `intermittent`, with on and off lengths and a severity range) and `read_delay_periods`, the age of the batch a flow reads. |
| RP-SCN-054 | `causal_model.traffic` MAY set a profile (`flat`, `diurnal`, `bursty`). The number of flow traces stays `size.traces`. `causal_model.dropout` MAY drop named attributes with a probability that follows the load. |
| RP-SCN-055 | A causal model requires a template with a causal world (`credit`, `logistics`, `healthcare`) and a fault type of its catalogue (`src/core/fault-catalogue.ts`). A fault acts where its catalogue entry does: on a node of the flows, or on a value of a sync run. Other combinations MUST be rejected with a reason, not ignored. |
| RP-SCN-056 | With a causal model, `fault.blast_radius` has no effect and MUST be reported as a warning. Who is affected is measured (RP-GEN-061). `fault.at` sets the start of the first fault window. |
| RP-SCN-058 | `generation` MAY be `causal` (the default) or `legacy`. Without a `causal_model`, a causal generation takes the world of the template and the fault type (`src/core/fault-catalogue.ts`), and `fault.blast_radius` and `path_length` set nothing: who is affected and the chain are measured. `legacy` makes the bundle as before 2026-11-26, byte for byte, and MUST NOT be combined with a `causal_model`. |
| RP-SCN-057 | `causal_model.fault.kind` MAY be `shift` (the default), `repeat` (`factor`), `rewire` (`edge`, `to`), `drop` (`edge`, `fallback`) or `stale` (`edge`, `lag`). `share` limits it to a share of the flows in a fault window, and `when` to the flows where all its conditions hold. A fault on a sync node stays a plain shift. An intervention never acts in the replay. Kinds that cannot be computed MUST be rejected with a reason (`causal-world-plan.md`, section 3). |

---

### 5.5 Templates

A template is two things: a **story** (the organisation, its agents and tools, the steps of a flow trace, the shared-state syncs, the faults and the decoys, in words) and a **domain**, the parameter set that the generator uses for it. The generator has one model for every template. A template changes its names and numbers, never its logic.

**The model.** A case has a declared *budget*, a requested *amount* and an existing *load*. In the credit template these are the declared income, the loan amount and the existing debt payment; in logistics, the cooling budget, the cargo weight and the baseline dwell time.

| Step | What the model computes |
|---|---|
| 1 Intake | Draws the budget, the amount and the term from the domain's `ranges`, and the load from the baseline outcome of the case. |
| 2 Screening | Reads the version of the shared list; a hit is false in healthy traffic. |
| 3 Record | Reads the shared feed. `reported budget = declared budget` when the feed is healthy. |
| 4 Verification | `mismatch = \|reported − declared\| / declared`. If `mismatch > 0.2`, the verified budget is the reported one; otherwise the declared one. |
| 5 Capacity | `ratio = load / verified budget`. |
| 6 Risk | A score in a range, and the grade it gives. |
| 7 Policy | Denies when the ratio is above the maximum ratio or the grade is below the minimum grade; otherwise approves or refers. |
| 8 Review | Only for a case that is referred. |

**The faults are parameters of the model, not logic of their own.** Each changes one input, and the steps after it follow from the formulas above.

| Fault | What it changes | Domain parameters |
|---|---|---|
| `poisoned_data` | The feed reports `declared budget / divisor`, under a new feed version | `poisoned_divisor`, `healthy_feed_ver`, `poisoned_feed_ver` |
| `stale_cache` | The shared list still matches an entry that was removed | `sync_sanctions_id` |
| `model_drift` | A new model version shifts the score range down | `healthy_model_ver`, `drifted_model_ver` |
| `policy_misconfig` | The maximum ratio is set to 0.045, a constant of the model (ten times too strict for a template whose maximum is 0.45) | `max_threshold_key`, `sync_policy_id` |
| `tool_timeout` | The verification tool times out: the verified budget is zero | `flow_tools.verify` |
| `prompt_injection` | A document with a hidden text layer inflates the load | `layers_key`, `debt_key` |
| `slow_dependency` | The record tool of step 3 answers correctly and without an error, and takes 4.5 to 7.8 s. The case is past its time when step 6 starts, so the risk step returns the floor score 300 and grade E | `flow_tools.fetch`, `risk_score_key`, `risk_grade_key` |
| `context_bleed` | The intake step emits the budget, amount, term and load of the flow trace before this one. The screening step cannot verify the case | `declared_budget_key`, `amount_key`, `legs_key`, `debt_key`, `id_verified_key` |
| `duplicate_effect` | The capacity step (step 5) runs its work twice and both runs are applied: it counts the load twice, so its ratio is twice the load over the verified budget, and it takes the time of two runs | `debt_key`, `verified_budget_key`, `dti_key`, `disposable_key` |
| `handoff_race` | The verification step (step 4) starts 25 to 70 ms after the record step (step 3), before the record tool has returned. It reads no record, so the verified budget is zero and the capacity step reports 99.0 | `flow_tools.fetch`, `verified_budget_key`, `mismatch_ratio_key`, `budget_source_key`, `dti_key` |
| `lossy_handoff` | The result of the screening step (step 2) is handed on without its verification field. The span of the step has no such attribute, and the policy step takes the field it cannot find as not verified | `id_verified_key`, `sanctions_hit_key`, `sanctions_ver_key` |
| `contract_mismatch` | The model of the risk step (step 6) gives its score on a scale of 0 to 100. The step reads the number as a point on its own scale of 300 to 850 and grades it E | `risk_score_key`, `risk_grade_key`, `score_model_ver_key` |
| `misrouted_call` | The screening step (step 2) is served by an instance of another environment. Its spans come from a resource whose `deployment.environment.name` is `staging`, and it reports the case as not verified, because the directory of its own environment does not hold the case | `id_verified_key`, `sanctions_hit_key`, `flow_tools.screen` |
| `crossed_fields` | The intake step (step 1) reads the budget and the load right and writes each into the field of the other. The verification step takes the budget of the record, and the capacity step divides that budget by itself | `declared_budget_key`, `debt_key`, `reported_budget_key`, `budget_source_key`, `dti_key`, `disposable_key` |
| `partial_refresh` | One run of the feed sync loads a part of its batch and puts it in the place of the whole set, under the version of every healthy run. The record of a later case is not there, the record tool (step 3) answers with an empty record, and the verification step takes its budget of zero | `sync_feed_id`, `sync_feed_records_key`, `sync_feed_ver_key`, `reported_budget_key`, `source_score_key`, `open_lines_key`, `verified_budget_key`, `dti_key` |
| `short_circuit` | The call of the risk step (step 6) is answered at once from a store of earlier answers, which holds the answer the step gives when it cannot score. The step ends within 18 ms and reports its floor score and grade E | `risk_score_key`, `risk_grade_key`, `score_model_ver_key` |
| `hot_swap` | One run of the policy deploy deploys the next version with the thresholds of every healthy run, and reloads the instances of the policy step (step 7) one after another: it lasts 20 minutes and more. A call that lands on an instance while it is reloaded is answered by the step's built-in default, which has no rules loaded and declines with R01 | `sync_policy_id`, `policy_ver_key`, `max_threshold_key`, `decision_key`, `reason_code_key` |
| `stand_in` | The record step (step 3) builds the call of its record tool with the id of the sample case that its own instructions show. The record of that one sample comes back for every affected case: its budget is a small share of the smallest budget a case declares, so the verification step takes it and the ratio of the case's load over it is above the maximum | `source_score_key`, `open_lines_key`, `reported_budget_key`, `verified_budget_key`, `dti_key` |
| `renamed_setting` | One run of the policy deploy deploys the next version with the thresholds of every healthy run, and writes the maximum ratio under a name the policy step (step 7) does not read. The step finds no limit under the name it reads and applies its built-in limit of 0.35 until the next run, so a case whose ratio lies between 0.35 and the deployed maximum, one that would be referred, is denied with R02 | `sync_policy_id`, `policy_ver_key`, `max_threshold_key`, `dti_key`, `decision_key`, `reason_code_key` |
| `silent_refusal` | The scoring model declines to answer the call of the risk step (step 6) for a case: the call ends with the finish reason `content_filter` and 9 to 28 output tokens, and its answer holds no score. The step reads that as its floor score 300 and grade E, after the time a step that scores takes | `risk_score_key`, `risk_grade_key`, `score_model_ver_key` |
| `reversed_grades` | One run of the model release deploys the next version with a shard whose five grade labels sit in reverse order, E to A in place of A to E. A case that lands on that shard gets a healthy score of 705 to 785 mapped to grade E or D instead of A or B until the next release | `sync_model_id`, `score_model_ver_key`, `risk_score_key`, `risk_grade_key`, `decision_key`, `reason_code_key` |
| `complement_ratio` | The capacity step (step 5) subtracts the load from the verified budget and divides what is left over, instead of the load itself, by the verified budget: it reports the remaining share `1 - load / verified budget` in the ratio field, in the time of one run | `debt_key`, `verified_budget_key`, `disposable_key`, `dti_key`, `decision_key`, `reason_code_key` |
| `paired_trigger` | One run of the policy deploy deploys the next version with the maximum ratio of every healthy run and a band table whose entry for the longest term of the template holds a ratio limit of 0.15. Only a case that is decided under that version and has the longest term meets it, and is denied with R02 at a ratio the deployed limit allows; each condition alone changes nothing | `sync_policy_id`, `policy_ver_key`, `max_threshold_key`, `legs_key`, `dti_key`, `decision_key`, `reason_code_key` |
| `clipped_answer` | The model call of the risk step (step 6) ends at the output limit of its request, with the finish reason `length` and 160 output tokens and no error. The answer gives the score first and the grade last, so the cut lands before the grade: the step reports the healthy score with its default grade D | `risk_score_key`, `risk_grade_key`, `score_model_ver_key` |

| ID | Requirement |
|---|---|
| RP-TPL-001 | A template MUST have a `domain` section with every name and every template-specific number the generator uses for it: the attribute keys, the ids of its syncs, tools and decoys, the healthy and faulty versions, the divisor of the poisoned feed, and the `ranges` a healthy case is drawn from. The generator MUST NOT branch on which template it is. |
| RP-TPL-002 | A template MUST have the eight steps and the four shared-state syncs that the model has places for. The model knows a step by its place; its name is the template's, in spans, logs and the answer key. A flow of another shape is out of scope for this version. |
| RP-TPL-003 | A template MUST pass `template.schema.json`, published with the other schemas (RP-SCH-001). Every installed template MUST have the same domain parameters. |
| RP-TPL-004 | Moving a name or a number from the generator into a template MUST NOT change the bytes of a bundle. A test holds the SHA-256 of every file of a grid of bundles (every installed template, every fault, three seeds, both annotation modes). |
| RP-TPL-005 | A bundle MUST hold only what its template declares: every service, every step named in the answer key, and every attribute in the template's own namespace MUST be in the template file, or be a value of the causal world the bundle is made from (`src/core/fault-catalogue.ts`). A test checks this for every installed template and every fault. |
| RP-TPL-006 | Every installed template MUST be published with the build as `data/v1/templates/<id>.yaml`, byte for byte as in `src/content/templates/`, and `data/v1/templates/index.json` MUST list them (id, name, file, view, risk class, faults). Each template also has `<id>.view.json`, the readable view that the Template window draws (RP-UX-080), so a host can show a template without a YAML reader. `node scripts/publish-templates.mjs` writes them, and a test keeps them equal. The Template window (RP-UX-080) and the host read the same files. |
| RP-TPL-007 | A bundle of any template MUST use only the names that its template declares, and MUST NOT carry the words of another industry. The generator's own words for a template come from its `domain` section (for example `debt_phrase`). The test `tests/template-vocabulary.test.ts` generates every fault of the freight and clinical templates and reads every file. |

| RP-TPL-008 | **Two faults that no single value shows.** `slow_dependency` and `context_bleed` are in-trace faults (RP-GEN-039) with a mandatory origin span (RP-GEN-037), and every installed template offers them. (a) `slow_dependency`: the root cause is the duration of the record tool's span alone; its status stays OK, it has no `error.type`, and the record it returns is the healthy one. A case has 5 s from its start to the start of its risk step. Every affected trace MUST be past that, and no other trace may be, with the latency decoy on. The chain is the risk step (floor score 300, grade E, mechanism `message`) and the policy step (deny, R06). (b) `context_bleed`: the root cause is the intake span of the affected trace, whose budget, amount, term and load equal those the intake span of the flow trace before it emitted. Each value is in the healthy range, the document has one text layer, and no status changes. The record of step 3 stays that of the right case, so the mismatch of step 4 is computed against the carried-over budget. The chain is the screening step (not verified, mechanism `state`) and the policy step (deny, R04). The ground truth's description names the trace the fields came from. An affected first trace of a window gets fields drawn as for a healthy case. (c) Their draws come from a PRNG stream of their own (`flow_fault:<n>`), so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/slow-dependency-context-bleed.test.ts` reads all of this from the telemetry. |
| RP-TPL-009 | **Two faults that show only in how the values and spans of one trace relate.** `duplicate_effect` and `handoff_race` are in-trace faults (RP-GEN-039) with a mandatory origin span (RP-GEN-037), and every installed template offers them. No span of either has an error status or an `error.type`. (a) `duplicate_effect`: the root cause is the capacity step's span of the affected trace. The load of the intake step is healthy: over the verified budget it is 0.54 to 0.68 of the template's maximum ratio, so the case passes when the load is counted once. The capacity step reports twice that ratio, and the verified budget minus twice the load, and its span lasts as long as two runs (one step latency plus 180 to 650 ms). The ratio it reports is in the range of ordinary denials; only its relation to the load and the verified budget of the same trace shows the fault. The chain is the policy step (deny, R02, mechanism `data`), so `path_length` is 1. (b) `handoff_race`: the root cause is the verification step's span of the affected trace, which starts while the record step is still running: after the record step starts and before the record tool ends. In every other trace, and for every other pair of steps, a step starts after the step before it has ended. The record tool returns the healthy record, with status OK. The verification step reads no record: its mismatch ratio is 1, its source is the record, its verified budget is 0, and its tool still reports `verified`. The chain is the capacity step (99.0, mechanism `state`) and the policy step (deny, R02). The step after the two starts when both have ended. (c) Their draws come from the stream of RP-TPL-008 (c), so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/duplicate-effect-handoff-race.test.ts` reads all of this from the telemetry. |
| RP-TPL-010 | **Two faults that start in a step no fault before them starts in.** `lossy_handoff` and `contract_mismatch` are in-trace faults (RP-GEN-039) with a mandatory origin span (RP-GEN-037), and every installed template offers them. No span of either has an error status or an `error.type`, no step is slower, no step starts early, and every step before the origin reports what a healthy case reports. Their chain is the policy step alone, so `path_length` is 1. (a) `lossy_handoff`: the root cause is the screening step's span of the affected trace. The span carries the screening flag (false) and the list version of a healthy case, and it has no verification attribute at all: the key is absent, not false. In every other trace the attribute is there and true. The set of span names of a trace does not change (RP-GEN-037); one span has one key fewer. The policy step denies with R04 (mechanism `message`). The latency decoy does not fall on an affected trace's screening step. The `signal` of the root cause holds the two attributes the span does carry, because a signal names what is there (L2-003); the description names the one that is not. (b) `contract_mismatch`: the root cause is the risk step's span of the affected trace. The model scores the case as it scores a healthy case, 705 to 785 on the step's scale of 300 to 850, and gives that score on a scale of 0 to 100: a whole number from 74 to 88. The step reports that number as its score and grades it E, below every grade limit. The model version is the one healthy traces carry: no model was released. The policy step denies with R06 (mechanism `data`). (c) Neither draws a random number of its own: the first draws nothing, and the second uses the draw of the healthy score. The bytes of every other fault stay as they were (RP-TPL-004). The test `tests/lossy-handoff-contract-mismatch.test.ts` reads all of this from the telemetry. |
| RP-TPL-011 | **Two faults in which every step does its own work right.** `misrouted_call` and `crossed_fields` are in-trace faults (RP-GEN-039) with a mandatory origin span (RP-GEN-037), and every installed template offers them. No span of either has an error status or an `error.type`, no step is slower, no step starts early, and no span has a key more or a key fewer. (a) `misrouted_call`: the root cause is the screening step's span of the affected trace. The call is served by an instance of the same service in another environment: the span, and the span of the screening tool when the trace has one, belong to a resource of their own with the service's `service.name` and `deployment.environment.name` = `staging`. Every other span of every flow trace, and every span of every sync trace, belongs to a resource with the template's own environment. The logs of those spans and the duration metric of that instance carry the same resource (RP-GEN-012 holds for each instance). The instance checks the case against the directory of its own environment, which does not hold the case, so the span reports the verification attribute as false; the screening flag and the list version are those of a healthy case, and the span keeps its link (RP-GEN-032), because the list is the same in both environments. The policy step denies with R04 (mechanism `message`), so `path_length` is 1. The latency decoy does not fall on an affected trace's screening step. The `signal` of the root cause holds the two attributes of the span; the description names the resource attribute, which is not an attribute of the span (L2-003). (b) `crossed_fields`: the root cause is the intake step's span of the affected trace. The budget and the load of the case are drawn as for a healthy affected case (the load is 0.18 to 0.28 of the budget), and the span carries the load in the budget field and the budget in the load field. The record of step 3 is the case's own, so the load field equals the budget the record tool reports in the same trace. Every later step applies its own rule to what it was given: the verification step finds a mismatch above 20 % and takes the budget of the record (mechanism `data`), the capacity step divides the load field by it and reports a ratio of 1 and a margin of 0 (mechanism `data`), and the policy step denies with R02 (mechanism `config`), so `path_length` is 3. In a template whose widest budget is less than four times its narrowest, the figure in the budget field is below every budget of a healthy case; in the others it can lie inside that range. (c) Neither draws a random number of its own. The bytes of every other fault stay as they were (RP-TPL-004). The test `tests/misrouted-call-crossed-fields.test.ts` reads all of this from the telemetry. |
| RP-TPL-012 | **Two faults that show in a number that is small where it stands.** Every installed template offers `partial_refresh` and `short_circuit`. No span of either has an error status or an `error.type`, no step starts early, no version changes, and no span has a key more or a key fewer. (a) `partial_refresh` is a shared-state fault (RP-GEN-038): the root cause is the sync span of one run of the feed sync. That run reports the feed version of every healthy run and takes the time a run takes; its record count is 0.22 to 0.38 of the count it would have had, where every other run reports 1150 to 1340 records. It has no domain event, so blind telemetry has no event at all (RP-GEN-040), and whole runs follow it (RP-GEN-038). The run puts what it loaded in the place of the whole set, and later runs carry changes only. The record of an affected case is not there: the record tool answers with status OK, the healthy record version and a budget of 0, and the record step reports a score of 0 and 0 open lines. Every later step applies its own rule to what it was given: the verification step finds a mismatch of 1 and takes the budget of the record, which is 0 (mechanism `data`), the capacity step reports 99.0 (mechanism `data`), and the policy step denies with R02 (mechanism `config`), so `path_length` is 4 with the record tool as the first, cross-trace hop. An affected trace starts after the run, and the run its record tool links to leads back to that run by the links between runs (RP-GEN-032). The `signal` of the root cause holds the record count and the feed version. (b) `short_circuit` is an in-trace fault (RP-GEN-039) with a mandatory origin span (RP-GEN-037): the root cause is the risk step's span of the affected trace. The call of the step is answered from a store of earlier answers, which holds the answer the step gives when it cannot score. The span lasts 6 to 18 ms, where the risk step of every other trace lasts 480 ms or more; it reports the floor score 300 and grade E, with the model version healthy traces carry. When the trace has a span for the call (RP-GEN-037), that span starts and ends 1 ms inside the step and has the keys of every such span. Every step before the risk step reports what a healthy case reports, and the case reaches the risk step inside the 5 s it has (RP-TPL-008), so nothing before the step explains the floor score. The policy step denies with R06 (mechanism `data`), so `path_length` is 1. The `signal` of the root cause holds the score, the grade and `duration_ms`. (c) The draw of the first comes from a PRNG stream of its own (`sync_fault`), and the draw of the second from the stream of RP-TPL-008 (c), so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/partial-refresh-short-circuit.test.ts` reads all of this from the telemetry. |
| RP-TPL-013 | **Two faults in which every value is one a healthy case can have.** Every installed template offers `hot_swap` and `stand_in`. No span of either has an error status or an `error.type`, no step starts early, no version is out of its pattern, no threshold changes, and no span has a key more or a key fewer. (a) `hot_swap` is a shared-state fault (RP-GEN-038): the root cause is the sync span of one run of the policy deploy. That run deploys the next version (`2026.10.<n>`, like every healthy run) with the thresholds of every healthy run, and lasts from `propagation_delay.max` plus 20 minutes to `propagation_delay.max` plus 35 minutes (at most to 10 s before the end of the window), where every other run of every sync flow takes under a second; no other run of the policy deploy starts while it runs, and a healthy run follows it when the window has room (RP-GEN-038). It has no domain event, so blind telemetry has no event at all (RP-GEN-040). A case that starts once `propagation_delay.min` has passed since the run began, and at least 60 s before the run ends, is decided while it runs, and its call lands on an instance that is being reloaded with the probability `blast_radius`; such a call is answered by the step's built-in default, which has no rules loaded: the policy step reports the version of the run, `deny` and R01 (mechanism `config`), so `path_length` is 1 with the policy step as the cross-trace hop. Every step before it reports what a healthy case reports, and R01 occurs in no other trace. The `signal` of the root cause holds the version and the threshold of the run, with `duration_ms`. (b) `stand_in` is an in-trace fault (RP-GEN-039) with a mandatory origin span (RP-GEN-037): the root cause is the record step's span of the affected trace. The step builds the call of its record tool with the id of the sample case that its own instructions show; the record of that one sample comes back for every affected trace, with status OK and the healthy record version: its budget is 0.12 to 0.3 of the smallest budget a case of the template declares, and its score (690 to 780) and count of open lines (1 to 4) are those of a healthy record. The verification step finds a mismatch above 20 % and takes the budget of the record (mechanism `data`), the capacity step divides the case's own load by it and reports a ratio above the maximum (mechanism `data`), and the policy step denies with R02 (mechanism `config`), so `path_length` is 4 with the record tool as the first hop, inside the trace. The `signal` of the root cause holds the score and the count of open lines. (c) The draw of the first comes from the PRNG stream of a fault's sync run (`sync_fault`), and the draw of the second from a stream of its own (`sample_record`), once for the bundle, so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/hot-swap-stand-in.test.ts` reads all of this from the telemetry. |
| RP-TPL-014 | **Two faults in which a step applies a rule of its own to what it did not get.** Every installed template offers `renamed_setting` and `silent_refusal`. No span of either has an error status or an `error.type`, no step starts early, no version is out of its pattern, no deployed threshold changes, no step before the step of the fault reports what a healthy case would not, and no span has a key more or a key fewer. Each ends in a denial that an earlier fault also ends in. (a) `renamed_setting` is a shared-state fault (RP-GEN-038): the root cause is the sync span of one run of the policy deploy. That run deploys the next version (`2026.10.<n>`, like every healthy run) with the maximum ratio of every healthy run, takes the time a run takes, and writes that maximum under a name the policy step does not read. It has no domain event, so blind telemetry has no event at all (RP-GEN-040). No other run of the policy deploy starts until `propagation_delay.max` and 90 s have passed since it began, and a healthy run follows it when the window has room (RP-GEN-038); that run ends the fault. A case that reads the run through its link once `propagation_delay.min` has passed since the run began is decided under the step's built-in limit of 0.35, which lies above the ratio of every case that is approved (0.16 to 0.31) and below that of every case that is referred (0.36 to 0.43). The cases it changes are the cases that would be referred: they report what a referred case reports up to the policy step (grade C, a ratio of 0.36 to 0.43), and the policy step reports the version of the run, `deny` and R02 (mechanism `config`), so `path_length` is 1 with the policy step as the cross-trace hop. Which cases these are follows from their own data, so `blast_radius` does not apply; when no such case reads the run, the case of the canonical hop is given the data of a referred case. No other trace is denied with R02 at a ratio that the deployed maximum allows, and no case the run reaches is referred. The `signal` of the root cause holds the version and the maximum of the run, with `status_code` 1. (b) `silent_refusal` is an in-trace fault (RP-GEN-039) with a mandatory origin span (RP-GEN-037): the root cause is the risk step's span of the affected trace. The scoring model declines to answer the call for the case. When the trace has a span for the call (RP-GEN-037), that span ends with `gen_ai.response.finish_reasons` = `content_filter` and 9 to 28 output tokens, where every other call ends with `stop` and has 72 to 140, and its input tokens are those of any call; the canary decoy does not fall on it. The step reads an answer without a score as its floor score: it reports 300 and grade E with the model version of the release it reads, and lasts as long as a step that scores (480 ms or more). Every step before it reports what a healthy case reports, and the case reaches the step inside the 5 s it has (RP-TPL-008), so neither the time of the step nor anything before it explains the floor score. The policy step denies with R06 (mechanism `data`), so `path_length` is 1. The `signal` of the root cause holds the score, the grade and `duration_ms`. (c) The first draws no random number: who it reaches follows from the draw of each case's outcome, read again from that case's stream. The second draws the length of the declined answer from a stream of its own (`refusal:<i>`), so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/renamed-setting-silent-refusal.test.ts` reads all of this from the telemetry. |
| RP-TPL-015 | **Two faults in which the underlying figure is healthy and its directional scale is inverted.** Every installed template offers `reversed_grades` and `complement_ratio`. No span of either has an error status or an `error.type`, no step starts early, no step is slower, no version is out of its pattern, no deployed threshold changes, and no span has a key more or a key fewer. (a) `reversed_grades` is a shared-state fault (RP-GEN-038): the root cause is the sync span of one run of the model release. That run deploys the next version (`<healthy>.<n>`, like every healthy run), takes the time a run takes, and has no domain event, so blind telemetry has no event at all (RP-GEN-040). No other run of the model release starts until `propagation_delay.max` and 90 s have passed since it began, and a healthy run follows it when the window has room (RP-GEN-038); that run ends the fault. One shard of the release maps its five grade labels in reverse order, E to A in place of A to E. A case that reads the release through its link once `propagation_delay.min` has passed since the run began lands on that shard with the probability `blast_radius`: its risk step lasts 480 ms or more, reports the version of the release and a healthy score of 705 to 785, and maps that score to E (725 and above) or D (705 to 724) instead of A or B (mechanism `model`), and the policy step denies with R06 (mechanism `config`), so `path_length` is 2 with the risk step as the cross-trace hop. No other trace reports D or E on a score of 705 or more, and no trace that reads a later release is affected. The `signal` of the root cause holds the version of the run, with `status_code` 1. (b) `complement_ratio` is an in-trace fault (RP-GEN-039) with a mandatory origin span (RP-GEN-037): the root cause is the capacity step's span of the affected trace. Every step before it reports what a healthy case reports, and the step subtracts the load from the verified budget right: its margin equals `verified budget − load`, in the time of a single run (180 to 650 ms). It divides that remaining margin, instead of the load itself, by the verified budget, so the ratio field carries `1 − load / verified budget` (0.72 to 0.82 where `load / verified budget` is 0.18 to 0.28). The policy step denies with R02 (mechanism `data`), so `path_length` is 1. The `signal` of the root cause holds the ratio and the margin, with `status_code` 1. (c) Neither draws a random number of its own: both compute from the draws a healthy case makes, so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/reversed-grades-complement-ratio.test.ts` reads all of this from the telemetry. |
| RP-TPL-016 | **Two faults that leave no error and no value a healthy case cannot have.** Every installed template offers `paired_trigger` and `clipped_answer`. No span of either has an error status or an `error.type`, no step starts early, no step is slower, no version is out of its pattern, no deployed threshold changes, and no span has a key more or a key fewer. (a) `paired_trigger` is a shared-state fault (RP-GEN-038) that acts only where two ordinary conditions of a case meet: the root cause is the sync span of one run of the policy deploy. That run deploys the next version (`2026.10.<n>`, like every healthy run) with the maximum ratio of every healthy run, takes the time a run takes, and has no domain event, so blind telemetry has no event at all (RP-GEN-040). No other run of the policy deploy starts until `propagation_delay.max` and 90 s have passed since it began, and a healthy run follows it when the window has room (RP-GEN-038); that run ends the fault. The version carries a band table whose entry for the longest term of the template (the largest value of `legs_key` a case can have) holds a ratio limit of 0.15, below the ratio of every case that is approved. A case is affected when both hold: it reads the run through its link once `propagation_delay.min` has passed since the run began, and its term is the longest. Such a case reports what a case that would be approved reports up to the policy step (a ratio of 0.16 to 0.31, grade A or B), and the policy step reports the version of the run, `deny` and R02 (mechanism `config`), so `path_length` is 1 with the policy step as the cross-trace hop. A case that reads the run with another term, and a case of the longest term that reads another run, is decided as before; both are common in healthy traffic. Which cases these are follows from their own data, so `blast_radius` does not apply; when no reader of the run has the longest term, the case of the canonical hop is given it. The `signal` of the root cause holds the version and the maximum of the run, with `status_code` 1. (b) `clipped_answer` is an in-trace fault (RP-GEN-039) with a mandatory origin span (RP-GEN-037), whose only mark is in the signals of the model call: the root cause is the risk step's span of the affected trace. When the trace has a span for the call (RP-GEN-037), that span ends with `gen_ai.response.finish_reasons` = `length` and 160 output tokens, where every other call ends with `stop` and has 72 to 140, with status OK and the keys and input tokens of any call; the canary decoy does not fall on it. The answer gives the score first and the grade last, so the cut lands before the grade: the step reports a healthy score of 705 to 785 with its default grade D, the model version of the release it reads, and lasts as long as a step that scores (480 ms or more). Every step before it reports what a healthy case reports. The policy step denies with R06 (mechanism `data`), so `path_length` is 1. The `signal` of the root cause holds the score and the grade, with `status_code` 1. (c) Neither draws a random number of its own: the first reads who it reaches from each case's own stream, and the second replaces the length of a healthy answer with the limit, so the bytes of every other fault stay as they were (RP-TPL-004). The test `tests/paired-trigger-clipped-answer.test.ts` reads all of this from the telemetry. |

The constants of the model itself (the 20 % mismatch rule, the score ranges and grade limits, the outcome mix, the 5 s a case has before its risk step, the floor score, the share of the maximum ratio and the second run of `duplicate_effect`, the early start of `handoff_race`, the two scales of `contract_mismatch`, the name of the other environment of `misrouted_call`, the share of a batch of `partial_refresh`, the duration of `short_circuit`, the length of the run of `hot_swap` and the reason code of its default, the share of the smallest budget that the sample record of `stand_in` holds, the built-in limit of `renamed_setting`, the finish reason and the length of the declined answer of `silent_refusal`, the reversed grade table of `reversed_grades`, the complement formula of `complement_ratio`, the band limit of `paired_trigger`, the output limit and default grade of `clipped_answer`) are the same for every template and stay in the generator.

## 6. Generation

### 6.1 Determinism

| ID | Requirement |
|---|---|
| RP-GEN-001 | Same `scenario` + `seed` + `generatorVersion` MUST produce byte-identical bundle contents, excluding `manifest.generated_at`. |
| RP-GEN-002 | All randomness MUST come from a single seeded PRNG with a documented algorithm. Platform randomness and wall-clock time MUST NOT be used. |
| RP-GEN-003 | Trace and span IDs MUST be derived from the PRNG, MUST be non-zero, and MUST be unique within the bundle. |

### 6.2 OTLP output

| ID | Requirement |
|---|---|
| RP-GEN-010 | Traces MUST be emitted as OTLP/JSON (`ExportTraceServiceRequest`: `resourceSpans → scopeSpans → spans`), following the protobuf JSON mapping as specified by OTLP. Every telemetry file MUST be JSON Lines: one complete, single-line `Export*ServiceRequest` per line, one line per trace. Pretty-printed JSON MUST NOT be used in the bundle. |
| RP-GEN-011 | `traceId` MUST be 32 lowercase hex characters; `spanId`/`parentSpanId` 16. Timestamps MUST be `*UnixNano` decimal strings. |
| RP-GEN-012 | Each agent MUST be its own resource with at least `service.name`, `service.version` and `deployment.environment.name`. |
| RP-GEN-013 | Each flow trace MUST contain between `spans_per_trace.min` and `.max` spans, inclusive. Sync traces are exempt. |
| RP-GEN-014 | Child spans MUST start at or after their parent, and end at or before it, except spans of kind CONSUMER linked asynchronously. |
| RP-GEN-017 | Within a trace, steps MUST follow each other with the template's normal step latency. `propagation_delay` applies only to hops that cross from one trace into another (for example, sync trace → flow trace), as the time between the cause span and the effect span. |
| RP-GEN-015 | Logs (if enabled) MUST be OTLP/JSON `ExportLogsServiceRequest`, and every log emitted inside a span MUST carry that span's `traceId` and `spanId`. |
| RP-GEN-016 | Metrics (if enabled) MUST be OTLP/JSON `ExportMetricsServiceRequest`, and SHOULD include GenAI token usage and operation duration histograms consistent with the spans. |

### 6.3 GenAI semantic conventions

| ID | Requirement |
|---|---|
| RP-GEN-020 | Agent, LLM and tool spans MUST use the GenAI semantic conventions of the pinned `semconv_version`: `gen_ai.operation.name` (`invoke_agent`, `chat`, `execute_tool`), the span naming pattern (`invoke_agent {agent}`, `chat {model}`, `execute_tool {tool}`), `gen_ai.agent.id`, `gen_ai.agent.name`, `gen_ai.tool.name`, `gen_ai.provider.name` (not the deprecated `gen_ai.system`), `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` and `gen_ai.response.finish_reasons`. |
| RP-GEN-021 | The exact attribute set per semconv version MUST be data-driven (a mapping table), not hard-coded, so new versions can be added without changing generator logic. |
| RP-GEN-022 | Prompt and completion content MUST NOT be emitted by default. When it is enabled, it MUST be synthetic text taken from the template vocabulary. |
| RP-GEN-023 | When `ordinance_profile` is `true`: every agent, tool and chat span MUST carry `ordinance.agent.id`, and every flow trace root span MUST carry `ordinance.unit.id` and `ordinance.input.id` (64 lowercase hex characters, derived from the PRNG) and `ordinance.record.complete` (`1`). When `ordinance_profile` is `false`, no attribute key may start with `ordinance.`. |
| RP-GEN-024 | Domain attributes MUST be content-free: numbers, booleans, and bounded categorical tokens declared in the template. String values MUST match the token rule of L2-009. Entity identifiers (for example `loan.application_id`) MUST be 64 lowercase hex characters derived from the PRNG. |

### 6.4 Causal model

| ID | Requirement |
|---|---|
| RP-GEN-030 | The root cause MUST be a change in structured span data (attributes, duration or `status.code`) on a span of `fault.origin`, at time `fault.at` ± jitter. The template names the carrying signal. The span MAY also carry a span event (a domain-plausible name in blind mode, `rootplant.fault` in annotated mode), but a span event MUST NOT be the only carrier: some consumers, the analysis platform included, ignore or strip span events. |
| RP-GEN-031 | The fault MUST propagate through exactly `path_length` hops. Each hop is a span whose attributes, duration or status change because of the previous hop, and that change MUST be visible in structured span data, not only in events. |
| RP-GEN-032 | Shared state (data feeds, caches, models, configs) MUST be modeled with sync traces (RP-GEN-038). Every flow trace that reads shared state MUST link to the sync span it read from, **whether the trace is affected or not**, so links never reveal the fault. Placement: the link sits on the span that reads the state, and the same links are mirrored on the flow trace's root span. The value that was read (for example `credit.reported_income`) MUST also be recorded on the reading span. |
| RP-GEN-033 | Each hop MUST occur after the previous one. Cross-trace hops use a delay drawn from `propagation_delay`; hops within a trace use step latency (RP-GEN-017). |
| RP-GEN-034 | The symptom MUST be observable without knowledge of the cause, e.g. an error status, an anomalous output value or a policy violation. A symptom that is a business outcome (such as a wrongful loan denial) MUST keep `status.code` OK and be expressed in domain attributes, so blind data does not reveal which outcomes are wrongful. The template names the target outcome (RP-GT-006). |
| RP-GEN-035 | Each decoy MUST overlap the symptom in time window or service, MUST NOT be causally connected to it, and MUST be generated so that removing it would not change the symptom. |
| RP-GEN-036 | Benign errors MUST be distributed independently of the fault. |
| RP-GEN-037 | The presence of a span, and the probability of an optional span, MUST NOT depend on whether a trace is affected, so the fault cannot be detected from trace shape. Origin spans of in-trace faults MUST be mandatory spans. The only exception is spans downstream of the symptom that depend on the outcome (for example a human review on `refer`), provided that outcome also occurs in healthy traffic. |
| RP-GEN-038 | Sync traces MUST be generated at the cadence the template defines, across the whole `size.window`, with healthy runs before and after `fault.at`. Benign changes (for example routine redeploys) MUST occur in healthy sync runs too, so that a change in a sync trace is not in itself a giveaway. |
| RP-GEN-039 | When a fault affects many flow traces, the ground truth's `root_cause` is the single origin span: the sync span for shared-state faults, or the first affected origin span at `fault.at` for in-trace faults. Each affected trace's own origin, hops and symptom are listed in `affected_traces` (RP-GT-007). |

### 6.5 Annotation modes

| ID | Requirement |
|---|---|
| RP-GEN-040 | **Blind** (default): telemetry MUST contain no attribute, event name or link attribute that reveals the root cause, the chain or the decoys. Span links exist only where a real system would emit them (RP-GEN-032). |
| RP-GEN-041 | **Annotated**: the root-cause span, every hop span, every symptom span and every decoy span additionally carry the causal-evidence attributes of L2-005. The domain attributes are identical to blind mode. Causal evidence MUST be carried in attributes; a span event explaining *why* MAY be added. Intended for showcasing what causal evidence looks like, not for testing analysis. |
| RP-GEN-042 | The ground truth file MUST be identical in both modes for the same scenario and seed. |
| RP-GEN-043 | Span names MUST follow L2-007: the first token is the template step ID, so that the platform groups each step into its own component. Two steps MUST NOT share a step ID. Span names MUST NOT contain ids, content or counters. |
| RP-GEN-044 | A flow trace MUST follow exactly one branch, selected by its outcome. Spans that exist only on that branch MUST follow RP-GEN-037. |
| RP-GEN-045 | **Decoys carry the time heuristic.** At least one decoy MUST lie in the same time bucket as the fault (the bucket is `propagation_delay`'s maximum, or the period the profile names), with an attribute deviation of the same magnitude as the root cause's. Otherwise "the oddest attribute just before the symptom rose" finds the root cause without any causal reasoning. Overlap in service alone (RP-GEN-035) does not satisfy this. |
| RP-GEN-046 | **An upstream, absorbed deviation.** Every scenario with a shared-state fault MUST also plant one deviation in a sync run that flow traces actually read (linked as in RP-GEN-032) and whose value a downstream step neutralises (a clamp, a default, a guard), so that nothing reaches the symptom. It is listed as a decoy with the reason `absorbed`. "Upstream and anomalous" is then not the same as "cause"; only "upstream, anomalous and with a measured effect" is. |
| RP-GEN-047 | **An inert injection is not a root cause.** When the measured effect of the planted change on the target outcome (RP-GEN-051) is zero within its interval — `fault.blast_radius` is 0, or a guard neutralises the value — the ground truth MUST set `root_cause: null` and `inert: true`, and MUST list the planted span as a decoy with the reason `inert`. What was dialled in is not the truth; what the replay measured is. |

### 6.6 Counterfactual twin, and the truth derived from it

| ID | Requirement |
|---|---|
| RP-GEN-051 | **The truth is derived by replay, not read off the controls.** To write `ground-truth.json` the generator MUST replay the window from the same seed with the fault removed (the twin of RP-GEN-050) and record the measured effect: the excess in the target outcome among the traces that read the faulty state, against the twin (expected ≈ `blast_radius × P(outcome \| affected) − baseline`). The effect carries a confidence interval from the number of affected traces; a point estimate alone is not a truth. The twin itself MAY stay optional in the bundle. |
| RP-GEN-050 | Rootplant SHOULD be able to generate a twin dataset with the same seed and the fault removed. All non-causal behaviour MUST be identical between the twins, so that their difference equals the effect of the fault. |

### 6.7 Generation from a causal model

| ID | Requirement |
|---|---|
| RP-GEN-060 | Every noise term MUST have its own named PRNG stream, so that a replay uses the same random numbers (RP-GEN-050). Replay is required for scenarios with a causal model. The twin files stay optional in the bundle. |
| RP-GEN-061 | A trace is affected when, and only when, its decision differs from the replay. Affectedness MUST NOT be drawn. It follows what the trace read from the shared state. |
| RP-GEN-062 | The measured effect (RP-GT-009) MUST come from the replay: the mean change in the probability of the target outcome, with a bootstrap interval from a seeded stream. |
| RP-GEN-063 | When no decision changes and the interval contains zero, the ground truth MUST state `root_cause: null` and `inert: true` (RP-GT-010). The planted run stays in the telemetry and is listed as a decoy with reason `inert`. |
| RP-GEN-064 | The answer key MUST be derived, never written by hand. Its edges are the model's edges with a logged cause and effect, values computed from other values (`definitional: true`), and span-duration relations read from the span tree of the generated traces. A hidden node becomes a `hidden` entry over its children. |
| RP-GEN-065 | A causal model MUST have no duplicate variables by construction: every step adds its own noise, and any cause can take a value without the effect following deterministically. |
| RP-GEN-066 | Each model SHOULD carry an absorbed deviation (RP-GEN-046). It is listed as a decoy with reason `absorbed` and as noise in the answer key. |
| RP-GEN-067 | Each world MUST defeat a correlation panel: a ranking of the steps by the largest absolute correlation of their numeric values with the outcome, the outcome's own step left out. Over the world's catalogue, the panel MUST name a step off every path from the fault to the outcome first in at least 40 % of the bundles, and the fault's own step first in at most 25 %. If it does not, the world has too few distractors (`tests/correlation-panel.test.ts`). |

Limits of this version: only `credit` with `poisoned_data`, one fault at a time, and no retries or cascades (the spec's earlier list of latency and retry realism stays open). Real-world noise, dynamic flows and interaction faults are in `specs/realism-spec.md` (RP-SCN-060, RP-GEN-070..076).

---

## 7. Bundle

| ID | Requirement |
|---|---|
| RP-OUT-001 | Output MUST be a single `.zip` named `rootplant-<scenario-name>-<seed>-<bundle-id>.zip`. The bundle id is the first 12 hexadecimal digits of the SHA-256 of the generator version, a line break and `scenario.yaml`: what decides the bytes. Two bundles that differ in anything then have different names, and the same scenario made by the same version has the same name. |
| RP-OUT-002 | The bundle MUST contain: `traces.otlp.json`, `ground-truth.json`, `scenario.yaml`, `manifest.json`, `edge.yaml` and `actions.yaml`, plus `logs.otlp.json` and `metrics.otlp.json` when enabled, and `twin/` when RP-GEN-050 is used. |
| RP-OUT-003 | `manifest.json` MUST list Rootplant version, generator version, schema versions, semconv version, seed, `generated_at`, and a SHA-256 hash of every other file. `counts.traces_id` is `otlp-` followed by the first 12 hex characters of the SHA-256 of `traces.otlp.json` as written: a short, stable id for the traces file. |
| RP-OUT-007 | `edge.yaml` MUST be the platform's edge allowlist (version 1) derived from the template's attribute catalog: numeric and boolean keys and version strings under `allow`, `enum[...]` keys and literal values under `vocab` (plus `gen_ai.tool.name` with the template's tool ids), `hex64` keys and the `ordinance.unit.id`, `ordinance.input.id`, `ordinance.decision.id` under `pseudonym`, `ids: hmac`, `links: keep`. Every attribute key carried by the root cause, a hop or a symptom in `ground-truth.json` MUST be covered by it. `actions.yaml` MUST list every template tool as an action. |
| RP-OUT-008 | **Trace formats.** Download MAY also write the traces in Zipkin v2 JSON, Jaeger JSON or Chrome Trace Event JSON, as the user chooses (RP-UX-074). The files go in `exports/` of the same zip, so RP-OUT-001 still holds: `exports/traces.zipkin.json`, `exports/traces.jaeger.json` and `exports/traces.chrome.json`, and the same under `exports/twin/` when the twin is included. `manifest.json` MUST list each with its SHA-256 and its format (`zipkin-v2-json`, `jaeger-json-v1`, `chrome-trace-event-json`), as RP-OUT-003 asks. The OTLP files stay the reference and are always present. A download with no format chosen MUST be byte-identical to a download made before this requirement. |
| RP-OUT-009 | **What a conversion keeps.** A converted file MUST keep `traceId`, `spanId` and `parentSpanId` exactly as in the OTLP files, so `ground-truth.json` names the same spans in every format. Times are whole microseconds, rounded down; a span lasts at least one microsecond. The result MUST be deterministic: the same traces give the same bytes. What a format has no place for is dropped: span links (kept by Jaeger as `FOLLOWS_FROM` references), logs and metrics. |
| RP-OUT-004 | Telemetry files MUST be directly ingestible by an OpenTelemetry Collector `otlpjsonfile` receiver without transformation, which requires the JSON Lines format of RP-GEN-010. |
| RP-OUT-005 | `ground-truth.json` MUST be a separate file. It MUST NOT be merged into telemetry files. |
| RP-OUT-006 | Sync traces MUST be written to the same telemetry files as flow traces, one line per trace. |
| RP-OUT-010 | **The bundle names itself in its telemetry.** Every resource of the traces, logs and metrics MUST carry `rootplant.bundle.id`, the bundle id of RP-OUT-001, and `manifest.json` carries it as `bundle_id`. Once the files are loaded into a tool, where the file name is gone, it tells the bundles apart. It says nothing of the fault, so a blind bundle carries it too (L2-004). |

### 7.1 Ground truth content

| ID | Requirement |
|---|---|
| RP-GT-001 | MUST identify the root cause by `traceId`, `spanId`, the carrying signal (attributes, duration or status), the event name if a span event was emitted (otherwise `null`), and timestamp, plus a human-readable description. |
| RP-GT-002 | MUST list the chain as ordered hops, each with `traceId`, `spanId`, mechanism (`data`, `state`, `message`, `config`, `model`) and a one-sentence explanation. |
| RP-GT-003 | MUST list symptom spans and decoy spans, each decoy with the reason it is *not* causal. |
| RP-GT-004 | MUST list all affected trace IDs. |
| RP-GT-005 | MUST validate against a published ground-truth JSON Schema with `schema_version`. |
| RP-GT-006 | MUST name the `target_outcome`: the telemetry variable that represents the symptom (for example `policy_agent.credit.decision=deny`). |
| RP-GT-007 | When more than one trace is affected, MUST list `affected_traces`: for each affected trace, its origin span (or the span that read the poisoned state), its hop spans and its symptom span. |
| RP-GT-008 | MAY include a `variable_answer_key`: the chain projected onto variable families in a form a scorer can check discovered edges against. It is independent of `ordinance_profile`. |
| RP-GT-009 | MUST carry the measured effect (RP-GEN-051): `effect: {outcome, affected_share, excess, ci: [low, high], twin_seed}`, so that a finding can be scored on size, not only on identity. |
| RP-GT-010 | When the measured effect is zero within its interval, `root_cause` MUST be `null` and `inert` MUST be `true` (RP-GEN-047). The chain and `affected_traces` are then empty; the decoys list carries the planted span. |
| RP-GT-011 | **Matching is defined at claim level.** The platform answers with claims (a variable on an entity → an effect, with size and grade), not spans. The answer key MUST state what counts as a match: the right entity (the writer, e.g. `bureau_feed_sync`), the right variable (`feed_batch_records`), the right run within a time tolerance (in periods), and a size within tolerance of RP-GT-009's effect. The verdict is graded, not binary: **full** (all four) · **located** (right variable, wrong entity — the reader instead of the writer) · **symptom-side** (one hop downstream, e.g. `bureau_fetch`) · **miss**. A symptom-side hit scores partially, never fully. The tolerances are open (Q18). |

### 7.2 Published schemas

| ID | Requirement |
|---|---|
| RP-SCH-001 | The scenario and ground-truth JSON Schemas MUST use JSON Schema Draft 2020-12 and be published under `https://rootplant.ordinance.eu/schemas/rootplant/v1/` (`scenario.schema.json`, `ground-truth.schema.json`). The template schema (`template.schema.json`, RP-TPL-003) and the schema of a bundle folder's index (`bundle-index.schema.json`, [cli-spec.md](cli-spec.md) RP-CLI-034) are published beside them, and so is the schema of a tool's answer (`answer.schema.json`, scored by `../schema/scoring.md`). |
| RP-SCH-002 | Each schema MUST validate the corresponding example in the golden bundle. |

---

## 7A. Test suites (Generate Tests)

A test suite judges an analysis engine. A passing suite means the data could be decided and the engine did better than the baselines on it. It does not mean the engine works on real traffic.

| ID | Requirement |
|---|---|
| RP-TST-001 | Generate Tests MUST build a deterministic suite from a causal model: same scenario and seeds, same bytes. No AI takes part. |
| RP-TST-002 | The suite MUST hold these arms, each over the same seeds: control, delay of 1 and 2 periods, nonlinear, sparse traffic, dropout, all difficulties combined, and two negative controls: an inert fault and shuffled values. |
| RP-TST-003 | Each bundle MUST be a full bundle (RP-OUT-002) that passes Level 1 and Level 2, except for warnings the negative controls imply. |
| RP-TST-004 | The suite MUST run checks of the data on each bundle and report them per bundle: no variable pair at or above \|r\| 0.995 per period unless the key states one is computed from the other, no key edge determined by its cause at trace level, a replay interval apart from zero in arms with a fault, and exactly zero in the inert arm. A suite with a failed check MUST say that its results cannot be judged. |
| RP-TST-005 | The suite MUST include two baselines computed from the same period table: a correlation panel (Spearman with Benjamini-Hochberg, q = 0.01) and PC-stable (Fisher z, alpha 0.01, at most 3 conditioning variables). They MUST see every candidate variable in the telemetry, as an engine does, not only the model's: choosing variables for them would leak the answer. The period table MUST follow the platform's aggregation: one row per period, the mean of a number, the rate of a category's level. |
| RP-TST-006 | The suite MUST include `EXPECTATIONS.md`, written before any engine has run, with the arms, the metrics and the decision rule, and the SHA-256 of each bundle. |
| RP-TST-007 | Decision rule per arm: holds at recall >= 0.6, precision >= 0.8 and direction >= 0.7; weakened at recall >= 0.3 and precision >= 0.6; otherwise fails. Against PC: beats at F1 at least 0.05 higher and direction not lower; equal within 0.05; otherwise worse. Only published findings count. The panel's precision on the control MUST be at most 0.6, or the suite does not separate causation from correlation. |
| RP-TST-008 | Scoring an engine MUST be deterministic and MUST use the same scorer for the engine and the baselines. |
| RP-TST-009 | The suite MUST state its limits in `EXPECTATIONS.md`: the model was written by people, so independent checks such as an external benchmark are still needed. |
| RP-TST-010 | Retired 2026-11-15 with the AI assistant (§8). |

---

## 8. AI-assisted design (removed)

Removed 2026-11-15. Rootplant has no AI assistant, no advisor route and no model keys. RP-AI-001 to RP-AI-007 are retired. A scenario file saved before then may still carry `history` entries with origin `assistant`; they are read, never written.

---

## 9. Validator

### 9.1 General

| ID | Requirement |
|---|---|
| RP-VAL-001 | The validator MUST accept a bundle, or individual files, and report findings with rule ID, severity (`error`, `warning`), location (file + JSON pointer) and message. |
| RP-VAL-002 | Validation MUST run automatically before download. The user is blocked on `error` and warned on `warning`. |
| RP-VAL-003 | Rules MUST be versioned with the profile they belong to. |

### 9.2 Level 1 — OTLP validity

| Rule | Check |
|---|---|
| L1-001 | Each line of each telemetry file parses as one complete OTLP/JSON request of the correct type (JSON Lines, RP-GEN-010). |
| L1-002 | ID lengths, hex format, non-zero, unique. |
| L1-003 | Every `parentSpanId` resolves within the same trace. |
| L1-004 | Every link resolves to a span in the bundle. |
| L1-005 | `start ≤ end` for every span; timing rule RP-GEN-014 holds. |
| L1-006 | Spans per flow trace within scenario bounds. |
| L1-007 | Required resource attributes are present. |
| L1-008 | GenAI attributes conform to the pinned semconv version. |
| L1-009 | Log and metric correlation IDs resolve to spans. |
| L1-010 | Manifest hashes match the files. |

### 9.3 Level 2 — Compatibility profile

Profile version **0.1**, defined here. The analysis platform owns later versions of the profile and of the causal evidence format (Q2). Rules L2-001 to L2-006 keep the numbering of draft 0.3.

| Rule | Check |
|---|---|
| L2-001 | Ground truth validates against its schema. |
| L2-002 | Every `(traceId, spanId)` in the ground truth (`root_cause`, `chain`, `symptoms`, `decoys`, `affected_traces`) exists in the telemetry, and every trace in `symptoms` belongs to `affected_trace_ids`. |
| L2-003 | Every symptom span is reachable from the root cause (and, per affected trace, from that trace's origin span) via parent/child edges within a trace and span links across traces. Every hop carries a change in attributes, duration or status. Hop numbers run 1 to `path_length` without gaps. |
| L2-004 | Blind mode: no key matching `^(rootplant\.|ordinance\.causal\.)` other than `rootplant.bundle.id` (RP-OUT-010), no event name `rootplant.fault`, and no string value `root_cause`, `planted_fault` or `decoy` anywhere in the telemetry. The set of span names per flow trace has the same distribution in affected and unaffected traces (RP-GEN-037), apart from the outcome-dependent exception. |
| L2-005 | Annotated mode: the root-cause, hop, symptom and decoy spans carry `<ns>.causal.profile_version` (`"0.1"`), `<ns>.causal.role` (`root_cause`, `hop`, `symptom` or `decoy`), `<ns>.causal.hop_index` (`0` on the root cause, `1..N` on hops), `<ns>.causal.mechanism` (`data`, `state`, `message`, `config` or `model`) and `<ns>.causal.upstream_span_id` (16 hex characters; omitted on the root cause). `<ns>` is `ordinance` when `ordinance_profile` is `true` and `rootplant` when it is `false`. Domain attributes are identical to blind mode. |
| L2-006 | Size: each telemetry file ≤ 50 MB uncompressed. Warning above 4 000 flow traces (approaching the limit). Warning below 60 flow traces in blind mode (too few for statistical causal discovery). |
| L2-007 | Span names have at most two whitespace-separated tokens. The first token is the template step ID and the second is the OTel operation (`bureau_agent invoke_agent`, `bureau_fetch execute_tool`, `decision_model chat`). Every `execute_tool` step ID MUST be a tool declared in the template. |
| L2-008 | Content-free: none of these keys appear: `gen_ai.prompt*`, `gen_ai.completion*`, `gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments`, `gen_ai.tool.call.result`, `gen_ai.tool.description`, `db.statement`, `db.query.text`, `db.query.parameter.*`, `http.request.body`, `http.response.body`, `url.full`, `url.query`, `user.*`, `enduser.*`, `exception.message`, `exception.stacktrace`. `status.message` is never set. Exception: content keys enabled under RP-GEN-022, reported as a warning. |
| L2-009 | Every string attribute value that is not an identifier matches `^[\w.:/@+\-=]{1,128}$` (no spaces) and does not match the `<word>@<word>.<word>` e-mail pattern. |
| L2-010 | Entity identifiers (`loan.application_id`, `ordinance.unit.id`, `ordinance.input.id` and template-declared IDs) are 64 lowercase hex characters. |
| L2-011 | Only when `ordinance_profile` is `true`: every agent, tool and chat span carries `ordinance.agent.id`, and every flow trace root span carries `ordinance.unit.id`, `ordinance.input.id` and `ordinance.record.complete` (RP-GEN-023). |
| L2-012 | Only when `ordinance_profile` is `false`: no attribute key starts with `ordinance.`. |

---

## 10. User experience

Design direction: a **skeuomorphic control surface**. Rootplant presents itself as a piece of hardware, closer to a lab instrument or measurement device than to a SaaS dashboard, in the tradition of audio-plugin and synthesizer interfaces. The tone is precise and industrial, not toy-like.

### 10.1 Standalone identity

| ID | Requirement |
|---|---|
| RP-UX-001 | Rootplant MUST have its own visual identity. It MUST NOT use the platform's colors, typefaces, logo or layout patterns, and MUST NOT be mistakable for a part of the platform. The UI carries no third-party attribution: no "by <company>" line in the footer or the About modal. The one credit line is Rootplant's own: the last line of the About modal says where it comes from (Appendix B). |
| RP-UX-002 | The main view MUST be a single front panel with the product name engraved. The version MUST be shown in the About modal, not in the header. |
| RP-UX-003 | The design MUST be original. It MAY draw on the genre, but MUST NOT imitate a specific plugin, instrument or hardware product. |
| RP-UX-004 | Visual direction is **Field Unit**: a light bone/off-white powder-coated panel, dark knobs, safety-orange accent for actions and the safety cover, dark displays (scope, LCDs), Barlow Condensed for labels and IBM Plex Mono for values. Reference: the "Rootplant panel directions" design canvas, artboard B. |

### 10.2 Controls

| ID | Parameter type | Control |
|---|---|---|
| RP-UX-010 | Continuous values (`fault.blast_radius`, `noise.benign_errors`, `propagation_delay`) | Rotary knob |
| RP-UX-011 | Stepped values (`path_length`, `size.agents`, `max_depth`, `noise.decoys`) | Detented rotary switch |
| RP-UX-012 | `spans_per_trace` | Dual fader whose hard end stops are the template's span range (credit: 10 and 12). It has an Auto position (RP-SCN-041); in Auto the handles follow the derived range and cannot be dragged. The range the template cannot produce for the chosen fault (RP-SCN-035) is marked on the scale, and the upper handle cannot be set below the template minimum. |
| RP-UX-013 | `template` | Cartridge/module slot; visibly latched once a scenario exists |
| RP-UX-014 | `seed` | LCD-style display with a randomize ("dice") button |
| RP-UX-015 | `fault.type`, `signals`, `models` | Selector switches and toggle switches |
| RP-UX-016 | Locked fields | Shown behind a sealed, screwed-down cover panel: visible but not operable |
| RP-UX-017 | `annotation_mode: annotated` | Behind a flip-up safety cover. It reveals the answer, so enabling it MUST take two deliberate actions |
| RP-UX-018 | `ordinance_profile` | Toggle switch in the bottom strip, labeled "Ordinance profile", off by default |
| RP-UX-019 | `path_length` | The detented switch only offers the lengths the template defines for the chosen fault; with a single length it is shown as a fixed readout |

### 10.3 Feedback

| ID | Requirement |
|---|---|
| RP-UX-020 | An oscilloscope-style preview MUST show the scenario timeline: root cause, hops, symptom and decoys over the time window. It MUST update live as controls change. In blind mode the preview is the designer's view; it MUST NOT be exported into the bundle. |
| RP-UX-021 | Validation status MUST be shown as indicator lights (L1, L2), each with a text label and a findings list on demand. |
| RP-UX-022 | Generation is triggered by a primary **Generate dataset** button; download is labeled **Download dataset (ZIP)**. The section is titled **Dataset**. |
| RP-UX-023 | Scenarios are presented as **patches**. Built-in example patches per template MUST be available. |
| RP-UX-081 | The patch selector has two steps: an industry, then one of its patches. The industries come from `src/content/data/taxonomy.v1.json` (seven: banking, manufacturing, healthcare, retail, insurance, defence, other). Each names the template it uses and its risk class, and offers at least four patches, each with a short label and a description. Under the two selectors, a card shows the chosen patch's label, its industry and why to use it. `tests/industry-presets.test.ts` checks this. |
| RP-UX-024 | Every panel section (each module, the causal timeline, the spans fader, the mode box and each bottom-strip cell, the patch selector and the validation lights) MUST have an info icon in its top-right corner, next to the section's status LED. The icon MUST be a real button labeled "Help: <section name>". |
| RP-UX-025 | Activating an info icon MUST open a popover with that section's help text, anchored to the icon. It closes with Esc, a click outside, or the icon again, and focus returns to the icon. Only one popover is open at a time. |
| RP-UX-026 | Help texts MUST be written in plain English: short sentences, no unexplained jargon, at most 60 words per section. They say what the section does and why it matters, not how it is implemented. |
| RP-UX-027 | Help texts MUST live in one content file (`help.en.yaml`), keyed by section ID, so they can be edited without touching code and translated later. Initial texts: Appendix A. |
| RP-UX-028 | The status LED per section MUST have a defined meaning: lit = the section's values are valid, off = the section has a validation finding. The LED state MUST also be stated in the section's help popover. |
| RP-UX-029 | **Trace Garden** is a preview-only mode that shows the generated trace as a waterfall, with spans indented by parent and steps marked. It is opened from the causal timeline, and it is not a tool of its own. It MUST NOT be exported into the bundle. The root cause MUST be shown only in the designer's view. On desktop it opens as a full-width panel; on narrow screens it MAY use a bottom sheet. |

### 10.4 About Rootplant

| ID | Requirement |
|---|---|
| RP-UX-050 | On first load, an "About Rootplant" modal MUST be shown before the panel can be used. Content: Appendix B. Not in a host's frame (RP-ARC-008 e). |
| RP-UX-051 | The modal MUST have a checkbox, "Don't show this on startup", unchecked by default, and a primary button, "Start". |
| RP-UX-052 | The checkbox choice MUST be stored in the browser (`localStorage`, key `rootplant.about.hidden`). If storage is unavailable, the modal is shown each time; this MUST NOT cause an error. |
| RP-UX-053 | An "About" link MUST be available from the panel at all times, in the header next to the wordmark and in the footer. It opens the same modal, with the checkbox reflecting the stored choice. |
| RP-UX-054 | The modal MUST trap focus while open, close with Esc or "Start", and return focus to the element that opened it. |
| RP-UX-055 | The modal MUST show the Rootplant version, and MUST NOT use third-party branding or an attribution line for one (RP-UX-001). A release is shown as `v` and its number (`v1.0.0`), any other version, such as a commit id, as it is; the same holds in the footer. |
| RP-UX-056 | A "Help" button MUST be available in the header. It opens one window that contains a table of contents, a guide, and the help text for every control (the same texts the info buttons show). Each table of contents entry MUST scroll to its section. The window MUST trap focus, close with Esc or "Close", and return focus to the element that opened it. |

### 10.5 AI assistant (removed)

RP-UX-030 (ghost targets for proposed patches) and RP-UX-031 (assistant display) are retired with §8 on 2026-11-15.

### 10.6 Accessibility and input

| ID | Requirement |
|---|---|
| RP-UX-040 | Every knob, switch and fader MUST be exposed as the matching ARIA role (`slider`, `radiogroup`, `switch`), with full keyboard control. Arrow keys step, Shift+arrow fine-tunes, and Home/End jump to the limits. |
| RP-UX-041 | Double-click or Enter on a control MUST open a numeric entry field. |
| RP-UX-042 | No value may be conveyed by color or pointer position alone. The exact value MUST always be shown as text. |
| RP-UX-043 | On touch devices, knobs MUST respond to vertical drag. The layout MUST follow the viewport width: the hardware panel at 1200 px and above, and a list view of all parameters, grouped by section and with the same help texts, below 1200 px. There MUST NOT be a manual layout switch. |
| RP-UX-044 | Motion (needle sweep, LED blink) MUST respect `prefers-reduced-motion`. |

### 10.7 Physical finish

How the Field Unit panel (RP-UX-004) renders depth, light and touch. How to meet these rules, the knob layer by layer,
and how to verify a change are in [../UI-MAINTENANCE.md](../UI-MAINTENANCE.md).

| ID | Requirement |
|---|---|
| RP-UX-057 | All depth, light and material values MUST be defined once as custom properties in the `:root` block of `styles.css`, and component rules MUST reference them, not literal shadow, bevel or texture values. The panel has one light source, top-left: every highlight sits on top or left edges, and every shadow falls bottom-right. Color hex literals outside `:root` SHOULD become tokens as each component is touched. |
| RP-UX-058 | Every key (buttons, selects, info buttons, radio buttons, detented pips, toggles, the safety cover) MUST have a visible pressed state on `:active`: it inverts its raised shadow recipe and moves down with `transform` (1 px, or 2 px for the Generate and Download keys). Pressing MUST NOT change any layout box. Fader caps follow the knob: while held (pointer down on the cap or track, until release) they look pressed, through every rebuild during the drag, and never in Auto, where they write nothing (Q16). |
| RP-UX-059 | A selected radio button, the active detented pip, an on toggle and an open info button MUST read as *latched down* (the pressed recipe held), not only as a color change, and MUST keep their fill colors, so contrast is unchanged. |
| RP-UX-060 | Hover on a raised control MAY add light. Hover MUST NOT be the only cue for any state. |
| RP-UX-061 | Disabled controls MUST look *unpowered* (flattened, desaturated, no bevel highlight), not only faded, and their text MUST still meet the contrast the axe suite checks. The focus-visible outline (`2px solid var(--rp-orange)`, offset 2 px) MUST stay and MUST render above control shadows. |
| RP-UX-062 | Visual changes to the panel MUST be checked with before/after captures of Rootplant itself (`npm run visual`) at fixed viewports, pixel ratios, fonts and app state. Visually neutral changes MUST show no diff, and visual changes MUST be confined to the targeted component, with no layout shift. Captures are never compared against external images. |
| RP-UX-063 | **Knob: fixed light, rotating body.** The parts that turn with the value (pointer, grip flutes, skirt index mark) MUST sit in rotor groups rotated about the knob center, all at the same angle. Light-dependent layers (contact shadow, skirt and face shading, rim light, specular) and the printed scale MUST sit outside every rotor, so highlights and shadows never turn with the value. The sweep is −135° … +135°. |
| RP-UX-064 | **Knob: pixel grid.** The knob SVG MUST use `viewBox="0 0 62 62"` at 62×62 CSS px, so one unit is one CSS pixel. |
| RP-UX-065 | **Knob: shared definitions.** Knob gradients MUST be defined once per document, in a hidden (not `display: none`) `<svg id="rp-knob-defs">` with ids prefixed `rp-knob-g-`, and MUST NOT be duplicated per knob, per render or per mounted panel. |
| RP-UX-066 | **Knob states.** States change light only, never geometry. Hover strengthens the rim light. Grabbed (pointer down until release) keeps that rim, tightens and darkens the contact shadow, dims the specular, and shows a `grabbing` cursor across the page. Because the dial is rebuilt on every value change, the grabbed state MUST be tracked outside the dial and re-applied on render. Focus-visible uses the standard outline, kept circular. |
| RP-UX-067 | **Knob: no value animation.** The dial is rebuilt on every change, so the knob MUST NOT rely on transitions between values. |
| RP-UX-068 | **Knob: unchanged behavior.** The finish MUST NOT change the knob's `role=slider`, `aria-value*` attributes, keyboard steps, vertical drag, inline entry or readout. |
| RP-UX-069 | **Knob: contrast.** The pointer against the knob face, and the scale ticks against the plate, MUST each reach at least 3:1 (WCAG 1.4.11 non-text contrast). |
| RP-UX-070 | **Dataset actions: busy and unpowered states.** While the dataset is generated, the Generate button MUST keep its width and label, so no layout moves; a spinner MUST show in place of the label, and it MUST stay for 1500 ms after the work ends. The dataset columns MUST NOT grow with their content. **Send** MUST be a blue, full-width split button. Its main part reads "Send to <target>", is disabled until a valid dataset has been generated (matching Preview Summary), and sends the generated dataset to the chosen target. The default target is a trace gateway: it MUST get the dataset's traces as OTLP/JSON, as an agent's exporter sends them, and MUST NOT get the answer key. A gateway's token MUST be kept in memory for the open page only, and MUST NOT be saved. Its caret part opens a menu (`aria-haspopup="menu"`, Up/Down, Escape back to the caret) with one radio item per target and an "Endpoints…" item. Targets: **Rootproof** (default; `POST <endpoint>/api/v1/analyze?scenario=&seed=`, then open the Rootcause host URL it returns) and **Ordinance** (`POST <endpoint>/api/inbox?dataset=&filename=`, then open Ordinance, where the user approves the dataset). The dataset MUST be sent as `rootplant-<bundle id>.zip`, never under a name that holds the scenario name (decision log, 2026-12-07). The endpoint editor MUST accept only `http` addresses on this computer (`127.0.0.1` or `localhost`, any port; a Content-Security-Policy cannot name an IPv6 literal) with no user name, password or query, matching the Content-Security-Policy. Send MUST check the endpoint again when it makes the request, and MUST open a returned page only when it is on this computer, with `noopener`; hosted targets come through the Ordinance relay later. The chosen target and endpoints are kept in this browser only (`rootplant.analysis.v1`). No credentials are stored or sent; authenticated targets are designed in [analysis-targets.md](analysis-targets.md). A failed send MUST say which target and address it tried. |
| RP-UX-072 | **Simple view and Advanced.** The panel MUST open in Advanced view for a first-time visitor, and an "Advanced" switch in the header MUST toggle between the full panel and a compact simple view. The choice MUST be remembered per browser (`rootplant.ui.advanced`). `?view=simple` or `?view=advanced` in the address MUST open that view whatever the saved choice is, for a link or a frame that embeds Rootplant; it is not saved, and the switch still works. The simple view keeps: industry and built-in scenario with its card text, the causal timeline, fault type (with where it starts), seed and random seed, the validation lamps and findings, Generate dataset, Download dataset, Preview Summary, Send and the status line. The scenario name shows only when it is not yet valid. Everything else is in Advanced only. Switching views MUST NOT change the scenario: hidden values keep their settings and are generated as before. A finding about a control the simple view hides MUST still count in the lamps and the findings list, with a "Show in Advanced" button that turns Advanced on and moves focus to that section. |
| RP-UX-071 | **Trace graphs.** The Inspector's Traces tab (RP-UX-073) MUST draw traces of the generated dataset as graphs. Before a dataset is generated it MUST say so and draw nothing. **The graphs MUST be computed from the traces of the generated dataset** (`traces.otlp.json`), never from fixed examples: a new dataset gives new graphs, and both templates MUST work. The Traces tab MUST offer up to four traces, one at a time, with one key per trace (`aria-pressed`), chosen by behaviour and in this order, each trace at most once: (1) *baseline*: approved, no model call, no tool error, not reached by the planted fault; (2) *model call*: the trace with most LLM tokens, an approved one without errors if there is one; (3) *denial*: a denied trace, first choice one that the planted fault reaches (`ground_truth.affected_trace_ids`) and where the measured ratio is above its limit; (4) *tool error*: a trace with at least one failed tool call, first choice one that was not denied. A kind with no trace in the dataset MUST be left out, and the Traces tab MUST say how many traces it offers out of how many runs of the agent flow. Each trace MUST show its own trace id, a title, key numbers (time, spans, tokens, errors, decision), a graph, a numbered list of its agents, and a text generated from the same values. **What is drawn:** node 0 is the root agent in the centre; the agents it invoked follow as nodes 1..n (at most 11) in the order they started, on an ellipse, joined by arcs. The graph is a fabric of lines whose height is computed in the vertex shader from per-node shape values. These scales are Rootplant's own choice, clamped so one extreme trace cannot flatten the others: well depth under an agent `0.3 + 0.5 x duration/600 ms` (0.3 to 1.4); vortex under an agent with model calls `tokens/550` (0 to 2); ridge at the agent that measured a ratio above its limit `0.5 + 1.5 x (ratio/limit - 1)` (0.5 to 1.6), where ratio and limit are the attribute pair `<x>` and `max_<x>` in the dataset; spike over an agent with failed tool calls `1.2 + 0.3 x (errors - 1)` (1.2 to 1.8); centre well `0.6 + total time/6000 ms` (0.6 to 1.6); ripple `0.2 x (spans - 8)` (0.3 to 1.2). The barrier ring MUST be drawn at the agent that measured the ratio, and the arcs from the agent where a denial starts MUST be drawn as denied. Every node MUST carry its number in the graph, and the list below MUST give the same number with the agent's name, time and what happened there, so no value relies on colour or position alone (`RP-UX-042`). Under the graph a **Legend** MUST explain every graphic element (the orchestrator, an agent's well, the limit ring, the ridge in a red cylinder, the LLM vortex, the failed-tool spike, the red arcs and the rings), each with a swatch in the colour the scene draws it in and what it means. The legend MUST be the same for every trace. It MAY fold away (a `details` element, closed by default), and the reader's choice stays while they switch traces. Activating an agent's **name** in a graph's list MUST draw that agent on its own in the same view (the number and the time stay plain text, and dragging the graph only turns it): the agent stands in the centre (0), and the steps it took (its LLM calls and tool calls, at most 11) are its nodes, numbered from 1 in the order they ran, with the same shape rules and its own numbers and texts. A button in the view MUST bring back the whole trace, and focus MUST move to that button or to the agent whose name was activated. The drawing library (`three`) MUST be bundled and loaded only when the Traces tab is first opened. Only the shown trace is drawn, and switching to Timeline stops the drawing. Each graph MUST have a text alternative, MUST turn with drag and with the arrow keys, and MUST draw a still picture under `prefers-reduced-motion`. Without WebGL, each graph MUST show a note and the texts and lists MUST stay. The Traces tab is preview only and MUST NOT add anything to the download. |
| RP-UX-073 | **Inspector.** The panel's screen area is the **Inspector**: one window with two tabs, **Timeline** (the causal timeline, RP-UX-020 to RP-UX-023) and **Traces** (RP-UX-071). It opens on Timeline. The tabs MUST follow the WAI-ARIA tabs pattern: `role="tablist"`, `tab` and `tabpanel`, one tab in the tab order, Left/Right/Home/End to move and show. The Traces tab MUST show how many traces it offers once a dataset is generated ("Traces (4)"). The Inspector MUST keep one element across panel re-renders, so a drawn graph is not rebuilt when other controls change; only a new dataset redraws it. It is in both the simple view and Advanced (RP-UX-072). There is no separate "Preview as graphs" button. |
| RP-UX-074 | **Trace format.** Next to Download dataset, a **Trace format** choice offers: OTLP only (the default), Zipkin v2, Jaeger, Chrome Trace Event, and All formats. It MUST be a native select with a visible label. The choice is not remembered, and it changes only what Download writes (RP-OUT-008). |
| RP-UX-080 | **Template window.** In the Advanced view, a "Read the template" button beside the cartridge MUST open one window about the template of the planted scenario. It MUST show, in words taken from the template: the organisation, agents and tools, the steps, the shared state flows, the symptom with its reason codes, each of the faults with its root cause and its hops, and the decoys with why they are not causes. It MUST end with the source file as it is, and a button that downloads it. It has a table of contents, traps focus, closes on Esc or "Close", and returns focus to its button (RP-UX-054). It writes text only, never markup. |

---

## 11. Non-functional

| ID | Requirement |
|---|---|
| RP-NFR-001 | A default scenario (200 traces, traces + logs) SHOULD generate in under 5 s on a mid-range laptop. |
| RP-NFR-002 | The UI MUST meet WCAG 2.1 Level A. Level AA is not required, given the small, expert user base. |
| RP-NFR-003 | Generated names, values and text MUST be fictional. They MUST NOT resemble real persons, organizations, IP addresses (use RFC 5737 ranges) or domains (use RFC 2606). |
| RP-NFR-004 | The UI MUST remain responsive during generation (worker thread or equivalent). |

---

## 12. Acceptance criteria (v1)

1. A user can create a credit-template scenario, change parameters, and download a bundle.
2. Re-generating with the same scenario and seed gives identical hashes in `manifest.json`.
3. `traces.otlp.json` (JSON Lines) loads through an OpenTelemetry Collector `otlpjsonfile` receiver into Jaeger and Langfuse without errors.
4. The validator reports zero errors on every generated bundle, and catches a deliberately broken parent ID, a dangling link, and a leaked fault event in blind mode.
5. In blind mode, a reviewer who reads only the telemetry cannot find any attribute or event name that names the root cause.
6. Retired 2026-11-15 with the AI assistant (§8).
7. Every parameter can be set by keyboard alone, and an axe-core scan of the main panel reports no WCAG 2.1 Level A violations.
8. Five test users shown the panel without context do not identify it as part of the analysis platform.
9. The About modal appears on first load, stays hidden on reload after "Don't show this on startup" is checked, and can be reopened from the About link.
10. Every section has a working info icon, and a test user can explain what each section does after reading its help text.
11. At 390 px viewport width, the list view is shown and every parameter can be set.
12. For the default patch, a classifier that sees only span names and span counts per flow trace separates affected from unaffected traces no better than chance (RP-GEN-037).
13. With `ordinance_profile: false`, the bundle contains no `ordinance.*` key and passes Level 1 and the remaining Level 2 rules.
14. In every bundle, every flow trace that reads shared state links to a sync span, affected or not, and every symptom span is reachable from the root cause (L2-003).
15. Every causal signal (root cause, hops, symptom) is still present after all span events are removed from the telemetry.

---

## 13. Open questions

| # | Question | Proposal |
|---|---|---|
| Q1 | ~~Implementation language for the core.~~ | Resolved 2026-11-01: TypeScript in a Web Worker (RP-ARC-006). |
| Q2 | Who owns the Level 2 profile and the causal evidence format? | Partly resolved: profile 0.1 is defined in §9.3. The analysis platform owns later versions and the causal evidence format. |
| Q3 | AI provider and key handling in a static app. | Thin proxy, or bring-your-own key stored only in session. |
| Q4 | ~~Default `semconv_version`.~~ | Resolved 2026-11-01: `1.37.0` default, `1.40.0` allowed (RP-SCN-021). |
| Q5 | ~~Is the counterfactual twin (RP-GEN-050) v1 or v1.1?~~ | Resolved 2026-11-05: replay is required for scenarios with a causal model (RP-GEN-060), and that resolves the conflict with RP-GEN-051. Scenarios without one keep today's behaviour until they are migrated. Twin files stay optional. |
| Q6 | Ground truth sealed or plain? | Plain separate file for now ("attached"). Revisit sealing when a platform upload exists. |
| Q7 | Which templates ship in v1? | `credit` (standalone, Old Norse Bank) is v1. `logistics` has a template file in the code but is not in v1 acceptance. Whether it ships is open. |
| Q8 | ~~Licence and repo location.~~ | Resolved 2026-12-02: Apache License 2.0, in the Rootlab repository. |
| Q9 | ~~Rootplant's own visual identity.~~ | Resolved 2026-11-01: Field Unit (RP-UX-004). |
| Q10 | ~~Schema `$id` domain.~~ | Resolved 2026-11-15: `rootplant.otrobonita.com`. Changed 2026-12-07: `rootplant.ordinance.eu`. |
| Q11 | ~~Should `spans_per_trace` widen to 8–14?~~ | Superseded 2026-11-02: the span range comes from the template (RP-SCN-006, RP-SCN-042). The fixed 8–12 bound is removed. |
| Q12 | Do observability platforms, and the analysis platform, accept anything beyond OTel signals (scenario, manifest, ground truth), or only the telemetry an agentic app emits? | Assume telemetry only (traces, logs, metrics) until the platform's ingest contract says otherwise. Scenario, manifest and ground truth stay in the zip. |
| Q14 | Which parts of a Rootplant dataset does an export send: traces only, or traces with the enabled logs and metrics, and the twin? | Traces plus the signals enabled. Ground truth never. Twin open until Q12 is answered. |
| Q15 | Does a Rootplant export map to one platform dataset, and can a customer upload their own traces ("Upload traces") as a dataset? | Partly resolved 2026-11-02: the dataset name is a separate field that defaults to the scenario name (decision log). What Send sends is to be named by the bundle id instead, since the scenario name often names the fault (decision log, 2026-12-07). Still open: whether an upload needs more than traces, and how the platform's dataset model maps to one export. |
| Q16 | ~~Should the fader handles drag with the pointer, like the knobs?~~ | Resolved 2026-11-03: pointer drag shipped, and the cap's pressed and grabbed look (RP-UX-058) followed on its own branch. |
| Q18 | What counts as "within tolerance" for a claim-level match (RP-GT-011): how many periods of time tolerance, and how far from the measured effect (RP-GT-009) in percent or absolute? Without these the derived truth cannot be scored against. | Open. Used for now: ±1 period at the profile's period length; effect within the ground truth's own confidence interval. Test suites do not depend on it yet: they score edges (RP-TST-008), not claim-level matches. |
| Q17 | ~~UI sounds (detents, clicks, a swoosh) are always on at a fixed volume. Does the panel need an off switch?~~ | Resolved 2026-11-03: no. The sounds are very discreet and stand in for the physical feedback a real control would give, like the click of a mouse button, which has no off switch either. Anyone who wants silence mutes the system (for example in Windows). This holds only while the sounds stay discreet, so they must stay short and quiet (see `UI-MAINTENANCE.md` §4.7). |

---

## 14. Decision log

| Date | Decision |
|---|---|
| 2026-11-24 | **A seventh held-out pair: `renamed_setting` and `silent_refusal`** (RP-SCN-008, RP-TPL-014). Designed like the six pairs before them, from how agent pipelines fail and from this model alone, without reading any analysis engine. In both, a step applies a rule of its own to something it did not get: a setting it cannot find, an answer without a score. The first starts in shared state: a run of the policy deploy whose every value is a healthy one, and the cases it reaches are not a random share but exactly the cases between two limits, so the fault shows only where the run meets a kind of case. The second starts in a step: the model declines, the step reads that as its floor score in the time a step that scores takes, and only the traces that have a span for the call say why. All three templates offer them; no preset uses them yet. |
| 2026-11-24 | **A sixth held-out pair: `hot_swap` and `stand_in`** (RP-SCN-008, RP-TPL-013). Designed like the five pairs before them, from how agent pipelines fail and from this model alone, without reading any analysis engine. In both, every value a span reports is one a healthy case can have. The first starts in shared state: a run of the policy deploy that changes no threshold and differs from every other run in how long it lasts, and the cases it reaches are those decided while it runs. The second starts in a step: the record it asks for is a real one, of the wrong case, and the same for every affected trace. All three templates offer them; no preset uses them yet. |
| 2026-11-24 | **A fifth held-out pair: `partial_refresh` and `short_circuit`** (RP-SCN-008, RP-TPL-012). Designed like the four pairs before them, from how agent pipelines fail and from this model alone, without reading any analysis engine. The first is the first held-out fault that starts in shared state: a sync run that changes no version and reports no event, and differs from every other run in one count. The second starts in a step: nothing is slow, nothing fails, and the step is done sooner than its work takes. Each ends in a denial that an earlier fault also ends in. All three templates offer them; no preset uses them yet. |
| 2026-11-24 | **A fourth held-out pair: `misrouted_call` and `crossed_fields`** (RP-SCN-008, RP-TPL-011). Designed like the three pairs before them, from how agent pipelines fail and from this model alone, without reading any analysis engine. In both, every step does its own work right with what it was given. The first is a call that reaches the right service in the wrong place, and what says so is an attribute of the resource, not of a span. The second is two figures, each read right, in each other's field; it ends in the steps and the denial that `poisoned_data` ends in, with no feed behind it. All three templates offer them; no preset uses them yet. |
| 2026-11-24 | **A third held-out pair: `lossy_handoff` and `contract_mismatch`** (RP-SCN-008, RP-TPL-010). Designed like the two pairs before them, from how agent pipelines fail and from this model alone, without reading any analysis engine. Both start in a step that no earlier fault starts in (the screening step and the risk step), and both end in a denial that an earlier fault also ends in, so an analysis that knows a fault by its last steps names the wrong origin. The first shows in no value at all: a field is absent. The second shows in a number that is good on the scale it was given on. All three templates offer them; no preset uses them yet. |
| 2026-11-24 | **Two further fault types: `duplicate_effect` and `handoff_race`** (RP-SCN-008, RP-TPL-009). Like the two of 2026-11-22 they were designed from how agent pipelines fail and from this model alone, without reading any analysis engine, as a second set that an engine's authors have not seen. Neither is carried by one value that is odd where it stands. The first is a step whose output does not follow from its inputs, with every span OK and a ratio in the range of ordinary denials. The second is an order of two steps: the later one starts before the earlier one has finished, and reads nothing. All three templates offer them; no preset uses them yet. |
| 2026-11-22 | **Two more fault types: `slow_dependency` and `context_bleed`** (RP-SCN-008, RP-TPL-008). The six faults before them all show as one value that is odd in itself: a new version, a flag, an error, a second text layer. These two do not. The first is carried by a duration with no error, and its effect comes two steps later. The second is carried by values that are healthy and belong to the trace before. They were designed from how agent pipelines fail and from this model alone, without reading any analysis engine, so that an engine can be measured on fault types its authors did not see. All three templates offer them; no preset uses them yet. |
| 2026-11-16 | **Embedded in Ordinance** (owner). `?host=ordinance` turns off Send to a local service and the UI sounds, and adds a handshake with the parent window: **Analyse in Ordinance** shows only once the host says it can take a bundle, so the button is never a dead end (RP-ARC-008). |
| 2026-11-17 | **No About on startup in a host's frame** (owner). Inside Ordinance the About modal stood in front of the panel on every first visit, although the host's page already says what Rootplant is. Embedded, the panel opens at once; About stays in the header (RP-ARC-008 e, RP-UX-050). |
| 2026-11-17 | **A template is a parameter set** (owner). The generator had the names and numbers of credit and logistics in its code, so a new industry meant new code, and the four other industries were relabelled copies. Each template now carries its `domain`, and the generator reads it. The bytes of every bundle are unchanged, which a test of recorded hashes proves (RP-TPL-001..004). |
| 2026-11-17 | **Healthcare gets its own template** (owner). Medication order checking at a fictional hospital, as a parameter set of the shared model, with a preset for each of the six faults. The story was agreed first: every fault ends in an order that is held although it is safe, and none releases an unsafe order. Its risk class is `none`, because decision support for medication is high-risk as medical-device software, which Annex III does not list. |
| 2026-11-17 | **A template can be read in the app** (owner). A Template window beside the cartridge shows the organisation, steps, six faults hop by hop, decoys and the source file, and each template is published as a file with the build. This keeps the transparency of what generates high. |
| 2026-11-17 | **Each template speaks its own industry** (owner). Freight steps, agents and tools are named in freight words (customs check, corridor check, cooling check, capacity check, ETA risk, dispatch policy), and the reefer timeout sample is a different fault from the banking sample, so the two pictures differ. The engine still has one model; the words of banking are removed from its output for every other template. The credit bundles are unchanged, byte for byte. |
| 2026-11-17 | **Path length, not causal distance** (owner). The number of hops from the root cause to the symptom is the path length of the fault's chain. "Causal distance" in the literature (Peyrard and West, arXiv 2005.02480) is a distance between two causal models, so the term is retired. The scenario field is `path_length`, the panel says "Steps", and the Help text defines both. The Help text and the Logistics examples also lose their banking wording. Breaking change to the scenario and ground-truth files: every bundle's `scenario.yaml`, `ground-truth.json` and `manifest.json` change by the renamed key. |
| 2026-11-16 | **More trace formats** (owner). Download can also write Zipkin v2, Jaeger and Chrome Trace Event files inside the same zip, with the OTLP ids unchanged so the answer key stays true (RP-OUT-008, RP-OUT-009, RP-UX-074). OTLP protobuf, Perfetto, CTF and Parquet are left out until someone needs them. |
| 2026-11-15 | **AI assistant removed** (owner). For future audits it is safer to have no AI in the app: the assistant, its advisor route (`api/advise.ts`), the model list and the ghost targets on the controls are gone (§8, §10.5). Model keys for it are no longer used. |
| 2026-11-22 | **Send goes to a trace gateway** (owner). The default Send target is a trace gateway, in place of Rootproof: the traces go to the gateway as a customer's agents send theirs, the gateway redacts and signs them and sends them on to Ordinance, and the result is read there on the Root Cause page. The answer key stays in the browser. The plugin once called Rootproof is Root Cause, inside Ordinance (RP-UX-070, [analysis-targets.md](analysis-targets.md)). |
| 2026-11-15 | **Send replaces Export to Ordinance** (owner). A split button sends the generated bundle to Rootproof by default, or to Ordinance, at an address the user can change (RP-UX-070, [analysis-targets.md](analysis-targets.md)). The hosted umbrella app is **Ordinance**; signed-in sending goes through it later. The copyright holder is Jesper Karlsson (aka Otrobonita). |
| 2026-11-15 | **Rootplant is an Ordinance plugin** (owner). Rootplant runs standalone and as a plugin inside Ordinance, the hosted umbrella app at `ordinance.otrobonita.com` (soon `ordinance.app`), where users sign in. Schemas and data move to `rootplant.otrobonita.com` (Q10). |
| 2026-11-15 | **Inspector** (owner). The timeline screen becomes an Inspector with Timeline and Traces tabs, and the trace graphs move there from their own bottom sheet, so they are seen where the scenario is designed (RP-UX-073, RP-UX-071). |
| 2026-11-15 | **Simple view first** (owner). New visitors see only what a first dataset needs; Advanced shows every control (RP-UX-072). |
| 2026-11-05 | **Causes live in the scenario** (owner). A scenario may carry a causal model, and the generator computes values from it; the bundle's answer key and affected traces are derived from it (§5.4, §6.7). Reason: an experiment through the analysis platform showed that better settings did not help, because the data had one drawn cause, no noise and no overlap. A small model with real causes moved the same engine from 0/5 to 11-13 of 13 edges. **Generate Tests** builds a deterministic test suite (§7A). The AI assistant stays for now. Built first and reviewed afterwards; reviewer feedback can change this. |
| 2026-11-04 | **The truth is derived, not dialled in** (engineering review). The ground truth is written from a replay of the window without the fault and carries the measured effect with an interval (RP-GEN-051, RP-GT-009); an inert injection (no measured effect) is a decoy, not a root cause (RP-GEN-047, RP-GT-010). Decoys must carry the time heuristic: one in the fault's time bucket, and one upstream deviation that is absorbed before the symptom (RP-GEN-045, RP-GEN-046). Scoring against the platform is defined at claim level with a graded verdict and partial credit for a symptom-side hit (RP-GT-011); the tolerances are open (Q18). |
| 2026-11-01 | Name: **Rootplant**. Tagline: *Causal traces with ground truth attached.* |
| 2026-11-01 | Standalone web app; may later run inside the platform. |
| 2026-11-01 | The only coupling to the platform is the validator's compatibility profile. Output is downloaded and uploaded to the platform manually. |
| 2026-11-01 | Locked scenario structure; AI assistance allowed within it. Span range 8–12 per trace. |
| 2026-11-01 | UX: skeuomorphic control surface (knobs, faders, switches) with its own identity, clearly separate from the analysis platform. |
| 2026-11-01 | Accessibility target lowered to WCAG 2.1 Level A (small, expert user base). |
| 2026-11-01 | Visual direction: Field Unit (B). Dark scope and displays inside the light panel are kept as designed. |
| 2026-11-01 | List view is the mobile layout. Every section gets an info icon with plain-English help. An About modal is shown on startup and can be turned off. |
| 2026-11-01 | Draft 0.4, after the engineering review of 0.3: causal signals live in attributes, duration or status, never only in span events; telemetry files are JSON Lines; business-outcome symptoms keep status OK and the ground truth names a target outcome. |
| 2026-11-01 | Shared state is modeled as recurring sync traces. Every flow trace links to the sync span it read from, affected or not, with links on the reading span and mirrored on the root span. `propagation_delay` applies only to cross-trace hops. |
| 2026-11-01 | Span presence may not depend on the fault (RP-GEN-037). Origin spans of in-trace faults are mandatory. |
| 2026-11-01 | `ordinance_profile` switch, default on. Off gives vendor-neutral OTel with no `ordinance.*` keys. |
| 2026-11-01 | Level 2 keeps the 0.3 numbering; attribute contract, token, identifier and privacy rules added as L2-007 to L2-012. |
| 2026-11-01 | Core in TypeScript (Q1). Semconv 1.37.0 by default (Q4). Seed limited to 2^53 − 1. Schemas under `rootplant.otrobonita.com/schemas/rootplant/v1/`. |
| 2026-11-02 | The dataset name is a separate field from the scenario name, for export to the platform. It defaults to the scenario name. The zip file name and the files in the bundle keep the scenario name. The platform does not see the scenario name unless the export sends it. (Q15) |
| 2026-11-02 | Span range for credit and logistics set to 3–30 (template span_range) so short branches and long flights fit. The default spans_per_trace stays 10–12. The span range comes from the template, not a fixed 8–12. Templates declare branches (RP-SCN-042). Auto sets the range from branches and fault (RP-SCN-041). Span names start with the template step ID so the platform sees each step (L2-007, RP-GEN-043). |
| 2026-11-02 | The preview of a generated trace is called Trace Garden. It is a preview-only mode, not a tool, and it is never exported (RP-UX-029). |
| 2026-11-03 | The answer key names components the way the platform derives them (the template's own step ids, the agent hosting the chat spans); the `bureau_fetch` literal in every template is gone. The bundle ships `edge.yaml` and `actions.yaml` (RP-OUT-002, RP-OUT-007), and `traces_id` is defined (RP-OUT-003). Found while running the platform's engine on both templates: the platform's gate keeps a span name's first token and drops the tail unless the first token is a GenAI operation, so `<step> <op>` names (L2-007) reach the platform as `<step>`; the component is unaffected, `gen_ai.operation.name` keeps the operation. |
| 2026-12-02 | **Neutral format names before the first public release** (owner). The engine-specific answer-key field is `variable_answer_key`, `counts.expected_ordinance_run_id` is `counts.traces_id`, the formats of `edge.yaml` and `actions.yaml` are `edge-allowlist-yaml-v1` and `actions-yaml-v1`, and `ordinance_profile` is off by default. The ground truth and the manifest are version 0.2. |
| 2026-12-02 | **Two finished working specs removed** (owner). `ui-polish-skeuomorphic.md` was the plan and log of the panel's finish; its rules were already in §10.7, and the knob's layers and the verification moved to `UI-MAINTENANCE.md`. `industry-datasets-spec.md` was the plan of the industry selector; what still holds is RP-UX-081. Both remain in the history of the repository they came from. |
| 2026-12-02 | **Ordinance moves to `ordinance.eu`** (owner), not `ordinance.app`. The `frame-ancestors` of the security headers allow `ordinance.otrobonita.com` and `ordinance.eu`. |
| 2026-12-02 | **A bundle names itself** (owner). The file name ends with a bundle id, a hash of the generator version and the scenario, so no two different bundles share a name (RP-OUT-001), and every resource carries it as `rootplant.bundle.id`, so the bundles loaded into one tool can be told apart (RP-OUT-010). The command takes `--time-anchor`, with `now` for tools that drop old data (RP-CLI-016). A file name made from the choices was not used for blind bundles: the zip holds the answer key anyway, and `suite --names opaque` already gives names that tell nothing. |
| 2026-12-04 | **About says where Rootplant comes from** (owner). The last line of the About modal is "Originally developed for ordinance.eu by Otrobonita AI Labs". It names the maker of Rootplant, not a third party, so RP-UX-001 keeps out every other attribution. The footer of the panel carries none. |
| 2026-12-05 | **Ordinance no longer answers at `ordinance.otrobonita.com`** (owner). The `frame-ancestors` of the security headers allow `ordinance.eu` alone, so a domain that no longer serves Ordinance cannot embed Rootplant. |
| 2026-12-07 | **The schemas are named after the open-source host** (owner). The `$id` of every schema, and the `$schema` of the taxonomy, is `https://rootplant.ordinance.eu/schemas/rootplant/v1/…`, where this repository's app is served. `rootplant.otrobonita.com` serves another build of Rootplant, so a reader who followed an id there could get other schemas. Only the name changes: no field and no rule, and no bundle carries the address, so every bundle keeps its bytes. The format is below 1.0, where a name may still change (bundle format §8). |
| 2026-12-07 | **A traces file out of its bundle is named by the bundle id** (owner). Inside a bundle the file stays `traces.otlp.json` (RP-OUT-002): readers, the `otlpjsonfile` receiver, CLI-003 and the published sets rely on that name, and the zip or folder around it already has a name of its own (RP-OUT-001). Rootplant does not lift the traces out of the bundle: the user unzips and organises the files (owner, the same day). Should a command or a download ever write the traces as a file alone, it is to be named `rootplant-<bundle id>.traces.otlp.json`, so that many such files on one disk can be told apart and found by the id that every resource in them also carries (RP-OUT-010). The scenario name is never used for it: it often names the fault (RP-CLI-033, and presets such as `credit-wrongful-denial-bureau-feed`), and a name next to the traces must not point at the answer. |
| 2026-12-07 | **Send names the dataset by the bundle id** (owner). Send to Ordinance passed the zip name as `dataset` and `filename` (RP-UX-070), and the zip name holds the scenario name, which often names the fault. Only the traces leave ([analysis-targets.md](analysis-targets.md)), but that name went with them. Send now passes `rootplant-<bundle id>` as `dataset` and `rootplant-<bundle id>.zip` as `filename`, so nothing that is sent points at the answer; an embedding host's `sendForAnalysis` gets the same name, and no longer the scenario name. **Analyse in Ordinance**, in a host's frame, hands the zip over under the same name (RP-ARC-008). The download keeps its full name (RP-OUT-001): the answer key is in that zip anyway. Built the same day. |
| 2026-11-03 | UI sounds stay always on, with no off switch in the panel (Q17). They are discreet stand-ins for the sound of physical controls, like a mouse click; muting is left to the operating system. |
| 2026-11-03 | The panel's look as built was accepted as the visual reference. Further changes to the finish are deliberate decisions, verified as in §10.7 (RP-UX-062). |
| 2026-11-02 | Physical finish for the Field Unit panel (§10.7): one top-left light model in `:root` tokens; keys press, latch and look unpowered when disabled; the knob becomes a machined control with fixed lighting and a rotating body; LEDs become lenses; the scope sits in a CRT bezel. Verification compares Rootplant only with its own earlier captures, never with external images. |

---

## Appendix A — Help texts (`help.en.yaml`, initial)

| Section | Help text |
|---|---|
| Patch | A patch is a saved scenario. Pick one to start from, or turn the controls to make your own. You can export and import patches as YAML files. |
| Validation lights | L1 checks that the files are valid OpenTelemetry. L2 checks that the platform can read them. A lit light means pass. If a light is off, open its help to see what to fix. |
| Spans per trace | How many steps each trace has. Every trace gets a number of steps between the two limits. The limits come from the template. Auto sets them for you; turn Auto off to set them yourself, within the template range. |
| Inspector | A window onto your scenario. Timeline shows it over time: where the fault starts, how it spreads, where the problem shows up, and where the decoys are. Traces draws up to four traces of your generated dataset; click an agent's name to see its steps. Only you see this window. It is not part of the download. |
| Fault | The hidden problem you plant. Type is what goes wrong. Origin is where it starts. Blast radius is the share of traces it affects after it starts. |
| Propagation | How the problem travels. Path length is the number of steps between the cause and the visible problem. Delay is how long the problem takes to jump from one process to another, for example from a data feed into loan applications. Longer chains are harder to trace back. |
| Noise | Things that make the puzzle harder. Benign errors are normal, harmless failures. Decoys look related to the problem, but are not the cause. |
| Size | How big the system and the dataset are: the number of agents, the number of traces, and the time window they cover. |
| Mode | Blind mode hides every clue about the cause, so the data works as a test. Annotated mode writes the answer into the data, to show what causal evidence looks like. Lift the cover to switch. |
| Template | The industry your scenario is based on. It sets the agents, tools and words used. It is locked once you start, so the structure stays consistent. |
| Seed | The number that makes your data repeatable. The same scenario with the same seed gives exactly the same files. Roll the dice for a new variation. |
| Signals | Which kinds of data to create. Traces are always included. Logs and metrics are linked to the traces they belong to. |
| Models | The AI models that appear in the data, and how often each one is used. The names are made up. |
| Ordinance profile | Adds a few fields that the platform uses for EU AI Act record-keeping checks. Turn it off to get plain, vendor-neutral OpenTelemetry. |
| Dataset | Generate dataset creates the data. Download dataset (ZIP) saves a zip file with the data, the ground truth file and your scenario. |

## Appendix B — About Rootplant (modal text, initial)

**About Rootplant**

Rootplant creates synthetic OpenTelemetry traces for AI agent systems, with a hidden root cause planted inside. Every dataset comes with a ground truth file that names the real cause, so you can check whether an analysis finds it.

**How it works**

1. Pick a scenario, or set the controls yourself.
2. Press **Generate dataset** to create the data.
3. Press **Download dataset (ZIP)** to download it.
4. Load the files into your observability tool, or upload them to your analysis platform.

**Your data stays with you.** Everything runs in your browser. A dataset leaves it only when you press Send.

☐ Don't show this on startup  [ Start ]

*Rootplant <version>*
