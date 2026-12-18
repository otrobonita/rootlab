# Changelog

What changed between releases of Rootlab, written by hand for whoever uses it: a tool author who reads the formats, and a
person who runs the commands. A release is a tag `vX.Y.Z` of the whole repository. The full text of a release is in
[GitHub Releases](https://github.com/otrobonita/rootlab/releases).

Each release has two parts. **Formats and rules** comes first, because a change there can change what a tool must write or what
a score means: the bundle format, the answer format, the scoring rules, the scorecard and the comparison, each with its own
version inside the data. **Tools** is everything else. A change that makes an older file or an older score unusable is marked
**Breaking**, and needs a major release, with one exception: while a format's own version is below 1.0 (the scoring rules, the
scorecard, the comparison, the tabular projection), a change to it may come in a minor release. It is still marked
**Breaking**, and says what to do with the older files.

A change that touches a file in `schema/`, a command or a release file adds a line under *Unreleased* in the same pull request.

## Unreleased

### Formats and rules

- **Rootgarden compares a bundle with its twin.** Under *Answer key*, and on each changed step, what happened stands beside what
  would have happened without the fault. `ground-truth.json` reads as an account in plain words, with all its fields beside it. The
  tabs are now *Answer key* and *Tool's answer*.
- **A bundle may hold `twin/` and `exports/`** (`schema/bundle-format.md`). Rootplant has always written them, for a counterfactual
  twin and for traces in other formats, while the format said a bundle has no folders: such a bundle passed `rootlab validate` and
  was refused by `prepare`, `score` and Rootgarden. The format now names exactly the files that these two folders may hold, and
  anything else is still refused. The twin is a part of the answer and is never given to a tool. `manifest_version` stays `0.3`,
  and no score changes.
- **The comparison, `comparison_version` 0.2** (`schema/comparison.schema.json`). `on_the_path` has `better: "neither"` and no
  tiers. In 0.1 it said `higher`, so a tool that always names the cause, and so has 0 there, stood in the last tier. Every share
  and every other tier is as before, and a comparison of 0.1 still validates; a program that reads `better` must know the new
  word. The comparisons in `results/` are made again. No scorecard and no score changes.
- **Every field of a bundle is described in plain English**, in `schema/ground-truth.schema.json`, `schema/scenario.schema.json` and
  the new `schema/manifest.schema.json`. Rootgarden shows these texts. The requirement numbers that stood in the descriptions
  moved to `$comment`. No rule of a format changes: a file that was valid still is, and one that was not still is not.

### Tools

- **Fixed: `--time-anchor now` ends the window now** (`rootplant/specs/cli-spec.md`, RP-CLI-016). It used to start the window now,
  so almost all of a bundle had times up to 12 hours in the future, which a tool for traces may drop or hide. A bundle made
  from a scenario file, or with a time given, keeps its bytes.
- **New: Rootgarden has help** (RG-006 to RG-009), made for people who have never read a trace. An example opens with one click and
  leads through a real case in six steps. A guide says how to test the tools you already use, and explains every word. Each part
  of the screen has an info icon, and so has every field of `manifest.json`, `ground-truth.json` and `scenario.yaml`. Each JSON
  and YAML file of a bundle can be read in the page, as fields or as text.
- **Rootgarden is easier to read.** Sentences are shown at the size the reader has chosen in the browser, 16 pixels for most, where
  they were down to 12. The list of traces and the waterfall stay compact. All of it grows on a very wide window. The example shows its own words only,
  without the technical line above them. The list of traces and the details can be put away, for the waterfall to have the room. What can be pressed in the details is text, not a row of buttons. One button opens everything: a ZIP at once,
  and the rest from a menu. The name leads back to the start page, where what was open waits, and a file held over the page is told where
  to go. What is chosen is marked in dark green, no longer in black.
- **New: guess the root cause yourself in Rootgarden** (RG-022). Choose a step and say that it is the one, or say that there is
  nothing to find. You are told how near you are, by the rules that a tool is scored by, while the key stays hidden.
- The contents of Rootgarden's Help are a plain list, no longer a field of buttons.
- **Rootgarden opens a bundle that was unzipped into a folder**, checked against its manifest as a ZIP is, and says what to do
  with two telemetry files at once, or with a bundle that has a counterfactual twin.
- **New: Rootgarden has a legend** (RG-023) under the waterfall and in Help: every badge and bar, with what it means.
- **Rootgarden finds out by itself what a file is** (RG-002), dropped or chosen, whatever it is called. The start page has one
  place for all of them, and says what helps with a file that it cannot open.
