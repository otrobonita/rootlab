# Rootproof — Engineering Specification

> **Rootproof: Score root-cause answers by public rules, and compare scorecards side by side.**

| | |
|---|---|
| Status | Draft 0.2 (Overnight-Build Blueprint) |
| Date | 2026-12-09 |
| Owner | Jesper Karlsson (aka Otrobonita) |
| Licence | Apache License 2.0 |
| Repository | `https://github.com/otrobonita/rootlab` |
| Normative Upstream | [`schema/bundle-format.md`](../schema/bundle-format.md) (v0.2), [`schema/answer.schema.json`](../schema/answer.schema.json) (v0.1), [`schema/scoring.md`](../schema/scoring.md) (v0.1), [`rootplant/specs/cli-conventions.md`](../rootplant/specs/cli-conventions.md) (`CLI-001..053`), [`design-system/`](../design-system/) |
| Expands | [`rootproof-scorer-spec.md`](rootproof-scorer-spec.md) (`SC-001..010`), [`adapters-spec.md`](adapters-spec.md) (`AD-001..007`), [`rootproof-app-spec.md`](rootproof-app-spec.md) (`RF-001..009`) |
| Playbook SDD Companion | [`rootproof/2-tech-plan.md`](rootproof/2-tech-plan.md), [`rootproof/3-tasks.md`](rootproof/3-tasks.md), [`rootproof/4-evaluation-plan.md`](rootproof/4-evaluation-plan.md) |

Keywords MUST, MUST NOT, SHOULD, SHOULD NOT and MAY follow RFC 2119. Every requirement carries a stable ID (`SC-*` for scorer, `AD-*` for adapters, `RF-*` for the comparison app, `PRF-*` for shared architecture, schemas, CLI, and security). IDs are never reused.

---

## 1. Frame the Work

- **Mode:** `bootstrap` (new `rootproof/` package, `adapters/` reference runners, and `schema/scorecard.schema.json` inside the `rootlab` monorepo).
- **Problem:** Tools that look for root causes in AI-agent and microservice telemetry—whether causal Python libraries (`DoWhy`, `causal-learn`, statistical shift methods) or observability products and engines—are evaluated today with incompatible inputs, ad-hoc scripts, single-point averages without uncertainty intervals, and zero check on false alarms when nothing is wrong.
- **Outcome:** A complete, local-first, zero-backend open-source package (`rootproof/`) plus isolated adapter runners (`adapters/`) that:
  1. Prepare **blind challenge folders** from Rootplant bundle sets (both raw OpenTelemetry JSONL for observability products and deterministic tabular/DAG matrices for DoWhy-style causal libraries) without ever exposing `ground-truth.json`, `scenario.yaml`, `index.json`, or fault-revealing filenames.
  2. Run a built-in zero-parameter **reference baseline** and isolated **external adapters** (`DoWhy GCM`, `causal-learn PC`, non-parametric `BARO`, CLI commands, and local HTTP observability endpoints) in separate processes that write standard [`schema/answer.schema.json`](../schema/answer.schema.json) files.
  3. Apply [`schema/scoring.md`](../schema/scoring.md) deterministically (both from the `rootproof` CLI and inside a static browser Web Worker) to produce byte-identical JSON and Markdown **scorecards** validated against `schema/scorecard.schema.json`.
  4. Render a **Field Unit Web Workbench** (`rootproof/` static Vite build) that compares multiple scorecards across tools, versions, and splits with 95 % Wilson intervals—refusing to rank overlapping intervals—and links any bundle row directly to **Rootgarden** for raw trace inspection.

### 1.1 Ecosystem Boundaries

| Component | Owns | Must Never Do |
|---|---|---|
| **`schema/`** | `bundle-format.md`, `ground-truth.schema.json`, `answer.schema.json`, `scorecard.schema.json`, `scoring.md` | Depend on `rootplant/`, `rootgarden/`, or `rootproof/` code |
| **`rootplant/`** | Generating synthetic causal-world OTLP `.zip` bundles and `index.json` | Score answers or run RCA engines |
| **`rootgarden/`** *(planned)* | Inspecting raw bundle traces, span waterfalls, links, answer keys, and overlaid answers | Own scoring rules or multi-tool scorecard leaderboards |
| **`rootproof/`** | Preparing blind challenges, validating & scoring answers by `schema/scoring.md`, shipping the reference baseline, and comparing scorecards in CLI & browser | Run external RCA tools inside the scorer process (`SC-005`), import `rootplant/` generator code (`SC-010`), import any vendor's RCA code, or invent scoring rules outside `schema/scoring.md` (`SC-001`, `RF-001`) |
| **`adapters/`** | Separate programs/scripts that read blind challenges, run a library or observability product, and write `answer.schema.json` files | Read `ground-truth.json`, `scenario.yaml`, `manifest.json`, `index.json`, or fault-revealing filenames (`CLI-003`, `AD-001`) |

### 1.2 Non-Goals

- **Not a root-cause engine.** Apart from the transparent zero-parameter reference baseline (`SC-007`), Rootproof does not compete with the tools it evaluates.
- **Not a hosted service.** No accounts, no cloud backend, no telemetry collection, and no AI/LLM calls inside Rootproof.
- **Not a trace waterfall viewer.** Detailed span-level waterfall browsing belongs to **Rootgarden**; Rootproof displays scorecard figures, split matrices, case-level suspect summaries, and `"Open in Rootgarden"` links (`RF-007`).
- **No commercial competitor comparisons in the repository.** Per [`AGENTS.md`](../AGENTS.md), no other company's commercial product is named or shipped in public repository snapshots. Open-source libraries under permissive licences (such as `DoWhy` and `causal-learn`) MAY be adapted in `adapters/`; users evaluate commercial observability products locally on their own machines.

---

## 2. Actors, Data Classification & Trust Boundaries

