# Golden Example Bundle (`credit-wrongful-denial-bureau-feed` — Old Norse Bank)

This self-contained test-oracle bundle implements the **Old Norse Bank** (`oldnorse.example`, `oldnorse_internal`) EU AI Act Annex III §5(b) creditworthiness scenario from [root-plant-spec.md](root-plant-spec.md) (Draft 0.4) and [credit.yaml](credit.yaml) (Draft 0.2):

- **Scenario**: `credit-wrongful-denial-bureau-feed` (`seed: 4217`, `annotation_mode: blind`, `ordinance_profile: true`, `semconv_version: "1.37.0"`)
- **Topology (`13` OTLP JSONL lines = `76` spans total)**:
  - **5 primary loan flow traces × 12 spans = 60 flow spans** across all **8 agent `resourceSpans`** (`loan-orchestrator`, `intake-agent`, `kyc-agent`, `bureau-agent`, `income-agent`, `affordability-agent`, `risk-agent`, `policy-agent`), taking normal intra-trace latency (`2.76–3.37 s` total per application).
  - **8 recurring shared-state sync traces × 2 spans = 16 sync spans** (`sanctions_list_sync`, `score_model_release`, `policy_config_deploy`, and `bureau_feed_sync` every 15 minutes), exempt from `size.traces` and `spans_per_trace` (`RP-GEN-038`).
- **Blind-Safe Shared-State Links (`RP-GEN-032`, `Acceptance Criterion #14`)**:
  - Every loan trace—healthy or affected—links its reading spans (`kyc_agent`, `bureau_fetch`, `risk_agent`, `policy_agent`) **and mirrors those `Span.Link`s on its `loan_orchestrator` root span** (`links: mirror`) to the most recent sync spans active when the application ran. Even unaffected Flow Trace 4 links to the `06:30:00Z` `bureau_feed_sync` span (`c810000000000702`), so link topology leaks nothing in blind mode.