- **Rootgarden tells the answer key in plain words**: what the step with the root cause did, what it wrote and what it should have
  been, the steps it harmed, and how many were harmed. A step that caused the fault without an error is marked *hidden root cause*,
  in amber. A tool's answer starts with how it did, and lists whom it blames in a line each; its scores and reasons open from
  there. The words *hop*, *symptom*, *decoy* and *affected* became *harmed*, *wrong outcome*, *false lead* and *harmed*.
- **Rootgarden opens more OpenTelemetry files of your own.** It read one request on each line only. Now it also takes one JSON value
  over many lines, a list of requests, a file with a byte order mark, and times written as numbers. What it says of itself starts
  with the open standard, and then the bundles of Rootplant. A bundle is read as strictly as before.
- **Rootgarden says "trace" and "test case", and never only "case".** A trace is what happened to one order or request; a test case
  is a whole bundle. The help and the descriptions in the schemas used one word for both. The arrows in the waterfall are
  explained.
- **Fixed: the list of traces in Rootgarden stays where it is** after a jump to a trace far down, and when its pane comes back on
  a small screen. It could run to its end, or turn up empty.
- **New: Rootgarden shows logs and metrics** (RG-013), also of a loose file and of a blind case: the log records of a span stand
  with the span, those under no span in a list of their own, and an exemplar of a metric leads to its span.
- `npm run oracle` also compares the logs of every span, the exemplars, and the golden cases G1 to G5 of Rootproof (RG-ACC-005).
- **New: Rootgarden opens folders and scorecards** (RG-002, RG-016, RG-017): bundles with their answers and scorecards, or a blind
  folder. With a scorecard it shows the totals and a line for each case, and a line opens the bundle with the answer that was
  scored. A held-out folder says so on every view, and nothing of an answer key in it is read.
- **Fixed: `rootlab prepare --force` leaves no empty folder** of a case of the set before, which the Python adapter answered with
  an error. The adapter also passes over a folder without `query.json`.
- **Fixed: a held-out run no longer names a bundle that cannot be read.** The error of `score` and `prepare` held the path of the
  file, and a plain file name tells the fault.
- **Fixed: Rootgarden and `rootlab inspect` read an answer about another outcome as the scorer does:** as an error. Both could
  show rank 1 for an answer that scores nothing. `inspect --json` gains `other_outcome` and `target_outcome` of the answer, and
  the class of a suspect is `null` when the answer is not scored. No score changes: `rootlab score` had it right.
- **Fixed: `rootlab validate` no longer gives parts of the answer key away.** On a bundle with `dropped_links` its warnings named
  the span of the planted cause, also through `rootlab mcp --tools prepare,validate,schema,list`, which is meant for a method
  under test. It now says whether the key is sound and nothing of what it holds; `--show-key` shows the rest. In the JSON,
  `answer_key` says which, and `errors`, `warnings` and `level_2` count what is shown. A score made by an agent that could
  call `validate` on such bundles may have been helped by it.
- **New: Rootgarden filters the traces** by any attribute, by time and, while the answer key shows, by the target outcome
  (RG-012), besides text. The worker answers from an index of the open file, and the page holds summary rows only: the spans of
  a trace are asked for when it is opened. Times in the list now count from the first flow, as `start_ms` of the table does.
- `npm run oracle` in `rootgarden/` compares the filters with `rootlab prepare` and a reference script on real bundles, and is a
  part of `npm run verify` at the root. `npm run bench` times every action on 4,000 flows and fails at a 95th percentile of
  50 ms or more.
- **Rootgarden reads traces as a stream** (`rootgarden/`, RG-004). The traces are parsed line by line and reach the page in
  batches, so the first rows show before the last are built and the page no longer stands still while a large bundle opens. A
  bundle still shows no trace before every file has matched `manifest.json`.
- **New: Rootgarden opens a loose OTLP/JSON Lines file of traces** (RG-002, RG-003). It is marked unsealed, and no answer key and
  no answer is offered for it.

## v2.3.0 — 2026-12-14

Rootgarden 0.1, `rootlab inspect`, `rootlab mcp` for coding agents, and the start of each row in the table: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v2.3.0).

### Formats and rules

- **Breaking, below 1.0: the tabular projection, `tabular_version` 0.2** (`schema/tabular.md` section 2,
  `schema/tabular.schema.json`). `tabular.json` gains `start_ms`, the start of each row in whole milliseconds after the first,
  so that a method can compare a calm period with the one around the outcome without reading the raw traces. Every column, `y`
  and the graph are as before. A table of 0.1 no longer validates: run `rootlab prepare` again on the same bundles. Answers and
  scorecards are not touched; the baseline and the Python adapter now write `tabular_version` 0.2 in their settings.