| Actor / Channel | Role | Trust Level | Mandatory Deterministic Controls |
|---|---|---|---|
| Maintainer / Local User | Runs `rootproof` CLI or static browser app | Trusted operator | Explicit CLI flags; no interactive prompts (`CLI-017`) |
| Bundle Archive (`.zip`) & `index.json` | Challenge telemetry + sequestered answer key | **Untrusted archive bytes** until verified | Cap archive size (`<= 100 MB` CLI, `<= 50 MB` browser), entry count (`<= 2,000`), uncompressed ratio (`<= 25x`), reject `..` / absolute paths (zip-slip), verify every `manifest.json` SHA-256 & byte length before reading `ground-truth.json` (`SC-003`) |
| Tool / Adapter Answer (`*.json`, `answers.zip`) | Candidate suspects, reasons, error strings | **Untrusted data** | Precompiled Ajv validation against `schema/answer.schema.json`; render all strings (`tool.name`, `component`, `reason`, `error`) strictly via DOM `textContent` (`PRF-SEC-001`, zero `innerHTML`) |
| External Adapter Process (`python`, `cli`, `http`) | Runs third-party library or observability product | **Untrusted isolated process** | Receives **only** blind directory/payload from `rootproof prepare`; separate OS process from `rootproof score` (`SC-005`); hard wall-clock timeout (default `30_000 ms` per bundle); loopback-only HTTP by default (`127.0.0.1` / `localhost`) |
| Static Schemas (`schema/*.json`) | Validation contracts | Authoritative | Precompiled at build time (`scripts/compile-schemas.mjs`) so browser CSP needs no `'unsafe-eval'` |

| ID | Requirement |
|---|---|
| PRF-SEC-001 | Browser code MUST NOT use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, or `new Function`. |
| PRF-SEC-002 | Browser code and styles MUST NOT load scripts, fonts, images, or stylesheets from any external server, and MUST NOT use `data:` URLs in CSS or HTML. |
| PRF-SEC-003 | The browser app MUST send zero network requests (`connect-src 'self'`), operating offline in a dedicated Web Worker once loaded (`RF-009`). |
| PRF-SEC-004 | ZIP extraction in both CLI and browser MUST reject path traversal (`..`, leading `/`, drive letters), symlinks, > 2,000 entries, or > 25x compression ratio with error code `invalid_archive`. |
| PRF-SEC-005 | `rootproof score` MUST NOT spawn child processes, import external adapters, or open network sockets (`SC-005`, `CLI-018`). |

---

## 3. Blindness Gate & Dual Input Projections

