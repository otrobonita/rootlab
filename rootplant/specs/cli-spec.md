# Rootplant — command line

| | |
|---|---|
| Status | Draft 0.5. Built: `list`, `scenario`, `schema`, `generate`, `validate`, `suite`, the single file of RP-CLI-009, and its release (RP-CLI-039) (steps 1 to 5 of §7). |
| Date | 2026-11-30 |
| Owner | Jesper Karlsson (aka Otrobonita) |
| Language | US English |

A command, `rootplant`, that makes the same bundles as the web app, from a shell. It follows
[cli-conventions.md](cli-conventions.md), which it shares with other command lines of the project.
[root-plant-spec.md](root-plant-spec.md) stays the normative spec of what a bundle is; this page only says how to ask for one.

Keywords MUST, MUST NOT, SHOULD and MAY follow RFC 2119. IDs are `RP-CLI-<NNN>`.

## 1. Why

Rootplant can make a dataset only through its page. An agent or a build job that needs one has to read the source, find
`createDefaultScenario`, `generateBundle` and `createBundleZip`, and write its own script that starts Vite to load them.
Each such script has its own defaults, so the sets they make cannot be compared fault by fault.

Without a command, someone who needs a set of datasets has to:

- find out that there is no `rootplant` command to install;
- read the generator to learn how a bundle is made and what the fault types are, since nothing lists them;
- read a template's YAML, or its schema, to find the fault types and their properties;
- read a template to learn a fault's own origin or the longest path length;
- read another script to see how generation is called without a browser;
- build by hand a set of faults by templates by seeds by sizes, with negative controls and an `index.json`.

Each line above is a requirement below.

## 2. Scope

In scope: making one bundle, making a set of bundles with an index, listing what can be chosen, printing a scenario,
validating a bundle.

Not in scope:

- Analysis or scoring. That belongs to the engine or the scorer (CLI-003).
- Sending to a gateway. The page does that (RP-UX-070). It may come later as its own verb (CLI-018).
- Adding a fault type. That is a change to Rootplant, not a use of it.
- A server, including an MCP server. If one is wanted later, it MUST be a thin layer over §3's core and add no behaviour.
- Running a set through an analysis engine. That belongs to the engine, or to a scorer such as Rootproof.

## 3. Architecture