- **One word for the hops: the path.** The way a fault takes from its cause to the symptom is called the path everywhere:
  in the glossary, in the descriptions of `chain` in `schema/ground-truth.schema.json` and of `narrative` in
  `schema/template.schema.json`, in Rootplant's help and in Rootgarden. Some texts said causal chain for the same thing.
  Only words change: the field is still named `chain`, and no file or score is touched.

### Tools

- **New: Rootgarden 0.1** (`rootgarden/`), the viewer, as a browser app. It opens a bundle `.zip` with Rootproof's archive
  reader, under the browser limits, and checks every file against `manifest.json`; shows the files, the traces as a list and
  a waterfall, and span links both ways; keeps the answer key out of the page until it is asked for; and shows a tool's
  answer beside it, with each suspect classed by Rootproof's scoring code while the key shows. The traces, the waterfall and the details (span, key, answer, files) sit side by side and scroll each
  by itself, so the waterfall stays in view. It sends nothing anywhere. What 0.1 holds and leaves out is in
  [specs/rootgarden-v0.1.md](specs/rootgarden-v0.1.md).
- **New: `rootlab inspect`** shows one bundle beside one answer: the planted origin, the path of harm and the decoys, and each
  suspect read by the scoring rules (the cause, on the path, a decoy, other, or a false alarm on a negative control), with the
  rank of the origin. `--answer` takes a file or a folder of answers. It prints the key and writes nothing; `rootlab mcp` offers
  it as a read-only tool.
- **Changed: the reference board is scored with `rootlab` 2.2.1** (`results/`, `docs/board.html`), on the same answers. Each
  negative control is now counted in its own arm: every method raises an alarm on all inert controls, and PC and Double ML on
  most shuffled ones too. Every other figure is the same.
- `rootlab mcp` serves the commands as tools of the Model Context Protocol on standard input and output, for a coding agent:
  `list`, `schema`, `validate`, `generate`, `suite`, `prepare`, `baseline`, `score` and `compare`, with JSON in and each
  command's `--json` document out. It opens no port, imports neither part and runs each command in a process of its own.
  `--tools` limits what it offers ([specs/rootlab-agents-spec.md](specs/rootlab-agents-spec.md)).
- The npm package names its entry in the MCP Registry, `io.github.otrobonita/rootlab` (`mcpName`), and `cli/server.json` holds
  the entry, for the owner to publish after the release. The repository is also a Claude Code plugin marketplace and a Gemini
  CLI extension that install the server and the skill `skills/rootlab/SKILL.md`.
- The MCP server and its registry entry carry an icon, `docs/icon.svg` and `docs/icon-256.png` on the project's site, which
  also gets it as its favicon. On native Windows, `npx` starts the server in Claude Code and in clients on the MCP SDK;
  `cli/README.md` names `cmd /c npx` for a client that cannot.

## v2.2.1 — 2026-12-14

The set `rootplant-dev-v3`, its board, and two fixes it showed: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v2.2.1).

### Formats and rules

- **Fixed: a negative control in a folder without `index.json` is counted in its own arm** (`schema/scoring.md` section 2).
  `rootproof score` read the arm only from the index, so in a flat folder, such as one made by
  `scripts/fixed-sample.mjs --copy-to`, every shuffled control was counted as `inert`. It now reads `causal_model.shuffle` of
  the scenario. Only `by_arm` changes; the totals and every figure of a comparison stay the same, and so does scoring rules
  0.3.

### Tools

- **Fixed: noise no longer stops a bundle from being made** (`rootplant/specs/realism-spec.md`, RP-GEN-075). With
  `dropped_links`, a flow could lose every link to shared state, and the validator refused the bundle (RP-GEN-032). With noise
  at 400 flows, four of seven seeds tried gave no bundle at all. That flow is now a warning, as a symptom cut off by a lost
  link already was. No bundle that was made before changes.

- **Changed: the reference board is scored by scoring rules 0.3** (`results/`, `docs/board.html`), with `rootlab` 2.2.0 from npm
  on the same answers. Misled and on the path are shown again. AC@1, AC@3 and MRR are the same to the case.
- **New: the published development set `rootplant-dev-v3`**, made with `v2.2.0`: 432 bundles, 24 fault types on three
  templates, each three times clean at 400 flows, once with noise at 400 and once clean at 800 (360 cases with a cause), and 72
  negative controls. Its manifest is `datasets/published/dev-v3.json`, with a fixed sample of 30 bundles by seed 2027 in
  `dev-v3-sample.json`, and its bytes are on Hugging Face. `rootplant-dev-v2` stays published.
