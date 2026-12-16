# Rootgarden

*Open a bundle, inspect its traces, and reveal the answer key on request.*

Rootgarden is the browser-native bundle and trace viewer of Rootlab ([`../specs/rootgarden-spec.md`](../specs/rootgarden-spec.md), version 0.1). Drop or open a Rootplant `.zip` bundle to verify every file against `manifest.json` in a dedicated Web Worker, inspect the archive overview, browse flows and shared-state runs in a virtual list, follow span links forward and back across waterfalls, keep the answer key hidden until you choose to reveal it, and inspect a tool's `answer.json` suspects side by side.

Everything runs locally in your browser and sends nothing anywhere.

## Quick start (PowerShell)

From this folder (`rootgarden/`). The commands are the same in bash and zsh:

```powershell
npm ci --ignore-scripts
npm run dev
```

Open `http://127.0.0.1:4421` in your browser. The server always uses port `4421`: if another server holds it, it stops and says so.

| Task | Command |
|---|---|
| Everything a change must pass (typecheck, check, tests, build, browser test) | `npm run verify` |
| The same without the build and the browser test | `npm run verify:fast` |
| Run all unit, security and accessibility tests | `npm test` |
| Typecheck | `npm run typecheck` |
| Check the files and rules | `npm run check` |
| Known weaknesses in the packages | `npm run audit` |
| Production build (`dist/`, with licences and `sbom.cdx.json`) | `npm run build` |
| Preview static `dist/` (`127.0.0.1:4421`) | `npm run preview` |

## Scope in version 0.1

Included in `rootgarden/` today:

- Bundle `.zip` verification against `manifest.json` under the browser archive limits (`RG-001`, `RG-ACC-003`), parsed off the main thread in a Web Worker (`RG-004`). The traces are read line by line and reach the page in batches, after every checksum has passed.
- A loose OTLP/JSON Lines file of traces (`.json`, `.jsonl`), read as a stream and marked unsealed, with no answer key and no answer on offer (`RG-002`, `RG-003`, `RG-ACC-007`). It may be at most 256 MiB, counted while reading.
- Overview of the files in the `.zip` with their roles, requirements, sizes, SHA-256 checks and schemas from `schema/bundle-format.md` (`RG-005`).
- Virtual trace list of flows and shared-state runs, with span waterfalls, attributes, status, events and bidirectional span links (`RG-004`, `RG-010`, `RG-011`).
- Answer key hidden on open (`RG-014`, `RG-ACC-001`): zero strings from `ground-truth.json` enter the DOM until toggled on, after which origin, the hops of the path, symptoms, decoys (`why_not_causal`) and affected traces are marked.
- Opening a tool's `answer.json` (`schema/answer.schema.json`), checking `bundle_id`, and showing suspects with rank, reason and jump-to-span (`RG-015`). With the key on, each suspect is classed as the cause, the cause's service, on the path, a decoy or other, by Rootproof's scoring code (`rootproof/src/core/name-sets.ts`), with the rank of the cause; on a negative control a suspect is a false alarm.
- Plain-text rendering with 2,000-character truncation/expansion, strict CSP, no network calls, and keyboard + WCAG 2.1 accessibility (`RG-018`..`RG-021`, `RG-ACC-004`).

Planned for later releases: logs and metrics views, also of loose files, scorecards, folders, help popovers and schema field info icons.