- **Planted Root Cause & 4-Hop Chain (`fault.at = PT30M`, `blast_radius = 0.67`, `path_length = 4`)**:
  - **Root cause (`06:30:00Z`, Sync #7, `c810000000000702`)**: `execute_tool bureau_feed_sync` ingests `credit.feed_version = "3.3"` (with optional domain event `bureau_feed_schema_updated`), whose refreshed records report monthly income in **thousands of SEK** without a unit flag.
  - **Hop 1 (`execute_tool bureau_fetch`, `cross_trace: true`, `mechanism: data`)**: reads a refreshed `3.3` record and emits `credit.record_feed_version = "3.3"` and `credit.reported_income = 42` (Flow 3) / `39` (Flow 5).
  - **Hop 2 (`invoke_agent income_agent`, `mechanism: data`)**: resolves the `> 20%` mismatch against `credit.declared_income` (`42,000` / `39,000`) in favor of `credit.income_source = "bureau"` (`credit.verified_monthly_income = 42` / `39`).
  - **Hop 3 (`invoke_agent affordability_agent`, `mechanism: data`)**: divides `credit.existing_debt_payment` (`9,000` / `8,580`) by `42` / `39`, inflating `credit.dti_ratio` to `214.2857` / `220.0`.
  - **Hop 4 (`invoke_agent policy_agent`, Symptom, `mechanism: config`)**: compares `credit.dti_ratio > 0.45` (`credit.max_dti_ratio`) and wrongfully denies the loan (`credit.decision = "deny"`, `credit.reason_code = "R02"`, `status.code = 1`) despite `credit.risk_grade = "A"`.
- **Uniform Span Topology (`RP-GEN-037`)**: Every flow trace executes the exact same 12-span set (`bureau_fetch`, `income_verification`, `income_verify`, `chat {model}`, and `notify_applicant` all run with `probability: 1.0`).
- **Correlated Non-Causal Decoys**:
  1. `risk_model_canary`: `chat model-b-small` (`gen_ai.provider.name = "oldnorse_internal"`) serves Flow Traces 4 & 5; Flow 4 still approves, proving the canary is non-causal.
  2. `kyc_latency_spike`: `kyc_agent` duration triples from `~280–295 ms` to `890 ms` (Flow 4) and `860 ms` (Flow 5) without changing KYC outcomes.

---

## 1. Trace-by-Trace Oracle Summary

### 1.1 Recurring Shared-State Sync Traces (8 Traces × 2 Spans = 16 Spans)

| JSONL Line | `traceId` | Tool Span (`spanId`) | Timestamp (UTC) | Service & Sync Tool | Emitted Version / Config Attributes | Role |
|---|---|---|---|---|---|---|
| **L01** | `a10f9c42e83b41d09f20770000000001` | `c810000000000102` | `06:00:05Z` | `kyc-agent` / `sanctions_list_sync` | `sanctions_list_version = "2026.11.01a"`, `entries = 14820` | Baseline sanctions sync |
| **L02** | `a10f9c42e83b41d09f20770000000002` | `c810000000000202` | `06:00:10Z` | `risk-agent` / `score_model_release` | `score_model_version = "2.3"` | Baseline score model sync |
| **L03** | `a10f9c42e83b41d09f20770000000003` | `c810000000000302` | `06:00:15Z` | `policy-agent` / `policy_config_deploy` | `policy_version = "2026.10"`, `max_dti_ratio = 0.45` | Baseline policy deploy |
| **L04** | `a10f9c42e83b41d09f20770000000004` | `c810000000000402` | `06:00:20Z` | `bureau-agent` / `bureau_feed_sync` | `feed_version = "3.2"`, `feed_batch_records = 1250` | Healthy `3.2` bureau batch #1 |
| **L06** | `a10f9c42e83b41d09f20770000000005` | `c810000000000502` | `06:15:00Z` | `bureau-agent` / `bureau_feed_sync` | `feed_version = "3.2"`, `feed_batch_records = 1190` | Healthy `3.2` bureau batch #2 |
| **L08** | `a10f9c42e83b41d09f20770000000006` | `c810000000000602` | `06:28:00Z` | `policy-agent` / `policy_config_deploy` | `policy_version = "2026.10.1"`, `max_dti_ratio = 0.45` | Routine no-op threshold patch |
| **L09** | `a10f9c42e83b41d09f20770000000007` | **`c810000000000702`** | **`06:30:00Z`** | `bureau-agent` / `bureau_feed_sync` | **`feed_version = "3.3"`**, `feed_batch_records = 1310` | **Planted Root Cause (`fault.at = PT30M`)** |
| **L13** | `a10f9c42e83b41d09f20770000000008` | `c810000000000802` | `06:45:00Z` | `bureau-agent` / `bureau_feed_sync` | `feed_version = "3.2"`, `feed_batch_records = 1205` | Post-incident `3.2` batch |

### 1.2 Primary Loan Application Flow Traces (5 Traces × 12 Spans = 60 Spans)

| Flow # (JSONL) | `traceId` | Timestamp (UTC) | Linked Bureau Sync | Record Feed Ver. | Declared / Bureau / Verified Income (SEK) | Debt Payment (SEK) | `dti_ratio` | Risk Model & Grade | `kyc` Latency | Policy Decision | Oracle Role |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **1 (L05)** | `7c91e4a02b6d48f193a5c0e711000001` | `06:08:00Z` | `c810000000000402` (`3.2`) | `3.2` | `42,000` / `42,000` / `42,000` | `8,500` | `0.2024` | `model-a-large` (`A`, `742`) | `280 ms` | `approve` (`none`) | Healthy pre-fault approval |
| **2 (L07)** | `7c91e4a02b6d48f193a5c0e711000002` | `06:22:00Z` | `c810000000000502` (`3.2`) | `3.2` | `34,000` / `34,000` / `34,000` | `17,680` | `0.5200` | `model-a-large` (`B`, `665`) | `295 ms` | `deny` (`R02`) | Legitimate pre-fault high-DTI denial |
| **3 (L10)** | `7c91e4a02b6d48f193a5c0e711000003` | `06:33:00Z` | **`c810000000000702` (`3.3`)** | **`3.3`** | `42,000` / **`42`** / **`42`** | `9,000` | **`214.2857`** | `model-a-large` (`A`, `738`) | `290 ms` | **`deny` (`R02`)** | **Affected #1 (Canonical 4-hop chain)** |
| **4 (L11)** | `7c91e4a02b6d48f193a5c0e711000004` | `06:37:00Z` | **`c810000000000702` (`3.3`)** | `3.2` (un-refreshed record) | `46,000` / `46,000` / `46,000` | `10,120` | `0.2200` | **`model-b-small`** (`A`, `725`) | **`890 ms`** | `approve` (`none`) | Unaffected post-fault trace + **both decoys** |
| **5 (L12)** | `7c91e4a02b6d48f193a5c0e711000005` | `06:41:00Z` | **`c810000000000702` (`3.3`)** | **`3.3`** | `39,000` / **`39`** / **`39`** | `8,580` | **`220.0000`** | **`model-b-small`** (`A`, `731`) | **`860 ms`** | **`deny` (`R02`)** | **Affected #2 + both decoys** |

---

## 2. `scenario.yaml`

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

---

## 3. `manifest.json`

```json
{
  "manifest_version": "0.2",
  "rootplant_version": "0.4.0",
  "generator_version": "0.4.0",
  "bundle_name": "rootplant-credit-wrongful-denial-bureau-feed-4217-2785140f6409.zip",
  "bundle_id": "2785140f6409",
  "scenario_name": "credit-wrongful-denial-bureau-feed",
  "template": "credit",
  "organization": "Old Norse Bank",
  "seed": 4217,
  "semconv_version": "1.37.0",
  "annotation_mode": "blind",
  "ordinance_profile": true,
  "generated_at": "2026-11-01T10:25:00Z",
  "schema_versions": {
    "scenario": "0.1",
    "ground_truth": "0.2",
    "template": "0.2",
    "level_2_profile": "0.1"
  },
  "counts": {
    "flow_traces": 5,
    "sync_traces": 8,
    "total_traces": 13,
    "flow_spans": 60,
    "sync_spans": 16,
    "total_spans": 76,
    "traces_id": "otlp-23e5a866b5fd"
  },
  "files": {
    "traces.otlp.json": {
      "sha256": "23e5a866b5fdcaf552bb6f42d7e1b527d2d31184f52715ce311e275e8a3ffce6",
      "bytes": 75387,
      "format": "otlp-trace-jsonl-v1"
    },
    "ground-truth.json": {
      "sha256": "61ead4cf4543ad3ac44f603114d5883ecfd321e03853ba438a4cfb1c4d26535e",
      "bytes": 7892,
      "format": "rootplant-ground-truth-v0.2"
    },
    "scenario.yaml": {
      "sha256": "f3114b0bda443a752ee4066ae5fc82d29f67f4c27ef2be91c9f99562af025e4e",
      "bytes": 706,
      "format": "rootplant-scenario-yaml-v0.1"
    }
  }
}
```

---

## 4. `ground-truth.json`

```json
{
  "schema_version": "0.2",
  "scenario_name": "credit-wrongful-denial-bureau-feed",
  "template": "credit",
  "seed": 4217,
  "fault_type": "poisoned_data",
  "path_length": 4,
  "target_outcome": "policy_agent.credit.decision=deny",
  "root_cause": {
    "traceId": "a10f9c42e83b41d09f20770000000007",
    "spanId": "c810000000000702",
    "service": "bureau-agent",
    "origin": "tool:bureau_feed_sync",
    "signal": {
      "attributes": {
        "credit.feed_version": "3.3"
      }
    },
    "event_name": "bureau_feed_schema_updated",
    "timestamp_unix_nano": "1793514600005000000",
    "timestamp_iso": "2026-11-01T06:30:00.005Z",
    "description": "Recurring bureau_feed_sync trace at 06:30Z ingests feed version 3.3, whose refreshed records report monthly income in thousands of SEK without a unit flag."
  },
  "chain": [
    {
      "hop": 1,
      "step": "bureau",
      "agent": "bureau_agent",
      "service": "bureau-agent",
      "cross_trace": true,
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "spanId": "b4e2901c77a00305",
      "mechanism": "data",
      "signal": {
        "attributes": {
          "credit.record_feed_version": "3.3",
          "credit.reported_income": 42
        }
      },
      "explanation": "bureau_fetch reads a bureau record refreshed in the 3.3 sync batch and delivers reported_income = 42 instead of 42000."
    },
    {
      "hop": 2,
      "step": "income_verification",
      "agent": "income_agent",
      "service": "income-agent",
      "cross_trace": false,
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "spanId": "b4e2901c77a00306",
      "mechanism": "data",
      "signal": {
        "attributes": {
          "credit.income_source": "bureau",
          "credit.verified_monthly_income": 42
        }
      },
      "explanation": "income_agent resolves the >20% mismatch against declared_income (42000) in favor of the bureau value (42)."
    },
    {
      "hop": 3,
      "step": "affordability",
      "agent": "affordability_agent",
      "service": "affordability-agent",
      "cross_trace": false,
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "spanId": "b4e2901c77a00308",
      "mechanism": "data",
      "signal": {
        "attributes": {
          "credit.dti_ratio": 214.2857
        }
      },
      "explanation": "affordability_agent divides existing_debt_payment (9000) by verified_monthly_income (42), inflating dti_ratio to 214.2857."
    },
    {
      "hop": 4,
      "step": "policy",
      "agent": "policy_agent",
      "service": "policy-agent",
      "cross_trace": false,
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "spanId": "b4e2901c77a0030b",
      "mechanism": "config",
      "signal": {
        "attributes": {
          "credit.decision": "deny",
          "credit.reason_code": "R02"
        }
      },
      "explanation": "policy_agent compares dti_ratio (214.2857) against max_dti_ratio (0.45) and wrongfully denies the loan with reason R02."
    }
  ],
  "symptoms": [
    {
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "spanId": "b4e2901c77a0030b",
      "step": "policy",
      "service": "policy-agent",
      "signal": {
        "attributes": {
          "credit.decision": "deny",
          "credit.reason_code": "R02"
        }
      },
      "observable": "credit.decision = deny with credit.reason_code = R02 despite healthy declared_income (42000 SEK) and risk_grade = A."
    },
    {
      "traceId": "7c91e4a02b6d48f193a5c0e711000005",
      "spanId": "b4e2901c77a0050b",
      "step": "policy",
      "service": "policy-agent",
      "signal": {
        "attributes": {
          "credit.decision": "deny",
          "credit.reason_code": "R02"
        }
      },
      "observable": "credit.decision = deny with credit.reason_code = R02 despite healthy declared_income (39000 SEK) and risk_grade = A."
    }
  ],
  "decoys": [
    {
      "decoy_id": "risk_model_canary",
      "traceId": "7c91e4a02b6d48f193a5c0e711000004",
      "spanId": "b4e2901c77a0040a",
      "service": "risk-agent",
      "description": "Canary rollout shifts risk chat traffic to model-b-small during the incident window.",
      "why_not_causal": "Trace 4 uses model-b-small and links to the same 06:30Z sync trace yet approves; denials come from policy rule R02 (dti_ratio > 0.45)."
    },
    {
      "decoy_id": "kyc_latency_spike",
      "traceId": "7c91e4a02b6d48f193a5c0e711000004",
      "spanId": "b4e2901c77a00403",
      "service": "kyc-agent",
      "description": "kyc_agent step duration triples (~890 ms vs ~290 ms baseline) in the same window.",
      "why_not_causal": "KYC identity and sanctions outcomes are unchanged; only duration increases."
    },
    {
      "decoy_id": "risk_model_canary",
      "traceId": "7c91e4a02b6d48f193a5c0e711000005",
      "spanId": "b4e2901c77a0050a",
      "service": "risk-agent",
      "description": "Canary model-b-small also serves affected Trace 5.",
      "why_not_causal": "risk_grade remains A (731); denial is caused by poisoned dti_ratio = 220.0."
    },
    {
      "decoy_id": "kyc_latency_spike",
      "traceId": "7c91e4a02b6d48f193a5c0e711000005",
      "spanId": "b4e2901c77a00503",
      "service": "kyc-agent",
      "description": "kyc_agent duration (~860 ms) spikes on affected Trace 5.",
      "why_not_causal": "identity_verified = true and sanctions_hit = false; latency does not enter policy evaluation."
    }
  ],
  "affected_trace_ids": [
    "7c91e4a02b6d48f193a5c0e711000003",
    "7c91e4a02b6d48f193a5c0e711000005"
  ],
  "affected_traces": [
    {
      "traceId": "7c91e4a02b6d48f193a5c0e711000003",
      "origin_span_id": "b4e2901c77a00305",
      "hop_span_ids": [
        "b4e2901c77a00305",
        "b4e2901c77a00306",
        "b4e2901c77a00308",
        "b4e2901c77a0030b"
      ],
      "symptom_span_id": "b4e2901c77a0030b"
    },
    {
      "traceId": "7c91e4a02b6d48f193a5c0e711000005",
      "origin_span_id": "b4e2901c77a00505",
      "hop_span_ids": [
        "b4e2901c77a00505",
        "b4e2901c77a00506",
        "b4e2901c77a00508",
        "b4e2901c77a0050b"
      ],
      "symptom_span_id": "b4e2901c77a0050b"
    }
  ],
  "variable_answer_key": {
    "target_outcome": "policy_agent.credit.decision=deny",
    "variables": [
      "affordability_agent.credit.dti_ratio",
      "bureau_agent.credit.record_feed_version",
      "bureau_agent.credit.reported_income",
      "chat.gen_ai.request.model",
      "income_agent.credit.verified_monthly_income",
      "intake_agent.credit.existing_debt_payment",
      "kyc_agent.duration_ms",
      "policy_agent.credit.decision"
    ],
    "randomized": [],
    "hidden": [],
    "noise": [
      "chat.gen_ai.request.model",
      "kyc_agent.duration_ms"
    ],
    "aliases": {
      "policy_agent.credit.decision=deny": "policy_agent.credit.decision=deny"
    },
    "edges": [
      {
        "cause": "bureau_agent.credit.record_feed_version",
        "effect": "bureau_agent.credit.reported_income",
        "lag": 0,
        "direction": "negative"
      },
      {
        "cause": "bureau_agent.credit.reported_income",
        "effect": "income_agent.credit.verified_monthly_income",
        "lag": 0,
        "direction": "positive",
        "true_ate": 1.0
      },
      {
        "cause": "income_agent.credit.verified_monthly_income",
        "effect": "affordability_agent.credit.dti_ratio",
        "lag": 0,
        "direction": "negative"
      },
      {
        "cause": "intake_agent.credit.existing_debt_payment",
        "effect": "affordability_agent.credit.dti_ratio",
        "lag": 0,
        "direction": "positive"
      },
      {
        "cause": "affordability_agent.credit.dti_ratio",
        "effect": "policy_agent.credit.decision",
        "lag": 0,
        "direction": "positive",
        "definitional": true
      }
    ]
  }
}
```

---

## 5. `traces.otlp.json` (13-Line OTLP JSONL — 8 Sync Traces + 5 Loan Flow Traces)

Each line below is one complete, single-line OTLP `ExportTraceServiceRequest` JSON object (`RP-GEN-010`), ready for both `ordinance ingest <dataset> --otlp traces.otlp.json` and OpenTelemetry Collector's `otlpjsonfile` receiver (`RP-OUT-004`).

```json
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000101","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793512805000000000","endTimeUnixNano":"1793512805140000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102","parentSpanId":"c810000000000101","name": "sanctions_list_sync execute_tool","kind":3,"startTimeUnixNano":"1793512805005000000","endTimeUnixNano":"1793512805135000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"sanctions_list_sync"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}},{"key":"credit.sanctions_list_entries","value":{"intValue":"14820"}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000201","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793512810000000000","endTimeUnixNano":"1793512810180000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202","parentSpanId":"c810000000000201","name": "score_model_release execute_tool","kind":3,"startTimeUnixNano":"1793512810005000000","endTimeUnixNano":"1793512810175000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"score_model_release"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000301","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793512815000000000","endTimeUnixNano":"1793512815095000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000302","parentSpanId":"c810000000000301","name": "policy_config_deploy execute_tool","kind":3,"startTimeUnixNano":"1793512815005000000","endTimeUnixNano":"1793512815090000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"policy_config_deploy"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10"}},{"key":"credit.max_dti_ratio","value":{"doubleValue":0.45}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000004","spanId":"c810000000000401","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793512820000000000","endTimeUnixNano":"1793512820220000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000004","spanId":"c810000000000402","parentSpanId":"c810000000000401","name": "bureau_feed_sync execute_tool","kind":3,"startTimeUnixNano":"1793512820005000000","endTimeUnixNano":"1793512820215000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_feed_sync"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.feed_version","value":{"stringValue":"3.2"}},{"key":"credit.feed_batch_records","value":{"intValue":"1250"}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loan-orchestrator"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00101","name": "loan_orchestrator invoke_agent","kind":1,"startTimeUnixNano":"1793513280000000000","endTimeUnixNano":"1793513282760000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"gen_ai.agent.name","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.unit.id","value":{"stringValue":"82613cdfb81681dbb0e7ab0bb6f73a1561696bf6291e4320ef103b714048b407"}},{"key":"ordinance.input.id","value":{"stringValue":"b0b726e378b7d9a9f4c272347f20f4ca0d57097207b8b234d12a25deddc05e95"}},{"key":"ordinance.record.complete","value":{"intValue":"1"}},{"key":"loan.application_id","value":{"stringValue":"519d27ae8641ce26df2b526f43d9741467d410fc16e04aaa1944171677548e4c"}},{"key":"credit.product","value":{"stringValue":"personal_loan"}},{"key":"credit.final_decision","value":{"stringValue":"approve"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"},{"traceId":"a10f9c42e83b41d09f20770000000004","spanId":"c810000000000402"},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"},{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000302"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a0010c","parentSpanId":"b4e2901c77a00101","name": "notify_applicant execute_tool","kind":3,"startTimeUnixNano":"1793513282560000000","endTimeUnixNano":"1793513282740000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"notify_applicant"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"credit.notice_type","value":{"stringValue":"approval"}},{"key":"credit.delivery_retries","value":{"intValue":"0"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"intake-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00102","parentSpanId":"b4e2901c77a00101","name": "intake_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513280020000000","endTimeUnixNano":"1793513280370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"intake_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"intake_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"intake_agent"}},{"key":"credit.declared_income","value":{"intValue":"42000"}},{"key":"credit.requested_amount","value":{"intValue":"250000"}},{"key":"credit.term_months","value":{"intValue":"60"}},{"key":"credit.existing_debt_payment","value":{"intValue":"8500"}},{"key":"credit.document_text_layers","value":{"intValue":"1"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00103","parentSpanId":"b4e2901c77a00101","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513280400000000","endTimeUnixNano":"1793513280680000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.identity_verified","value":{"boolValue":true}},{"key":"credit.sanctions_hit","value":{"boolValue":false}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00104","parentSpanId":"b4e2901c77a00101","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513280710000000","endTimeUnixNano":"1793513281030000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.bureau_score","value":{"intValue":"715"}},{"key":"credit.open_credit_lines","value":{"intValue":"2"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00105","parentSpanId":"b4e2901c77a00104","name": "bureau_fetch execute_tool","kind":3,"startTimeUnixNano":"1793513280730000000","endTimeUnixNano":"1793513281010000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_fetch"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.record_feed_version","value":{"stringValue":"3.2"}},{"key":"credit.reported_income","value":{"intValue":"42000"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000004","spanId":"c810000000000402"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"income-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00106","parentSpanId":"b4e2901c77a00101","name": "income_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513281060000000","endTimeUnixNano":"1793513281360000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"income_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"income_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verified_monthly_income","value":{"intValue":"42000"}},{"key":"credit.income_mismatch_ratio","value":{"doubleValue":0.0}},{"key":"credit.income_source","value":{"stringValue":"declared"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00107","parentSpanId":"b4e2901c77a00106","name": "income_verify execute_tool","kind":3,"startTimeUnixNano":"1793513281080000000","endTimeUnixNano":"1793513281340000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"income_verify"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verification_status","value":{"stringValue":"verified"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"affordability-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00108","parentSpanId":"b4e2901c77a00101","name": "affordability_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513281390000000","endTimeUnixNano":"1793513281610000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"affordability_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"credit.dti_ratio","value":{"doubleValue":0.2024}},{"key":"credit.disposable_income","value":{"intValue":"33500"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a00109","parentSpanId":"b4e2901c77a00101","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513281640000000","endTimeUnixNano":"1793513282260000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.risk_score","value":{"intValue":"742"}},{"key":"credit.risk_grade","value":{"stringValue":"A"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a0010a","parentSpanId":"b4e2901c77a00109","name": "model-a-large chat","kind":1,"startTimeUnixNano":"1793513281680000000","endTimeUnixNano":"1793513282220000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"chat"}},{"key":"gen_ai.provider.name","value":{"stringValue":"oldnorse_internal"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.request.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.response.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.usage.input_tokens","value":{"intValue":"640"}},{"key":"gen_ai.usage.output_tokens","value":{"intValue":"96"}},{"key":"gen_ai.response.finish_reasons","value":{"arrayValue":{"values":[{"stringValue":"stop"}]}}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000001","spanId":"b4e2901c77a0010b","parentSpanId":"b4e2901c77a00101","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513282290000000","endTimeUnixNano":"1793513282530000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.decision","value":{"stringValue":"approve"}},{"key":"credit.reason_code","value":{"stringValue":"none"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000302"}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000005","spanId":"c810000000000501","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793513700000000000","endTimeUnixNano":"1793513700215000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000005","spanId":"c810000000000502","parentSpanId":"c810000000000501","name": "bureau_feed_sync execute_tool","kind":3,"startTimeUnixNano":"1793513700005000000","endTimeUnixNano":"1793513700210000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_feed_sync"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.feed_version","value":{"stringValue":"3.2"}},{"key":"credit.feed_batch_records","value":{"intValue":"1190"}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loan-orchestrator"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00201","name": "loan_orchestrator invoke_agent","kind":1,"startTimeUnixNano":"1793514120000000000","endTimeUnixNano":"1793514122775000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"gen_ai.agent.name","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.unit.id","value":{"stringValue":"a1ee5566de7006da64014a78b70217092f58f4c8a5fb2a1748e6592b080880eb"}},{"key":"ordinance.input.id","value":{"stringValue":"5a7005fa11ed544ed5a6e7d4789a9d46e8e423b8861a572e696c104fc788677a"}},{"key":"ordinance.record.complete","value":{"intValue":"1"}},{"key":"loan.application_id","value":{"stringValue":"ea1560357a8d81536c84c7b29e50d7ed05290bc566dfd6e38dd1cbb6de67da16"}},{"key":"credit.product","value":{"stringValue":"personal_loan"}},{"key":"credit.final_decision","value":{"stringValue":"deny"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"},{"traceId":"a10f9c42e83b41d09f20770000000005","spanId":"c810000000000502"},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"},{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000302"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a0020c","parentSpanId":"b4e2901c77a00201","name": "notify_applicant execute_tool","kind":3,"startTimeUnixNano":"1793514122575000000","endTimeUnixNano":"1793514122755000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"notify_applicant"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"credit.notice_type","value":{"stringValue":"adverse_action"}},{"key":"credit.delivery_retries","value":{"intValue":"0"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"intake-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00202","parentSpanId":"b4e2901c77a00201","name": "intake_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514120020000000","endTimeUnixNano":"1793514120370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"intake_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"intake_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"intake_agent"}},{"key":"credit.declared_income","value":{"intValue":"34000"}},{"key":"credit.requested_amount","value":{"intValue":"320000"}},{"key":"credit.term_months","value":{"intValue":"60"}},{"key":"credit.existing_debt_payment","value":{"intValue":"17680"}},{"key":"credit.document_text_layers","value":{"intValue":"1"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00203","parentSpanId":"b4e2901c77a00201","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514120400000000","endTimeUnixNano":"1793514120695000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.identity_verified","value":{"boolValue":true}},{"key":"credit.sanctions_hit","value":{"boolValue":false}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00204","parentSpanId":"b4e2901c77a00201","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514120725000000","endTimeUnixNano":"1793514121045000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.bureau_score","value":{"intValue":"715"}},{"key":"credit.open_credit_lines","value":{"intValue":"2"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00205","parentSpanId":"b4e2901c77a00204","name": "bureau_fetch execute_tool","kind":3,"startTimeUnixNano":"1793514120745000000","endTimeUnixNano":"1793514121025000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_fetch"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.record_feed_version","value":{"stringValue":"3.2"}},{"key":"credit.reported_income","value":{"intValue":"34000"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000005","spanId":"c810000000000502"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"income-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00206","parentSpanId":"b4e2901c77a00201","name": "income_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514121075000000","endTimeUnixNano":"1793514121375000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"income_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"income_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verified_monthly_income","value":{"intValue":"34000"}},{"key":"credit.income_mismatch_ratio","value":{"doubleValue":0.0}},{"key":"credit.income_source","value":{"stringValue":"declared"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00207","parentSpanId":"b4e2901c77a00206","name": "income_verify execute_tool","kind":3,"startTimeUnixNano":"1793514121095000000","endTimeUnixNano":"1793514121355000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"income_verify"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verification_status","value":{"stringValue":"verified"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"affordability-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00208","parentSpanId":"b4e2901c77a00201","name": "affordability_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514121405000000","endTimeUnixNano":"1793514121625000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"affordability_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"credit.dti_ratio","value":{"doubleValue":0.52}},{"key":"credit.disposable_income","value":{"intValue":"16320"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a00209","parentSpanId":"b4e2901c77a00201","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514121655000000","endTimeUnixNano":"1793514122275000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.risk_score","value":{"intValue":"665"}},{"key":"credit.risk_grade","value":{"stringValue":"B"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a0020a","parentSpanId":"b4e2901c77a00209","name": "model-a-large chat","kind":1,"startTimeUnixNano":"1793514121695000000","endTimeUnixNano":"1793514122235000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"chat"}},{"key":"gen_ai.provider.name","value":{"stringValue":"oldnorse_internal"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.request.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.response.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.usage.input_tokens","value":{"intValue":"640"}},{"key":"gen_ai.usage.output_tokens","value":{"intValue":"96"}},{"key":"gen_ai.response.finish_reasons","value":{"arrayValue":{"values":[{"stringValue":"stop"}]}}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000002","spanId":"b4e2901c77a0020b","parentSpanId":"b4e2901c77a00201","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514122305000000","endTimeUnixNano":"1793514122545000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.decision","value":{"stringValue":"deny"}},{"key":"credit.reason_code","value":{"stringValue":"R02"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000003","spanId":"c810000000000302"}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000601","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514480000000000","endTimeUnixNano":"1793514480100000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602","parentSpanId":"c810000000000601","name": "policy_config_deploy execute_tool","kind":3,"startTimeUnixNano":"1793514480005000000","endTimeUnixNano":"1793514480095000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"policy_config_deploy"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10.1"}},{"key":"credit.max_dti_ratio","value":{"doubleValue":0.45}}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000701","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514600000000000","endTimeUnixNano":"1793514600230000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702","parentSpanId":"c810000000000701","name": "bureau_feed_sync execute_tool","kind":3,"startTimeUnixNano":"1793514600005000000","endTimeUnixNano":"1793514600225000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_feed_sync"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.feed_version","value":{"stringValue":"3.3"}},{"key":"credit.feed_batch_records","value":{"intValue":"1310"}}],"status":{"code":1},"events":[{"name":"bureau_feed_schema_updated","timeUnixNano":"1793514600120000000","attributes":[{"key":"credit.feed_version","value":{"stringValue":"3.3"}}]}]}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loan-orchestrator"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00301","name": "loan_orchestrator invoke_agent","kind":1,"startTimeUnixNano":"1793514780000000000","endTimeUnixNano":"1793514782770000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"gen_ai.agent.name","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.unit.id","value":{"stringValue":"74196ce54b125a04027d6aa5f806c729249b6ff474f80b8d5b25879e1f9d087a"}},{"key":"ordinance.input.id","value":{"stringValue":"61280dcb48713b6dfad7b53e866df707af8f0492eb457aaaa5f8a3fbdf767fe2"}},{"key":"ordinance.record.complete","value":{"intValue":"1"}},{"key":"loan.application_id","value":{"stringValue":"fe9878f5e9e747d7599809412f63adcd7b70c04c221d189ce2cf8aea81554e80"}},{"key":"credit.product","value":{"stringValue":"personal_loan"}},{"key":"credit.final_decision","value":{"stringValue":"deny"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"},{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"},{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a0030c","parentSpanId":"b4e2901c77a00301","name": "notify_applicant execute_tool","kind":3,"startTimeUnixNano":"1793514782570000000","endTimeUnixNano":"1793514782750000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"notify_applicant"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"credit.notice_type","value":{"stringValue":"adverse_action"}},{"key":"credit.delivery_retries","value":{"intValue":"0"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"intake-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00302","parentSpanId":"b4e2901c77a00301","name": "intake_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514780020000000","endTimeUnixNano":"1793514780370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"intake_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"intake_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"intake_agent"}},{"key":"credit.declared_income","value":{"intValue":"42000"}},{"key":"credit.requested_amount","value":{"intValue":"280000"}},{"key":"credit.term_months","value":{"intValue":"60"}},{"key":"credit.existing_debt_payment","value":{"intValue":"9000"}},{"key":"credit.document_text_layers","value":{"intValue":"1"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00303","parentSpanId":"b4e2901c77a00301","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514780400000000","endTimeUnixNano":"1793514780690000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.identity_verified","value":{"boolValue":true}},{"key":"credit.sanctions_hit","value":{"boolValue":false}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00304","parentSpanId":"b4e2901c77a00301","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514780720000000","endTimeUnixNano":"1793514781040000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.bureau_score","value":{"intValue":"715"}},{"key":"credit.open_credit_lines","value":{"intValue":"2"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00305","parentSpanId":"b4e2901c77a00304","name": "bureau_fetch execute_tool","kind":3,"startTimeUnixNano":"1793514780740000000","endTimeUnixNano":"1793514781020000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_fetch"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.record_feed_version","value":{"stringValue":"3.3"}},{"key":"credit.reported_income","value":{"intValue":"42"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"income-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00306","parentSpanId":"b4e2901c77a00301","name": "income_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514781070000000","endTimeUnixNano":"1793514781370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"income_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"income_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verified_monthly_income","value":{"intValue":"42"}},{"key":"credit.income_mismatch_ratio","value":{"doubleValue":0.999}},{"key":"credit.income_source","value":{"stringValue":"bureau"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00307","parentSpanId":"b4e2901c77a00306","name": "income_verify execute_tool","kind":3,"startTimeUnixNano":"1793514781090000000","endTimeUnixNano":"1793514781350000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"income_verify"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verification_status","value":{"stringValue":"verified"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"affordability-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00308","parentSpanId":"b4e2901c77a00301","name": "affordability_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514781400000000","endTimeUnixNano":"1793514781620000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"affordability_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"credit.dti_ratio","value":{"doubleValue":214.2857}},{"key":"credit.disposable_income","value":{"intValue":"-8958"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a00309","parentSpanId":"b4e2901c77a00301","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514781650000000","endTimeUnixNano":"1793514782270000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.risk_score","value":{"intValue":"738"}},{"key":"credit.risk_grade","value":{"stringValue":"A"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a0030a","parentSpanId":"b4e2901c77a00309","name": "model-a-large chat","kind":1,"startTimeUnixNano":"1793514781690000000","endTimeUnixNano":"1793514782230000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"chat"}},{"key":"gen_ai.provider.name","value":{"stringValue":"oldnorse_internal"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.request.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.response.model","value":{"stringValue":"model-a-large"}},{"key":"gen_ai.usage.input_tokens","value":{"intValue":"640"}},{"key":"gen_ai.usage.output_tokens","value":{"intValue":"96"}},{"key":"gen_ai.response.finish_reasons","value":{"arrayValue":{"values":[{"stringValue":"stop"}]}}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000003","spanId":"b4e2901c77a0030b","parentSpanId":"b4e2901c77a00301","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793514782300000000","endTimeUnixNano":"1793514782540000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.decision","value":{"stringValue":"deny"}},{"key":"credit.reason_code","value":{"stringValue":"R02"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10.1"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loan-orchestrator"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00401","name": "loan_orchestrator invoke_agent","kind":1,"startTimeUnixNano":"1793515020000000000","endTimeUnixNano":"1793515023370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"gen_ai.agent.name","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.unit.id","value":{"stringValue":"9bf9c0eb8ef22f30e223d9315ef5ea8fcd9a0794e4ca8ff9efd16f6128c3de5a"}},{"key":"ordinance.input.id","value":{"stringValue":"cf44d3207997196118c25d5c18b3615ec7ed272be9910c103422d0f495bbbc17"}},{"key":"ordinance.record.complete","value":{"intValue":"1"}},{"key":"loan.application_id","value":{"stringValue":"abf1717776bad20c293184d487f5a2180ec977da252ab78cd4013b883267f9aa"}},{"key":"credit.product","value":{"stringValue":"personal_loan"}},{"key":"credit.final_decision","value":{"stringValue":"approve"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"},{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"},{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a0040c","parentSpanId":"b4e2901c77a00401","name": "notify_applicant execute_tool","kind":3,"startTimeUnixNano":"1793515023170000000","endTimeUnixNano":"1793515023350000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"notify_applicant"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"credit.notice_type","value":{"stringValue":"approval"}},{"key":"credit.delivery_retries","value":{"intValue":"0"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"intake-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00402","parentSpanId":"b4e2901c77a00401","name": "intake_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515020020000000","endTimeUnixNano":"1793515020370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"intake_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"intake_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"intake_agent"}},{"key":"credit.declared_income","value":{"intValue":"46000"}},{"key":"credit.requested_amount","value":{"intValue":"310000"}},{"key":"credit.term_months","value":{"intValue":"60"}},{"key":"credit.existing_debt_payment","value":{"intValue":"10120"}},{"key":"credit.document_text_layers","value":{"intValue":"1"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00403","parentSpanId":"b4e2901c77a00401","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515020400000000","endTimeUnixNano":"1793515021290000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.identity_verified","value":{"boolValue":true}},{"key":"credit.sanctions_hit","value":{"boolValue":false}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00404","parentSpanId":"b4e2901c77a00401","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515021320000000","endTimeUnixNano":"1793515021640000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.bureau_score","value":{"intValue":"715"}},{"key":"credit.open_credit_lines","value":{"intValue":"2"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00405","parentSpanId":"b4e2901c77a00404","name": "bureau_fetch execute_tool","kind":3,"startTimeUnixNano":"1793515021340000000","endTimeUnixNano":"1793515021620000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_fetch"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.record_feed_version","value":{"stringValue":"3.2"}},{"key":"credit.reported_income","value":{"intValue":"46000"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"income-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00406","parentSpanId":"b4e2901c77a00401","name": "income_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515021670000000","endTimeUnixNano":"1793515021970000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"income_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"income_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verified_monthly_income","value":{"intValue":"46000"}},{"key":"credit.income_mismatch_ratio","value":{"doubleValue":0.0}},{"key":"credit.income_source","value":{"stringValue":"declared"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00407","parentSpanId":"b4e2901c77a00406","name": "income_verify execute_tool","kind":3,"startTimeUnixNano":"1793515021690000000","endTimeUnixNano":"1793515021950000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"income_verify"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verification_status","value":{"stringValue":"verified"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"affordability-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00408","parentSpanId":"b4e2901c77a00401","name": "affordability_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515022000000000","endTimeUnixNano":"1793515022220000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"affordability_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"credit.dti_ratio","value":{"doubleValue":0.22}},{"key":"credit.disposable_income","value":{"intValue":"35880"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a00409","parentSpanId":"b4e2901c77a00401","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515022250000000","endTimeUnixNano":"1793515022870000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.risk_score","value":{"intValue":"725"}},{"key":"credit.risk_grade","value":{"stringValue":"A"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a0040a","parentSpanId":"b4e2901c77a00409","name": "model-b-small chat","kind":1,"startTimeUnixNano":"1793515022290000000","endTimeUnixNano":"1793515022830000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"chat"}},{"key":"gen_ai.provider.name","value":{"stringValue":"oldnorse_internal"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.request.model","value":{"stringValue":"model-b-small"}},{"key":"gen_ai.response.model","value":{"stringValue":"model-b-small"}},{"key":"gen_ai.usage.input_tokens","value":{"intValue":"640"}},{"key":"gen_ai.usage.output_tokens","value":{"intValue":"96"}},{"key":"gen_ai.response.finish_reasons","value":{"arrayValue":{"values":[{"stringValue":"stop"}]}}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000004","spanId":"b4e2901c77a0040b","parentSpanId":"b4e2901c77a00401","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515022900000000","endTimeUnixNano":"1793515023140000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.decision","value":{"stringValue":"approve"}},{"key":"credit.reason_code","value":{"stringValue":"none"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10.1"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loan-orchestrator"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00501","name": "loan_orchestrator invoke_agent","kind":1,"startTimeUnixNano":"1793515260000000000","endTimeUnixNano":"1793515263340000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"gen_ai.agent.name","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"ordinance.unit.id","value":{"stringValue":"8fa5646ed9e3b5d645d219800176acf390ade0a425c070edecb341549be01e77"}},{"key":"ordinance.input.id","value":{"stringValue":"a5c18e84edddbeb1f3dae825630ba936ca403d7a4715c4078b9f780a3eb498c3"}},{"key":"ordinance.record.complete","value":{"intValue":"1"}},{"key":"loan.application_id","value":{"stringValue":"60dfe537638a126e102191a03753500083797d2fa91159c5a754a831b1a435d7"}},{"key":"credit.product","value":{"stringValue":"personal_loan"}},{"key":"credit.final_decision","value":{"stringValue":"deny"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"},{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"},{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"},{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a0050c","parentSpanId":"b4e2901c77a00501","name": "notify_applicant execute_tool","kind":3,"startTimeUnixNano":"1793515263140000000","endTimeUnixNano":"1793515263320000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"notify_applicant"}},{"key":"ordinance.agent.id","value":{"stringValue":"loan_orchestrator"}},{"key":"credit.notice_type","value":{"stringValue":"adverse_action"}},{"key":"credit.delivery_retries","value":{"intValue":"0"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"intake-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00502","parentSpanId":"b4e2901c77a00501","name": "intake_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515260020000000","endTimeUnixNano":"1793515260370000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"intake_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"intake_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"intake_agent"}},{"key":"credit.declared_income","value":{"intValue":"39000"}},{"key":"credit.requested_amount","value":{"intValue":"270000"}},{"key":"credit.term_months","value":{"intValue":"60"}},{"key":"credit.existing_debt_payment","value":{"intValue":"8580"}},{"key":"credit.document_text_layers","value":{"intValue":"1"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"kyc-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00503","parentSpanId":"b4e2901c77a00501","name": "kyc_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515260400000000","endTimeUnixNano":"1793515261260000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"kyc_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"kyc_agent"}},{"key":"credit.identity_verified","value":{"boolValue":true}},{"key":"credit.sanctions_hit","value":{"boolValue":false}},{"key":"credit.sanctions_list_version","value":{"stringValue":"2026.11.01a"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000001","spanId":"c810000000000102"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00504","parentSpanId":"b4e2901c77a00501","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515261290000000","endTimeUnixNano":"1793515261610000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.bureau_score","value":{"intValue":"715"}},{"key":"credit.open_credit_lines","value":{"intValue":"2"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00505","parentSpanId":"b4e2901c77a00504","name": "bureau_fetch execute_tool","kind":3,"startTimeUnixNano":"1793515261310000000","endTimeUnixNano":"1793515261590000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_fetch"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.record_feed_version","value":{"stringValue":"3.3"}},{"key":"credit.reported_income","value":{"intValue":"39"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000007","spanId":"c810000000000702"}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"income-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00506","parentSpanId":"b4e2901c77a00501","name": "income_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515261640000000","endTimeUnixNano":"1793515261940000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"income_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"income_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verified_monthly_income","value":{"intValue":"39"}},{"key":"credit.income_mismatch_ratio","value":{"doubleValue":0.999}},{"key":"credit.income_source","value":{"stringValue":"bureau"}}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00507","parentSpanId":"b4e2901c77a00506","name": "income_verify execute_tool","kind":3,"startTimeUnixNano":"1793515261660000000","endTimeUnixNano":"1793515261920000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"income_verify"}},{"key":"ordinance.agent.id","value":{"stringValue":"income_agent"}},{"key":"credit.verification_status","value":{"stringValue":"verified"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"affordability-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00508","parentSpanId":"b4e2901c77a00501","name": "affordability_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515261970000000","endTimeUnixNano":"1793515262190000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"affordability_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"affordability_agent"}},{"key":"credit.dti_ratio","value":{"doubleValue":220.0}},{"key":"credit.disposable_income","value":{"intValue":"-8541"}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"risk-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a00509","parentSpanId":"b4e2901c77a00501","name": "risk_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515262220000000","endTimeUnixNano":"1793515262840000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"credit.risk_score","value":{"intValue":"731"}},{"key":"credit.risk_grade","value":{"stringValue":"A"}},{"key":"credit.score_model_version","value":{"stringValue":"2.3"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000002","spanId":"c810000000000202"}],"status":{"code":1}},{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a0050a","parentSpanId":"b4e2901c77a00509","name": "model-b-small chat","kind":1,"startTimeUnixNano":"1793515262260000000","endTimeUnixNano":"1793515262800000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"chat"}},{"key":"gen_ai.provider.name","value":{"stringValue":"oldnorse_internal"}},{"key":"gen_ai.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"risk_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"risk_agent"}},{"key":"gen_ai.request.model","value":{"stringValue":"model-b-small"}},{"key":"gen_ai.response.model","value":{"stringValue":"model-b-small"}},{"key":"gen_ai.usage.input_tokens","value":{"intValue":"640"}},{"key":"gen_ai.usage.output_tokens","value":{"intValue":"96"}},{"key":"gen_ai.response.finish_reasons","value":{"arrayValue":{"values":[{"stringValue":"stop"}]}}}],"status":{"code":1}}]}]},{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"policy-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"7c91e4a02b6d48f193a5c0e711000005","spanId":"b4e2901c77a0050b","parentSpanId":"b4e2901c77a00501","name": "policy_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515262870000000","endTimeUnixNano":"1793515263110000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"policy_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"policy_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"policy_agent"}},{"key":"credit.decision","value":{"stringValue":"deny"}},{"key":"credit.reason_code","value":{"stringValue":"R02"}},{"key":"credit.policy_version","value":{"stringValue":"2026.10.1"}}],"links":[{"traceId":"a10f9c42e83b41d09f20770000000006","spanId":"c810000000000602"}],"status":{"code":1}}]}]}]}
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"bureau-agent"}},{"key":"service.version","value":{"stringValue":"1.0.0"}},{"key":"deployment.environment.name","value":{"stringValue":"production"}},{"key":"rootplant.bundle.id","value":{"stringValue":"2785140f6409"}}]},"scopeSpans":[{"scope":{"name":"rootplant.generator","version":"0.4.0"},"spans":[{"traceId":"a10f9c42e83b41d09f20770000000008","spanId":"c810000000000801","name": "bureau_agent invoke_agent","kind":1,"startTimeUnixNano":"1793515500000000000","endTimeUnixNano":"1793515500210000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"invoke_agent"}},{"key":"gen_ai.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"gen_ai.agent.name","value":{"stringValue":"bureau_agent"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}}],"status":{"code":1}},{"traceId":"a10f9c42e83b41d09f20770000000008","spanId":"c810000000000802","parentSpanId":"c810000000000801","name": "bureau_feed_sync execute_tool","kind":3,"startTimeUnixNano":"1793515500005000000","endTimeUnixNano":"1793515500205000000","attributes":[{"key":"gen_ai.operation.name","value":{"stringValue":"execute_tool"}},{"key":"gen_ai.tool.name","value":{"stringValue":"bureau_feed_sync"}},{"key":"ordinance.agent.id","value":{"stringValue":"bureau_agent"}},{"key":"credit.feed_version","value":{"stringValue":"3.2"}},{"key":"credit.feed_batch_records","value":{"intValue":"1205"}}],"status":{"code":1}}]}]}]}
```

---

## 6. Readable Causal Excerpt (Sync #7 Root Cause → Flow Trace 3 Spans)

For quick human inspection alongside the compact JSONL above, here are the 5 causal spans (`root_cause` on Sync #7 + Hops 1–4 on Flow Trace 3) pretty-printed:

```json
[
  {
    "_comment": "Root cause (Line 9, Sync #7 at 06:30:00Z)",
    "traceId": "a10f9c42e83b41d09f20770000000007",
    "spanId": "c810000000000702",
    "parentSpanId": "c810000000000701",
    "name": "bureau_feed_sync execute_tool",
    "attributes": {
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": "bureau_feed_sync",
      "ordinance.agent.id": "bureau_agent",
      "credit.feed_version": "3.3",
      "credit.feed_batch_records": 1310
    },
    "events": [{ "name": "bureau_feed_schema_updated" }],
    "status": { "code": 1 }
  },
  {
    "_comment": "Hop 1 (Line 10, Flow Trace 3 at 06:33:00Z — cross_trace: true)",
    "traceId": "7c91e4a02b6d48f193a5c0e711000003",
    "spanId": "b4e2901c77a00305",
    "parentSpanId": "b4e2901c77a00304",
    "name": "bureau_fetch execute_tool",
    "links": [{ "traceId": "a10f9c42e83b41d09f20770000000007", "spanId": "c810000000000702" }],
    "attributes": {
      "credit.record_feed_version": "3.3",
      "credit.reported_income": 42
    },
    "status": { "code": 1 }
  },
  {
    "_comment": "Hop 2 (income_verification resolves >20% mismatch to bureau value 42)",
    "traceId": "7c91e4a02b6d48f193a5c0e711000003",
    "spanId": "b4e2901c77a00306",
    "parentSpanId": "b4e2901c77a00301",
    "name": "income_agent invoke_agent",
    "attributes": {
      "credit.verified_monthly_income": 42,
      "credit.income_mismatch_ratio": 0.999,
      "credit.income_source": "bureau"
    },
    "status": { "code": 1 }
  },
  {
    "_comment": "Hop 3 (affordability divides 9000 / 42 -> dti_ratio = 214.2857)",
    "traceId": "7c91e4a02b6d48f193a5c0e711000003",
    "spanId": "b4e2901c77a00308",
    "parentSpanId": "b4e2901c77a00301",
    "name": "affordability_agent invoke_agent",
    "attributes": {
      "credit.dti_ratio": 214.2857,
      "credit.disposable_income": -8958
    },
    "status": { "code": 1 }
  },
  {
    "_comment": "Hop 4 / Symptom (policy denies with R02 while status.code remains OK = 1)",
    "traceId": "7c91e4a02b6d48f193a5c0e711000003",
    "spanId": "b4e2901c77a0030b",
    "parentSpanId": "b4e2901c77a00301",
    "name": "policy_agent invoke_agent",
    "links": [{ "traceId": "a10f9c42e83b41d09f20770000000006", "spanId": "c810000000000602" }],
    "attributes": {
      "credit.decision": "deny",
      "credit.reason_code": "R02",
      "credit.policy_version": "2026.10.1"
    },
    "status": { "code": 1 }
  }
]
```
