# Rootproof

*Score root-cause answers by public rules, and compare scorecards side by side.*

Rootproof is the scorer of [Rootlab](../README.md). A tool that looks for causes reads a set of Rootplant bundles and writes
one answer per bundle ([`answer.schema.json`](../schema/answer.schema.json)). Rootproof checks the bundles, scores the answers
by [`scoring.md`](../schema/scoring.md) and writes a scorecard ([`scorecard.schema.json`](../schema/scorecard.schema.json)) as
JSON and as Markdown. The same bundles and answers give the same bytes on every computer.

It never runs the tool it scores: a tool reads a **blind folder**, which holds the telemetry and the outcome to explain and
nothing of the answer key, and writes its answers; Rootproof reads those answers afterwards. The specification is
[`specs/rootproof-spec.md`](../specs/rootproof-spec.md).

## Status

Phase A of [the spec](../specs/rootproof-spec.md) is done: the `rootproof` command. Phase B is built: the table, the baseline
and the adapters ([`adapters/`](../adapters/)). What works, and is tested on golden cases
whose figures are worked out by hand ([`4-evaluation-plan.md`](../specs/rootproof/4-evaluation-plan.md)):

- checking bundles against their manifests and `index.json`, with fixed limits against harmful archives;
- the blind folder a tool reads, holding the OpenTelemetry files, the same telemetry as a table
  ([`tabular.md`](../schema/tabular.md)) and the outcome to explain;
- scoring by [`scoring.md`](../schema/scoring.md) 0.3 into a scorecard, with a 95 % Wilson interval on every share;
- comparing scorecards of one set in tiers, never ranking tools whose intervals overlap;
- held-out sets, whose scorecards hold the totals only.