Observability products and DoWhy-style causal libraries consume fundamentally different shapes of input:
- **Observability products & OTel-native engines** (including Ordinance's *The Examiner*) ingest raw OpenTelemetry JSON Lines (`traces.otlp.json`, `logs.otlp.json`, `metrics.otlp.json`).
- **Causal & statistical libraries** (`DoWhy GCM`, `causal-learn` PC-Stable, `BARO`) operate on a per-case tabular variable matrix $X$ with target vector $y$, optionally accompanied by a structural graph $G$.

`rootproof prepare` bridges both worlds fairly and deterministically while enforcing strict blindness (`CLI-003`, `AD-001`, `AD-004`).

### 3.1 Blind Folder Layout (`rootproof prepare`)

Given a bundle folder (or single bundle `.zip`), `rootproof prepare --bundles <in> --projection <otlp|tabular|both> --out <blind-dir>` verifies every bundle (`SC-003`) and writes:

```text
<blind-dir>/
  blind-index.json
  cases/
    <bundle_id>/
      query.json
      traces.otlp.json          # when projection is otlp or both
      logs.otlp.json            # when present in bundle and projection includes otlp
      metrics.otlp.json         # when present in bundle and projection includes otlp
      tabular.json              # when projection is tabular or both
```

| ID | Requirement |
|---|---|
| PRF-BLD-001 | Each case directory MUST be named strictly by the bundle's 12-hex-digit `bundle_id` (`^[0-9a-f]{12}$`). No filename, folder name, or JSON field inside `<blind-dir>` MAY contain `scenario_name`, `fault_type`, `negative`, `decoys`, `root_cause`, `chain`, or `affected_trace_ids`. |
| PRF-BLD-002 | `rootproof prepare` MUST refuse to prepare any bundle whose `manifest.json` says `annotation_mode: "annotated"` unless `--allow-annotated` is explicitly passed for debugging; a blind evaluation requires `annotation_mode: "blind"`. |
| PRF-BLD-003 | `cases/<bundle_id>/query.json` MUST contain exact keys `{ "blind_version": "0.1", "bundle_id": "<12hex>", "target_outcome": "<string>", "projection": "otlp" | "tabular" | "both" }` and nothing else. |
| PRF-BLD-004 | `blind-index.json` MUST list `{ "blind_version": "0.1", "projection": "...", "cases": [{ "bundle_id": "...", "target_outcome": "...", "flow_traces": <int>, "has_logs": <bool>, "has_metrics": <bool> }] }` sorted lexicographically by `bundle_id` (so even the original file order in `index.json` cannot leak fault grouping!). |

### 3.2 Deterministic Tabular & OTel-DAG Extraction (`tabular.json`)

When `--projection` is `tabular` or `both`, `rootproof prepare` converts `traces.otlp.json` into a blind tabular representation so every Python or statistical adapter sees the exact same deterministic table (`adapters-spec.md` Open Question 4):

1. **Trace Partitioning:**
   - Parse each line of `traces.otlp.json` (`ExportTraceServiceRequest`).
   - Resolve each span's **canonical component identifier** (`spanComponent`):
     1. Span attribute `ordinance.agent.id` if present; else
     2. If `gen_ai.tool.name` is present: `tool:<gen_ai.tool.name>`; else
     3. If `gen_ai.agent.name` is present: `agent:<gen_ai.agent.name>`; else
     4. Span `name` prefix before `.` or `/` if it matches a known component pattern, falling back to resource `service.name`.
   - Separate **sync traces** (traces whose spans have outbound `SpanLink` references from other traces or whose root span has no outcome variable and is linked to by flow spans) from **flow traces** (sorted deterministically by `(rootSpan.startTimeUnixNano, traceId)`).
2. **Exclusive Self-Duration (`own_duration_ms`):**
   - For every span $s$ with interval $[t_{\text{start}}, t_{\text{end}}]$ in milliseconds (`Number(BigInt(endNano) - BigInt(startNano)) / 1e6`):
   - Collect direct child spans $c$ of $s$ in the same trace, clamp each child interval to $[\max(t_{\text{start}}, c_{\text{start}}), \min(t_{\text{end}}, c_{\text{end}})]$, merge overlapping child intervals, and compute:
     $$\text{own\_duration\_ms}(s) = \max\bigl(0,\; (t_{\text{end}} - t_{\text{start}}) - \sum [\text{merged child intervals}]\bigr)$$
   - This prevents an enclosing parent/orchestrator span from masking a slow downstream tool span.
3. **Columns (`columns[]`):**
   - One row per flow trace ($N = \text{flow\_traces.length}$).
   - For each component $C$ appearing in flow traces (or linked sync spans read by a flow trace via `SpanLink`):
     - `<C>.own_duration_ms` (`kind: "numeric"`): sum of `own_duration_ms` for component $C$ in that flow (or the linked sync span's `own_duration_ms`), `null` if $C$ did not run.
     - `<C>.error` (`kind: "binary"`): `1` if any span of $C$ in that flow (or linked sync span) has OTLP `status.code === 2` (`STATUS_CODE_ERROR`), `0` if $C$ ran without error, `null` if $C$ did not run.
     - `<C>.present` (`kind: "binary"`): `1` if $C$ ran in that flow, `0` otherwise.
     - For every scalar span attribute `k` on spans of $C$ (excluding high-cardinality IDs: `*.id`, `*trace_id*`, `*span_id*`, `rootplant.bundle.id`, timestamps, and hashes matching `^[0-9a-f]{16,64}$`):
       - Numeric/boolean attributes → `<C>.<k>` (`numeric` or `binary`, `true -> 1, false -> 0`).
       - Categorical string attributes (with `<= 16` distinct values across the bundle) → `<C>.<k>=<val>` one-hot `binary` indicator columns (`1`, `0`, or `null` when $C$ absent) plus raw string column in `categorical_columns`.
4. **Target Vector (`y`):**
   - Parse `target_outcome` (`<component_or_prefix>.<attr>=<val>` or `<attr>=<val>`).
   - Match the corresponding indicator/attribute column; produce `y: (0 | 1 | number | null)[]` of length $N$ and `outcome_component: string`.
5. **Telemetry Call & Link Topology (`otel_dag`):**
   - Directed causal propagation edges `[cause_component, effect_component]` observed in telemetry (never from `ground-truth.json`):
     - **Callee → Caller:** If parent span $p$ calls child span $c$ ($c.\text{component} \neq p.\text{component}$), add edge `[c.component, p.component]` (a called tool's output and latency propagate back into its caller).
     - **Earlier Sibling → Later Sibling:** Under the same parent span, if sibling $a$ ends at or before sibling $b$ starts ($a.\text{endNano} \le b.\text{startNano}$ and $a.\text{component} \neq b.\text{component}$), add `[a.component, b.component]`.
     - **Linked Sync Span → Reader Flow Span:** If flow span $r$ holds an OTLP `SpanLink` to span $l$ ($l.\text{component} \neq r.\text{component}$), add `[l.component, r.component]`.
   - Break any cycles by topological average completion order relative to trace start so `otel_dag.edges` is strictly acyclic (a valid DAG for `DoWhy GCM`).
   - Graph-free adapters (such as `causal-learn` PC-Stable) MUST ignore `otel_dag` and record `"prior_mode": "graph_free"` in `tool.settings`; graph-assisted adapters (such as `DoWhy GCM`) record `"prior_mode": "otel_dag"`.

---

## 4. Normative Schemas (`schema/`)

Rootproof uses two schemas in `schema/`:
1. **[`schema/answer.schema.json`](../schema/answer.schema.json) (existing, v0.1):** Unchanged. Every adapter and the built-in baseline MUST emit answers valid against it.
2. **`schema/scorecard.schema.json` (new, v0.1):** Formalizes [`schema/scoring.md`](../schema/scoring.md) §7 so both the CLI, the Rootproof browser app (`RF-001`), and third-party tools validate scorecards mechanically.

### 4.1 `schema/scorecard.schema.json` (v0.1 — Verbatim Contract)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://rootplant.ordinance.eu/schemas/rootplant/v1/scorecard.schema.json",
  "title": "Rootlab Scorecard",
  "description": "Deterministic evaluation of one root-cause tool on one set of bundles, produced according to schema/scoring.md v0.1.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "scoring_version",
    "answer_version",
    "tool",
    "scorer",
    "bundles_provenance",
    "dataset",
    "totals"
  ],
  "properties": {
    "scoring_version": { "const": "0.1" },
    "answer_version": { "const": "0.1" },
    "tool": {
      "type": "object",
      "additionalProperties": false,
      "required": ["name", "version"],
      "properties": {
        "name": { "type": "string", "minLength": 1, "maxLength": 100 },
        "version": { "type": "string", "minLength": 1, "maxLength": 100 },
        "settings": { "type": "object" }
      }
    },
    "adapter": {
      "anyOf": [
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["name", "version"],
          "properties": {
            "name": { "type": "string", "minLength": 1, "maxLength": 100 },
            "version": { "type": "string", "minLength": 1, "maxLength": 100 },
            "settings": { "type": "object" }
          }
        },
        { "type": "null" }
      ]
    },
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
          "description": "SHA-256 over sorted '<bundle_id>:<manifest_sha256>\\n' lines across all scored bundles, uniquely identifying the exact set of bundles."
        },
        "generator_versions": {
          "type": "array",
          "items": { "type": "string" },
          "uniqueItems": true
        },
        "index_version": { "type": ["string", "null"] },
        "index_tool_version": { "type": ["string", "null"] },
        "index_args": {
          "anyOf": [
            { "type": "array", "items": { "type": "string" } },
            { "type": "null" }
          ]
        }
      }
    },
    "dataset": {
      "type": "object",
      "additionalProperties": false,
      "required": ["name", "kind", "fair_test_assumed"],
      "properties": {
        "name": { "type": ["string", "null"] },
        "kind": { "type": "string", "enum": ["public", "private", "held-out"] },
        "fair_test_assumed": { "const": true }
      }
    },
    "unseen_faults": {
      "anyOf": [
        { "type": "array", "items": { "type": "string" }, "uniqueItems": true },
        { "type": "null" }
      ]
    },
    "totals": { "$ref": "#/$defs/SplitFigures" },
    "splits": {
      "type": "object",
      "additionalProperties": false,
      "required": ["by_template", "by_fault_type", "by_path_length", "by_size", "by_noise"],
      "properties": {
        "by_template": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
        "by_fault_type": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
        "by_path_length": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
        "by_size": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
        "by_noise": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } },
        "by_unseen": { "type": "object", "additionalProperties": { "$ref": "#/$defs/SplitFigures" } }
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
          "kind": { "type": "string", "enum": ["with_cause", "negative_control"] },
          "negative_arm": { "type": ["string", "null"] },
          "rank": { "type": ["integer", "null"], "minimum": 1 },
          "service_rank": { "type": ["integer", "null"], "minimum": 1 },
          "first_suspect": {
            "type": "string",
            "enum": ["cause", "cause_service", "path", "decoy", "other", "nothing_found", "error"]
          }
        }
      }
    }
  },
  "if": {
    "properties": {
      "dataset": {
        "type": "object",
        "properties": { "kind": { "const": "held-out" } },
        "required": ["kind"]
      }
    },
    "required": ["dataset"]
  },
  "then": {
    "properties": {
      "splits": false,
      "rows": false,
      "issues": false,
      "unseen_faults": false
    }
  },
  "else": {
    "required": ["splits", "issues", "rows"]
  },
  "$defs": {
    "ShareFigure": {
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
    "NegativeArmFigures": {
      "type": "object",
      "additionalProperties": false,
      "required": ["n", "false_alarms", "error"],
      "properties": {
        "n": { "type": "integer", "minimum": 0 },
        "false_alarms": { "$ref": "#/$defs/ShareFigure" },
        "error": { "$ref": "#/$defs/ShareFigure" }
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
          "required": [
            "n",
            "ac_at_1",
            "ac_at_3",
            "mrr",
            "service_ac_at_1",
            "service_ac_at_3",
            "service_mrr",
            "on_the_path",
            "misled",
            "other",
            "nothing_found",
            "error"
          ],
          "properties": {
            "n": { "type": "integer", "minimum": 0 },
            "ac_at_1": { "$ref": "#/$defs/ShareFigure" },
            "ac_at_3": { "$ref": "#/$defs/ShareFigure" },
            "mrr": { "type": ["number", "null"], "minimum": 0, "maximum": 1 },
            "service_ac_at_1": { "$ref": "#/$defs/ShareFigure" },
            "service_ac_at_3": { "$ref": "#/$defs/ShareFigure" },
            "service_mrr": { "type": ["number", "null"], "minimum": 0, "maximum": 1 },
            "on_the_path": { "$ref": "#/$defs/ShareFigure" },
            "misled": { "$ref": "#/$defs/ShareFigure" },
            "other": { "$ref": "#/$defs/ShareFigure" },
            "nothing_found": { "$ref": "#/$defs/ShareFigure" },
            "error": { "$ref": "#/$defs/ShareFigure" }
          }
        },
        "negative_controls": {
          "type": "object",
          "additionalProperties": false,
          "required": ["all", "by_arm"],
          "properties": {
            "all": { "$ref": "#/$defs/NegativeArmFigures" },
            "by_arm": {
              "type": "object",
              "additionalProperties": { "$ref": "#/$defs/NegativeArmFigures" }
            }
          }
        }
      }
    }
  }
}
```

---

## 5. Exact Scoring Mathematics (`src/core/scorer.ts`)

`src/core/scorer.ts` MUST implement [`schema/scoring.md`](../schema/scoring.md) v0.1 with zero deviation (`SC-001`, `SC-004`):

1. **Bundle Verification First (`SC-003`):**
   - For every `.zip` bundle in `<bundles>`:
     - Parse `manifest.json`. Verify `manifest.files` exists and every archive entry (except `manifest.json`) is listed in `manifest.files`, and every listed file exists in the archive with exact `bytes` and `sha256`.
     - If `index.json` is present in `<bundles>`, verify `index_version` starts with `"1."` (`CLI-053`), verify every entry in `index.json.bundles` exists on disk with exact `bytes` and `sha256`, and verify no extra `.zip` files exist in `<bundles>`.
     - Any mismatch aborts scoring immediately with exit code `1` and error code `invalid_bundle`.
2. **Answer Ingestion & Grouping (`scoring.md` §1):**
   - Read every `.json` file in `<answers>` (or entries inside `<answers>.zip`).
   - Validate against `schema/answer.schema.json` (precompiled Ajv).
   - If invalid JSON or schema-invalid: record in `issues.invalid_answers` (`{ file, bundle_id: raw?.bundle_id ?? null, reason }`); if `raw?.bundle_id` matches a known bundle in `<bundles>`, that bundle is scored as `status: "error"` (unless another valid file already answered it—see duplicate check).
   - **Duplicate `bundle_id`:** If two files in `<answers>` carry the same `bundle_id`, abort scoring with exit code `1` and error code `duplicate_answer` (`scoring.md` §1).
   - **Mixed tools:** Across all schema-valid answers whose `bundle_id` is in `<bundles>`, verify `(tool.name, tool.version)` (and `(adapter.name, adapter.version)` when present) are identical. If two answers come from different tools or versions, abort with exit code `1` and error code `mixed_tools` (`scoring.md` §1: *"one scorecard measures one tool"*).
   - **Target mismatch:** If a schema-valid answer's `target_outcome !== truth.target_outcome`, record in `issues.invalid_answers` and treat that bundle's answer as `status: "error"`.
   - **Extra answers:** If a valid answer's `bundle_id` is not in `<bundles>`, add its relative filename to `issues.ignored_extra_answers` and ignore it.
   - **Missing answers:** Any bundle in `<bundles>` with no valid answer has its filename added to `issues.missing_answers` and is scored as `status: "error"`.
3. **Name Normalisation (`scoring.md` §3):**
   ```ts
   export function normaliseName(raw: string): string {
     return raw.trim().toLowerCase().replace(/-/g, '_');
   }
   ```
   - Build the four priority sets for a `with_cause` bundle (`truth.root_cause !== null && truth.inert !== true`):
     1. `causeSet`: `normaliseName(truth.root_cause.origin)`, plus if `truth.root_cause.origin.includes(':')`, `normaliseName(truth.root_cause.origin.split(':').slice(1).join(':'))`.
     2. `causeServiceSet`: `truth.root_cause.service ? [normaliseName(truth.root_cause.service)] : []` (excluding any name already in `causeSet`).
     3. `pathSet`: for each hop of `truth.chain`, normalised `hop.agent`, `hop.step`, and `hop.service` (where defined, excluding names in earlier sets).
     4. `decoySet`: for each decoy of `truth.decoys`, normalised `decoy.service` and `decoy.decoy_id` (where defined, excluding names in earlier sets).
   - Classification of any suspect component $c$: first matching set in `[cause, cause_service, path, decoy]`, else `"other"`.
4. **Rank & First Suspect (`scoring.md` §4):**
   - When `answer.status === "found"` (where `suspects.length >= 1` holds by schema):
     - `rank`: 1-based index of the first suspect in `answer.suspects` whose normalised `component` is in `causeSet`, or `null` if none.
     - `service_rank`: 1-based index of the first suspect whose normalised `component` is in `causeSet ∪ causeServiceSet`, or `null` if none.
     - `first_suspect`: class of `answer.suspects[0].component` (`"cause" | "cause_service" | "path" | "decoy" | "other"`).
   - When `answer.status === "nothing_found"` or `"error"`:
     - `rank = null`, `service_rank = null`, `first_suspect = answer.status`.
5. **Wilson 95 % Confidence Interval & Rounding (`scoring.md` §5 & §7):**
   - Over $n$ bundles: if $n = 0$, every `ShareFigure` is `null` and `mrr` is `null` (*"A figure over no bundles is empty, never 0"*).
   - For count $k \in \{0, \dots, n\}$ with $n \ge 1$, using $z = 1.959963984540054$ ($\Phi^{-1}(0.975)$):
     $$\hat{p} = \frac{k}{n}, \quad \text{denom} = 1 + \frac{z^2}{n}, \quad \text{center} = \frac{\hat{p} + \frac{z^2}{2n}}{\text{denom}}, \quad \text{half} = \frac{z \sqrt{\frac{\hat{p}(1-\hat{p})}{n} + \frac{z^2}{4n^2}}}{\text{denom}}$$
     $$\text{low} = \max(0, \text{round4}(\text{center} - \text{half})), \quad \text{high} = \min(1, \text{round4}(\text{center} + \text{half}))$$
   - Every floating-point share (`share`, `wilson_95[0]`, `wilson_95[1]`, `mrr`, `service_mrr`) MUST be rounded to **4 decimal places** (`Math.round((x + Number.EPSILON) * 10000) / 10000`) (`scoring.md` §7).
6. **Splits & Held-Out Redaction (`scoring.md` §6–§7):**
   - Keys in every split object (`by_template`, `by_fault_type`, `by_path_length`, `by_size`, `by_noise`, `by_unseen`) MUST be sorted lexicographically (`by_path_length` and `by_size` sorted numerically as stringified integers `"1"`, `"10"`, `"60"`, `"200"`, `"800"`).
   - `noise` split key is `"noisy"` when `scenario.yaml` has `realism` with any numeric property `> 0`, else `"clean"`.
   - `rows` are sorted lexicographically by `(file, bundle_id)`.
   - When `--held-out` (`dataset.kind === "held-out"`), `splits`, `rows`, `issues`, and `unseen_faults` MUST be omitted completely so zero bundle names or fault types appear (`SC-006`).

---

## 6. Reference Baseline & Isolated Adapter Suite

### 6.1 Built-In Zero-Parameter Reference Baseline (`SC-007`)

Rootproof ships one built-in baseline (`rootproof baseline --blind <blind-dir> --out <answers-dir>`):
- **Tool identity:** `{ "name": "rootproof-baseline-rank-corr", "version": "<rootproof git version>", "settings": { "method": "spearman_abs_max", "min_flow_traces": 10, "alpha_fdr": 0.10, "prior_mode": "graph_free" } }`.
- **Strict blindness:** Reads **only** `<blind-dir>` produced by `rootproof prepare` (`traces.otlp.json` or `tabular.json` + `query.json`). It never accepts a raw bundle folder containing `ground-truth.json`.
- **Algorithm:**
  1. If flow trace count $N < 10$ or target outcome $y$ is constant (zero variance): emit `status: "nothing_found"`, `suspects: []`.
  2. For every candidate variable column $x_j$ belonging to a component $C \neq \text{outcome\_component}$ with $\ge 10$ non-null paired observations and non-zero variance:
     - Compute exact tie-adjusted Spearman rank correlation $\rho_j$ and two-sided asymptotic $t$-distribution $p$-value ($t = \rho \sqrt{(n-2)/(1-\rho^2)}$).
  3. Apply Benjamini-Hochberg FDR across all tested columns. Keep columns with $q_j \le 0.10$.
  4. Group surviving columns by `component`, taking each component's strongest $|\rho_j|$ (breaking ties by smaller $q_j$, then lexicographical component name).
  5. If no component survives $q \le 0.10$, emit `status: "nothing_found"`, `suspects: []`; otherwise emit `status: "found"` with ranked `suspects` (`component`, `score: round4(absRho)`, `attribute`, `reason`).

### 6.2 Reference External Adapters (`adapters/`)

To satisfy `SC-005` (*the scorer and the tool never run in the same process*) and `AD-001..007`, adapters live under `adapters/` as standalone scripts that consume `<blind-dir>` and write `<answers-dir>/<bundle_id>.answer.json`:

| Adapter | Runtime | Input Read | What It Wraps | `tool.settings.prior_mode` |
|---|---|---|---|---|
| `adapters/python/run_adapter.py --method dowhy-gcm` | Python 3.11+ (`dowhy`, `networkx`, `pandas`, `scipy`) | `tabular.json` + `query.json` | Fits `dowhy.gcm.StructuralCausalModel` over `otel_dag`, scores upstream components via mechanism anomaly / distribution attribution, fixed `seed` (`AD-006`) | `"otel_dag"` |
| `adapters/python/run_adapter.py --method causallearn-pc` | Python 3.11+ (`causal-learn`, `numpy`, `scipy`) | `tabular.json` (ignores `otel_dag`!) + `query.json` | Runs `causal-learn` PC-Stable (`fisherz`, `alpha=0.05`, `depth=3`), ranks components connected to `target_outcome` by edge strength | `"graph_free"` |
| `adapters/python/run_adapter.py --method baro-scipy` | Python 3.11+ (`scipy`, `numpy`) | `tabular.json` + `query.json` | Non-parametric 2-sample Kolmogorov-Smirnov / Mann-Whitney U / Fisher's Exact between affected ($y=1$) and healthy ($y=0$) flows across `otel_dag` ancestors + BH-FDR (`q <= 0.05`) | `"otel_dag"` |
| `adapters/python/run_adapter.py --plugin <file.py>:<fn>` | Python 3.11+ | `tabular.json` or `traces.otlp.json` | Calls user function `fn(case_dir, query) -> dict` and validates the returned `answer.schema.json` payload (lets researchers plug in `PyWhy`, `EconML`, `PRIM`, etc. in 25 lines) | user-declared |
| `adapters/node/cli-adapter.mjs` | Node.js 22+ | `traces.otlp.json` + `query.json` | Invokes any external CLI binary/command template (e.g. an observability tool CLI or Ordinance's `examiner` CLI) per case in an isolated temp folder with `--timeout-ms` (`AD-003`) | `"raw_otlp"` |
| `adapters/node/http-adapter.mjs` | Node.js 22+ | `traces.otlp.json` + `query.json` | POSTs `{ bundle_id, target_outcome, traces_otlp_jsonl }` to a local HTTP endpoint (`http://127.0.0.1:<port>/...` by default; `--allow-remote` required for non-loopback) and maps or validates the `answer.schema.json` response | `"raw_otlp"` |

