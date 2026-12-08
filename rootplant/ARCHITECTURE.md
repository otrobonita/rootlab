# Rootplant architecture

How the parts of **Rootplant** fit together. [specs/root-plant-spec.md](specs/root-plant-spec.md) is the normative specification; [specs/scenario-schema.md](specs/scenario-schema.md), [specs/ground-truth-schema.md](specs/ground-truth-schema.md), and [specs/golden-example-bundle.md](specs/golden-example-bundle.md) define the schemas and golden reference fixture.

## The idea in one paragraph

A scenario may carry a **causal model** (`src/core/causal-model.ts`): the generator then computes values from their causes, measures the fault by a replay with the same random numbers, and derives affected traces and the answer key from it. Without a model the older path runs unchanged, and earlier bundles regenerate byte for byte. **Generate Tests** (`src/core/test-suite.ts`) builds a deterministic suite of such bundles with checks of the data, baselines and expectations.

Rootplant separates **scenario design** (`Scenario` + immutable industry `TemplateDefinition`) from **pure deterministic synthesis** (`generateBundle(scenario, seed)`) and **standalone verification** (`validateBundle(bundle)`). The UI edits a scenario (through hardware controls, each change recorded as an RFC 6902 JSON Patch), dispatches generation and validation to a dedicated Web Worker so the main thread stays responsive, and packages the verified OTLP JSON Lines files, `ground-truth.json`, `scenario.yaml`, and `manifest.json` into a byte-reproducible `.zip` archive.

## Components

```mermaid
flowchart LR
  subgraph content["Schemas & Content"]
    SCH["../schema/*.schema.json"]
    TPL["src/content/templates/*.yaml"]
    HLP["src/content/help.en.yaml"]
  end

  subgraph ui["Main Thread UI (src/ui/)"]
    APP["app.ts + mountRootplant()"]
    CTL["controls.ts (Knobs, Fader, Switches)"]
    SCP["scope.ts (CRT Timeline Preview)"]
    ABT["about-modal.ts"]
  end

  subgraph worker["Web Worker (src/worker/)"]
    WRK["rootplant.worker.ts"]
  end

  subgraph core["Pure Core (src/core/)"]
    SCN["scenario.ts (Ajv 2020-12 + RFC 6902)"]
    GEN["generator.ts + prng.ts (xoshiro128**)"]
    VAL["validator.ts (L1-001..010, L2-001..012)"]
    ZIP["bundle.ts + hash.ts (fflate + SHA-256)"]
  end

  HLP --> APP
  APP --> CTL
  APP --> SCP
  APP --> ABT
  APP <--> WRK
  APP --> SCN
  WRK --> GEN
  WRK --> VAL
  WRK --> ZIP
  SCH --> SCN
  SCH --> VAL
  TPL --> GEN
  TPL --> SCN
```

