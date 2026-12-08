# Scenario Schema (`scenario.schema.json`)

This document publishes the formal **JSON Schema (Draft 2020-12)** for Rootplant's `scenario.yaml` (and its in-memory JSON representation, edited through RFC 6902 JSON Patches), satisfying **`RP-SCN-001` through `RP-SCN-040`** and **`RP-SCH-001`** in [root-plant-spec.md](root-plant-spec.md) (Draft 0.4).

Because YAML 1.2 is a superset of JSON data structures, any standard YAML loader (`yaml.safe_load` in Python, `eemeli/yaml` in TypeScript) parses `scenario.yaml` into a JSON object validated directly against `scenario.schema.json`.

---

## 1. Key Draft 0.4 Design Decisions

1. **Published `$id` Namespace (`RP-SCH-001`)**:
   - Uses `https://rootplant.ordinance.eu/schemas/rootplant/v1/scenario.schema.json`.
2. **Primary Flow Traces vs. Recurring Sync Traces (`RP-SCN-004`, `RP-SCN-006`, `RP-GEN-038`)**:
   - `size.traces` and `spans_per_trace` (`8..12`) govern **primary flow traces only** (e.g., loan applications in Old Norse Bank's [credit.yaml](credit.yaml)); small 2-span recurring shared-state sync traces (`bureau_feed_sync`, `sanctions_list_sync`, `score_model_release`, `policy_config_deploy`) are determined by template cadence and are exempt from both bounds.
   - The UI control enforces `10..5000` flow traces (`RP-SCN-004`), while `scenario.schema.json` allows `minimum: 1, maximum: 5000` (`default: 200`) so compact 5-flow-trace golden oracle bundles validate against the exact same published schema.
3. **`ordinance_profile` Switch (`RP-SCN-022`, `RP-GEN-023`)**:
   - Defaults to `false`: pure vendor-neutral OTel telemetry with zero `ordinance.*` attributes (`L2-012`). Setting `ordinance_profile: true` also emits `ordinance.agent.id`, `ordinance.unit.id`, `ordinance.input.id` and `ordinance.record.complete`.
4. **Cross-Trace `propagation_delay` (`RP-SCN-013`, `RP-GEN-017`)**:
   - Applies **only** to hops crossing from one trace into another (such as `bureau_feed_sync` → `loan_application`); steps inside a single flow trace take normal template step latency (`PT0.2S..PT4S`).
5. **Browser-Safe `seed` (`RP-SCN-020`) & `history` Audit Log (`RP-SCN-023`)**:
   - `seed` is bounded to `0..9007199254740991` (`2^53 - 1`, `Number.MAX_SAFE_INTEGER`) so `JSON.parse()` never silently rounds seeds in browser Web Workers (`RP-ARC-006`).
   - `history` records applied user RFC 6902 patches (`timestamp`, `origin`, `patch`). `origin: assistant` is accepted only for files saved before the AI assistant was removed (2026-11-15).

---

6. **Causal model (`RP-SCN-050..056`)**:
   - The optional `causal_model` states what causes what. The authoritative definition is [`schema/scenario.schema.json`](../../schema/scenario.schema.json), which the listing below predates; `defaultCreditCausalModel()` in `src/core/causal-model.ts` is the worked example.

---

## 2. Complete JSON Schema (`scenario.schema.json`)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://rootplant.ordinance.eu/schemas/rootplant/v1/scenario.schema.json",
  "title": "Rootplant Scenario Specification",
  "description": "Validates a Rootplant scenario.yaml (or JSON equivalent) parameterizing a locked industry template (Draft 0.4: RP-SCN-001..040).",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schema_version",
    "name",
    "template",
    "fault"
  ],
  "properties": {
    "schema_version": {
      "type": "string",
      "pattern": "^0\\.\\d+(\\.\\d+)?$|^1\\.\\d+\\.\\d+$",
      "description": "Scenario schema version string (RP-SCN-032)."
    },
    "name": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9_-]{1,63}$",
      "description": "Filename-safe scenario slug used in rootplant-<name>-<seed>.zip (RP-OUT-001)."
    },
    "template": {
      "type": "string",
      "enum": [
        "credit",
        "logistics",
        "healthcare",
        "energy",
        "public-sector"
      ],
      "description": "Locked industry template ID (RP-SCN-001)."
    },
    "risk_class": {
      "type": "string",
      "enum": [
        "none",
        "annex-iii-1-biometrics",
        "annex-iii-2-critical-infrastructure",
        "annex-iii-3-education",
        "annex-iii-4-employment",
        "annex-iii-5a-public-benefits",
        "annex-iii-5b-creditworthiness",
        "annex-iii-5c-insurance",
        "annex-iii-6-law-enforcement",
        "annex-iii-7-migration",
        "annex-iii-8-justice"
      ],
      "default": "annex-iii-5b-creditworthiness",
      "description": "EU AI Act Annex III high-risk category or 'none' (RP-SCN-002)."
    },
    "size": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "agents",
        "traces",
        "window"
      ],
      "properties": {
        "agents": {
          "type": "integer",
          "minimum": 3,
          "maximum": 9,
          "description": "Active agents in the template topology (RP-SCN-003)."
        },
        "traces": {
          "type": "integer",
          "minimum": 1,
          "maximum": 5000,
          "default": 200,
          "description": "Count of primary flow traces only (sync traces are exempt). UI enforces 10..5000; schema permits 1..5000 for small golden test fixtures (RP-SCN-004)."
        },
        "window": {
          "type": "string",
          "pattern": "^P(?:[1-7]D|T(?:[1-9]|[1-9]\\d|1[0-6]\\d)H(?:[0-5]?\\dM)?)$",
          "default": "PT6H",
          "description": "ISO 8601 duration between PT1H and P7D (RP-SCN-005)."
        }
      },
      "default": {
        "agents": 8,
        "traces": 200,
        "window": "PT6H"
      }
    },
    "spans_per_trace": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "min",
        "max"
      ],
      "properties": {
        "min": {
          "type": "integer",
          "minimum": 8,
          "maximum": 12
        },
        "max": {
          "type": "integer",
          "minimum": 8,
          "maximum": 12
        }
      },
      "default": {
        "min": 8,
        "max": 12
      },
      "description": "Locked outer bounds 8..12 for flow traces only; sync traces are exempt (RP-SCN-006, RP-SCN-035)."
    },
    "max_depth": {
      "type": "integer",
      "minimum": 2,
      "maximum": 6,
      "default": 4,
      "description": "Maximum span nesting depth per trace (RP-SCN-007)."
    },
    "fault": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type"
      ],
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "poisoned_data",
            "model_drift",
            "tool_timeout",
            "prompt_injection",
            "stale_cache",
            "policy_misconfig",
            "slow_dependency",
            "context_bleed",
            "duplicate_effect",
            "handoff_race",
            "lossy_handoff",
            "contract_mismatch",
            "misrouted_call",
            "crossed_fields",
            "partial_refresh",
            "short_circuit",
            "hot_swap",
            "stand_in",
            "renamed_setting",
            "silent_refusal",
            "reversed_grades",
            "complement_ratio",
            "paired_trigger",
            "clipped_answer"
          ],
          "description": "Planted root-cause archetype (RP-SCN-008)."
        },
        "origin": {
          "type": "string",
          "pattern": "^(auto|(agent|tool):[a-z][a-z0-9_]{1,63})$",
          "default": "auto",
          "description": "Template agent:<id>, tool:<id>, or 'auto' (RP-SCN-010, RP-SCN-039)."
        },
        "at": {
          "type": "string",
          "pattern": "^(auto|P(?!$)(\\d+D)?(T(?=\\d)(\\d+H)?(\\d+M)?(\\d+(?:\\.\\d+)?S)?)?)$",
          "default": "auto",
          "description": "ISO 8601 offset from time_anchor within size.window, or 'auto' (RP-SCN-009, RP-SCN-037)."
        },
        "blast_radius": {
          "type": "number",
          "minimum": 0.01,
          "maximum": 1.0,
          "default": 0.2,
          "description": "Share of flow traces after fault.at affected by the planted fault (RP-SCN-011)."
        }
      }
    },
    "path_length": {
      "type": "integer",
      "minimum": 1,
      "maximum": 6,
      "default": 3,
      "description": "Number of steps from root cause to symptom (RP-SCN-012, RP-SCN-031)."
    },
    "propagation_delay": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "min",
        "max"
      ],
      "properties": {
        "min": {
          "type": "string",
          "pattern": "^PT(?=\\d)(\\d+H)?(\\d+M)?(\\d+(?:\\.\\d+)?S)?$"
        },
        "max": {
          "type": "string",
          "pattern": "^PT(?=\\d)(\\d+H)?(\\d+M)?(\\d+(?:\\.\\d+)?S)?$"
        }
      },
      "default": {
        "min": "PT1M",
        "max": "PT10M"
      },
      "description": "ISO 8601 delay bounds applied only to hops crossing from one trace into another (RP-SCN-013, RP-GEN-017)."
    },
    "noise": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "benign_errors",
        "decoys"
      ],
      "properties": {
        "benign_errors": {
          "type": "number",
          "minimum": 0.0,
          "maximum": 0.2,
          "default": 0.02,
          "description": "Independent background error rate (RP-SCN-014)."
        },
        "decoys": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5,
          "default": 2,
          "description": "Number of correlated non-causal decoys from the template catalogue (RP-SCN-015, RP-SCN-040)."
        },
        "decoy_ids": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{1,63}$"
          },
          "uniqueItems": true,
          "description": "Optional explicit decoy IDs from the template catalogue (RP-SCN-015, RP-SCN-040)."
        }
      },
      "default": {
        "benign_errors": 0.02,
        "decoys": 2
      }
    },
    "models": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "weight"
        ],
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-zA-Z0-9._:-]{1,64}$"
          },
          "weight": {
            "type": "number",
            "exclusiveMinimum": 0.0,
            "maximum": 1.0
          }
        }
      },
      "description": "Fictional model IDs and selection weights summing to 1.0 (RP-SCN-016, RP-SCN-038)."
    },
    "signals": {
      "type": "array",
      "minItems": 1,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "enum": [
          "traces",
          "logs",
          "metrics"
        ]
      },
      "contains": {
        "const": "traces"
      },
      "default": [
        "traces",
        "logs"
      ],
      "description": "Emitted OTLP signal files; 'traces' is mandatory (RP-SCN-017)."
    },
    "annotation_mode": {
      "type": "string",
      "enum": [
        "blind",
        "annotated"
      ],
      "default": "blind",
      "description": "Telemetry annotation mode (RP-SCN-018, RP-GEN-040..041)."
    },
    "ordinance_profile": {
      "type": "boolean",
      "default": false,
      "description": "When true, also emits the ordinance.* attributes that the Ordinance platform uses for EU AI Act Art. 12 record-keeping; when false (default), emits vendor-neutral OTel with zero ordinance.* keys (RP-SCN-022, RP-GEN-023)."
    },
    "time_anchor": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$",
      "default": "2026-01-01T00:00:00Z",
      "description": "UTC ISO 8601 start timestamp for the scenario window (RP-SCN-019)."
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991,
      "description": "Unsigned integer 0..2^53-1 (Number.MAX_SAFE_INTEGER) so it survives JSON.parse without rounding (RP-SCN-020)."
    },
    "semconv_version": {
      "type": "string",
      "enum": [
        "1.37.0",
        "1.40.0"
      ],
      "default": "1.37.0",
      "description": "Pinned OpenTelemetry GenAI semantic conventions version (RP-SCN-021)."
    },
    "history": {
      "type": "array",
      "default": [],
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "timestamp",
          "origin",
          "patch"
        ],
        "properties": {
          "timestamp": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$"
          },
          "origin": {
            "type": "string",
            "description": "Who applied the patch. Rootplant writes only \"user\"; \"assistant\" appears only in files saved before the AI assistant was removed (2026-11-15).",
            "enum": [
              "user",
              "assistant"
            ]
          },
          "patch": {
            "type": "array",
            "minItems": 1,
            "items": {
              "$ref": "#/$defs/JsonPatchOp"
            }
          }
        }
      },
      "description": "System-managed audit log of applied RFC 6902 JSON Patches (RP-SCN-023)."
    }
  },
  "$defs": {
    "JsonPatchOp": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "op",
        "path"
      ],
      "properties": {
        "op": {
          "type": "string",
          "enum": [
            "add",
            "remove",
            "replace",
            "move",
            "copy",
            "test"
          ]
        },
        "path": {
          "type": "string",
          "pattern": "^/.*"
        },
        "from": {
          "type": "string",
          "pattern": "^/.*"
        },
        "value": {}
      }
    }
  }
}
```

---

## 3. Semantic & Template-Coupled Validation Rules (`RP-SCN-030..040`)

JSON Schema validates structure, types, regexes, and numeric bounds. A complete Rootplant scenario validator pairs `scenario.schema.json` with eight deterministic semantic checks against `<template>.yaml`:

1. **Range Ordering (`RP-SCN-036`)**: `spans_per_trace.min <= spans_per_trace.max` and `duration(propagation_delay.min) <= duration(propagation_delay.max)`.
2. **Minimum Mandatory Flow Spans (`RP-SCN-035`)**: `spans_per_trace.max` MUST be `>=` the minimum span count required by the template for `fault.type` (`min_flow_spans` in [credit.yaml](credit.yaml#L168), e.g., `12` for `credit` `poisoned_data` because all 7 steps + 4 mandatory child spans + root span always execute under `RP-GEN-037`).
3. **Window Inclusion (`RP-SCN-037`)**: If `fault.at != "auto"`, `0 <= duration(fault.at) < duration(size.window)`, and `number_of_cross_trace_hops * duration(propagation_delay.max)` fits inside the remaining window (`duration(size.window) - duration(fault.at)`).
4. **Model Weights & Fictional IDs (`RP-SCN-016`, `RP-SCN-038`)**: `abs(sum(m.weight for m in models) - 1.0) <= 1e-6`, and no `m.id` collides with real vendor model prefixes (`gpt-*`, `claude-*`, `gemini-*`, `llama-*`, `qwen*`, `mistral*`).
5. **Fault Origin & Path Length (`RP-SCN-031`, `RP-SCN-039`)**: `fault.type` exists in `template.fault_catalog`; if `fault.origin != "auto"`, it names a valid `agent:<id>` or `tool:<id>` in the template (including sync tools like `tool:bureau_feed_sync`) and supports a chain of length `path_length`.
6. **Active Agent Coverage (`RP-SCN-003`)**: `size.agents` covers all `required: true` steps plus every agent on the selected fault chain.
7. **Decoy Catalogue Membership (`RP-SCN-040`)**: `noise.decoys <= len(template.decoys)`, and if `noise.decoy_ids` is present, `len(noise.decoy_ids) == noise.decoys` and every ID belongs to `template.decoys`.

---

## 4. Verified `scenario.yaml` Example (Old Norse Bank, `credit.yaml` 0.2)

```yaml
schema_version: "0.1"
name: credit-wrongful-denial-bureau-feed
template: credit
risk_class: annex-iii-5b-creditworthiness
size:
  agents: 8
  traces: 5
  window: PT1H
spans_per_trace:
  min: 10
  max: 12
max_depth: 3
fault:
  type: poisoned_data
  origin: tool:bureau_feed_sync
  at: PT30M
  blast_radius: 0.67
path_length: 4
propagation_delay:
  min: PT1M
  max: PT12M
noise:
  benign_errors: 0.0
  decoys: 2
  decoy_ids:
    - risk_model_canary
    - kyc_latency_spike
models:
  - id: model-a-large
    weight: 0.7
  - id: model-b-small
    weight: 0.3
signals:
  - traces
annotation_mode: blind
ordinance_profile: true
time_anchor: "2026-11-01T06:00:00Z"
seed: 4217
semconv_version: "1.37.0"
history: []
```
