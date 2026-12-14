# Ground-Truth Schema (`ground-truth.schema.json`)

This document publishes the formal **JSON Schema (Draft 2020-12)** for `ground-truth.json` in Rootplant output bundles, satisfying **`RP-GT-001` through `RP-GT-008`**, **`RP-SCH-001`**, and **`L2-001` through `L2-003`** in [root-plant-spec.md](root-plant-spec.md) (Draft 0.4), while also supporting a scorer's variable-family check, which scores discovered edges against `variable_answer_key`.

---

## 1. Draft 0.4 Ground-Truth Architecture (`RP-GT-001` through `RP-GT-008`)

1. **Published `$id` Namespace (`RP-SCH-001`)**:
   - Uses `https://rootplant.vercel.app/schemas/rootplant/v1/ground-truth.schema.json`.
2. **Structured Signal Carriers (`RP-GT-001..003`, `RP-GEN-030..031`)**:
   - Every `root_cause`, `chain[]` hop, and `symptoms[]` entry records its telemetry witness in `$defs/SignalCarrier` (`attributes`, `duration_ms`, and/or `status_code`), so that the causal signal survives when `span.events[]` are stripped (`Acceptance Criterion #15`). `root_cause.event_name` is `string | null` (`RP-GT-001`).
3. **Top-Level `target_outcome` (`RP-GT-006`)**:
   - Required top-level string naming the symptom variable in telemetry (e.g., `"policy_agent.credit.decision=deny"`), allowing evaluators to score business-level faults whose spans keep `status.code = 1` (`RP-GEN-036`).
4. **Shared-State Sync Origin + Multi-Trace `affected_traces` (`RP-GT-001`, `RP-GT-007`, `RP-GEN-039`)**:
   - For shared-state faults (`poisoned_data`, `stale_cache`, `policy_misconfig`, `model_drift`, `partial_refresh`, `hot_swap`, `renamed_setting`, `reversed_grades`, `paired_trigger`), `root_cause` points to the recurring **sync span** that wrote the bad version (e.g., `execute_tool bureau_feed_sync` at `06:30Z` ingesting `credit.feed_version = "3.3"`). For `partial_refresh` no version changes: the signal is the number of records the run loaded, with the unchanged feed version, and `event_name` is null. For `hot_swap` no version is out of the pattern and no threshold changes: the signal is the version and the threshold the run deploys, with `duration_ms` and `status_code` 1, and `event_name` is null. For `renamed_setting` every value of the run is a healthy one: the signal is the version and the threshold the run deploys, with `status_code` 1, and `event_name` is null. For `reversed_grades` every value of the run is a healthy one: the signal is the version the run deploys, with `status_code` 1, and `event_name` is null. For `paired_trigger` every value of the run is a healthy one: the signal is the version and the threshold the run deploys, with `status_code` 1, and `event_name` is null.
   - For in-trace faults (`tool_timeout`, `prompt_injection`, `slow_dependency`, `context_bleed`, `duplicate_effect`, `handoff_race`, `lossy_handoff`, `contract_mismatch`, `misrouted_call`, `crossed_fields`, `short_circuit`, `stand_in`, `silent_refusal`, `complement_ratio`, `clipped_answer`), `root_cause` points to the origin span of the first affected flow trace. For `slow_dependency` its signal is `duration_ms` with `status_code` 1 and no attributes; for `context_bleed` it is the four intake attributes, with the values of the flow trace before; for `duplicate_effect` it is the ratio and the margin the capacity step reported, with `duration_ms` and `status_code` 1; for `handoff_race` it is the verified budget, the mismatch ratio and the source of the verification step, with `status_code` 1, and `timestamp_unix_nano` is the start of that step; for `lossy_handoff` it is the two attributes the screening step does carry, with `status_code` 1 (the attribute that is absent is named in `description`); for `contract_mismatch` it is the score and the grade the risk step reported, with `status_code` 1; for `misrouted_call` it is the verification attribute and the screening flag the screening step reported, with `status_code` 1 (the resource attribute that tells where the call was served is named in `description`); for `crossed_fields` it is the budget and the load the intake step reported, with `status_code` 1; for `short_circuit` it is the score and the grade the risk step reported, with `duration_ms` and `status_code` 1; for `stand_in` it is the score and the count of open lines the record step reported, with `status_code` 1; for `silent_refusal` it is the score and the grade the risk step reported, with `duration_ms` and `status_code` 1 (the finish reason of the model's call, which not every trace has a span for, is named in `description`); for `complement_ratio` it is the ratio and the margin the capacity step reported, with `status_code` 1; for `clipped_answer` it is the score and the grade the risk step reported, with `status_code` 1 (the finish reason and the output tokens of the model's call, which not every trace has a span for, are named in `description`).
   - Whenever `affected_trace_ids` contains **2 or more** flow traces, JSON Schema `if`/`then` requires `affected_traces[]`, listing each affected flow trace's `origin_span_id` (the in-trace span that read the poisoned sync state via `Span.Link`), `hop_span_ids`, and `symptom_span_id` (`RP-GT-007`).