| ID | Requirement |
|---|---|
| RP-CLI-001 | The command line is a second shell around the core, beside the UI. It MUST call the same `validateScenario`, `generateBundle`, `addTraceExports`, `createBundleZip` and `validateBundle` as the worker does, and MUST NOT hold generation or validation logic of its own. |
| RP-CLI-002 | **Same bytes as the page.** For the same scenario, seed and version, `rootplant generate` MUST write a zip whose every file is byte-identical to the page's download, except `manifest.json`, which differs only in `generated_at` (RP-CLI-021). A test MUST hold this for each installed template. |
| RP-CLI-003 | The code lives in `src/cli/` (argument parsing, the commands as pure functions from options to a result and a list of files) and `bin/` (the only files that touch the file system, the streams and the exit code: `shell.mjs` does the work, `rootplant.mjs` starts it from a checkout, `single-file.mjs` is what RP-CLI-009 bundles). The commands are tested without a process; `bin/` is tested by running it. |
| RP-CLI-004 | The command MUST NOT import from `src/ui/` or `src/worker/`, and the built app MUST NOT contain `src/cli/`. Nothing the CLI needs may add a dependency to the app. Argument parsing uses Node's `util.parseArgs`; no package is added. |
| RP-CLI-005 | The command MUST NOT open a network connection, start a server that listens, or read an environment variable other than `NO_COLOR`, `ROOTPLANT_DEBUG` and those `scripts/version.mjs` already reads for the version. |
| RP-CLI-006 | The version is the one from Git (`scripts/version.mjs`). A checkout with uncommitted changes is `<version>-dirty`, and since the version is written into every manifest, its bundles differ from a clean checkout's. `generate` and `suite` MUST print a warning on standard error when the version ends in `-dirty` or is `unversioned`. |
| RP-CLI-008 | **Every bundle says which Rootplant made it.** `generate` and `suite` MUST write the version of RP-CLI-006 as `rootplant_version` and `generator_version` of `manifest.json`, and `suite` as `version` of `index.json`. Bundles made by scripts that load the core through Vite carry `unversioned`, so nobody can say afterwards which commit made them; a bundle from the command MUST NOT, except where there is no Git to ask, and then RP-CLI-006's warning says so. A test MUST hold that a bundle made by `bin/rootplant.mjs` carries the checkout's version. |
| RP-CLI-007 | The spec's opening (RP-ARC-001, "a static web app") and the same sentence in `AGENTS.md` and `README.md` MUST be amended in the commit that adds the command: the app stays static; the command is a second way in to the same core, for a shell. |
| RP-CLI-009 | **One file.** `npm run build:cli` MUST write `dist-cli/rootplant.mjs`: the commands, the core, the templates and the packages they use in one file that imports nothing but Node, so that it runs where there is no checkout. It MUST carry the version of the commit it was built from as a constant and MUST NOT ask Git or the environment for one where it runs. It MUST hold the licence text of every package bundled into it, since it travels alone. The same commit and lockfile MUST give the same bytes. For the same arguments it MUST write the bytes the checkout writes. A test MUST hold each of these by building the file and running it outside the checkout. `dist-cli/` is not committed and is not part of the built app. |
| RP-CLI-039 | **The release file.** The single file reaches someone without a checkout as a file attached to the GitHub release of a signed tag `vX.Y.Z`, beside a `SHA256SUMS` in the format of `sha256sum`. `npm run release:cli` MUST build both, and MUST refuse unless the checkout is at such a tag with nothing changed, so the file carries the tag as its version whatever the environment says. It publishes nothing: the owner attaches the files. CI MUST build the same file for every pushed release tag and show its SHA-256, so the attached file can be compared with a build the owner did not make. `https://rootplant.vercel.app/cli` and `/cli/SHA256SUMS` MUST redirect to the files of the latest release (`vercel.json`), so that the short address follows a new release without a change here. |
| RP-CLI-040 | **The banner.** In a terminal that takes colour, `rootplant --help` and `rootplant` alone MUST print a banner above the top-level help: a small piece of the panel, with the name in block letters striped in the diagram's reggae colours (red-orange, amber, green, in deep shades that read at 3:1 or more) on a beige darker than the app's chassis (`#c9bba8`), a short timeline on the inspector's CRT screen in its colours (root cause red-orange, decoys amber, healthy traffic CRT green), and the tagline with the version. `rootplant` alone then exits 0. Anywhere else the output MUST be what it was without the banner: no banner and no colour code for a pipe or a file, with `NO_COLOR` set, with `TERM=dumb`, with `--json` or in a terminal narrower than the banner, and `rootplant` alone is a usage error. The banner never stands above a verb's output or help, so an agent or a script never reads it. The shell decides (`CliIo.color`); the commands stay pure. A test MUST hold each of these (`tests/cli-banner.test.ts`). |

**How it runs.** The core imports its templates with Vite's `?raw`, so plain Node cannot load it.

- In a checkout: `bin/rootplant.mjs` loads `src/cli/` through Vite in middleware mode, with the cache under `node_modules/.vite-cli`. `npm run rootplant -- <args>` and `npx rootplant <args>` both work after `npm ci`. Start-up costs about a second.
- From a release: download `rootplant.mjs` and `SHA256SUMS` from the latest release, or from `https://rootplant.vercel.app/cli` (RP-CLI-039), check the hash, and run `node rootplant.mjs <args>`.
- As one file: `npm run build:cli` bundles the same code into `dist-cli/rootplant.mjs` (RP-CLI-009), which runs as `node rootplant.mjs <args>` wherever Node of the version in `package.json` is. It starts in about a quarter of a second. The checkout never uses a built file in place of its sources: a file built from an older commit would then answer for a newer one.

## 4. Commands

```
rootplant list <kind> [--template <id>] [--json]
rootplant scenario [scenario flags] [--out <file>]
rootplant generate [scenario flags] --out <folder> [--unpack] [--twin] [--formats <f,f>]
rootplant suite --templates <t,t> --faults <f,f|all|none> --seeds <n,n> --sizes <n,n> --out <folder> [...]
rootplant validate <zip> [<zip> ...] | <folder> [--level <1|2>] [--show-key] [--json]
rootplant schema <scenario|ground-truth|template|taxonomy|index>
```

### 4.1 Scenario flags

`scenario`, `generate` and `suite` build a scenario the same way, in this order; a later step wins over an earlier one.