| Layer | Files | Responsibility | Side effects |
|---|---|---|---|
| Published schemas | `../schema/*.schema.json`, `public/schemas/rootplant/v1/*.json` | JSON Schema Draft 2020-12 contracts for scenarios and ground truth (`RP-SCH-001`) | none |
| Templates & help | `src/content/templates/credit.yaml`, `logistics.yaml`, `src/content/help.en.yaml` | Industry agents, tools, sync cadences, fault chains, decoys, and plain-English section help (`RP-UX-027`) | none |
| PRNG & hashing | `src/core/prng.ts`, `src/core/hash.ts`, `src/core/duration.ts` | Pure `splitmix64` + `xoshiro128**` sub-streams and FIPS 180-4 SHA-256 (`RP-ARC-007`, `RP-GEN-001`) | none |
| Scenario & semconv | `src/core/scenario.ts`, `src/core/templates.ts`, `src/core/semconv.ts` | Schema + semantic validation (`RP-SCN-030..040`), OTel GenAI `1.37.0` / `1.40.0` attribute table, RFC 6902 patch engine & `history` log | none |
| Generator | `src/core/generator.ts`, `src/core/bundle.ts` | Pure synthesis of recurring sync traces, primary flow traces, correlated logs/metrics, blind vs. annotated modes, counterfactual `twin/`, and deterministic `.zip` output | none |
| Trace formats | `src/core/trace-formats.ts` | Zipkin v2, Jaeger and Chrome Trace Event files made from the OTLP traces, with the ids unchanged, added under `exports/` and listed in the manifest (`RP-OUT-008`, `RP-OUT-009`) | none |
| Standalone validator | `src/core/validator.ts` | Verifies any generated or uploaded bundle/files against `L1-001..010` and `L2-001..012` without invoking the generator (`RP-ARC-003`) | none |
| Worker bridge | `src/worker/protocol.ts`, `rootplant.worker.ts`, `client.ts` | Runs `plant` and `validate` off the UI thread (`RP-ARC-006`, `RP-NFR-004`) with automatic in-process fallback for Node/Vitest | Web Worker messages |
| Command line | `bin/rootplant.mjs`, `bin/shell.mjs`, `bin/single-file.mjs`, `scripts/build-cli.mjs`, `src/cli/main.ts`, `args.ts`, `io.ts`, `scenario-flags.ts`, `list.ts`, `bundles.ts`, `suite.ts`, `generated/` | The `rootplant` command (`RP-ARC-009`, [specs/cli-spec.md](specs/cli-spec.md)): `list`, `scenario`, `generate`, `suite`, `validate` and `schema`. `suite` makes a bundle folder: a matrix of bundles, negative controls and an `index.json` (`schemas/bundle-index.schema.json`), each bundle written as it is made and the index last. `generate` makes the bundle the page makes, with the Git version in the manifest and the end of the window as `generated_at`, so the zip is the same bytes each time. `runCli(argv, io)` in `src/cli/` is pure: arguments in; text, files to write and an exit code out. It calls the core and imports nothing from `src/ui/` or `src/worker/`, and they import nothing from it (rule `cli-apart`). `bin/shell.mjs` is the only part that reads or writes. `bin/rootplant.mjs` loads the code through Vite in middleware mode. `npm run build:cli` bundles `bin/single-file.mjs` into `dist-cli/rootplant.mjs`, one file that needs only Node and holds the version of its commit and the licences of the packages in it | Reads the files the caller names; writes only under `--out`, each file under another name first and then renamed; a Vite cache in `node_modules/.vite-cli`. No network |
| Field Unit UI | `src/ui/app.ts`, `controls.ts`, `scope.ts`, `about-modal.ts`, `help-modal.ts`, `help.ts`, `sound.ts`, `host-link.ts` (the link to a host's frame, `RP-ARC-008`), `styles.css` | Skeuomorphic front panel + `< 1200 px` responsive List View (width only, no manual switch, `RP-UX-043`), Help window with guide and control help (`RP-UX-056`), `<rootplant-panel>` custom element (`RP-ARC-005`), startup modal, simple view and Advanced switch (`view-mode.ts`, `RP-UX-072`). Physical finish (`RP-UX-057..069`): one top-left light model as `:root` tokens in `styles.css`, pressed/latched/unpowered keys, and an SVG knob whose rotors turn under fixed light | DOM, `localStorage['rootplant.about.hidden']` and `['rootplant.ui.advanced']`, `.zip` download, one hidden `<svg id="rp-knob-defs">` appended to `document.body` on first knob render (shared gradients, `RP-UX-065`), `html.rp-knob-grabbing` while a knob is dragged, Web Audio UI sounds (`sound.ts`; the audio context starts on the first user gesture, and calls are silent no-ops without `AudioContext`) |
| Send | `src/ui/analysis-targets.ts` | The split Send button's targets (a trace gateway by default, which gets the traces as OTLP/JSON; Ordinance), endpoint checks, settings in `localStorage['rootplant.analysis.v1']`, and the POST to the chosen target (`RP-UX-070`). No credentials | `fetch` POST of the generated zip, only on Send; opens the target's page in a named window |
| Inspector | `src/ui/inspector.ts`, `scope.ts`, `trace-graph-data.ts`, `trace-graph-scene.ts` | The screen area, with Timeline and Traces tabs (`RP-UX-073`). The Traces tab draws one of up to four traces of the generated dataset at a time, as a shader fabric with numbered agent nodes, arcs and a barrier (`RP-UX-071`). `trace-graph-data.ts` is pure: `buildGraphSet(bundle)` parses `traces.otlp.json`, picks the traces by behaviour (baseline, model call, denial, tool error), and turns each into nodes, shape values, numbers and texts. It knows no template: agents, the ratio and its `max_` limit, tokens and errors are read from span attributes, so both templates work. `trace-graph-scene.ts` is the only module that imports `three`; `inspector.ts` loads it with a dynamic `import()`, so it is a separate chunk | DOM, up to four WebGL contexts while the Traces tab is open (released when it closes), one extra chunk request on first use (cached by `sw.js` after that). Reads the last generated bundle; writes nothing to it |
| Visual capture harness (dev only) | `scripts/visual-capture.mjs` | `npm run visual -- capture <label>` screenshots the panel, List View, component crops, every knob and the knob states in headless Chromium. `npm run visual -- diff <a> <b>` writes before/after/diff sheets. It compares Rootplant only with itself (`RP-UX-062`) and is not part of `npm test` | Local Vite server, `specs/ui-polish/captures/` (gitignored) |
| Offline shell | `public/sw.js`, `index.html`, `src/main.ts` | Caches static app shell and fonts after first load, in the built app only (`RP-ARC-004`) | Cache Storage |

## Key invariants

1. **Byte-level determinism (`RP-GEN-001`, `RP-ARC-007`).** `generateBundle` never reads wall-clock time or `Math.random()`. All timestamps derive from `scenario.time_anchor`, `manifest.generated_at` equals `time_anchor + size.window`, ZIP entry modification times are pinned, and each trace/aspect draws from an isolated `Xoshiro128StarStar.fromSeedAndLabel(seed, label)` stream.
2. **Trace-shape blindness (`RP-GEN-032`, `RP-GEN-037`, `RP-GEN-038`).** Optional child spans and model choices are drawn on an independent per-trace PRNG stream before `isAffected` is evaluated. Recurring sync traces link to their predecessor run (`k -> k - 1`) and every flow trace links to the latest sync run (plus root-span mirror), whether affected or healthy, so link topology and span-name sets never leak the fault while preserving graph reachability from `root_cause` (`L2-003`).
3. **Causal durability without events (`RP-GEN-030`, `RP-GEN-031`).** Every root cause, hop, and symptom is carried in attributes, duration, or span status; stripping all `span.events[]` leaves every causal signal intact.
4. **Embeddable, zero-platform coupling (`RP-ARC-002`, `RP-ARC-005`).** Rootplant imports nothing outside this repository. Turning `ordinance_profile` off emits plain OpenTelemetry with zero `ordinance.*` keys (`L2-012`).

## Data and ports

| What | Where | Notes |
|---|---|---|
| Dev server | `http://127.0.0.1:4420` | `npm run dev` (loopback only; `strictPort: true`, so it stops with a message if 4420 is taken, instead of opening as another site with its own browser storage) |
| Preview server | `http://127.0.0.1:4420` | `npm run preview` (same port and rules as the dev server; run one at a time) |
| Visual harness server | `http://127.0.0.1:4430` | Started and stopped by `npm run visual -- capture` (next free port if taken) |
| Startup modal preference | `localStorage['rootplant.about.hidden']` | Gracefully ignored when browser storage is blocked |
