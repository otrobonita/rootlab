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
| Check the filters on real bundles against `rootlab prepare` and the reference oracle; add `-- <folder>` for your own. Needs `npm run setup` at the root | `npm run oracle` |
| Time every action on 4,000 flows, after a build; fails at a 95th percentile of 50 ms or more | `npm run bench` |
| Production build (`dist/`, with licences and `sbom.cdx.json`) | `npm run build` |
| Preview static `dist/` (`127.0.0.1:4421`) | `npm run preview` |

## Scope in version 0.1

Included in `rootgarden/` today:

- Bundle `.zip` verification against `manifest.json` under the browser archive limits (`RG-001`, `RG-ACC-003`), parsed off the main thread in a Web Worker (`RG-004`). The traces are read line by line and reach the page in batches, after every checksum has passed.
- An OpenTelemetry file of your own: OTLP/JSON with traces, logs or metrics, or all three (`.json`, `.jsonl`). It may have one request on each line, as a collector writes it, or be one value over many lines, a list of requests, start with a byte order mark, or give times as numbers (`src/core/json-reader.ts`). It is read as a stream and marked unsealed, with no answer key and no answer on offer (`RG-002`, `RG-003`, `RG-ACC-007`). It may be at most 256 MiB, counted while reading.
- Overview of the files in the `.zip` with their roles, requirements, sizes, SHA-256 checks and schemas from `schema/bundle-format.md` (`RG-005`).
- Virtual trace list of flows and shared-state runs, with span waterfalls, attributes, status, events and bidirectional span links (`RG-004`, `RG-010`, `RG-011`).
- Answer key hidden on open (`RG-014`, `RG-ACC-001`): zero strings from `ground-truth.json` enter the DOM until toggled on, after which origin, the hops of the path, symptoms, decoys (`why_not_causal`) and affected traces are marked.
- Opening a tool's `answer.json` (`schema/answer.schema.json`), checking `bundle_id`, and showing suspects with rank, reason and jump-to-span (`RG-015`). With the key on, each suspect is classed as the cause, the cause's service, on the path, a decoy or other, by Rootproof's scoring code (`rootproof/src/core/name-sets.ts`), with the rank of the cause; on a negative control a suspect is a false alarm.
- Plain-text rendering with 2,000-character truncation/expansion, strict CSP, no network calls, and keyboard + WCAG 2.1 accessibility (`RG-018`..`RG-021`, `RG-ACC-004`).

- Folders (`RG-002`, `RG-016`, `RG-017`): bundles with the answers and scorecards to them in any order of sub-folders, or a blind folder of `rootlab prepare`. With a scorecard, its totals and a line for each case, with filters for what was found, missed or a false alarm; a line opens the bundle and the answer of that tool, and Previous and Next go on from there (`RG-ACC-010`, `RG-ACC-011`). A scorecard can also be opened by itself.
- A held-out blind folder says so on every view and shows no key, no class of a suspect and no row of a scorecard; a `ground-truth.json` beside a case is never read (`RG-ACC-002`, `RG-ACC-016`).
- Logs and metrics (`RG-013`, `RG-ACC-014`, `RG-ACC-015`), read in the worker after the traces have shown. A span shows its log records with their number, and a badge in the waterfall when one is an error or a warning. The Signals tab lists the records under no span and every metric, with its ranges, and the exemplars that lead to their spans.
- Filters by text, by any attribute, by time and, with the key on, by the outcome (`RG-012`, `RG-ACC-012`, `RG-ACC-013`), answered in the worker by `src/core/trace-index.ts`. The page holds one summary row per trace; the spans of a trace leave the worker when it is opened.

### What a filter keeps

A trace stays when every filter in use keeps it.

| Filter | A trace stays when |
|---|---|
| Flows, shared state | it is one |
| Text | (logs are not searched) the text is in its id, or in the id, name, component or service of one of its spans, or in the key or value of one of their attributes; case does not count |
| Attribute *is* | one of its own spans has the attribute with that value; `3` and `3.0` are the same number |
| Attribute *at least*, *at most* | one of its own spans has the attribute as a number on that side of the value, or equal to it |
| From, to | its root span starts in that time after the first flow, both ends included: the clock of `start_ms` in [`tabular.md`](../schema/tabular.md) section 2 |
| Affected, target outcome | the answer key says so: they are on offer only while the key shows. The outcome is `y = 1` of `tabular.md` section 5 |

### A guess of your own