1. The start: `--template <id>` (the template's default scenario), or `--preset <id>` (a built-in scenario), or `--scenario <file>` (YAML or JSON). Exactly one. With none, `--template credit`.
2. `--fault <type>`: sets `fault.type`, and with it the fault's own origin and a path length the template offers for it, exactly as picking a fault type in the page does. There is no flag for the origin: a template gives each fault type one place to start (RP-SCN-035), and `list faults` shows it.
3. Named flags, each one field:

| Flag | Field | Values |
|---|---|---|
| `--seed <n>` | `seed` | default: the scenario's own |
| `--traces <n>` | `size.traces` | flow traces; sync traces come on top (RP-CLI-031) |
| `--time-anchor <time|now>` | `time_anchor` | a UTC time, or `now` (RP-CLI-016) |
| `--window <duration>` | `size.window` | ISO 8601, e.g. `PT12H` |
| `--at <duration>` | `fault.at` | |
| `--blast-radius <0..1>` | `fault.blast_radius` | |
| `--path-length <n\|min\|max>` | `path_length` | one of the lengths the template offers for the fault |
| `--signals <s,s>` | `signals` | `traces`, `logs`, `metrics` |
| `--annotation <mode>` | `annotation_mode` | `blind`, `annotated` |
| `--decoys <id,id\|none>` | `noise.decoys`, `noise.decoy_ids` | ids from `list decoys` |
| `--benign-errors <0..1>` | `noise.benign_errors` | |
| `--realism <key=n,key=n\|none>` | `realism` | the keys of RP-SCN-060 |
| `--name <slug>` | `name` | |

4. `--set <pointer>=<json>`, for any field without a flag: a JSON Pointer into the scenario and a JSON value, e.g. `--set /max_depth=4`. A value that is not JSON is taken as a string, so `--set /generation=legacy` works in every shell. The first `/` may be left out (`--set generation=legacy`), because Git Bash on Windows rewrites an argument that starts with `/` into a file path. It is the one flag that may be given more than once, since a JSON value can hold a comma (CLI-012).

| ID | Requirement |
|---|---|
| RP-CLI-010 | With no flags after the start, the scenario MUST be the template's default scenario (`createDefaultScenario`, which the page also starts from) or the built-in scenario, unchanged. The command holds no default of its own, so a default is never different in the command than in the page. |
| RP-CLI-011 | The finished scenario MUST pass `validateScenario`. On an error the command stops with exit 2 and reports every error finding: its rule id, its JSON Pointer and its message (CLI-032). Nothing is written. |
| RP-CLI-012 | A named value that does not exist (a template, fault, preset, origin, decoy) is exit 2, and the message MUST list the values that do exist, or name the `list` command that does when there are more than twelve. |
| RP-CLI-013 | A flag that the scenario makes meaningless MUST be refused, not ignored: for example `--blast-radius` or `--path-length` on a causal generation, where RP-SCN-058 says they set nothing, unless `--set generation=legacy` is given. The message says why. |
| RP-CLI-015 | **The name follows the fault.** When `--fault` gives another fault type than the start had, the scenario's name becomes `<template>-<fault>`, unless `--name` is given. The start's name tells of the start's fault, and the name is the bundle's file name (RP-OUT-001): kept, it would mislead, and two fault types with one seed would be one file. This is the one place where `--fault` does more than the page's selector. |
| RP-CLI-016 | **A window near the present.** `--time-anchor now` ends the window now: it sets `time_anchor` to the clock, to the whole second, less `size.window` as every other flag left it. This is the one place where the command reads the clock. Many tools that take telemetry drop or hide data much older than the present, or later than it, so a bundle loaded into one needs a window that has just ended. A `time_anchor` given with `--set` still has the last word. The scenario in the bundle holds the time that was used, so the same scenario file still makes the same bytes. `--time-anchor` with a time sets that time; anything else than a UTC time or `now` is bad input. |
| RP-CLI-014 | The scenario's `history` is left as the start had it. The command records nothing in it. |

### 4.2 `list`

Answers what would otherwise need the source. Kinds:

| Kind | Rows |
|---|---|
| `templates` | id, name, organisation, risk class, purpose, default fault, default number of traces, number of fault types, target outcome, what is observed, reason codes |
| `faults` | per template: type, where it starts (`origin`), whether that is in the flow or in shared state, number of hops, offered path lengths, who is affected (`scope`, the template's own words), each hop with its step, mechanism and effect, target outcome, reason code, whether a causal world exists for it (so the negative arms can be made) |
| `presets` | id, industry, label, template, fault, seed, traces, description |
| `decoys` | per template: id, what it is, why it is not causal |
| `signals`, `annotations`, `realism`, `formats`, `arms` | the values `--signals`, `--annotation`, `--realism`, `--formats` and `--negatives` take |

| ID | Requirement |
|---|---|
| RP-CLI-020 | Every row MUST be computed from the installed templates and the core's own tables at run time. The command holds no list of its own, so a fault type added to a template shows up with no change here. A test MUST fail if `list faults` and the templates disagree. |
| RP-CLI-022 | `list faults` without `--template` prints the faults of every installed template. Plain output is one line per row, at most 100 characters wide; `--json` carries every field in full. |

`list faults` describes fault types. Under `annotation blind` that description is the answer to a bundle, so it belongs
on the answer-key side of CLI-003, like `index.json`.

### 4.3 `scenario`

Prints the finished scenario as YAML, to standard output or to `--out <file>`. Its use: see what the flags gave, or save it,
edit it, and hand it back with `--scenario`. `rootplant scenario --scenario x.yaml` validates a hand-written file and
writes nothing.

### 4.4 `generate`

Makes one bundle.

| ID | Requirement |
|---|---|
| RP-CLI-021 | `manifest.generated_at` MUST be `time_anchor` plus `size.window`, never the clock, so that the whole zip is the same bytes on every run (CLI-043). This is what `ARCHITECTURE.md` already states as an invariant; the page writes the clock today (Q2). |
| RP-CLI-023 | The zip is written to `<out>/rootplant-<name>-<seed>-<bundle-id>.zip` (RP-OUT-001). `--out` is a folder; it is needed, and is created if missing. It may hold other bundles: only a file or folder of the same name stops the command (CLI-041), before any work. With `--unpack`, the bundle's files are also written to `<out>/rootplant-<name>-<seed>-<bundle-id>/`. |
| RP-CLI-024 | `--twin` adds the counterfactual twin (RP-GEN-050). `--formats zipkin,jaeger,chrome` or `all` adds the trace formats of RP-OUT-008. Without them the bundle is the page's plain download. |
| RP-CLI-025 | The bundle MUST be validated (Level 1 and Level 2) before it is written. With an error finding, nothing is written and the exit is 1, unless `--keep-invalid` is given; then the file is written, the findings are reported and the exit is still 1. |
| RP-CLI-026 | The result (`--json`: under `bundle`) has: `file`, `sha256`, `bytes`, `name`, `template`, `fault`, `origin`, `seed`, `rootplant_version`, `generated_at`, `files`, `written`, `flow_traces`, `sync_traces`, `spans`, `affected_traces`, `inert`, `target_outcome`, `validation: { errors, warnings, findings }`, and `scenario` (the finished scenario in full, so that every default that was used can be read). The counts are the manifest's and the ground truth's; the command computes none itself. |

### 4.5 `suite`

Makes a bundle folder (conventions §6): every combination of the values given, and an `index.json`.

```
rootplant suite --templates credit,logistics --faults stale_cache,hot_swap --seeds 31,32,33 --sizes 200,800,2000
                --negatives inert,shuffled --signals traces --out set1
```

| ID | Requirement |
|---|---|
| RP-CLI-030 | The set is templates × faults × seeds × sizes. `--faults all` is every fault type of each template; `--faults none` makes negative controls only. Scenario flags of §4.1 apply to every bundle, except `--template`, `--preset`, `--scenario`, `--fault`, `--seed`, `--traces` and `--name`, which the matrix sets and which `suite` therefore does not take. A seed or a size given twice is bad input. |
| RP-CLI-031 | A size is `size.traces`: flow traces. `index.json` carries the counted `flow_traces` and `spans` (flow and sync together) from each manifest, since sync traces come on top. |
| RP-CLI-032 | **Negative controls.** `--negatives inert,shuffled` adds, per template, seed and size, the two negative arms of RP-TST-002, made from the causal world of the template and of one fault type: `--negative-fault` (default: the default fault of each template). `shuffled` breaks every link between variables. `inert` plants the change and cuts what leads on from the variable it acts on, so it reaches nothing. Neither is taken on trust: a control is written only when its answer key says `inert: true` and `root_cause: null` (RP-GT-010), and is skipped otherwise (RP-CLI-035). `--negative-seeds` gives the controls their own seeds (default: the same as `--seeds`). A test MUST hold that both arms come out inert in every installed template. |
| RP-CLI-033 | **Names.** A bundle's scenario name is `<template>-<fault>-<traces>`, or `<template>-negative-<arm>-<traces>`, so its file is `rootplant-<template>-<fault>-<traces>-<seed>-<bundle-id>.zip` (RP-OUT-001). With `--names opaque` (CLI-052) the scenario name is `b0001`, `b0002`, and so on, given in an order that `--names-seed` (default 0) decides and the fault does not; the file is `rootplant-b0001-<seed>-<bundle-id>.zip`; the bundle id is a hash and tells nothing either. `scenario.yaml` and `ground-truth.json` are still in the zip: opaque names hide the fault from a listing of the folder, not from someone who opens a bundle (Q7). |
| RP-CLI-034 | `index.json` follows CLI-050 and validates against `schema/bundle-index.schema.json`, which is published with the other schemas (RP-SCH-001) and printed by `rootplant schema index`. Its `index_version` is `1.0`. Beyond CLI-050 an entry has `traces` (the size asked for), `sync_traces`, `origin`, `path_length`, `affected_traces`, `inert` and `target_outcome`; the top has `args` (the arguments that decide the content, without `--out`, `--force`, `--strict`, `--json` and `--quiet`, so the set can be made again) and `skipped`. Every count is the manifest's or the answer key's. |
| RP-CLI-035 | A combination that cannot be made is not forced: a fault type that one of the templates does not have, a negative control without a causal world or that did not come out inert, a scenario that does not pass `validateScenario` (for example a size above the limit of the scenario schema), a bundle that does not pass validation. It goes to `skipped` with its template, fault, arm, seed, size and reason; the rest is made, and the exit is 0. With `--strict` any skip makes the exit 1, with code `skipped`; the folder is still written. A mistake in the command line itself (an unknown template, a fault type that none of the templates has, a flag without effect) is exit 2 before any work: every scenario is built and checked before the first bundle is generated. |
| RP-CLI-036 | `--plan` prints the same result with every `file` that would be written and every skip that can be known beforehand, generates nothing and writes nothing. |
| RP-CLI-037 | Progress is one line per bundle on standard error: `12/108 rootplant-credit-hot_swap-800-31.zip 1.4 s`. Bundles are made one at a time and written as they are made; `index.json` is written last, so a folder without it is a run that did not finish. With `--force`, an `index.json` that is already in the folder MUST be removed before the first bundle is written: a stopped run then leaves no index, where it would otherwise leave the index of the run before beside bundles it no longer describes. |
| RP-CLI-038 | The same command line and version MUST give the same folder, byte for byte, `index.json` included. |

### 4.6 `validate`

`rootplant validate <zip> [<zip> ...]` runs the standalone validator (RP-ARC-003) on bundles from any source and prints, per
bundle, its SHA-256, the status of each level and the findings: level, rule id, severity, file, pointer, message. Exit 1
when any bundle has an error finding (code `invalid_bundle`), 0 otherwise; the findings are printed either way. `--level 1`
reports Level 1 only: OTLP validity.

| ID | Requirement |
| --- | --- |
| RP-CLI-041 | Without `--show-key`, the output MUST be the same whatever a sound answer key holds: no finding that comes from `ground-truth.json` or `scenario.yaml`, also one that points at the traces, and a fixed line that says its warnings are left out, if there are any. Their number tells that there is a cause. A key or a scenario with an error gives one error in fixed words, and the exit is 1. `--show-key` shows every finding. With `--json`, `answer_key` is `hidden` or `shown`. `generate` shows every finding: whoever makes a bundle has its key. |

Given one folder instead of zips, `validate` checks a bundle folder: every bundle in it as above, and the folder against
its `index.json`. The index must hold to its schema and have an `index_version` that starts with `1` (CLI-053); every bundle
it names must be there with the `sha256` and `bytes` it says; no bundle may be there that it does not name. A folder
without `index.json` fails: it is not a bundle folder, or the run that made it did not finish (RP-CLI-037).

### 4.7 `schema`

Prints a published JSON Schema to standard output, so that a caller need not find the file or fetch it: `scenario`, `ground-truth`, `template`, `taxonomy` and `index`.

## 5. Errors

Codes for CLI-032: `usage` (unknown verb or flag, missing value), `unknown_value` (RP-CLI-012), `invalid_scenario`
(RP-CLI-011), `flag_without_effect` (RP-CLI-013), `not_found`, `unreadable`, `exists` (CLI-041), `invalid_bundle`
(RP-CLI-025 and `validate`, exit 1), `skipped` (`suite --strict`, exit 1), `write_failed` (exit 1), `internal` (exit 1).

## 6. Tests

Part of `npm test`, so of `npm run verify`:

- **Parity** (RP-CLI-002): for each installed template, the CLI's files equal those of `executeWorkerRequest({ type: 'plant' })`.
- **Determinism** (CLI-043, RP-CLI-038): `generate` twice and `suite` twice give the same bytes; a hash of one small `suite` folder is pinned, as `tests/bundle-hashes.test.ts` pins bundles.
- **Lists** (RP-CLI-020): every row of `list faults` generates; every template fault is listed.
- **Bad input**: each error code of §5 is reached, with exit 2 or 1 as stated, and nothing is left on disk.
- **Streams** (CLI-020, CLI-021): with `--json`, standard output parses as one document on success and on failure.
- **Wall** (RP-CLI-004, RP-CLI-005): a rule in `scripts/check.mjs` fails on an import of `src/ui` or `src/worker` from `src/cli`, and on `fetch`, `http` or `net` in `src/cli` and `bin`. The pull request says so in its first line, as `AGENTS.md` asks.
- **Process**: `bin/rootplant.mjs` is run for `--version`, one `generate` and one failure, on the operating systems of CI.

## 7. Order of work

Each step is one pull request that passes `npm run verify` alone.

1. `list`, `scenario`, `schema`, with `bin/`, the argument parser, the conventions page and this spec. Read-only: writes no bundle.
2. `generate` and `validate`, with the parity and determinism tests.
3. `suite`, the index schema and `validate <folder>`. Built. A benchmark's `generate-bundles.mjs` can now become one call (a change in that repository, not here); that pull request is where the benchmark's reading of file names is checked.
4. `npm run build:cli`, the single file. Built.
5. `npm run release:cli`, the release file and its hash, built again by CI for every release tag (RP-CLI-039). Built.

## 8. Open questions

| | Question | Proposal |
|---|---|---|
| Q1 | ~~How is the command given to someone without a checkout?~~ | Answered 2026-12-07 (owner): as the single file attached to the release of a signed tag, with its `SHA256SUMS`, and a short address on the app's host that redirects to the latest release (RP-CLI-039). Not the npm registry: it needs an account or a token, and `"private": true` to be removed. Not a script piped into a shell: the file is downloaded, its hash checked, and then run. |
| Q2 | `generated_at`: the invariant says `time_anchor + window`, the page writes the clock, the test suite writes `time_anchor`. | Decided for the command: it writes `time_anchor + window` (RP-CLI-021). Whether the page and the test suite follow is a separate change. |
| Q3 | Should `suite` default to the page's defaults (`signals: traces, logs`, the template's decoys) or to the benchmark's (`traces` only)? | The page's (RP-CLI-010). The benchmark states `--signals traces` in its own call, and `index.json` records the command. |
| Q4 | Bundles for an engine hold six files, of which it needs one. Offer a smaller zip? | No. A bundle is RP-OUT-002's bundle everywhere; the manifest lists every file. |
| Q5 | Should Generate Tests (the 27-bundle suite of §7A) be a verb? | Yes, later, as `rootplant tests --out <folder>`, replacing the `build` half of the script. |
| Q6 | Can the negative arms be made for logistics and healthcare, and for every fault type? | Answered for the default fault: both arms come out inert in all three templates, and a test holds it. For another `--negative-fault` it is not measured beforehand: the control is made, its answer key is read, and it is skipped when it is not inert (RP-CLI-032). |
| Q7 | Are opaque names enough for a blind set, given that `scenario.yaml` and `ground-truth.json` are inside each zip? | No. They only hide the fault from a listing of the folder. Handing traces to an engine, or to a customer's agent, with no answer key in reach needs the telemetry alone. That is a requirement, to be written into the engine's CLI spec, since that spec says what `analyze` takes. Rootplant will meet it with a telemetry-only export beside the bundle folder. It is not built and not part of step 3. |