5. **Optional `variable_answer_key` (`RP-GT-008`)**:
   - Optional variable-family DAG projection (`target_outcome`, `variables`, `edges`, `noise`, `randomized`, `hidden`, `aliases`) for a scorer that checks discovered edges, independent of the annotation mode.

---

## 2. Complete JSON Schema (`ground-truth.schema.json`)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://rootplant.vercel.app/schemas/rootplant/v1/ground-truth.schema.json",
  "title": "Rootplant Ground-Truth Answer Key",
  "description": "Span- and hop-level causal ground truth required by Rootplant Draft 0.4 (RP-GT-001..008, L2-001..003), plus an optional answer key over variable families.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schema_version",
    "scenario_name",
    "template",
    "seed",
    "target_outcome",
    "root_cause",
    "chain",
    "symptoms",
    "decoys",
    "affected_trace_ids"
  ],
  "if": {
    "properties": {
      "affected_trace_ids": {
        "minItems": 2
      }
    },
    "required": [
      "affected_trace_ids"
    ]
  },
  "then": {
    "required": [
      "affected_traces"
    ]
  },
  "properties": {
    "schema_version": {
      "type": "string",
      "pattern": "^0\\.\\d+(\\.\\d+)?$|^1\\.\\d+\\.\\d+$",
      "description": "Ground-truth schema version (RP-GT-005)."
    },
    "scenario_name": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9_-]{1,63}$"
    },
    "template": {
      "type": "string",
      "enum": [
        "credit",
        "logistics",
        "healthcare",
        "energy",
        "public-sector"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "fault_type": {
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
      ]
    },
    "path_length": {
      "type": "integer",
      "minimum": 1,
      "maximum": 6
    },
    "target_outcome": {
      "type": "string",
      "minLength": 1,
      "description": "Telemetry variable representing the symptom, e.g. 'policy_agent.credit.decision=deny' (RP-GT-006)."
    },
    "root_cause": {
      "$ref": "#/$defs/RootCause",
      "description": "Planted root-cause span, carrying structured signal, optional event name, and timestamp (RP-GT-001, RP-GEN-039)."
    },
    "chain": {
      "type": "array",
      "minItems": 1,
      "maxItems": 6,
      "items": {
        "$ref": "#/$defs/ChainHop"
      },
      "description": "The path of the fault: its hops in order, from hop 1 to path_length (RP-GT-002). The field keeps the name chain."
    },
    "symptoms": {
      "type": "array",
      "minItems": 1,
      "items": {
        "$ref": "#/$defs/SymptomSpan"
      },
      "description": "Observable symptom spans across affected flow traces (RP-GT-003)."
    },
    "decoys": {
      "type": "array",
      "items": {
        "$ref": "#/$defs/DecoySpan"
      },
      "description": "Correlated non-causal decoy spans and why each is not causal (RP-GT-003)."
    },
    "affected_trace_ids": {
      "type": "array",
      "minItems": 1,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "pattern": "^[0-9a-f]{32}$"
      },
      "description": "All flow trace IDs affected by the planted fault (RP-GT-004)."
    },
    "affected_traces": {
      "type": "array",
      "minItems": 1,
      "items": {
        "$ref": "#/$defs/AffectedTraceChain"
      },
      "description": "Per-trace origin/reading span, hop spans, and symptom span; required whenever more than one flow trace is affected (RP-GT-007)."
    },
    "variable_answer_key": {
      "$ref": "#/$defs/VariableAnswerKey",
      "description": "Optional variable-family causal graph projection, for a scorer that checks the edges an engine discovers; independent of the annotation mode (RP-GT-008)."
    }
  },
  "$defs": {
    "SignalCarrier": {
      "type": "object",
      "additionalProperties": false,
      "minProperties": 1,
      "properties": {
        "attributes": {
          "type": "object",
          "minProperties": 1
        },
        "duration_ms": {
          "type": "number",
          "minimum": 0
        },
        "status_code": {
          "type": "integer",
          "enum": [
            1,
            2
          ]
        }
      },
      "description": "Structured span carrier for a causal step: attributes, duration_ms, and/or status_code (RP-GEN-030..031)."
    },
    "RootCause": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "traceId",
        "spanId",
        "signal",
        "event_name",
        "timestamp_unix_nano",
        "description"
      ],
      "properties": {
        "traceId": {
          "type": "string",
          "pattern": "^[0-9a-f]{32}$"
        },
        "spanId": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$"
        },
        "service": {
          "type": "string",
          "minLength": 1
        },
        "origin": {
          "type": "string",
          "pattern": "^(agent|tool):[a-z][a-z0-9_]{1,63}$"
        },
        "signal": {
          "$ref": "#/$defs/SignalCarrier"
        },
        "event_name": {
          "type": [
            "string",
            "null"
          ],
          "description": "Domain event name if emitted on the root-cause span, otherwise null (RP-GT-001)."
        },
        "timestamp_unix_nano": {
          "type": "string",
          "pattern": "^\\d{16,20}$"
        },
        "timestamp_iso": {
          "type": "string"
        },
        "description": {
          "type": "string",
          "minLength": 5
        }
      }
    },
    "ChainHop": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "hop",
        "traceId",
        "spanId",
        "mechanism",
        "signal",
        "explanation"
      ],
      "properties": {
        "hop": {
          "type": "integer",
          "minimum": 1,
          "maximum": 6
        },
        "step": {
          "type": "string",
          "minLength": 1
        },
        "agent": {
          "type": "string",
          "minLength": 1
        },
        "service": {
          "type": "string",
          "minLength": 1
        },
        "cross_trace": {
          "type": "boolean",
          "default": false
        },
        "traceId": {
          "type": "string",
          "pattern": "^[0-9a-f]{32}$"
        },
        "spanId": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$"
        },
        "mechanism": {
          "type": "string",
          "enum": [
            "data",
            "state",
            "message",
            "config",
            "model"
          ]
        },
        "signal": {
          "$ref": "#/$defs/SignalCarrier"
        },
        "explanation": {
          "type": "string",
          "minLength": 5
        }
      }
    },
    "AffectedTraceChain": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "traceId",
        "origin_span_id",
        "hop_span_ids",
        "symptom_span_id"
      ],
      "properties": {
        "traceId": {
          "type": "string",
          "pattern": "^[0-9a-f]{32}$"
        },
        "origin_span_id": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$",
          "description": "In-trace fault origin span, or the span that read the poisoned shared state (RP-GT-007)."
        },
        "hop_span_ids": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "pattern": "^[0-9a-f]{16}$"
          }
        },
        "symptom_span_id": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$"
        }
      }
    },
    "SymptomSpan": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "traceId",
        "spanId",
        "observable"
      ],
      "properties": {
        "traceId": {
          "type": "string",
          "pattern": "^[0-9a-f]{32}$"
        },
        "spanId": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$"
        },
        "step": {
          "type": "string"
        },
        "service": {
          "type": "string"
        },
        "signal": {
          "$ref": "#/$defs/SignalCarrier"
        },
        "observable": {
          "type": "string",
          "minLength": 5
        }
      }
    },
    "DecoySpan": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "decoy_id",
        "traceId",
        "spanId",
        "why_not_causal"
      ],
      "properties": {
        "decoy_id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9_]{1,63}$"
        },
        "traceId": {
          "type": "string",
          "pattern": "^[0-9a-f]{32}$"
        },
        "spanId": {
          "type": "string",
          "pattern": "^[0-9a-f]{16}$"
        },
        "service": {
          "type": "string"
        },
        "description": {
          "type": "string"
        },
        "why_not_causal": {
          "type": "string",
          "minLength": 5
        }
      }
    },
    "VariableAnswerKey": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "target_outcome",
        "variables",
        "edges",
        "noise"
      ],
      "properties": {
        "target_outcome": {
          "type": "string",
          "minLength": 1
        },
        "variables": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "randomized": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "default": []
        },
        "hidden": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "name",
              "children"
            ],
            "properties": {
              "name": {
                "type": "string"
              },
              "children": {
                "type": "array",
                "minItems": 2,
                "items": {
                  "type": "string"
                }
              }
            }
          },
          "default": []
        },
        "noise": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "aliases": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          },
          "default": {}
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "cause",
              "effect",
              "lag"
            ],
            "properties": {
              "cause": {
                "type": "string"
              },
              "effect": {
                "type": "string"
              },
              "lag": {
                "type": "integer",
                "minimum": 0
              },
              "direction": {
                "type": "string",
                "enum": [
                  "positive",
                  "negative"
                ]
              },
              "true_ate": {
                "type": [
                  "number",
                  "null"
                ],
                "default": null
              },
              "definitional": {
                "type": "boolean",
                "default": false
              }
            }
          }
        }
      }
    }
  }
}
```

---

## 3. Semantic Cross-Checks Between `ground-truth.json` and `traces.otlp.json` (`L2-001` through `L2-003`)

In addition to Draft 2020-12 schema validation (`L2-001`), Rootplant's validator enforces five cross-file invariants:

1. **Referential Integrity (`L2-002`)**: Every `(traceId, spanId)` referenced in `root_cause`, `chain[]`, `symptoms[]`, `decoys[]`, and `affected_traces[]` exists in `traces.otlp.json`, and every `s.traceId` in `symptoms[]` belongs to `affected_trace_ids`.
2. **Contiguous Hop Ordering (`RP-GT-002`, `L2-003`)**: `[h.hop for h in chain]` equals `[1, 2, ..., path_length]`, and timestamps advance monotonically from `root_cause` across cross-trace links (`propagation_delay` bounds) and intra-trace steps (`RP-GEN-014`).
3. **Graph Traversability & Non-Blind Links (`L2-003`, `RP-GEN-032`)**: Every `symptoms[]` span is reachable from `root_cause.(traceId, spanId)` (and per `affected_traces[]` entry from `origin_span_id`) via parent/child span hierarchy within a trace and `Span.Link` edges across traces. Equally important, **unaffected** flow traces also link to the latest sync span they read from (`Acceptance Criterion #14`), so link presence never leaks `affected_trace_ids` in blind mode.
4. **Structured Signal Verification (`L2-003`, `Acceptance Criterion #15`)**: Every `signal` carrier (`attributes`, `duration_ms`, or `status_code`) declared on `root_cause`, `chain[]`, and `symptoms[]` matches the actual span values in `traces.otlp.json` even after all `span.events[]` are stripped.
5. **Variable-Family Alignment (`RP-GT-008`)**: When `variable_answer_key` is present, every name in `variables`, `noise`, and `edges[].{cause,effect}` matches a column family that an engine extracts from the OTLP spans.