| ID | Requirement |
|---|---|
| AD-008 | Every adapter MUST catch timeouts, non-zero exit codes, HTTP 4xx/5xx responses, and exceptions on a single case and write a valid `answer.schema.json` file with `"status": "error"` and `"error": "<concise diagnostic>"` (`AD-003`), never `"nothing_found"` and never aborting the remaining cases in `<blind-dir>`. |
| AD-009 | Every adapter MUST record exact library/product version (`importlib.metadata.version(...)` in Python, `--version` or user flag `--tool-version` for CLI/HTTP) in `tool.version` and its own version in `adapter.version` (`AD-002`). |

---

## 7. `rootproof` Command-Line Interface (`PRF-CLI-*`)

`rootproof` follows every rule of [`rootplant/specs/cli-conventions.md`](../rootplant/specs/cli-conventions.md) (`CLI-001..053`):
- Shape: `rootproof <verb> [flags]` (`--flag value` and `--flag=value`, comma-separated lists, `-h`/`--help`, `--version`, `--json`, `--quiet`, `--force`).
- Interactive TTY `--help` prints the CRT Field Unit banner (`ROOTPROOF` in phosphor colors, suppressed when `--json`, piped, or `NO_COLOR` is set, matching Rootplant `RP-CLI-040`).
- Exit codes: `0` success, `2` bad CLI/input before work (`unknown_flag`, `missing_flag`, `exists`, `not_found`), `1` validation/scoring failure (`invalid_bundle`, `invalid_answer`, `invalid_scorecard`, `duplicate_answer`, `mixed_tools`, `incompatible_scorecards`).

