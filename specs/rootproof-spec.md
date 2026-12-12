# Rootproof: engineering specification

Score root-cause answers by public rules, and compare scorecards side by side.

| | |
|---|---|
| Status | Draft 0.3 |
| Date | 2026-12-09 |
| Owner | Jesper Karlsson (aka Otrobonita) |
| Licence | Apache License 2.0 |
| Repository | `https://github.com/otrobonita/rootlab` |
| Normative upstream | [`schema/bundle-format.md`](../schema/bundle-format.md) (0.2), [`schema/answer.schema.json`](../schema/answer.schema.json) (0.1), [`schema/scoring.md`](../schema/scoring.md) (0.2), [`rootplant/specs/cli-conventions.md`](../rootplant/specs/cli-conventions.md) (`CLI-001..053`), [`design-system/`](../design-system/) |
| Expands | [`rootproof-scorer-spec.md`](rootproof-scorer-spec.md) (`SC-*`), [`adapters-spec.md`](adapters-spec.md) (`AD-*`), [`rootproof-app-spec.md`](rootproof-app-spec.md) (`RF-*`) |
| Plan | [`rootproof/2-tech-plan.md`](rootproof/2-tech-plan.md), [`rootproof/3-tasks.md`](rootproof/3-tasks.md), [`rootproof/4-evaluation-plan.md`](rootproof/4-evaluation-plan.md) |

The words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as in RFC 2119. Requirements of the scorer, the adapters and the
app keep their IDs in their own specs (`SC-*`, `AD-*`, `RF-*`); this file adds `PRF-*` for what they share: the blind folder,
the tabular projection, the scorecard schema, the command line and security. IDs are never reused.

