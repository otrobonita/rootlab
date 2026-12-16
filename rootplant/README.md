# Rootplant

*Causal traces with ground truth attached.*

Rootplant is a standalone, browser-native synthetic OpenTelemetry trace generator and validator for AI agent systems. Pick or dial in a scenario ("patch"), plant a multi-hop root cause with realistic shared-state sync traces and correlated decoys, validate the output against Level 1 OTLP and Level 2 compatibility rules, and eject a deterministic `.zip` bundle with `ground-truth.json` attached.

Everything runs locally in your browser inside a dedicated Web Worker — no backend is required, and after first load the static app works offline. Rootplant runs on its own.

Before you change anything, read [AGENTS.md](AGENTS.md): the rules for a change, for commits and for what must never be committed.

## Quick start (PowerShell)

From this folder (`rootplant/`). The commands on this page are the same in a POSIX shell (bash, zsh), except where a POSIX
form is given beside them:

```powershell
npm ci --ignore-scripts
npm run dev
```

Open `http://127.0.0.1:4420` in your browser. The server always uses that port: if another server already holds it, it
stops and says so. Stop the other one first.

| Task | PowerShell command |
|---|---|
| Everything a change must pass (typecheck, check, tests, build, browser test) | `npm run verify` |
| The same without the build and the browser test | `npm run verify:fast` |
| Run all tests | `npm test` |
| Typecheck | `npm run typecheck` |
| Production build (`dist/`, with licences and `sbom.cdx.json`) | `npm run build` |
| Check the files and the history | `npm run check` / `npm run history-check` |
| Known weaknesses in the packages | `npm run audit` |
| Preview static `dist/` (`127.0.0.1:4420`) | `npm run preview` |
| Visual captures (UI polish, needs `npx playwright install chromium` once) | `npm run visual -- capture <label>` / `npm run visual -- diff <before> <after>` |

## From a shell

The `rootplant` command runs the same core without a browser, for scripts and agents. It says what can be chosen, so
nobody has to read the source to learn a template or a fault type.

```powershell
npm run rootplant -- list faults --template credit
```

```powershell
npm run rootplant -- generate --template logistics --fault stale_cache --seed 31 --traces 800 --out bundles
```

`list` prints templates, fault types, built-in scenarios and decoys. `generate` writes one bundle, the same files as the
page's download, validated first; the same flags give the same bytes, and the manifest names the commit that made it.
`validate` checks a bundle's zip. `scenario` prints the scenario that a set of flags gives, checked. `schema` prints a
published JSON Schema. Each takes `--json` and `--help`.

### Without a checkout

Each release carries the command as one file, `rootplant.mjs`, with its hash in `SHA256SUMS`. It needs only Node.js 22.12
or later. Download both, check the hash, then run it. In PowerShell:

```powershell
curl.exe -fsSLo rootplant.mjs https://rootplant.vercel.app/cli
```

```powershell
curl.exe -fsSLo SHA256SUMS https://rootplant.vercel.app/cli/SHA256SUMS
```

```powershell
(Get-FileHash rootplant.mjs -Algorithm SHA256).Hash.ToLower() -eq (Get-Content SHA256SUMS).Split(" ")[0]
```

```powershell
node rootplant.mjs --version
```

In a POSIX shell:

```sh
curl -fsSLO https://rootplant.vercel.app/cli/SHA256SUMS
curl -fsSLo rootplant.mjs https://rootplant.vercel.app/cli
sha256sum -c SHA256SUMS
node rootplant.mjs --version
```

The short address leads to the latest release on GitHub. For a fixed version, take the files from that release instead.
The file holds the licence text of every package in it.

To build the file yourself from a checkout (it says the commit it was built from):

```powershell
npm run build:cli
```

```powershell
node dist-cli/rootplant.mjs --version
```

A whole set, with negative controls and an `index.json` that says what each bundle holds:

```powershell
npm run rootplant -- suite --templates credit,logistics,healthcare --faults all --seeds 31,32,33 --sizes 200,800 --negatives inert,shuffled --signals traces --out set1
```

Add `--plan` to see what it would make without making it. `npm run rootplant -- validate set1` checks every bundle of the
folder and the folder against its index. The rules are in [specs/cli-spec.md](specs/cli-spec.md) and
[specs/cli-conventions.md](specs/cli-conventions.md).

### For agents

The command runs on the machine that calls it. It opens no network connection and calls no model, so making bundles costs
disk and CPU there and nothing elsewhere. What costs is reading them: the telemetry of one bundle is megabytes of text, and
an agent that reads it into its context pays for every token. So:

- **Plan before a set.** Run `suite … --plan --json` first and read how many bundles it would make. The set of the example
  above is 468 bundles: about 245 MB with `--signals traces`, and several times that with logs and metrics. A bundle of
  200 traces is about 220 KB and takes under a second; one of 800 traces is about 820 KB and takes under two.
- **Read the summary, not the files.** Use `--json --quiet` and read the JSON that the command prints, or `index.json` of a
  set. They name every file with its hash and counts.
- **Let the command check.** `validate <zip|folder>` says whether a bundle or a set is sound. There is no need to open the
  files to find out. It says whether the answer key is sound and nothing of what it holds; `--show-key` says more.
- **Keep the answer key out of the analysis.** When the bundles test an engine, the engine must not see
  `ground-truth.json`, `scenario.yaml` or `index.json`, and neither must the agent that runs it until the engine has named a
  cause. Give the engine the telemetry files alone. `--names opaque` keeps the fault out of the file names too.

## What a bundle contains

**Generate dataset** and **Download dataset (ZIP)** produce `rootplant-<scenario-name>-<seed>-<bundle-id>.zip`. The bundle id is a hash of the scenario and the version that made it, so two different bundles never share a name; every resource in the telemetry carries it as `rootplant.bundle.id`:

| File | Description |
|---|---|
| `traces.otlp.json` | Single-line OTLP/JSON Lines (`ExportTraceServiceRequest` per line), ready for the OpenTelemetry Collector `otlpjsonfile` receiver, Jaeger or Langfuse |
| `logs.otlp.json` | Correlated structured OTLP/JSON Lines (`ExportLogsServiceRequest` per line), when `logs` signal is enabled |
| `metrics.otlp.json` | Aggregated step/operation histograms (`ExportMetricsServiceRequest` per line) with span exemplars, when `metrics` signal is enabled |
| `ground-truth.json` | Causal answer key (`root_cause`, ordered `chain` hops, `symptoms`, `decoys` with `why_not_causal`, `affected_traces`, and `variable_answer_key`) |
| `scenario.yaml` | Exact scenario definition (with RFC 6902 `history` audit trail) that produced the dataset |
| `edge.yaml` | The bundle's own allowlist for the analysis platform's edge gate, derived from the template's attribute catalog (`allow`, `vocab`, `pseudonym`, `ids: hmac`, `links: keep`), so every causal signal survives the gate |
| `actions.yaml` | The template's tools as mandate actions for the platform (the `gen_ai.tool.name` vocabulary) |
| `manifest.json` | Generator/schema/semconv versions, trace/span counts, deterministic `generated_at`, SHA-256 digests of every file, and `traces_id` = `otlp-` + the first 12 hex of the SHA-256 of `traces.otlp.json` (a short, stable id for the traces file) |
| `twin/*` | Optional counterfactual twin dataset generated with the same seed and the fault disabled (`RP-GEN-050`) |
| `exports/*` | Only when a **Trace format** is chosen next to Download (`RP-OUT-008`): `traces.zipkin.json` (Zipkin v2), `traces.jaeger.json` (what the Jaeger UI imports) and `traces.chrome.json` (Chrome Trace Event, for `chrome://tracing`, Perfetto and Speedscope), and the same under `exports/twin/`. They keep the trace and span ids of the OTLP files, so `ground-truth.json` names the same spans, and each is listed in `manifest.json` with its SHA-256. A download with no format chosen has no `exports/`. Span links stay in Jaeger only, and logs and metrics are not converted. |

## Use with your own tool

A bundle tests the tool you already use for traces. You load the telemetry into it, let it find a cause, and compare what it
found with the answer key. How you compare is up to you; Rootproof (planned) will score it for you later.

**1. Make a bundle with a window that ends now.** Many tools drop or hide data much older than now, or later than now, and a
bundle's times start at the scenario's `time_anchor`. With `now`, the window is the last 12 hours, or as long as `--window` says:

```powershell
npm run rootplant -- generate --template credit --fault stale_cache --time-anchor now --signals traces,logs,metrics --unpack --out mine
```

**2. Load the telemetry with an OpenTelemetry Collector.** The `otlpjsonfile` receiver of the Collector's contrib build reads
the files as they are (RP-OUT-004); any exporter sends them on. Point the exporter at your tool's OTLP address:

```yaml
receivers:
  otlpjsonfile/traces:
    include: [mine/rootplant-*/traces.otlp.json]
    start_at: beginning
  otlpjsonfile/logs:
    include: [mine/rootplant-*/logs.otlp.json]
    start_at: beginning
  otlpjsonfile/metrics:
    include: [mine/rootplant-*/metrics.otlp.json]
    start_at: beginning
exporters:
  otlphttp/mytool:
    endpoint: https://otlp.example.com   # your tool's OTLP/HTTP address, and its key in headers if it asks for one
service:
  pipelines:
    traces: { receivers: [otlpjsonfile/traces], exporters: [otlphttp/mytool] }
    logs: { receivers: [otlpjsonfile/logs], exporters: [otlphttp/mytool] }
    metrics: { receivers: [otlpjsonfile/metrics], exporters: [otlphttp/mytool] }
```

Add a second exporter to the same pipelines to send the same bundle to two tools and compare them.

**3. Check three things in your tool before you trust what it says.**

- **No sampling.** The answer key counts exactly which traces the fault harmed. A tool or an agent that keeps a share of the
  traces drops evidence.
- **Span links are kept.** Shared state (a feed sync, a model release, a policy deploy) is a trace of its own, and the flows
  that read it link to it. A cause often sits in such a trace, one link away from where the harm shows.
- **One bundle at a time.** Every resource carries `rootplant.bundle.id`. Filter on it when more than one bundle is loaded.

**4. Let the tool name a cause, then open `ground-truth.json`.** Not before: the answer key is the one file the tool must not
see. Compare in this order:

| Field | Question |
| --- | --- |
| `root_cause.origin` | Did the tool name this component first? Then it found the cause. |
| `chain` | Did it name a step of the path instead? Then it found where the harm shows, not where it began. |
| `decoys` | Did it name one of these? Then it was misled; `why_not_causal` says why. |
| `affected_trace_ids` | Do the traces it singled out match these? |
| `root_cause` is `null` | A negative control: nothing was planted, and any cause named is a false alarm. |

The rules are in [schema/bundle-format.md](../schema/bundle-format.md), section 5, and made exact in [schema/scoring.md](../schema/scoring.md), with the format of an answer (`answer.schema.json`). A score on one bundle says little; a set
made with `suite` and its negative controls says more.

## Test suites

**Generate Tests** saves `rootplant-tests-<scenario-name>.zip` for judging an analysis engine: 27 datasets with real causes (a control, harder variants and two negative controls over three seeds), checks of the data, a correlation panel and PC-stable to compare with, and `EXPECTATIONS.md` with the decision rule and the bundles' hashes, written before anything runs. It takes about a minute. The same scenario gives the same bytes. No AI takes part.

A pass means the engine did better than the baselines on this data. It does not mean the engine works on real traffic, and the model was written by people, so an independent benchmark is still needed.

Every bundle is made from a causal world (RP-SCN-058): the values are computed from their causes, and the bundle's answer key comes from a replay of the same world without the fault: a trace is affected when its outcome differs. All three templates have such a world, and every fault type of each is an entry in [src/core/fault-catalogue.ts](src/core/fault-catalogue.ts). The worlds of `logistics` and `healthcare` are the credit world in their own terms. A scenario can carry its own `causal_model` instead (see [specs/root-plant-spec.md](specs/root-plant-spec.md) §5.4). With `generation: legacy`, or the Causal world switch off in Advanced, a bundle is made as before: the outcome is drawn first, and the same seed gives the same data. The plan is [specs/causal-world-plan.md](specs/causal-world-plan.md).

## Templates & presets

- **`credit`** (*Old Norse Bank — Retail Credit Decisioning*, high-risk Annex III 5(b)): 8 agents, 4 recurring shared-state sync flows (`bureau_feed_sync`, `sanctions_list_sync`, `score_model_release`, `policy_config_deploy`), 24 fault types (`poisoned_data`, `stale_cache`, `tool_timeout`, `model_drift`, `policy_misconfig`, `prompt_injection`, `slow_dependency`, `context_bleed`, `duplicate_effect`, `handoff_race`, `lossy_handoff`, `contract_mismatch`, `misrouted_call`, `crossed_fields`, `partial_refresh`, `short_circuit`, `hot_swap`, `stand_in`, `renamed_setting`, `silent_refusal`, `reversed_grades`, `complement_ratio`, `paired_trigger`, `clipped_answer`), and 5 realistic decoys.
- **`logistics`** (*Skagerak Freight — Cold-Chain Autonomous Routing*): 8 agents, 4 recurring sync flows, 24 fault types, and 5 cold-chain decoys.
- **`healthcare`** (*Nordvik University Hospital — Medication order checking*): 8 agents, 4 recurring sync flows, 24 fault types, and 5 decoys.