### 7.1 Verbs & Flags

| Verb | Purpose | Flags | Output |
|---|---|---|---|
| `rootproof list <kind>` | Lists `metrics`, `splits`, or `baselines` (`CLI-016`) | `--json` | Plain table or `{ tool, version, command: "list", ok: true, items: [...] }` |
| `rootproof prepare` | Verifies bundles and writes a blind challenge folder (`§3.1`) | `--bundles <path>` (folder or `.zip`), `--projection <otlp\|tabular\|both>` (default `both`), `--allow-annotated`, `--out <dir>`, `--force`, `--json`, `--quiet` | Writes `<out>/blind-index.json` + `<out>/cases/<bundle_id>/*` atomically (`CLI-042`) |
| `rootproof baseline` | Runs the built-in zero-parameter correlation baseline (`§6.1`) on a blind folder | `--blind <dir>`, `--out <answers-dir>`, `--force`, `--json`, `--quiet` | Writes `<out>/<bundle_id>.answer.json` for every case in `blind-index.json` |
| `rootproof score` | Applies `schema/scoring.md` v0.1 to bundles + answers (`SC-001..006`) | `--bundles <dir>`, `--answers <path>` (folder or `.zip`), `--set <name>`, `--kind <public\|private\|held-out>` (default `public`), `--unseen <fault,fault>`, `--held-out` (alias for `--kind held-out`), `--out <dir>`, `--force`, `--json`, `--quiet` | Writes `<out>/scorecard.json` and `<out>/scorecard.md` atomically |
| `rootproof compare` | Compares 2+ `scorecard.json` files on the same bundle set (`RF-001..006`) | `--scorecards <p1,p2,...>`, `--out <dir>`, `--force`, `--json`, `--quiet` | Verifies matching `scoring_version` and `bundles_provenance.bundles_sha256`; writes `<out>/comparison.json` and `<out>/comparison.md` |
| `rootproof validate` | Validates an answer file/folder or scorecard JSON against `schema/` | `<path>`, `--kind <answer\|scorecard\|auto>` (default `auto`), `--json`, `--quiet` | Exit `0` when valid, `1` (`validation_failed`) with JSON pointer & rule when invalid |