- **The reference board shows `rootplant-dev-v3` first** (`results/dev-v3/`, `results/dev-v3-sample/`), the five registered
  methods scored by scoring rules 0.3, with `rootplant-dev-v2` below it.

## v2.2.0 — 2026-12-14

Decoys counted, and a reference board: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v2.2.0).

### Formats and rules

- **Breaking, below 1.0: the scoring rules, `scoring_version` 0.3** (`schema/scoring.md` section 3). A suspect's name with a colon that is in
  no set whole, such as `agent:kyc_agent`, is looked up by the part after the colon too, in the cause service, path and decoy sets
  but not the cause set. Before, a tool that names components with their kind was never counted as misled or on the path. AC@1,
  AC@3 and MRR do not change; service AC, on the path, misled and other may. `scorecard.schema.json` and
  `comparison.schema.json` now require `"0.3"`, and a scorecard of 0.2 is not compared with one of 0.3. To move a scorecard of
  0.2, score its answers again: answers and bundles are unchanged.

### Tools

- **New: the reference board for `rootplant-dev-v2`** (`results/`, `docs/board.html`). Scorecards of the reference baseline,
  BARO-style SciPy tests, causal-learn PC, DoWhy GCM and EconML Double ML on the whole set and on its fixed sample, a comparison
  in tiers for each, and the commands to make every one again. `scripts/board.mjs` makes the page from `results/`, and
  `npm run verify` fails when the two disagree.
- **New: "What it shows" on the board**, sentences made from the scorecards alone: which methods share the top tier, where
  one method's interval lies above every other's, and which fault types no method finds.
- **New: the fixed sample `rootplant-dev-v2-sample`**, 30 bundles of `rootplant-dev-v2` chosen by the seed 2026
  (`datasets/published/dev-v2-sample.json`). `scripts/fixed-sample.mjs` chooses a sample from a manifest alone, and copies it
  out of a folder of the whole set with each hash checked.

## v2.1.0 — 2026-12-13

One command, a table and a baseline: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v2.1.0).

### Formats and rules

- **New: the tabular projection, `tabular_version` 0.1** (`schema/tabular.md`, `schema/tabular.schema.json`). The traces of one
  bundle as a table: a row per flow, the outcome, the variables of each component, and the graph seen in the telemetry.

### Tools

- **New: one command, `rootlab`, also `rl`** (`cli/`, `specs/rootlab-cli-spec.md`). Every verb of both parts under one name:
  `list`, `scenario`, `generate`, `suite`, `validate`, `schema`, `prepare`, `baseline`, `score`, `compare`, and `help`. `list`,
  `validate` and `schema` take what both parts have. It starts Rootplant or Rootproof as a process of its own, so the two still
  share no code. With `--json` the document says `"tool": "rootlab"` and names the `part`. The npm package `rootlab` carries it,
  with no dependencies; the owner publishes it with a release.
- **`rootplant.mjs` and `rootproof.mjs` print one line** on standard error that names the `rootlab` verb to use instead, after a
  command that did its work; nothing after an error or with `--quiet` or `--json`. They work as before, and go away in `v3.0.0`.
- **New: the published development set `rootplant-dev-v2`**, made with `v2.0.0` in bundle format 0.3, as a manifest in
  `datasets/published/dev-v2.json` and its bytes on Hugging Face. `rootplant-dev-v1` stays published, for old scores.
- **New: adapters** (`adapters/`). `run_adapter.py` runs DoWhy GCM, causal-learn PC, EconML Double ML or BARO-style SciPy tests
  on the table of each case, or a function of your own; `cli-adapter.mjs` runs any command and `http-adapter.mjs` asks a service
  on loopback. Each writes one answer per case, stops a case that runs too long and marks it `error`, and goes on.
  `adapters/registry.json` lists them all, with the baseline, for an interface that turns each on or off.
- **`rootproof prepare` writes `tabular.json` too.** `--projection` takes `otlp`, `tabular` or `both`, and is `both` unless given;
  it was `otlp`. The telemetry files are the same bytes as before.
- **New: `rootproof baseline`** answers every case of a blind folder by Spearman's rank correlation over the components upstream
  of the outcome, and `rootproof list baselines` names it.

## v2.0.0 — 2026-12-13

Vendor-neutral traces: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v2.0.0).

### Formats and rules