Rootproof is public and part of Rootlab. Tools are named as products under evaluation (`AGENTS.md`, "Tools are named as what is
evaluated").

---

## 1. The work

- **Problem.** Tools that look for root causes in agent and microservice telemetry, whether causal libraries (DoWhy,
  causal-learn, BARO) or observability products (Ordinance Examiner, Datadog, Grafana), are evaluated with inputs that do not
  match, scripts of their own, averages without intervals, and no check of false alarms when nothing is wrong.
- **Outcome.** A local package (`rootproof/`) and adapters that run apart from it (`adapters/`) that:
  1. prepare a **blind folder** from a set of Rootplant bundles, which holds the telemetry and the outcome to explain and
     nothing of the answer key (§3);
  2. score answers (`answer.schema.json`) by `scoring.md` into a **scorecard** that is the same bytes everywhere, as JSON valid
     against `scorecard.schema.json` and as Markdown (§4, §5);
  3. compare scorecards of one set, without ranking figures whose intervals overlap (§7, §8);
  4. later, run a reference baseline and adapters for libraries and products (§6), and show it all in a browser app (§8).

### 1.1 Three phases

Each phase is delivered, checked and merged on its own. A phase does not start before the one before it is on `main`.

| Phase | Step of `next-steps.md` | Delivers | Tasks in [`3-tasks.md`](rootproof/3-tasks.md) |
|---|---|---|---|
| **A** | 2, the scorer | `schema/scorecard.schema.json`, the archive reader and bundle checks, the scorer and its golden cases, the blind folder with the OTLP projection, `compare`, and the `rootproof` command (`list`, `prepare`, `score`, `compare`, `validate`) | 1, 2, 3, 4, 5, 6 |
| **B** | 2 and 4 | The tabular projection, the reference baseline (`rootproof baseline`), and the adapters | 7, 8, 9 |
| **C** | 5, the app | The browser app, with the scorer and the baseline in Web Workers | 10, 11 |

The baseline is in phase B, not A: it reads the tabular projection, and that projection is most of the work of phase B. Phase A
scores any tool that writes answers; a scorecard SHOULD be read beside a baseline (`scoring.md` section 8) once phase B is in.

### 1.2 Boundaries

| Part | Owns | Never |
|---|---|---|
| `schema/` | The bundle format, the answer key, the answer and scorecard schemas, the scoring rules | Depends on code in `rootplant/`, Rootgarden or `rootproof/` |
| `rootplant/` | Makes bundles and `index.json` | Scores answers or runs a tool |
| Rootgarden (planned) | Shows a bundle's traces, its answer key on request, and answers laid over them | Owns scoring rules or compares tools |
| `rootproof/` | The blind folder, the scorer, the baseline, the comparison, the command and the app | Runs a tool in the scorer's process (`SC-005`), imports Rootplant's generator (`SC-010`) or a tool's code, or scores by a rule not in `scoring.md` (`SC-001`, `RF-001`) |
| `adapters/` | Programs that read a blind folder, run one library or product, and write answers | Read `ground-truth.json`, `scenario.yaml`, `index.json`, `manifest.json` or a file name that tells the fault (`CLI-003`, `AD-001`) |

### 1.3 Not in scope

- **A root-cause engine.** Apart from the baseline (`SC-007`), which has no parameters and is described in full, Rootproof finds
  no causes.
- **A hosted service.** No accounts, no server of ours, no collection of use, and no AI in Rootproof.
- **A trace viewer.** Spans and waterfalls are Rootgarden's. Rootproof shows figures, splits, rows and a link to Rootgarden
  (`RF-007`).
- **Publishing a product's result against its terms.** Any product may be run and scored. A result is published only when the
  product's terms allow it (`AGENTS.md`).

---

## 2. Trust and data

| Source | Trust | Controls |
|---|---|---|
| The person running it | Trusted | Flags only; no prompts (`CLI-017`) |
| A bundle archive (`.zip`) and `index.json` | Untrusted until checked | Size of the archive at most 100 MB (command line) or 50 MB (browser); at most 2,000 entries; the bytes inflated are counted while inflating, at most 1 GiB per archive (command line) or 256 MiB (browser), whatever the headers say; no `..`, absolute path, drive letter or link; every file checked against `manifest.json` before `ground-truth.json` is read (`SC-003`) |
| An answer (`*.json`, `answers.zip`) | Untrusted | Validated by the precompiled schema; every string drawn as text (`PRF-SEC-001`) |
| An adapter | Untrusted, in a process of its own | Reads only a blind folder; never in the scorer's process (`SC-005`); a time limit per bundle (default 30 s); loopback addresses only unless `--allow-remote` is given; never sends a held-out set anywhere (`PRF-BLD-005`) |
| The schemas in `schema/` | Authoritative | Compiled at build time, so the browser needs no `'unsafe-eval'` |

The count of inflated bytes replaces a limit on the ratio of compression. OTLP JSON repeats itself and can inflate more than 25
times, so a ratio limit would refuse real bundles; a count of the bytes that come out stops a zip bomb without that.

| ID | Requirement |
|---|---|
| PRF-SEC-001 | Browser code MUST NOT use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`. |
| PRF-SEC-002 | The app MUST NOT load a script, font, image or style sheet from another server, and MUST NOT use `data:` addresses in CSS or HTML. |
| PRF-SEC-003 | The app MUST send no request beyond its own files (`connect-src 'self'`) and work offline once loaded (`RF-009`). |
| PRF-SEC-004 | Reading an archive, on the command line and in the browser, MUST refuse a path with `..`, a leading `/` or a drive letter, a link, more than 2,000 entries, or more inflated bytes than the limit above, with the error `invalid_archive`. |
| PRF-SEC-005 | `rootproof score` and `rootproof compare` MUST NOT start a process, load an adapter or open a socket (`SC-005`, `CLI-018`). |
| PRF-SEC-006 | A baseline or other tool that runs in the browser MUST run in a Web Worker of its own that is given only the blind projection, never the worker that read the answer key (`SC-005`). |

---

## 3. The blind folder

Products and causal libraries read different shapes of input. Products read OTLP JSON Lines (`traces.otlp.json`,
`logs.otlp.json`, `metrics.otlp.json`). Libraries read a table of variables per case, an outcome, and sometimes a graph.
`rootproof prepare` writes both from the same bundles, and nothing else (`CLI-003`, `AD-001`).

### 3.1 Layout (phase A)

`rootproof prepare --bundles <in> --projection <otlp|tabular|both> --out <blind-dir>` checks every bundle (`SC-003`) and writes:

```text
<blind-dir>/
  blind-index.json
  cases/
    <bundle_id>/
      query.json
      traces.otlp.json          # projection otlp or both
      logs.otlp.json            # when the bundle has it, projection otlp or both
      metrics.otlp.json         # when the bundle has it, projection otlp or both
      tabular.json              # projection tabular or both (phase B)
```

| ID | Requirement |
|---|---|
| PRF-BLD-001 | A case folder MUST be named by the bundle's `bundle_id` (`^[0-9a-f]{12}$`) and nothing else. No file name, folder name or JSON value written under `<blind-dir>` MAY hold a value from `scenario.yaml`, `ground-truth.json` or `index.json` other than `bundle_id` and `target_outcome`. |
| PRF-BLD-002 | `prepare` MUST refuse a bundle whose scenario says `annotation_mode: annotated`, unless `--allow-annotated` is given. A blind folder made that way says so in `blind-index.json` (`"annotated": true`) and is not a fair test. |
| PRF-BLD-003 | `cases/<bundle_id>/query.json` MUST hold exactly `{ "blind_version": "0.1", "bundle_id": "<12 hex>", "target_outcome": "<string>", "projection": "otlp" \| "tabular" \| "both" }`. |
| PRF-BLD-004 | `blind-index.json` MUST hold exactly `{ "blind_version": "0.1", "projection": "...", "annotated": <bool>, "held_out": <bool>, "cases": [{ "bundle_id": "...", "target_outcome": "...", "flow_traces": <int>, "has_logs": <bool>, "has_metrics": <bool> }] }`, with `cases` sorted by `bundle_id`, so that the order of `index.json` does not leak how the faults are grouped. |
| PRF-BLD-005 | `prepare --held-out` MUST write `"held_out": true`. An adapter MUST refuse to send the cases of such a folder to any address that is not loopback, even with `--allow-remote`. |
| PRF-BLD-006 | The OTLP files MUST be copied byte for byte from the bundle. A blind bundle carries nothing that names the cause (`bundle-format.md` section 2). |

### 3.2 The tabular projection (phase B)

When `--projection` is `tabular` or `both`, `prepare` turns `traces.otlp.json` into `tabular.json`, so that every library sees
the same table. The table is part of what is measured (`adapters-spec.md`, open question 4), so it is defined here in full and
carries its own version, `tabular_version` `"0.1"`. When phase B starts, these rules move to `schema/tabular.md` as a format of
their own, versioned and published like the other schemas.

1. **Component of a span**, the first that applies:
   1. the attribute `ordinance.agent.id` (`bundle-format.md` section 4);
   2. `gen_ai.tool.name`, as `tool:<name>`;
   3. `gen_ai.agent.name`, as `agent:<name>`;
   4. `service.name` of the resource;
   5. `unknown`.
2. **Runs and flows.** A trace is a **run** of shared state when a span of another trace links to one of its spans
   (`bundle-format.md` section 3). Every other trace is a **flow**. Flows are sorted by the start time of their root span, then
   by trace ID.
3. **Own time of a span.** For a span from `t_start` to `t_end` in milliseconds
   (`Number(BigInt(end) - BigInt(start)) / 1e6`): clip each direct child in the same trace to the span, merge the children that
   overlap, and take `own_duration_ms = max(0, (t_end - t_start) - total of the merged children)`. A parent that waits on a slow
   child does not take the child's time.
4. **Columns.** One row per flow, in the order of step 2. For each component `C` that runs in a flow, or in a run that a flow
   links to:
   - `C.own_duration_ms` (numeric): the sum of the own time of `C`'s spans in the flow and in the runs it links to; `null` when
     `C` did not run;
   - `C.error` (binary): `1` when any of those spans has status code 2, `0` when `C` ran without one, `null` when it did not run;
   - `C.present` (binary): `1` when `C` ran, else `0`;
   - for each attribute `k` on `C`'s spans with a number or boolean value: `C.k` (numeric; `true` is 1, `false` 0);
   - for each attribute `k` with a string value and at most 16 values over the bundle: one binary column `C.k=<value>` per
     value (`null` when `C` did not run).

   Left out: attributes whose name ends in `.id` or contains `trace_id` or `span_id`, attributes under `rootplant.`, times, and
   strings of 16 to 64 hexadecimal digits. Columns are sorted by name. When a span sets an attribute more than once in a flow,
   numbers are summed and a string column is `1` when any span has the value.
5. **Outcome.** `target_outcome` is `<component>.<attribute>=<value>` or `<attribute>=<value>`. Its column gives `y`, a list of
   `0`, `1` or `null` per flow, and `outcome_component`. The outcome's own columns are not candidates.
6. **Graph.** Edges `[cause, effect]` between components, seen in the telemetry only:
   - a child span of another component calls into its parent: `[child, parent]`;
   - under one parent, a sibling that ends before another starts: `[earlier, later]`;
   - a flow span that links to a run span of another component: `[run, flow]`.

   Each edge is counted over all flows. To make the graph acyclic, the edges are sorted by count, highest first, then by cause
   and effect as text, and each is added unless it would close a cycle. `otel_dag.edges` lists the edges kept, sorted by cause
   then effect, with their counts.

An adapter that does not use the graph writes `"prior_mode": "graph_free"` in `adapter.settings`, and one that does writes
`"prior_mode": "otel_dag"`. Both write `"tabular_version"`.

---

## 4. The scorecard schema (phase A)

Rootproof uses two schemas:

1. `schema/answer.schema.json` (0.1), unchanged. Every adapter and the baseline write answers valid against it.
2. `schema/scorecard.schema.json` (new, 0.1). It writes down `scoring.md` section 7, so that the command, the app and others can
   check a scorecard. Like every schema it gets a copy in `rootplant/public/schemas/rootplant/v1/`, a line in
   `tests/published-schemas.test.ts`, and a compiled validator.

### 4.1 `schema/scorecard.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://rootplant.ordinance.eu/schemas/rootplant/v1/scorecard.schema.json",
  "title": "Rootlab scorecard",
  "description": "One tool, run one way, scored on one set of bundles by schema/scoring.md.",
  "type": "object",
  "additionalProperties": false,
  "required": ["scorecard_version", "scoring_version", "answer_version", "tool", "scorer", "bundles_provenance", "dataset", "totals"],
  "properties": {
    "scorecard_version": { "const": "0.1" },
    "scoring_version": { "const": "0.2" },
    "answer_version": { "const": "0.1" },
    "tool": { "$ref": "#/$defs/Named" },
    "adapter": { "anyOf": [{ "$ref": "#/$defs/Named" }, { "type": "null" }] },
    "scorer": {
      "type": "object",
      "additionalProperties": false,
      "required": ["name", "version"],
      "properties": {
        "name": { "type": "string", "minLength": 1 },
        "version": { "type": "string", "minLength": 1 }
      }
    },
    "bundles_provenance": {
      "type": "object",
      "additionalProperties": false,
      "required": ["bundle_count", "bundles_sha256", "generator_versions"],
      "properties": {
        "bundle_count": { "type": "integer", "minimum": 1 },
        "bundles_sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$",
          "description": "The hash of the set, scoring.md section 7."
        },
        "generator_versions": { "type": "array", "items": { "type": "string" }, "uniqueItems": true },
        "index_version": { "type": ["string", "null"] },
        "index_args": { "anyOf": [{ "type": "array", "items": { "type": "string" } }, { "type": "null" }] }
      }
    },
    "dataset": {
      "type": "object",
      "additionalProperties": false,
      "required": ["name", "kind", "fair_test_assumed"],
      "properties": {
        "name": { "type": ["string", "null"] },
        "kind": { "enum": ["public", "private", "held-out"] },
        "fair_test_assumed": { "const": true }
      }
    },
    "unseen_faults": { "anyOf": [{ "type": "array", "items": { "type": "string" }, "uniqueItems": true }, { "type": "null" }] },
    "totals": { "$ref": "#/$defs/SplitFigures" },
    "splits": {
      "type": "object",
      "additionalProperties": false,
      "required": ["by_template", "by_fault_type", "by_path_length", "by_size", "by_noise"],
      "properties": {
        "by_template": { "$ref": "#/$defs/Split" },
        "by_fault_type": { "$ref": "#/$defs/Split" },
        "by_path_length": { "$ref": "#/$defs/Split" },
        "by_size": { "$ref": "#/$defs/Split" },
        "by_noise": { "$ref": "#/$defs/Split" },
        "by_unseen": { "$ref": "#/$defs/Split" }
      }
    },
    "issues": {
      "type": "object",
      "additionalProperties": false,
      "required": ["missing_answers", "invalid_answers", "ignored_extra_answers"],
      "properties": {
        "missing_answers": { "type": "array", "items": { "type": "string" } },
        "invalid_answers": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["file", "reason"],
            "properties": {
              "file": { "type": "string" },
              "bundle_id": { "type": ["string", "null"] },
              "reason": { "type": "string" }
            }
          }
        },
        "ignored_extra_answers": { "type": "array", "items": { "type": "string" } }
      }
    },
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["file", "bundle_id", "kind", "negative_arm", "rank", "service_rank", "first_suspect"],
        "properties": {
          "file": { "type": "string" },
          "bundle_id": { "type": "string", "pattern": "^[0-9a-f]{12}$" },
          "kind": { "enum": ["with_cause", "negative_control"] },
          "negative_arm": { "type": ["string", "null"] },
          "rank": { "type": ["integer", "null"], "minimum": 1 },
          "service_rank": { "type": ["integer", "null"], "minimum": 1 },
          "first_suspect": { "enum": ["cause", "cause_service", "path", "decoy", "other", "nothing_found", "error"] }
        }
      }
    }
  },
  "if": {
    "required": ["dataset"],
    "properties": { "dataset": { "type": "object", "required": ["kind"], "properties": { "kind": { "const": "held-out" } } } }
  },
  "then": {
    "properties": {
      "splits": false,
      "rows": false,
      "issues": false,
      "unseen_faults": false,
      "bundles_provenance": { "type": "object", "properties": { "index_args": false } }
    }
  },
  "else": { "required": ["splits", "issues", "rows"] },
  "$defs": {
    "Named": {
      "type": "object",
      "additionalProperties": false,
      "required": ["name", "version"],
      "properties": {
        "name": { "type": "string", "minLength": 1, "maxLength": 100 },
        "version": { "type": "string", "minLength": 1, "maxLength": 100 },
        "settings": { "type": "object" }
      }
    },
    "Split": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
    "Share": {
      "anyOf": [
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["count", "total", "share", "wilson_95"],
          "properties": {
            "count": { "type": "integer", "minimum": 0 },
            "total": { "type": "integer", "minimum": 1 },
            "share": { "type": "number", "minimum": 0, "maximum": 1 },
            "wilson_95": {
              "type": "array",
              "minItems": 2,
              "maxItems": 2,
              "items": { "type": "number", "minimum": 0, "maximum": 1 }
            }
          }
        },
        { "type": "null" }
      ]
    },
    "NegativeFigures": {
      "type": "object",
      "additionalProperties": false,
      "required": ["n", "false_alarms", "error"],
      "properties": {
        "n": { "type": "integer", "minimum": 0 },
        "false_alarms": { "$ref": "#/$defs/Share" },
        "error": { "$ref": "#/$defs/Share" }
      }
    },
    "SplitFigures": {
      "type": "object",
      "additionalProperties": false,
      "required": ["with_cause", "negative_controls"],
      "properties": {
        "with_cause": {
          "type": "object",
          "additionalProperties": false,
          "required": ["n", "ac_at_1", "ac_at_3", "mrr", "service_ac_at_1", "service_ac_at_3", "service_mrr", "on_the_path", "misled", "other", "nothing_found", "error"],
          "properties": {
            "n": { "type": "integer", "minimum": 0 },
            "ac_at_1": { "$ref": "#/$defs/Share" },
            "ac_at_3": { "$ref": "#/$defs/Share" },
            "mrr": { "type": ["number", "null"], "minimum": 0, "maximum": 1 },
            "service_ac_at_1": { "$ref": "#/$defs/Share" },
            "service_ac_at_3": { "$ref": "#/$defs/Share" },
            "service_mrr": { "type": ["number", "null"], "minimum": 0, "maximum": 1 },
            "on_the_path": { "$ref": "#/$defs/Share" },
            "misled": { "$ref": "#/$defs/Share" },
            "other": { "$ref": "#/$defs/Share" },
            "nothing_found": { "$ref": "#/$defs/Share" },
            "error": { "$ref": "#/$defs/Share" }
          }
        },
        "negative_controls": {
          "type": "object",
          "additionalProperties": false,
          "required": ["all", "by_arm"],
          "properties": {
            "all": { "$ref": "#/$defs/NegativeFigures" },
            "by_arm": { "type": "object", "additionalProperties": { "$ref": "#/$defs/NegativeFigures" } }
          }
        }
      }
    }
  }
}
```

A held-out scorecard keeps `dataset.name`, which `scoring.md` forbids to name a fault, and `generator_versions`, which name
versions only. The command refuses `--held-out` together with `--unseen`.

---

## 5. How the scorer scores (phase A)

`src/core/scorer.ts` applies `scoring.md` 0.2 (`SC-001`, `SC-004`). Where this section and `scoring.md` differ, `scoring.md`
holds and this section is a mistake.

1. **Bundles first (`SC-003`).** For every bundle archive: read `manifest.json`; every entry but the manifest MUST be listed in
   `manifest.files`, and every listed file MUST be there with its `bytes` and `sha256`. When `index.json` is there: its
   `index_version` MUST start with `1.` (`CLI-053`), every bundle it lists MUST be there with its `bytes` and `sha256`, and no
   other archive MAY be in the folder. Any difference stops the run with exit code 1 and `invalid_bundle`, before an answer key
   is read and before anything is written.
2. **Answers (`scoring.md` section 1).**
   - Read every `.json` file in the answers folder, or every entry of an answers archive.
   - A file that parses as JSON and has a string `bundle_id` counts for duplicates, valid or not. Two such files with the same
     `bundle_id`: exit code 1, `duplicate_answer`.
   - A file that is not valid against the schema goes to `issues.invalid_answers` (`file`, `bundle_id` or `null`, `reason`); its
     bundle, when in the folder, is scored as `error`.
   - Over the valid answers for bundles in the folder, `(tool.name, tool.version)` MUST be one pair, and
     `(adapter.name, adapter.version)` one pair, where no `adapter` counts as a pair of its own. Otherwise: exit code 1,
     `mixed_tools`.
   - A valid answer whose `target_outcome` differs from the answer key's goes to `issues.invalid_answers` and is scored as
     `error`.
   - A valid answer for a bundle not in the folder goes to `issues.ignored_extra_answers`.
   - A bundle with no answer goes to `issues.missing_answers` and is scored as `error`.
3. **Names (`scoring.md` section 3).**

   ```ts
   export function normaliseName(raw: string): string {
     return raw.trim().toLowerCase().replace(/-/g, '_');
   }
   ```

   For a bundle with a cause (`root_cause !== null && inert !== true`), the sets, each normalised and without names of an
   earlier set:
   1. cause: `root_cause.origin`, and the part after its first colon when it has one;
   2. cause service: `root_cause.service`;
   3. path: `agent`, `step` and `service` of each hop of `chain`;
   4. decoy: `service` and `decoy_id` of each item of `decoys`.

   A name is in the first set that holds it, else it is `other`.
4. **Rank (`scoring.md` section 4).** With status `found`: `rank` is the 1-based position of the first suspect in the cause
   set, else `null`; `service_rank` the same over cause and cause service; `first_suspect` the set of the first suspect. With
   `nothing_found` or `error`: both ranks `null`, and `first_suspect` is the status.
5. **Figures (`scoring.md` section 5).** Over `n` bundles; with `n = 0` every share and `mrr` is `null`. For `k` of `n`, with
   `z = 1.959963984540054`:
   - `p = k / n`, `d = 1 + z²/n`, `c = (p + z²/(2n)) / d`, `h = z·√(p(1−p)/n + z²/(4n²)) / d`;
   - `wilson_95 = [max(0, r4(c − h)), min(1, r4(c + h))]`.

   `r4(x) = Math.round((x + Number.EPSILON) * 10000) / 10000` rounds every share, bound and MRR.
6. **Splits and order (`scoring.md` sections 6 and 7).** Split keys sorted, by number for path length and size, by text for the
   rest. `noise` is `noisy` when any number under the scenario's `realism` is above 0, else `clean`. Rows sorted by file, then
   `bundle_id`. JSON in the canonical form of RFC 8785, UTF-8, one line feed at the end; Markdown with line feeds only.
7. **Held-out (`SC-006`).** With `--held-out`, the JSON and the Markdown leave out `splits`, `rows`, `issues`, `unseen_faults`
   and `bundles_provenance.index_args`, and nothing printed names a bundle or a fault, errors included: an error names a count,
   not a file.

---

## 6. Baseline and adapters (phase B)

### 6.1 The reference baseline (`SC-007`)

`rootproof baseline --blind <blind-dir> --out <answers-dir>`:

- **Tool:** `{ "name": "rootproof-baseline-rank-corr", "version": "<rootproof version>", "settings": { "method": "spearman_abs_max", "min_flow_traces": 10, "alpha_fdr": 0.10, "prior_mode": "graph_free", "tabular_version": "0.1" } }`.
- **Blind:** it reads a blind folder only (`tabular.json` and `query.json`), never a bundle.
- **Method:**
  1. Fewer than 10 flows, or an outcome with one value: `nothing_found`.
  2. For each column of a component other than `outcome_component` with at least 10 rows where both it and `y` are set, and
     more than one value: Spearman's ρ with ties ranked by their mean, and a two-sided p-value from
     `t = ρ·√((n−2)/(1−ρ²))` with `n − 2` degrees of freedom.
  3. Benjamini-Hochberg over all columns tested; keep those with `q ≤ 0.10`.
  4. Per component, its strongest `|ρ|`; ties by smaller `q`, then by name.
  5. None left: `nothing_found`. Otherwise `found`, with the components in that order and `score` `r4(|ρ|)`, `attribute` the
     column, and `reason` the figures.

### 6.2 Adapters (`adapters/`)

Each adapter is a program of its own that reads a blind folder and writes `<answers-dir>/<bundle_id>.answer.json`. The
requirements of an adapter are in [`adapters-spec.md`](adapters-spec.md) (`AD-001..012`).

| Adapter | Runtime | Reads | Runs | `prior_mode` |
|---|---|---|---|---|
| `adapters/python/run_adapter.py --method dowhy-gcm` | Python 3.11+ (`dowhy`, `networkx`, `pandas`, `scipy`) | `tabular.json`, `query.json` | DoWhy GCM over `otel_dag`, attributing the outcome to upstream components, with a fixed seed (`AD-006`) | `otel_dag` |
| `adapters/python/run_adapter.py --method causallearn-pc` | Python 3.11+ (`causal-learn`, `numpy`, `scipy`) | `tabular.json`, `query.json` | causal-learn PC-stable (`fisherz`, `alpha=0.05`, `depth=3`); ranks the components linked to the outcome | `graph_free` |
| `adapters/python/run_adapter.py --method baro-scipy` | Python 3.11+ (`scipy`, `numpy`) | `tabular.json`, `query.json` | BARO-style tests between flows with and without the outcome (Kolmogorov-Smirnov, Mann-Whitney U, Fisher's exact) over the ancestors in `otel_dag`, with Benjamini-Hochberg (`q ≤ 0.05`) | `otel_dag` |
| `adapters/python/run_adapter.py --plugin <file.py>:<fn>` | Python 3.11+ | `tabular.json` or `traces.otlp.json` | A function `fn(case_dir, query) -> dict` of the user's (for example EconML or another PyWhy library); its answer is validated | the user's |
| `adapters/node/cli-adapter.mjs` | Node.js 22+ | `traces.otlp.json`, `query.json` | Any command, such as a vendor's command line, once per case in a folder of its own, with `--timeout-ms` (`AD-003`) | `raw_otlp` |
| `adapters/node/http-adapter.mjs` | Node.js 22+ | `traces.otlp.json`, `query.json` | Posts `{ bundle_id, target_outcome, traces_otlp_jsonl }` to an address on loopback (`--allow-remote` for any other) and validates the answer that comes back | `raw_otlp` |
| `adapters/<product>/` | Node.js 22+ | `traces.otlp.json`, `query.json` | A hosted product, such as Datadog, Grafana or Langfuse: sends the case to the product's OTLP intake, reads its findings from its API, and maps them to suspects (`AD-010..012`) | `raw_otlp` |

---

## 7. The `rootproof` command

`rootproof` follows `rootplant/specs/cli-conventions.md` (`CLI-001..053`): `rootproof <verb> [flags]`, `--flag value` and
`--flag=value`, lists split by commas, `-h`/`--help`, `--version`, `--json`, `--quiet`, `--force`. In a terminal with colour,
`--help` prints a banner like Rootplant's (`RP-CLI-040`), left out with `--json`, a pipe or `NO_COLOR`.

Exit codes: `0` done; `2` a wrong flag or input before any work (`unknown_flag`, `missing_flag`, `exists`, `not_found`); `1` a
check or scoring failed (`invalid_archive`, `invalid_bundle`, `invalid_answer`, `invalid_scorecard`, `duplicate_answer`,
`mixed_tools`, `incompatible_scorecards`, `validation_failed`).

| Verb | Phase | Does | Flags | Writes |
|---|---|---|---|---|
| `list <kind>` | A | Lists `metrics`, `splits` or `baselines` (`CLI-016`) | `--json` | A table, or `{ tool, version, command: "list", ok: true, items: [...] }` |
| `prepare` | A (`otlp`), B (`tabular`, `both`) | Checks bundles and writes a blind folder (§3) | `--bundles <folder or .zip>`, `--projection <otlp\|tabular\|both>` (default `otlp` in phase A, `both` from phase B), `--held-out`, `--allow-annotated`, `--out <dir>`, `--force`, `--json`, `--quiet` | `<out>/blind-index.json` and `<out>/cases/<bundle_id>/*`, whole or not at all (`CLI-042`) |
| `score` | A | Applies `scoring.md` to bundles and answers (`SC-001..006`) | `--bundles <dir>`, `--answers <folder or .zip>`, `--set <name>`, `--kind <public\|private\|held-out>` (default `public`), `--held-out` (same as `--kind held-out`), `--unseen <fault,...>`, `--out <dir>`, `--force`, `--json`, `--quiet` | `<out>/scorecard.json` and `<out>/scorecard.md` |
| `compare` | A | Compares two or more scorecards of one set (`RF-001..006`) | `--scorecards <a,b,...>`, `--out <dir>`, `--force`, `--json`, `--quiet` | Checks `scoring_version` and `bundles_sha256`; writes `<out>/comparison.json` and `<out>/comparison.md` |
| `validate` | A | Validates an answer, a folder of answers or a scorecard | `<path>`, `--kind <answer\|scorecard\|auto>` (default `auto`), `--json`, `--quiet` | Exit 0 when valid; 1 with `validation_failed`, the JSON pointer and the rule |
| `baseline` | B | Runs the baseline on a blind folder (§6.1) | `--blind <dir>`, `--out <answers-dir>`, `--force`, `--json`, `--quiet` | `<out>/<bundle_id>.answer.json` for every case |

Like Rootplant (`RP-CLI-009`), `npm run build:cli` in `rootproof/` writes `dist-cli/rootproof.mjs`: one file for Node.js 22 or
later, with its Git version and the licences of the packages in it.

Like Rootplant's (`RP-CLI-039`), the file reaches someone without a checkout attached to the GitHub release of a signed tag
`vX.Y.Z`. `npm run release:cli` in `rootproof/` MUST build `dist-cli/rootproof.mjs` and `dist-cli/rootproof.mjs.sha256`, in the
format of `sha256sum`, and MUST refuse unless the checkout is at such a tag with nothing changed. The hash has a file of its own
because the release holds Rootplant's `SHA256SUMS`, which names `rootplant.mjs` alone. The script publishes nothing: the owner
attaches the files. CI MUST build the same file for every pushed release tag and show its SHA-256.

---

## 8. The app (phase C)

A static app in `rootproof/` (`SC-008`, `RF-009`): TypeScript, Vite, the scorer in a Web Worker
(`src/worker/rootproof.worker.ts`) and the baseline in another (`PRF-SEC-006`), with the styles of
`design-system/tokens.css` and `design-system/field-unit.css`. The development server listens on `http://127.0.0.1:4440`.

The app's own requirements are `RF-001..013` in [`rootproof-app-spec.md`](rootproof-app-spec.md).

### 8.1 Layout

- **Masthead:** the `ROOTPROOF` wordmark; *Open evaluation of root-cause analysis*; a strip with the set's name, `bundle_count`,
  the first 12 digits of `bundles_sha256`, `scoring_version` and the Rootplant versions; the baseline in use; the address of
  Rootgarden; About; Help.
- **Footer:** `Rootproof <version>`, a link to Rootlab on GitHub, About.
- **Views,** as a tab list (`role="tablist"`, arrow keys, Home and End), one column below 1,200 px and down to 390 px:
  1. **01 Totals.** Interval bars for each scorecard on AC@1, AC@3, Service AC@1 and false alarms: the 95 % Wilson interval as a
     bracket, the share as a point, the baseline as a band (`RF-005`). Beside it a table: tool and version, adapter and
     `prior_mode`, AC@1, AC@3, MRR, Service AC@1, how it goes wrong (on the path, misled, other, nothing found, error), and
     false alarms over all negative controls and per arm.
  2. **02 Splits** (`RF-004`): by fault type, template, path length, size, noise, and seen or unseen when a scorecard has
     `unseen_faults`. Share, `k/n` and interval per tool; a cell is marked above or below the baseline only when the intervals
     do not overlap.
  3. **03 Versions** (`RF-006`): the scorecards of one `tool.name` on one `bundles_sha256`, version by version, on AC@1, misled
     and false alarms.
  4. **04 Cases** (`RF-007`): the rows of the loaded scorecards, filtered by template, kind, `first_suspect`, or where tools
     disagree. A row opens each tool's ranks and first suspect, and links to `<rootgarden>?bundle_id=<bundle_id>`.
  5. **05 Load and score** (`SC-008`): load scorecards; or pick bundles and answers, check and score them in the worker, and
     download `scorecard.json` and `scorecard.md`; or run the baseline in its own worker on the blind projection.

### 8.2 Storage

Only settings of the page are kept, no personal data (`scripts/check.mjs` rule `storage-documented`):

- `localStorage['rootproof.about.hidden']`
- `sessionStorage['rootproof.about.shownThisSession']`
- `localStorage['rootproof.rootgarden.url']`: an `http://` address on `127.0.0.1` or `localhost`, or any `https://` address
- `CacheStorage['rootproof-shell-<version>']`, the offline cache of `public/sw.js`

---

## 9. Files

```text
schema/
  scorecard.schema.json             # new, 0.1 (§4.1), phase A
  comparison.schema.json            # new, 0.1, phase A (5-decisions.md D-001)
  tabular.md                        # new, 0.1 (§3.2), phase B

rootplant/public/schemas/rootplant/v1/
  scorecard.schema.json             # published copy, phase A
  comparison.schema.json            # published copy, phase A

rootproof/
  .gitattributes  .gitignore  .npmrc  .nvmrc
  AGENTS.md  ARCHITECTURE.md  CONTRIBUTING.md  LICENSE  NOTICE.md  README.md  SECURITY.md
  index.html  package.json  package-lock.json  security-headers.json  tsconfig.json  vercel.json  vite.config.ts
  bin/rootproof.mjs
  public/favicon.svg  public/sw.js                                        # phase C
  scripts/
    audit-check.mjs  build-cli.mjs  check.mjs  compile-schemas.mjs  version.mjs  version.d.mts
    browser-tests.mjs  postbuild.mjs                                      # phase C
  src/
    core/
      version.ts  types.ts  sha256.ts  archive.ts  canonical-json.ts      # phase A
      blind.ts  wilson.ts  scorer.ts  markdown.ts  compare.ts             # phase A
      otlp.ts  tabular.ts  baseline.ts                                    # phase B
    cli/
      args.ts  banner.ts  commands.ts
      generated/                    # compiled validators: answer, scorecard, ground-truth, bundle-index
    worker/                         # phase C
      protocol.ts  client.ts  rootproof.worker.ts  baseline.worker.ts
    ui/                             # phase C
      dom.ts  styles.css  interval-stage.ts  about-modal.ts  help-modal.ts  app.ts
  tests/
    archive-safety.test.ts  wilson.test.ts  name-matching.test.ts  scorer-golden.test.ts
    canonical-json.test.ts  blind-folder.test.ts  compare-intervals.test.ts  cli.test.ts  cli-single-file.test.ts   # phase A
    tabular.test.ts  baseline.test.ts  external-adapters.test.ts                                                     # phase B
    ui-a11y.test.ts                                                                                                  # phase C

adapters/                           # phase B
  README.md
  node/cli-adapter.mjs  node/http-adapter.mjs
  python/requirements.txt  python/run_adapter.py  python/tests/test_adapters.py
```

The checks of `rootproof/` run as steps of the job `check` in `.github/workflows/rootplant.yml`, the one check that the rules of
`main` require. A workflow of its own would not be required.

---

## 10. Acceptance

| ID | Phase | Case | Criterion |
|---|---|---|---|
| PRF-ACC-001 | A | Same bytes | GIVEN checked bundles and valid answers, WHEN `rootproof score` runs twice under different time zones and line-ending settings, THEN it exits 0, writes `scorecard.json` (valid against `scorecard.schema.json`) and `scorecard.md`, AND both runs give the same SHA-256 (`SC-004`, `CLI-043`). |
| PRF-ACC-002 | A | Blind folder | GIVEN bundles whose file names name faults (`rootplant-credit-stale_cache-200-31-*.zip`), with `ground-truth.json` and `index.json`, WHEN `rootproof prepare --bundles B --out D` runs, THEN no file name or JSON value under `D` holds a fault type, scenario name, decoy or answer-key key, AND every case folder is named by its `bundle_id`. |
| PRF-ACC-003 | A | Changed bundle | GIVEN a bundle with one byte of `traces.otlp.json` changed after `manifest.json` was written, WHEN `score` or `prepare` runs, THEN it exits 1 with `invalid_bundle` before reading `ground-truth.json`, AND writes nothing under `--out`. |
| PRF-ACC-004 | A | Two tools | GIVEN answers from `{ name: "dowhy-gcm", version: "0.14" }` and `{ name: "baro", version: "0.1" }`, or from one tool through two adapters, WHEN `score` runs, THEN it exits 1 with `mixed_tools` and writes no scorecard. |
| PRF-ACC-005 | A | Abstain, error, false alarm | GIVEN a negative control, WHEN tool A answers `nothing_found`, B `found` with one suspect and C `error`, THEN A has 0 false alarms and 0 errors, B 1 false alarm, AND C 0 false alarms and 1 error. |
| PRF-ACC-006 | A | Held-out | GIVEN `--held-out` on bundles made with `index.json` args that list fault types, WHEN `score` writes its files, THEN `splits`, `rows`, `issues`, `unseen_faults` and `bundles_provenance.index_args` are absent from both, AND no fault type or bundle file name appears in them or in anything printed. |
| PRF-ACC-007 | A | No false ranking | GIVEN tool A at AC@1 12/20 (`[0.3866, 0.7812]`) and tool B at 10/20 (`[0.2993, 0.7007]`) on one set, WHEN `compare` runs, THEN neither is ranked above the other, AND both are in one tier marked as overlapping (`RF-003`, `RF-011`). |
| PRF-ACC-008 | A | Hostile archive | GIVEN an archive with `../../evil.txt`, or one that inflates past the byte limit, WHEN it is read, THEN it is refused with `invalid_archive` and nothing is written outside `--out`. |
| PRF-ACC-009 | B | Adapter fails | GIVEN an adapter whose tool runs past `--timeout-ms` or crashes on one case, WHEN it runs over a blind folder, THEN it stops that process, writes a valid answer with `status: "error"` and why, AND goes on with the other cases (`AD-003`, `AD-008`). |
| PRF-ACC-010 | B | Held-out stays here | GIVEN a blind folder made with `--held-out`, WHEN an adapter is run with `--allow-remote` and an address that is not loopback, THEN it refuses before sending anything (`PRF-BLD-005`). |
| PRF-ACC-011 | C | Text stays text | GIVEN an answer with `"reason": "<img src=x onerror=alert(1)>"`, WHEN it is scored and shown in the app, THEN it is drawn as text, with no script run and no CSP violation (`PRF-SEC-001`). |
| PRF-ACC-012 | C | Same bytes in the browser | GIVEN the built app under `security-headers.json` with no network beyond its own files, WHEN a set and its answers are scored in view 05, THEN the worker gives the same `scorecard.json` bytes as `rootproof score` (`SC-008`, `RF-009`). |