*(Like Rootplant `RP-CLI-009`, `npm run build:cli` in `rootproof/` bundles `dist-cli/rootproof.mjs` as a single self-contained Node.js 22+ file carrying its Git version and third-party licence notices.)*

---

## 8. Field Unit Web Workbench (`rootproof/` Browser App)

The Rootproof web application (`http://127.0.0.1:4580` in dev/preview, static `dist/` in production) is a **purely client-side static application** (`SC-008`, `RF-009`) built with TypeScript, Vite, and a dedicated Web Worker (`src/worker/rootproof.worker.ts`), importing [`../design-system/tokens.css`](../design-system/tokens.css) and [`../design-system/field-unit.css`](../design-system/field-unit.css).

### 8.1 Statistical Honesty & Non-Ranking Rule (`vision.md` & `RF-003`)

| ID | Requirement |
|---|---|
| RF-010 | Every share figure in charts and tables MUST display its fraction (`k/n` or `n`), share (`0.00` or `%`), and 95 % Wilson interval (`[low, high]`). |
| RF-011 | **No false rankings (`RF-003`).** Two tools whose 95 % Wilson intervals on a metric overlap (`a.wilson_95[0] <= b.wilson_95[1] && b.wilson_95[0] <= a.wilson_95[1]`) MUST NOT receive ordinal rank numbers (`#1`, `#2`) or "winner" badges. Instead, the Leaderboard groups tools into **Statistical Tiers** (connected interval bands where tools with overlapping intervals share a tier, sorted alphabetically or by interval midpoint with an explicit `intervals overlap` indicator). |
| RF-012 | The app MUST refuse to overlay or compare two scorecards whose `scoring_version` differs (`RF-001`) or whose `bundles_provenance.bundles_sha256` differs (`RF-002`), displaying a clear diagnostic banner naming the mismatch. |
| RF-013 | When a loaded scorecard has `dataset.kind === "held-out"`, Views `02 Splits` and `03 Cases` MUST be disabled for that scorecard (`RF-008`), showing only the overall totals of View `01`. |

