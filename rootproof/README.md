# Rootproof

*Score root-cause answers by public rules, and compare scorecards side by side.*

Rootproof is the scorer of [Rootlab](../README.md). A tool that looks for causes reads a set of Rootplant bundles and writes
one answer per bundle ([`answer.schema.json`](../schema/answer.schema.json)). Rootproof checks the bundles, scores the answers
by [`scoring.md`](../schema/scoring.md) and writes a scorecard ([`scorecard.schema.json`](../schema/scorecard.schema.json)) as
JSON and as Markdown. The same bundles and answers give the same bytes on every computer.

It never runs the tool it scores: a tool reads a **blind folder**, which holds the telemetry and the outcome to explain and
nothing of the answer key, and writes its answers; Rootproof reads those answers afterwards. The specification is
[`specs/rootproof-spec.md`](../specs/rootproof-spec.md).

## Quick start (PowerShell)

From this folder:

```powershell
npm ci --ignore-scripts
npm run rootproof -- prepare --bundles ..\set1 --out blind
npm run rootproof -- score --bundles ..\set1 --answers answers --set my-set --out card
npm run rootproof -- compare --scorecards card\scorecard.json,other\scorecard.json --out cmp
```

| Verb | Does |
|---|---|
| `list <metrics\|splits\|baselines>` | Lists the figures, the splits and the baselines |
| `prepare` | Checks bundles and writes a blind folder for a tool to read |
| `score` | Scores a folder of answers against a folder of bundles |
| `compare` | Lays two or more scorecards of one set side by side, without ranking figures whose intervals overlap |
| `validate` | Checks an answer, a folder of answers or a scorecard against its schema |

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
node dist-cli\rootproof.mjs --help
```

## Checks

| Task | PowerShell command |
|---|---|
| Typecheck, file check and tests | `npm run verify:fast` |
| All of that and the one-file command | `npm run verify` |
| Known weaknesses in the packages | `npm run audit` |

Before you change anything, read [AGENTS.md](AGENTS.md).
