# rootlab

One command for [Rootlab](https://github.com/otrobonita/rootlab): open tools for testing root-cause analysis on AI agent
traces. Make OpenTelemetry traces with a planted root cause, hide the answer key, let a tool answer, and score the answers by
public rules. `rl` is the same command.

```
npm install -g rootlab
rootlab list faults
rootlab suite --templates credit --faults stale_cache --seeds 31,32 --sizes 200 --out set1
rootlab prepare --bundles set1 --out blind
rootlab baseline --blind blind --out answers
rootlab score --bundles set1 --answers answers --out card
```

It needs Node.js 22.12 or later, and nothing else: no dependencies, no install scripts, no network.

## Commands

| Command | What it does |
| --- | --- |
| `list <kind>` | What can be chosen or read: templates, faults, presets, decoys, signals, annotations, realism, formats, arms; metrics, splits, baselines |
| `scenario` | Prints the scenario the flags give, as YAML |
| `generate` | Makes one bundle, validated, with its answer key |
| `suite` | Makes a folder of bundles, negative controls and an index |
| `validate <path>` | Checks a bundle, a bundle folder, an answer, a folder of answers, a scorecard or a comparison |
| `schema <name>` | Prints a published JSON Schema |
| `prepare` | Writes the blind folder a tool reads |
| `baseline` | Answers every case of a blind folder with the reference baseline |
| `score` | Scores answers against bundles and writes a scorecard |
| `compare` | Compares scorecards of one set, in tiers, without rank |
| `inspect` | Shows one bundle beside one answer: what was planted, and how each suspect reads; prints the key |
| `mcp` | Serves these commands as tools of the Model Context Protocol, for a coding agent |
| `help [command]` | The same as `--help` |

`rootlab <command> --help` lists the flags of a command, with an example.

## From a coding agent

`rootlab mcp` serves the commands as tools of the [Model Context Protocol](https://modelcontextprotocol.io), on standard input
and output: `list`, `schema`, `validate`, `generate`, `suite`, `prepare`, `baseline`, `score`, `compare` and `inspect`, each with JSON in
and the command's `--json` document out. It opens no port. Add it to an agent:

```
claude mcp add --scope project rootlab -- npx -y rootlab mcp
codex mcp add rootlab -- npx -y rootlab mcp
```

or, in a project's `.mcp.json`:

```json
{ "mcpServers": { "rootlab": { "command": "npx", "args": ["-y", "rootlab", "mcp"] } } }
```

On native Windows, `npx` works as the command in Claude Code (tested with 2.1) and in clients built on the MCP SDK, which find
`npx.cmd` themselves. A client that cannot start `npx` takes `cmd /c npx -y rootlab mcp`.

Paths are read from the folder the agent starts the server in. When the agent is itself the method under test, give it only
what cannot show the answer key: `rootlab mcp --tools prepare,validate,schema,list`, and the bundles made by someone else,
with `--names opaque`, since a plain file name tells the fault.

## How it is built

`rootlab` is a thin dispatcher. It starts the part that owns a command, Rootplant (which makes bundles and their answer key)
or Rootproof (which scores), as a process of its own. The two parts share no code, so the scorer can never read the
generator, and bundles made by any program can be scored. The MCP server keeps the rule: it runs each command as a process of
its own and imports neither part. The specs are
[specs/rootlab-cli-spec.md](https://github.com/otrobonita/rootlab/blob/main/specs/rootlab-cli-spec.md) and
[specs/rootlab-agents-spec.md](https://github.com/otrobonita/rootlab/blob/main/specs/rootlab-agents-spec.md).

From a checkout of the repository, `node cli/bin/rootlab.mjs` runs the same command on the source.

## Licence

Apache-2.0. Maintained by Jesper Karlsson (aka Otrobonita).