- **Schema ids under the app's own host.** The `$id` of every schema in `schema/`, and the `$schema` of the taxonomy, is now
  `https://rootplant.vercel.app/schemas/rootplant/v1/<name>.schema.json`, where the app serves them. Only the name changes: no
  field, no rule, and no bundle carries the address.
- **Breaking: the bundle format 0.3, `manifest_version` 0.3.** The traces are vendor-neutral OpenTelemetry: the optional vendor
  profile is removed, with its scenario field, its manifest field, its attributes and the Level 2 rules
  L2-011 and L2-012. Causal attributes of an annotated bundle are always under `rootplant.causal.`. A new scenario carries
  `schema_version` 0.2. A scenario saved with the field set to `false`, as v1.1.0 wrote every one, still loads and the field is
  ignored with a warning (RP-SCN-061); one that sets it to `true` is refused. The same scenario and seed still give the same
  trace and span ids and the same answer key. The command's flag for the profile is removed.

### Tools

- **Rootplant: one Send target, no host.** The app, the `/cli` download and the schemas are served at
  `https://rootplant.vercel.app`. Send has one target, a trace gateway on this computer. The second target, the embedding in
  another page (`?host=`) and the Sound switch that went with it are removed, and no other site may show the app in a frame
  (`frame-ancestors 'none'`). A saved second target falls back to the gateway.

## v1.1.0 — 2026-12-10

Introducing Rootproof, the scorer: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v1.1.0).

### Formats and rules

- **New: the answer format, `answer_version` 0.1** (`schema/answer.schema.json`). How a tool writes down what it suspects for one
  bundle: suspects most likely first, or `nothing_found`, or `error`.
- **New: the scoring rules, `scoring_version` 0.2** (`schema/scoring.md`). Which names match the cause, AC@1, AC@3 and MRR for
  components and for services, false alarms on negative controls, the splits, and what a scorecard must name. Below 1.0 a rule
  or a name may still change, and a scorecard is compared only with one of the same `scoring_version`.
  - 0.1 was the first draft and was never in a release.
  - 0.2 added: a `bundle_id` answered twice counts the files that do not fit too; one scorecard is one tool and one adapter; the
    hash of the set; the canonical JSON form (RFC 8785, sorted splits and rows); and what a scorecard of a
    held-out set may hold, which leaves out the arguments of `index.json`.
  - 0.2 now also states how a negative control counts in the splits. The scorer did this from the start, so no score changes.
- **New: the scorecard, `scorecard_version` 0.1** (`schema/scorecard.schema.json`).
- **New: the comparison, `comparison_version` 0.1** (`schema/comparison.schema.json`). A tier in it has labels and no rank.
- **New: the blind folder, `blind_version` 0.1**: what `rootproof prepare` writes for a tool to read (`query.json`,
  `blind-index.json`).
- The bundle format, the scenario, the answer key, the index, the template and the taxonomy are unchanged from `v1.0.0`.

### Tools

- **New: Rootproof, the scorer** (`rootproof/`). The `rootproof` command checks bundles, writes the blind folder, scores answers
  into a scorecard, compares scorecards in tiers, and validates each of its files. It runs from a checkout, and from this release
  on as one file, `rootproof.mjs`, with its hash in `rootproof.mjs.sha256`, beside `rootplant.mjs`.
- **Releases are of all of Rootlab.** One tag `vX.Y.Z` names the version of Rootplant and of Rootproof.
- **New: a Python notebook** from bundles to a scorecard with pandas (`examples/python/`).
- **New: `npm run setup`, `verify` and `verify:fast` at the root**, for both packages at once.
- **New: a second CI job on Windows**, which runs the file checks, the tests and the documented commands in PowerShell.
- **New: the system map** (`docs/system-map.html`), `CITATION.cff`, issue forms for a bug and a proposal, and Discussions for
  questions.
- Fixed: CI shows the SHA-256 of each release file at a tag. Before, the step passed but left the hash out.
- Fixed: the pre-push hook is set with `git config core.hooksPath rootplant/.githooks`. With the path given before, it never ran.

## v1.0.0 — 2026-12-07

The first release: [release notes](https://github.com/otrobonita/rootlab/releases/tag/v1.0.0).

### Formats and rules

- The bundle format, version 1 (`schema/bundle-format.md`), with the JSON Schemas of a scenario, an answer key
  (`ground-truth.json`), a bundle index, a template and the taxonomy.

### Tools

- Rootplant, the generator: the browser app and the `rootplant` command, also as one file, `rootplant.mjs`, with `SHA256SUMS`.
- The published development set `rootplant-dev-v1`, as a manifest here and its bytes on Hugging Face.
