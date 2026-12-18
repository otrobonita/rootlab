# Rootlab

[![Checks](https://github.com/otrobonita/rootlab/actions/workflows/rootplant.yml/badge.svg?branch=main)](https://github.com/otrobonita/rootlab/actions/workflows/rootplant.yml)
[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)
[![Dataset: rootplant-dev-v3](https://img.shields.io/badge/dataset-rootplant--dev--v3-yellow)](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v3)
[![Try Rootplant in a browser](https://img.shields.io/badge/try-rootplant.vercel.app-2f6f4f)](https://rootplant.vercel.app)
[![Open a bundle in Rootgarden](https://img.shields.io/badge/try-rootgarden.vercel.app-2f6f4f)](https://rootgarden.vercel.app)

Open tools for testing root-cause analysis on AI agent traces. Rootlab makes OpenTelemetry traces with a fault planted in
them, keeps the answer key apart, and scores what a root-cause method, a causal library or an observability tool names as the
cause, by public rules, beside a baseline. It is for people who build or choose such tools, and runs on your own computer as
`npx rootlab`, or as an MCP server and a skill for a coding agent such as Claude Code, Gemini CLI or Codex.

[![The Rootplant panel: a scenario, a timeline with the planted fault, its path to the symptom and two decoys, and the controls for fault type, propagation, noise and size](docs/rootplant-panel.jpg)](https://rootplant.vercel.app)

```mermaid
flowchart LR
  plant["<b>Plant</b><br/>Rootplant makes a bundle:<br/>traces with a planted fault"]
  key[("Answer key<br/>kept apart")]
  blind["<b>Blind</b><br/>rootproof prepare:<br/>the traces and the<br/>outcome to explain"]
  tool["Your tool<br/>names its suspects"]
  score["<b>Score</b><br/>rootproof score:<br/>a scorecard by public rules"]
  plant --> blind --> tool --> score
  plant --> key --> score
```

| Folder | What it is | Status |
|---|---|---|
| [`schema/`](schema/) | The bundle format: JSON Schemas for a scenario, a bundle's answer key, an index, a template, the taxonomy, a tool's answer, a scorecard, a comparison and a table of a bundle's traces, the format specification and the scoring rules (0.3: below 1.0 a rule may still change) | Published |
| [`rootplant/`](rootplant/) | The generator: a browser app and the `rootplant` command that make a bundle of OpenTelemetry traces with a planted fault and its answer key | Published |
| [`rootproof/`](rootproof/) | The scorer: the `rootproof` command checks bundles, writes the blind folder a tool reads, scores its answers by the rules in `schema/` into a scorecard, and compares scorecards without ranking noise; later the app ([spec](specs/rootproof-spec.md)) | The command works, in releases from `v1.1.0` on; the table, the baseline and the adapters from `v2.1.0`. The app next ([status](rootproof/README.md#status)) |
| [`rootgarden/`](rootgarden/) | The viewer: a browser app, at [rootgarden.vercel.app](https://rootgarden.vercel.app), that opens a bundle and shows its traces, and on request its answer key and a tool's answer ([spec](specs/rootgarden-spec.md)) | Version 0.1 works: traces, the key and an answer; after it came filters, folders, scorecards, logs and metrics, and help with an example to follow ([what 0.1 holds](specs/rootgarden-v0.1.md)) |
| [`specs/`](specs/) | Why Rootlab exists ([vision.md](specs/vision.md)), and what it builds next, in order, with a draft specification for each step ([next-steps.md](specs/next-steps.md)) | Draft |
| [`datasets/`](datasets/) | Manifests of the published development sets, and information about the sets that are kept private | Published |
| [`examples/`](examples/python/) | Python notebooks: your own method on the 30 bundles of `rootplant-dev-v3-sample` beside the board ([dev-v3-sample.ipynb](examples/python/dev-v3-sample.ipynb)), and the whole path from making bundles to a scorecard with pandas ([first-scorecard.ipynb](examples/python/first-scorecard.ipynb)) | Example |
| [`docs/`](docs/) | The front page at [the-rootlab.vercel.app](https://the-rootlab.vercel.app/) and [otrobonita.github.io/rootlab](https://otrobonita.github.io/rootlab/), and the system map: every part, what moves between them, and the registers behind it, on two A3 sheets ([system-map.html](docs/system-map.html)) | Kept current |

## Datasets

The bytes of a published set are on Hugging Face, under Jespers user [`Otrobonita`](https://huggingface.co/Otrobonita), one dataset
per set, grouped in the collection [Rootlab Datasets](https://huggingface.co/collections/Otrobonita/rootlab-datasets). A set made by Rootplant is named `rootplant-<id>`. This repository keeps a
manifest for each: the Rootplant version, the seed, the command and the hash of every file, so anyone can regenerate a set and
compare it with the published one.

| Set | Bundles | Manifest |
|---|---|---|
| [`rootplant-dev-v3`](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v3) | 432: 24 fault types on three templates, three times clean at 400 flows, once with noise at 400 and once clean at 800, and 72 negative controls; bundle format 0.3, made with `v2.2.0`. The set of the reference board | [`dev-v3.json`](datasets/published/dev-v3.json) |
| [`rootplant-dev-v2`](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v2) | 234: 24 fault types on three templates, clean and with noise, bundle format 0.3, made with `v2.0.0` | [`dev-v2.json`](datasets/published/dev-v2.json) |
| [`rootplant-dev-v1`](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v1) | The same kind of set in bundle format 0.2, before `v2.0.0`. Kept so that old scores can be checked | [`dev-v1.json`](datasets/published/dev-v1.json) |

Sets used to judge an engine are **held out**: they are not published, because a set that engines can see stops measuring them.
[`datasets/held-out/`](datasets/held-out/) says what they are for and how to get a score.

## Start

You need Node.js 22.12 or later. Install the command from npm; the commands are the same in bash, zsh and PowerShell.

```powershell
npm install -g rootlab
rootlab list faults --template credit
rootlab generate --template credit --fault stale_cache --seed 31 --traces 200 --out bundles
rootlab prepare --bundles bundles --out blind
# the tool reads blind/cases/ and writes its answers to answers/
rootlab score --bundles bundles --answers answers --out card
```

`rl` is the same command, and `rootlab help` lists every verb. `npx rootlab list faults` runs it without installing.

From a checkout of the repository, the same steps run on the source:

```powershell
cd rootplant
npm ci --ignore-scripts
npm run rootplant -- list faults --template credit
npm run rootplant -- generate --template credit --fault stale_cache --seed 31 --traces 200 --out bundles
```

To score a tool: write the blind folder it reads, let it write one answer per bundle, then score the answers. Each step, with
an example answer and scorecard, is in [rootproof/README.md](rootproof/README.md#from-bundles-to-a-scorecard-powershell). The same
path in Python is in [examples/python/](examples/python/): the quickest start is your own method on the fixed sample of
`rootplant-dev-v3`, scored beside the board.

```powershell
cd rootproof
npm ci --ignore-scripts
npm run rootproof -- prepare --bundles ../rootplant/bundles --out blind
# the tool reads blind/cases/ and writes its answers to answers/
npm run rootproof -- score --bundles ../rootplant/bundles --answers answers --out card
```

Each [release](https://github.com/otrobonita/rootlab/releases) also carries the two parts as one file each, which need only
Node.js and stay until `v3.0.0`: see [rootplant/README.md](rootplant/README.md#without-a-checkout) and
[rootproof/README.md](rootproof/README.md#without-a-checkout). A tag `vX.Y.Z` is a release of all of Rootlab; `v1.0.0` came
before Rootproof.

What changed between releases, formats and rules first: [CHANGELOG.md](CHANGELOG.md).

Questions, ideas and results on the published sets: [Discussions](https://github.com/otrobonita/rootlab/discussions). Bugs:
[issues](https://github.com/otrobonita/rootlab/issues). The rules for a change are in [AGENTS.md](AGENTS.md). Contributions:
[CONTRIBUTING.md](CONTRIBUTING.md). Who decides: [GOVERNANCE.md](GOVERNANCE.md).

## From a coding agent

`rootlab mcp` serves the same verbs as tools of the Model Context Protocol, on standard input and output, with no port. The
skill [`skills/rootlab/SKILL.md`](skills/rootlab/SKILL.md) tells an agent when to use Rootlab and how to keep a test fair.

| Agent | Server and skill |
| --- | --- |
| Claude Code | `/plugin marketplace add otrobonita/rootlab`, then `/plugin install rootlab@rootlab`. The server alone: `claude mcp add rootlab -- npx -y rootlab mcp` |
| Gemini CLI | `gemini extensions install https://github.com/otrobonita/rootlab` |
| Codex | `codex mcp add rootlab -- npx -y rootlab mcp`, and copy [`skills/rootlab/`](skills/rootlab/) to `.agents/skills/rootlab/` in your project or home folder |
| Any other | Start `npx -y rootlab mcp` as a stdio server |

When the agent is itself the method under test, give it bundles made by someone else and only the tools that cannot show the
answer key: `rootlab mcp --tools prepare,validate,schema,list`. What an agent needs, in one file:
[llms-full.txt](https://otrobonita.github.io/rootlab/llms-full.txt). Have them made with `--names opaque`: a plain file name
tells the fault. The spec is
[specs/rootlab-agents-spec.md](specs/rootlab-agents-spec.md).

## About

Rootlab was planned as the lab for my master's thesis in causal AI. That thesis was never written, and this repository stands
in for it: the same question, worked through as open tools, data and rules instead of a report. It is a personal project,
maintained by Jesper Karlsson (see [GOVERNANCE.md](GOVERNANCE.md)).

## How to cite

GitHub's **Cite this repository** gives a reference from [CITATION.cff](CITATION.cff). A result is only repeatable with the
version beside it, so name the release tag or the commit you used, and for a dataset its name and version:

```bibtex
@software{rootlab,
  author = {Karlsson, Jesper},
  title  = {Rootlab: open tools for testing root-cause analysis on AI agent traces},
  url    = {https://github.com/otrobonita/rootlab},
  note   = {Release v2.3.0}
}
```

## Licence

Code, schemas and the format specification: Apache License 2.0 ([LICENSE](LICENSE)). The names Rootlab, Rootplant, Rootgarden and Rootproof
are not licensed ([TRADEMARKS.md](TRADEMARKS.md)). Bundled packages keep their own licences ([NOTICE.md](NOTICE.md)).
Published datasets are synthetic and licensed CC BY 4.0, as each dataset card says.