While the key is hidden, a reader can choose a step and press *I think this is the root cause*, or say that there is nothing to find (`RG-022`). The guess is classed in the worker by the code that classes a tool's suspect, and the page is told how near it is and nothing else of the key.

### The key and an answer in plain words

The key is told as a story: the root cause in a sentence, what it wrote and what it should have been, the steps it harmed, who was harmed, and the false leads. A root cause whose step reported no error is marked *hidden root cause*. An answer is told by how it did, and then by whom it blames. `src/core/plain-cause.ts` works the words out of the fields of the key and the wording that Rootplant gives them, by rules and without a model; a wording that no rule knows is shown as it is. The key as it is written, and the figures of a tool, stand under *For specialists*.

| On the screen | In the key, and in `rootlab inspect` |
|---|---|
| root cause | `root_cause`, the cause |
| right service | the cause's service |
| harmed | a hop of `chain`, on the path |
| wrong outcome | a symptom |
| false lead | a decoy |
| not involved | other |

### The legend

**Legend**, under the waterfall, shows each mark and bar as it looks, with what it means; Help has the same for every part of the app (`src/content/legend.en.yaml`, `RG-023`). `tests/legend.test.ts` fails when the app shows a mark that the legend does not name.

### The size of text

Text follows what it is for, by four sizes at the top of `src/ui/styles.css`: sentences at `1rem`, buttons and fields a little smaller, values in tables and badges at `0.8125rem`, and the list of traces and the waterfall at `0.75rem`, because the overview is worth more there than each line. Nothing is smaller, and `npm run check` (rule `readable-text`) refuses it. `1rem` is what the reader has chosen in the browser, and it grows on a window of 2,200 pixels and more.

### What a folder gives away

A file name can name the fault, `index.json` lists the faults, and the order of the names groups them. So the list of cases names a bundle by its id only, in the order of the ids, and each bundle opens with its key hidden. A scorecard is another matter: its rows say how the tool did on each case, and that is what it is opened for. To read a bundle with fresh eyes, open the folder without a scorecard. When the bundle of a row is missing, the page names the file, since there is nothing left to spoil.

### Help, and the example

- **About** shows at the start, until the reader turns that off. **Help** holds the guide (`src/content/guide.en.yaml`) and the text of every info icon (`src/content/help.en.yaml`) (`RG-007`..`RG-009`). A text has at most 60 words; `tests/help.test.ts` counts them.
- **Open the example** opens a bundle that comes with the page and leads through it in seven steps: a medicine order that was stopped by mistake. The words are the first part of the guide, and `src/ui/example.ts` says what each step shows. Every figure in them is compared with the bundle by `tests/help.test.ts`.
- **Files** shows each JSON and YAML file of a bundle, as fields or as its text (`RG-006`). The explanation of a field is its `description` in `../schema/`, read by the worker. `ground-truth.json` and `scenario.yaml` open only while the answer key shows, and the two names in `manifest.json` that can tell the fault are covered until then. The telemetry files, `edge.yaml` and `actions.yaml` have no schema of their own, so their fields have no explanation.

The two files of the example are in `public/example/`. From the root of the repository, `ROOTPLANT_VERSION` set to `2.3.0`:

```powershell
node cli/bin/rootlab.mjs generate --template healthcare --fault tool_timeout --seed 8 --traces 300 --signals traces,logs,metrics --annotation blind --out example
```

The answer is what `rootlab baseline` gives to it. When you make the example again, run `npm test`: it says which figures in the guide no longer hold.

## Speed on the reference machine (`RG-ACC-008`)

`RG-004` asks for a named machine and browser. This is it:

- CPU: AMD Ryzen Threadripper PRO 3975WX (32 cores, 64 threads)
- RAM: 384 GB
- OS: Windows 11 Pro N (`10.0.26300`)
- Browser: Google Chrome `159.0.8154.59`, headless, started by `npm run bench`
- Node.js `24.14.1`

Measured on 2026-12-17 with `npm run bench`, on Rootplant's largest bundle (4,000 flows, with logs and metrics) of each of the three templates:

| What | Measured | Limit |
|---|---|---|
| Open the bundle until the first rows show | 1,881 to 1,895 ms | 10,000 ms |
| Open the bundle until it can be filtered | 1,899 to 2,094 ms | 10,000 ms |
| 95th percentile of all 1,173 timed actions | 25 ms | 50 ms for each kind |
| Slowest kind, 95th percentile (answer key on or off) | 28 ms | 50 ms |
| Slowest single action (raw text of a file) | 82 ms | none |

A slower computer gives other figures. Run `npm run bench` on yours, on a computer that does nothing else.