### 8.2 Layout & Five Hardware-Panel Views

- **Masthead:** `ROOTPROOF` wordmark · subtitle *Open evaluation workbench for root-cause analysis* · Provenance strip showing active Dataset name, `bundle_count`, `bundles_sha256` (first 12 hex), `scoring_version`, Rootplant generator version(s), **Baseline selector**, **Rootgarden URL setting** (optional local/hosted URL stored in `localStorage['rootproof.rootgarden.url']`), **About**, and **Help**.
- **Footer:** `Rootproof <version> · Local browser scorer & scorecard comparator` · `Visit Rootlab at GitHub` (`https://github.com/otrobonita/rootlab`) · `About Rootproof`.
- **WAI-ARIA Tablist (`role="tablist"`, Left/Right/Home/End keyboard navigation, `< 1200 px` responsive single-column List View down to `390 px`):**

1. **`01 Summary & Intervals` (Overview)**
   - **Recessed CRT Confidence-Interval Stage:** Horizontal phosphor interval bars for every loaded scorecard on the primary metrics (`AC@1`, `AC@3`, `Service AC@1`, and `False alarms` on negative controls). Each bar draws the 95 % Wilson interval `[low, high]` as a glowing bracket and the observed share as a center pip, alongside the reference baseline's vertical band (`RF-005`).
   - **Totals Ledger Table:** Columns for `Tool` (`name` + `version`), `Prior / Adapter` (`adapter.name`, `prior_mode`), `AC@1 [95% CI]`, `AC@3 [95% CI]`, `MRR`, `Service AC@1 [95% CI]`, `How It Goes Wrong` (`On path` / `Misled by decoy` / `Other` / `Nothing found` / `Error`), and `Negative Controls: False Alarms [95% CI]` (overall and per arm `inert`, `shuffled`).
2. **`02 Splits Matrix` (`scoring.md` §6, `RF-004`)**
   - Detented selector switching across the 6 normative splits: **By Fault Type**, **By Template**, **By Path Length**, **By Trace Size**, **Clean vs. Noisy**, and **Seen vs. Unseen** (shown whenever any loaded scorecard carries `unseen_faults`).
   - Side-by-side matrix showing `share`, `k/n`, and interval width per tool, highlighting cells where a tool is significantly above or below the selected baseline (non-overlapping 95 % Wilson intervals only!).
3. **`03 Version History` (`RF-006`)**
   - Filters loaded scorecards sharing the same `tool.name` across multiple `tool.version` releases on the same `bundles_sha256`, plotting version-over-version progression on `AC@1`, `Misled (Decoy)`, and `False alarms` with delta indicators.
4. **`04 Case & Answer Ledger` (`RF-007`)**
   - Per-bundle comparison table across loaded public/private scorecards (`rows[]`): filter by `template`, `kind` (`with_cause` vs `negative_control`), disagreement (cases where Tool A found `cause` and Tool B was `misled` by a decoy), or `first_suspect` class.
   - Clicking any row expands each tool's rank, service rank, and first-suspect class—and provides an **"Open in Rootgarden"** link (`<rootgarden_url>?bundle_id=<bundle_id>`) (`RF-007`).
5. **`05 Load & Browser Scorer` (`SC-008`, `RF-009`)**
   - **Load Scorecards:** Drag-and-drop or file-pick one or more `scorecard.json` files to compare immediately in Views `01–04`, or export the active comparison as `.md` / `.json`.
   - **Score in Browser (Web Worker):** Select a folder/archive of Rootplant bundles + a folder/archive of `answer.schema.json` files (or click **Run Built-In Correlation Baseline in Worker**), run `SC-003` manifest SHA-256 verification and `scoring.md` scoring locally inside `rootproof.worker.ts`, add the resulting scorecard to the active comparison, and download `scorecard.json` and `scorecard.md`.

### 8.3 Browser Storage Contract (`SECURITY.md` Sync Rule)

Only functional UI preferences are stored in the browser (`0` personal data, enforced by `scripts/check.mjs` rule `storage-documented`):
- `localStorage['rootproof.about.hidden']`
- `sessionStorage['rootproof.about.shownThisSession']`
- `localStorage['rootproof.rootgarden.url']` (validated to allow only `http://127.0.0.1:*`, `http://localhost:*`, or `https://*.ordinance.eu`)
- `CacheStorage['rootproof-shell-<version>']` (offline service worker `public/sw.js`)

---

## 9. Exact Package Layout (`rootproof/` & `adapters/`)