Rootlab is released as a whole, by tags `vX.Y.Z`. Rootproof is in every release from `v1.1.0` on, as one file
([below](#without-a-checkout)), and reports that release's version.

Not yet:

- **The rules may change.** `scoring.md` is at 0.3: below 1.0 a rule or a name may still change. Every scorecard carries its
  `scoring_version`, and scorecards of different versions are never compared.
- **The baseline finds healthy relations too.** On a negative control whose fault was cut (`inert`), the relations between
  variables are still there, and the baseline names them. Its gate counts the controls whose values were shuffled
  ([D-014](../specs/rootproof/5-decisions.md)).
- **No app** yet (phase C). A tool that has no adapter in [`adapters/`](../adapters/) and does not write answers itself needs a
  small program of your own, or the command adapter, to turn its output into answers.

To share what phase A is with someone who will not read the code, there is a ten-page explainer:
[`docs/episode-001-scoring.pdf`](docs/episode-001-scoring.pdf). It is a snapshot of phase A on 10 December
2026; where it and this repository differ, the repository is right. It opens anywhere with nothing installed: its fonts
(Barlow Condensed, IBM Plex Sans and IBM Plex Mono, under the SIL Open Font License 1.1) are embedded in it.

Which document says what: [`rootproof-spec.md`](../specs/rootproof-spec.md) is the specification to build from. It expands
the requirements of the scorer, the adapters and the app, each in a spec of its own
([`next-steps.md`](../specs/next-steps.md)), and its plan, tasks and tests are in [`specs/rootproof/`](../specs/rootproof/).
The rules decided while building that no other document states are in
[`5-decisions.md`](../specs/rootproof/5-decisions.md).

## From bundles to a scorecard (PowerShell)

The commands are the same in a POSIX shell (bash, zsh): the paths are written with `/`, which PowerShell takes too.
From this folder, once:

```powershell
npm ci --ignore-scripts
```

**1. Get bundles.** Make them with [Rootplant](../rootplant/README.md), or download a published set
([`datasets/`](../datasets/)). Here, two bundles in `../set1`.

**2. Write the blind folder** the tool under test reads:

```powershell
npm run rootproof -- prepare --bundles ../set1 --out blind
```

```text
blind/
  blind-index.json
  cases/47e04b13d4d0/query.json
  cases/47e04b13d4d0/traces.otlp.json
  cases/47e04b13d4d0/logs.otlp.json
  cases/47e04b13d4d0/tabular.json
  cases/504d46df22f6/...
```

Each `query.json` names the bundle and the outcome to explain, and nothing of the answer key:

```json
{"blind_version":"0.1","bundle_id":"47e04b13d4d0","projection":"both","target_outcome":"policy_agent.credit.decision=deny"}
```

A tool that reads a table instead of traces reads `tabular.json`. `--projection otlp` or `--projection tabular` writes only one
of them.

**3. Let the tool answer.** For every case it writes one answer ([`answer.schema.json`](../schema/answer.schema.json)): the
components it suspects, most likely first, by names it read in the telemetry. The file name is free.

```json
{
  "answer_version": "0.1",
  "bundle_id": "47e04b13d4d0",
  "target_outcome": "policy_agent.credit.decision=deny",
  "tool": { "name": "example-rca", "version": "0.3.0" },
  "status": "found",
  "suspects": [
    { "component": "tool:sanctions_list_sync", "reason": "credit.sanctions_list_age_h jumps from about 2 to 27 hours" },
    { "component": "kyc-agent" }
  ]
}
```

A tool that looked and found nothing answers `"status": "nothing_found"` with no suspects; that is a valid answer, and the right
one on a negative control. Check the answers before scoring:

```powershell
npm run rootproof -- validate answers
```

**4. Score:**

```powershell
npm run rootproof -- score --bundles ../set1 --answers answers --set set1 --out card
```

`card/scorecard.json` holds every figure; `card/scorecard.md` shows them. Here the tool named the cause first in one bundle, and
in the other named a decoy first and the cause second:

```text
| Figure  | Share (count) [95 % Wilson]       |
|---------|-----------------------------------|
| AC@1    | 0.5000 (1 of 2) [0.0945, 0.9055]  |
| AC@3    | 1.0000 (2 of 2) [0.3424, 1.0000]  |
| MRR     | 0.7500                            |
| Misled  | 0.5000 (1 of 2) [0.0945, 0.9055]  |
```

The interval is the point: with two bundles, a share of one half could be anything from about a tenth to nine tenths. A set of a
few hundred bundles gives intervals narrow enough to tell tools apart. [`scoring.md`](../schema/scoring.md) defines every
figure.

**5. Compare** two or more scorecards of the same set:

```powershell
npm run rootproof -- compare --scorecards card,other-card --out compared
```

Tools whose intervals overlap, directly or through another tool, share a **tier**, and a tier has no order: the data cannot tell
them apart. `compared/comparison.json` follows [`comparison.schema.json`](../schema/comparison.schema.json).

## The verbs

| Verb | Does |
|---|---|
| `list <metrics\|splits\|baselines>` | Lists the figures, the splits and the baselines |
| `prepare` | Checks bundles and writes a blind folder for a tool to read |
| `baseline` | Answers every case of a blind folder with the reference baseline |
| `score` | Scores a folder of answers against a folder of bundles |
| `compare` | Lays two or more scorecards of one set side by side, without ranking figures whose intervals overlap |
| `inspect` | Shows one bundle beside one answer: what was planted, and how the scoring rules read each suspect. It prints the key and writes nothing |
| `validate` | Checks an answer, a folder of answers, a scorecard or a comparison against its schema |

`rootproof <verb> --help` lists every flag. Every verb takes `--json`.

Exit codes: `0` done; `2` a wrong flag or input before any work; `1` a check or the scoring failed.

### A held-out set

`score --held-out` writes the totals only: no split, no row, no list of answers that do not fit and no arguments of
`index.json`, and it prints nothing that names a bundle or a fault. `prepare --held-out` marks the blind folder so that an
adapter never sends it anywhere. See [`datasets/held-out/`](../datasets/held-out/).

## Without a checkout

`npm run build:cli` writes `dist-cli/rootproof.mjs`: the command as one file that needs only Node.js 22.12 or later, with its
version from Git and the licences of the packages in it.

```powershell
node dist-cli/rootproof.mjs --help
```

From `v1.1.0` on, each release carries that file as `rootproof.mjs`, with its hash in
`rootproof.mjs.sha256`. Download both from the release, check the hash, then run it. In PowerShell:

```powershell
(Get-FileHash rootproof.mjs -Algorithm SHA256).Hash.ToLower() -eq (Get-Content rootproof.mjs.sha256).Split(" ")[0]
```

```powershell
node rootproof.mjs --version
```

In a POSIX shell: `sha256sum -c rootproof.mjs.sha256`. A maintainer builds the two files at a release tag with
`npm run release:cli`; CI builds them again for the same tag and shows the hash, so the two can be compared.

## Checks

| Task | PowerShell command |
|---|---|
| Typecheck, file check and tests | `npm run verify:fast` |
| All of that and the one-file command | `npm run verify` |
| Known weaknesses in the packages | `npm run audit` |

Before you change anything, read [AGENTS.md](AGENTS.md).