## Visual identity & accessibility

Rootplant uses the **Field Unit** skeuomorphic instrument surface: a bone powder-coated chassis, dark rotary knobs and dual fader whose hard stops are the template span range (`10` and `12` for credit), a flip-up safety cover over `annotated` mode, dark CRT oscilloscope preview, and plain-English help popovers (`<= 60` words) on all 16 sections.

- Every parameter is keyboard-operable (`Arrow`, `Shift+Arrow`, `Home`, `End`, and `Enter` / double-click inline numeric entry).
- Below `1200 px` viewport width, Rootplant switches to a single-column **List View** (the width decides; there is no manual switch), usable down to `390 px` mobile screens.
- Checked with `axe-core` in the tests: no WCAG 2.1 Level A violation that its automatic rules can find. That covers part of Level A, not all of it.
- **Physical finish** (spec §10.7): one top-left light across the panel. Machined knobs whose grip and pointer turn under fixed lighting, keys that press and latch, glass-lens status lights, a recessed fader slot, a CRT bezel with phosphor glow, and a faint powder-coat grain. All depth values are `:root` tokens in `src/ui/styles.css`; `npm run visual` compares the panel against its own earlier captures.
- **The quotes are only quotes.** Above Validation Lights the panel shows one of two quotes, by George E. P. Box or by Judea Pearl. They are quoted from their published work and nothing more: neither of them has had any part in Rootplant, and neither endorses it.

## Privacy & boundaries

- **Local-only runtime.** Dev and preview servers bind exclusively to `127.0.0.1`. Telemetry generation and validation run in the browser; a dataset leaves it only when you press Send.
- **Content-free & fictional by construction.** All agent names, organizations, models (`model-a-large`, `model-b-small`), and values are synthetic (`L2-008..010`, `RP-NFR-003`).
- **No AI in the app.** Rootplant has no AI assistant and calls no model provider (removed 2026-11-15).
- **Data leaves only on Send.** A generated dataset is uploaded only when you press Send, to the trace gateway at the address shown in Send's settings (`http://127.0.0.1:4318` by default). The gateway gets the traces only and never the answer key. Rootplant stores no credentials; a gateway's token is kept in memory for the open page only (`RP-UX-070`, [specs/analysis-targets.md](specs/analysis-targets.md)).

## Dependencies

Rootplant is a TypeScript + Vite static browser application (`RP-ARC-004`, `RP-ARC-006`). Every dependency is pinned to one exact version and installed without install scripts. [NOTICE.md](NOTICE.md) lists what the built app bundles, with licences:

- **Runtime:** `ajv` (JSON Schema Draft 2020-12 validation, precompiled before the build), `fflate` (deterministic browser ZIP archiving), `yaml` (YAML 1.2 scenario/template/help parsing), `@fontsource/barlow-condensed` and `@fontsource/ibm-plex-mono` (offline-bundled Field Unit typography), `three` (WebGL drawing for the trace graphs in the Inspector; bundled as its own chunk and fetched only when the Traces tab first opens, so it is available offline after it has been opened once online).
- **Development & test:** `typescript`, `vite`, `vitest`, `jsdom`, `axe-core` (WCAG 2.1 Level A audit), `playwright` (the browser test and visual captures), `pixelmatch`, `pngjs`, `@types/node`, `@types/three`.

## Further reading

- [ARCHITECTURE.md](ARCHITECTURE.md) — internal module boundaries, PRNG determinism, worker protocol, and validator architecture.
- [specs/root-plant-spec.md](specs/root-plant-spec.md) — normative Rootplant v1 specification (Draft 0.4).
- [SECURITY.md](SECURITY.md) — what holds today, what enforces it, and what is not in place yet.
- [CONTRIBUTING.md](CONTRIBUTING.md) — set-up, signed commits and the steps of a change.
- [NOTICE.md](NOTICE.md) — the bundled packages and their licences.
- [LICENSE](LICENSE) — Apache License 2.0, Jesper Karlsson (aka Otrobonita).
- [../schema/bundle-format.md](../schema/bundle-format.md) — the bundle format, for whoever reads or writes bundles. The format and its JSON Schemas (`../schema/`) are under the Apache License, Version 2.0 ([schemas/NOTICE](schemas/NOTICE)).