```text
schema/
  answer.schema.json                # existing v0.1
  scoring.md                        # existing v0.1
  scorecard.schema.json             # new v0.1 (§4.1)

rootproof/
  .gitattributes
  .gitignore
  .npmrc                            # ignore-scripts=true, engine-strict=true
  .nvmrc                            # 22
  AGENTS.md
  ARCHITECTURE.md
  CONTRIBUTING.md
  LICENSE                           # verbatim Apache-2.0
  NOTICE.md
  README.md
  SECURITY.md
  index.html
  package.json                      # name: "rootproof", version: "0.0.0", private: true, license: "Apache-2.0"
  package-lock.json
  security-headers.json
  tsconfig.json
  vercel.json
  vite.config.ts
  bin/
    rootproof.mjs
  public/
    favicon.svg
    sw.js
    schemas/rootplant/v1/           # synced copies of schema/*.json
  scripts/
    audit-check.mjs
    browser-tests.mjs
    build-cli.mjs
    check.mjs
    compile-schemas.mjs
    postbuild.mjs                   # dist/licenses/ + dist/sbom.cdx.json (CycloneDX 1.6)
    version.d.mts
    version.mjs
  src/
    main.ts
    core/
      version.ts
      types.ts
      sha256.ts                     # Web Crypto / node:crypto isomorphic SHA-256
      archive.ts                    # Safe fflate ZIP reader/writer with zip-bomb/slip guards (PRF-SEC-004)
      otlp.ts                       # OTLP JSONL parser & canonical component resolver (§3.2)
      tabular.ts                    # Exclusive own_duration_ms, variable table & OTel DAG extractor (§3.2)
      blind.ts                      # Blindness gate & blind-dir builder (§3.1)
      baseline.ts                   # Zero-parameter Spearman + BH-FDR reference baseline (§6.1)
      wilson.ts                     # Exact Wilson 95% interval & 4-decimal rounding (§5.5)
      scorer.ts                     # Normative schema/scoring.md v0.1 engine (§5)
      markdown.ts                   # Deterministic scorecard.md & comparison.md renderer
      compare.ts                    # Multi-scorecard compatibility check & overlap-aware tiering (§8.1)
    cli/
      args.ts
      banner.ts
      commands.ts
      generated/                    # Precompiled Ajv validators (answer, scorecard, bundle-index, ground-truth)
    worker/
      protocol.ts
      client.ts
      rootproof.worker.ts
    ui/
      dom.ts
      styles.css                    # Imports ../../design-system/tokens.css & field-unit.css
      interval-stage.ts             # SVG/Canvas CRT Wilson-interval horizon chart
      about-modal.ts
      help-modal.ts
      app.ts
  tests/
    archive-safety.test.ts
    wilson.test.ts
    name-matching.test.ts
    scorer-golden.test.ts           # 7 Golden Meta-Eval Oracle Cases (4-evaluation-plan.md)
    blind-projection.test.ts
    baseline.test.ts
    compare-intervals.test.ts
    cli.test.ts
    cli-single-file.test.ts
    ui-a11y.test.ts                 # WCAG 2.1 Level A axe-core + keyboard + non-ranking overlap tests

adapters/
  README.md
  node/
    cli-adapter.mjs
    http-adapter.mjs
  python/
    requirements.txt                # pinned exact versions: numpy, scipy, pandas, networkx, dowhy, causal-learn
    run_adapter.py                  # dowhy-gcm, causallearn-pc, baro-scipy, --plugin
    tests/
      test_adapters.py
```

---

## 10. Observable Acceptance Criteria (`GIVEN / WHEN / THEN / AND`)

| ID | Scenario | Acceptance Criterion |
|---|---|---|
| PRF-ACC-001 | **Happy-path scoring & byte determinism** | `GIVEN` a verified folder of Rootplant bundles and a matching folder of valid `answer.schema.json` files `WHEN` `rootproof score --bundles B --answers A --out S` runs twice across different timezones or line-ending settings `THEN` it exits `0` and writes `S/scorecard.json` (valid against `scorecard.schema.json`) and `S/scorecard.md` `AND` both runs produce identical SHA-256 bytes (`SC-004`, `CLI-043`). |
| PRF-ACC-002 | **Blindness gate isolation** | `GIVEN` a bundle folder whose filenames name faults (`rootplant-credit-stale_cache-200-31-*.zip`) and contain `ground-truth.json` and `index.json` `WHEN` `rootproof prepare --bundles B --projection both --out D` runs `THEN` zero files, filenames, or JSON strings inside `D` contain `stale_cache`, `ground-truth`, `decoys`, or `affected_trace_ids` `AND` every case folder is named strictly by its 12-hex `bundle_id`. |
| PRF-ACC-003 | **Tampered bundle rejection (`SC-003`)** | `GIVEN` a bundle `.zip` where 1 byte of `traces.otlp.json` was modified after `manifest.json` was written `WHEN` `rootproof score` or `rootproof prepare` runs on it `THEN` it exits `1` with error code `invalid_bundle` before reading `ground-truth.json` `AND` writes nothing under `--out`. |
| PRF-ACC-004 | **Mixed-tool refusal (`scoring.md` §1)** | `GIVEN` an answers folder where one answer reports `tool: { name: "dowhy-gcm", version: "0.14" }` and another reports `tool: { name: "baro", version: "0.1" }` `WHEN` `rootproof score` runs `THEN` it exits `1` with code `mixed_tools` and writes no scorecard. |
| PRF-ACC-005 | **Abstention vs. error vs. false alarm** | `GIVEN` a negative-control bundle (`inert` or `shuffled`) `WHEN` Tool A answers `status: "nothing_found"`, Tool B answers `status: "found"` with one suspect, and Tool C answers `status: "error"` `THEN` Tool A records `0` false alarms and `0` errors, Tool B records `1` false alarm, and Tool C records `0` false alarms and `1` error (`scoring.md` §5). |
| PRF-ACC-006 | **Held-out redaction (`SC-006`, `RF-008`)** | `GIVEN` `--held-out` (or `--kind held-out`) on `rootproof score` `WHEN` `scorecard.json` and `scorecard.md` are written and loaded in the browser app `THEN` `splits`, `rows`, `issues`, and `unseen_faults` are absent from both files `AND` the browser app disables split and per-bundle views. |
| PRF-ACC-007 | **Overlapping confidence intervals never ranked (`RF-003`)** | `GIVEN` Tool A (`AC@1 = 12/20`, 95 % Wilson `[0.3866, 0.7812]`) and Tool B (`AC@1 = 10/20`, 95 % Wilson `[0.2993, 0.7007]`) on the same bundle set `WHEN` `rootproof compare` or View `01` renders them `THEN` neither tool is labelled `#1` or ranked above the other; both appear in the same overlapping statistical tier. |
| PRF-ACC-008 | **Hostile archive & XSS payloads (`PRF-SEC-001`, `PRF-SEC-004`)** | `GIVEN` an answer JSON containing `"reason": "<img src=x onerror=alert(1)>"` or a `.zip` containing `../../evil.txt` `WHEN` validated, scored, or loaded in the browser app `THEN` the zip-slip archive is rejected with `invalid_archive`, and the HTML string in `reason` is rendered strictly as inert literal text with `0` DOM execution and `0` CSP violations. |
| PRF-ACC-009 | **Adapter timeout & missing Python graceful handling (`AD-003`)** | `GIVEN` an external CLI/HTTP/Python adapter invocation that exceeds `--timeout-ms` or crashes on one case `WHEN` the adapter runner processes `<blind-dir>` `THEN` it terminates the timed-out child process, writes a valid `answer.schema.json` with `status: "error"` and diagnostic text for that case, and completes the remaining cases. |
| PRF-ACC-010 | **Browser Web Worker offline parity (`SC-008`, `RF-009`)** | `GIVEN` the built static app running under `security-headers.json` with zero network access beyond same-origin assets `WHEN` a user drops a bundle set and answer set in View `05` `THEN` the Web Worker produces the exact byte-for-byte `scorecard.json` that `rootproof score` writes on the command line. |
