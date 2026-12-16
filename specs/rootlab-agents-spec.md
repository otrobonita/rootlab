# Rootlab for coding agents

How a coding agent (Claude Code, Gemini CLI, Codex and others) finds Rootlab and uses it without being told how. Draft 0.1,
2026-12-14. Builds on the `rootlab` command ([rootlab-cli-spec.md](rootlab-cli-spec.md)).

## What it is for

A person who asks a coding agent to "test my root-cause method on agent traces" or "score these answers" should get Rootlab,
used correctly: bundles made with a planted fault, the method given only the blind folder, the answers scored by the public rules
and read beside the baseline. Today an agent can do that only if it already knows the verbs, reads the README, and gets the
flags right by trial and error.

Three things make it natural, in the order they help:

1. **An MCP server in the package,** `rootlab mcp`: the verbs as tools with typed JSON input and output, which every agent that
   speaks the Model Context Protocol can call without parsing text.
2. **A skill** (`SKILL.md`) that says when Rootlab is the right tool, the path from bundles to a scorecard, and the rules of a fair
   result, packaged so that each agent can install it in one step: a Claude Code plugin from a marketplace in this repository, a
   Gemini CLI extension, and a folder that Codex reads.
3. **Text that search and agents read:** `docs/llms-full.txt`, the npm keywords, the first paragraph of the README and structured
   data on the front page.

Listing in public registries comes after a release that holds `rootlab mcp`, and is the owner's step.

## Decided

By the request that started this draft, 2026-12-14:

1. **The server is a verb of `rootlab`,** in the same npm package, with no new dependency.
2. **It keeps the dispatcher rule** (RLC-020): it imports neither Rootplant nor Rootproof, and runs each verb in a process of
   its own.
3. **Standard input and output only.** No network listener, no HTTP transport.
4. **The owner publishes:** the npm release, the plugin marketplace (it is this repository, so a push to `main`), and every
   registry listing.

## Formats checked

Each format below was read from its maker's documentation on 2026-12-14, not guessed:

| Agent or place | What it reads | Where |
| --- | --- | --- |
| MCP | JSON-RPC 2.0, one message a line on standard input and output. The newest version, `2026-07-28`, is stateless: a client asks `server/discover`, and every request names its version and capabilities in `_meta`. Older clients start with `initialize` (versions `2025-11-25` and before) | modelcontextprotocol.io/specification |
| Claude Code | A marketplace, `.claude-plugin/marketplace.json`; a plugin, `.claude-plugin/plugin.json`, whose `mcpServers` it starts and whose `skills/<name>/SKILL.md` it loads. `claude plugin validate` checks both | code.claude.com/docs/en/plugins-reference, plugin-marketplaces |
| Gemini CLI | `gemini-extension.json` at the root of the repository, with `mcpServers`; skills in `skills/<name>/SKILL.md`. Installed with `gemini extensions install <GitHub URL>` | geminicli.com/docs/extensions/reference |
| Codex | MCP servers in `~/.codex/config.toml` (`codex mcp add`); skills in `.agents/skills/<name>/SKILL.md` of a project or of the home folder, with `name` and `description` | developers.openai.com/codex/mcp, codex/skills |
| MCP Registry | `server.json` (schema `2025-12-11`) with an `npm` package and `stdio` transport; the npm package names the server in `mcpName`; `mcp-publisher login github` gives the namespace `io.github.otrobonita/*` | github.com/modelcontextprotocol/registry |
| Smithery | Shut its publishing down on 2026-10-31; it is part of Arcade and keeps a curated registry with no way to submit. Left out | smithery.ai |

## Requirements

### The server: `rootlab mcp`

| ID | Requirement |
| --- | --- |
| RLA-001 | `rootlab mcp` MUST serve the Model Context Protocol on standard input and output until standard input ends, and then exit 0. `rootlab mcp --help` and `rootlab help mcp` MUST print its usage; an unknown flag is exit 2. `rl mcp` is the same. |
| RLA-002 | It MUST write nothing on standard output but protocol messages, one JSON object a line. It MUST NOT open a port, listen on a socket or send anything off the computer. |
| RLA-003 | Like the dispatcher (RLC-020), it MUST import nothing but modules of Node.js: not Rootplant, not Rootproof. Each tool call MUST run `rootlab <verb> ... --json --quiet` as a process of its own and wait for it. |
| RLA-004 | It MUST speak the stateless version `2026-07-28` (`server/discover`, `_meta` on every request, `resultType` in every result, `ttlMs` and `cacheScope` in `tools/list`) and the versions that start with `initialize`, `2025-11-25` back to `2024-11-05`. To `initialize` it MUST answer with the client's version when it knows it, else `2025-11-25`. A modern request with an unknown version MUST get error `-32022` naming the versions it knows. |
| RLA-005 | It MUST offer one tool per verb: `list`, `schema`, `validate`, `generate`, `suite`, `prepare`, `baseline`, `score`, `compare`, `inspect`. `scenario` is left out (its YAML is in `generate`'s result), and `help` (the tool list is the help). |
| RLA-006 | Each tool MUST have a title, a description that says when to use it, an input schema of type `object` with `additionalProperties: false`, and annotations: `readOnlyHint` true for `list`, `schema` and `validate` only; `destructiveHint` false and `openWorldHint` false for all. |
| RLA-007 | A tool's input MUST map to the verb's flags one to one: a property `time_anchor` is `--time-anchor`, a boolean is the flag alone, an array is joined with commas (`--set` is repeated), a positional argument (`list`'s kind, `schema`'s name, `validate`'s paths) MUST NOT start with `-`. Every value MUST be passed as `--flag=value`, so that it can never be read as another flag. |
| RLA-008 | A call MUST return the verb's JSON document (RLC-005) twice: as text, and as `structuredContent` with `exit_code` added. `isError` MUST be true when the exit code is not 0, with the verb's error line as a second text. |
| RLA-009 | Input that the schema refuses (a missing or unknown property, a wrong type, a value outside an enum) MUST be a tool result with `isError` true and a line that says what is wrong, without starting a verb. An unknown tool is JSON-RPC error `-32602`, an unknown method `-32601`, a line that is not JSON `-32700`. The server MUST go on after each. |
| RLA-010 | Paths MUST be resolved by the verb, against the folder the server was started in. The server MUST NOT read, write or list a file itself. |
| RLA-011 | `--tools <t,t>` MUST limit the tools offered and callable to those named. A call to another is error `-32602`. |
| RLA-012 | A `notifications/cancelled` for a running call MUST stop its process, and the call MUST get no result. When standard input ends, calls already running MUST finish and be answered before the server exits. |
| RLA-013 | The server's `instructions` and the descriptions of `generate`, `suite` and `prepare` MUST say that a method under test reads only the blind folder, never a bundle, `ground-truth.json` or the result of `generate`. |

### Keeping the answer key from the method under test

An agent that both makes bundles and answers them could read the key. The server cannot stop that alone, since the agent that
calls `generate` has the key in its result. Two things keep a test fair:

| ID | Requirement |
| --- | --- |
| RLA-020 | The skill MUST tell the agent to give a method under test only the blind folder, and when the agent is itself the method under test, to have the bundles made by another process or a person, and to work only with `--tools prepare,validate,schema,list` or a blind folder it is given. |
| RLA-021 | A scorecard made through the server MUST be the same bytes as one made by the command with the same input. The server adds nothing to what the verbs write. |
| RLA-022 | `validate` MUST say nothing of the answer key beyond whether it is sound (RP-CLI-041), and the server MUST NOT offer `show_key`: a method under test may call it. It repeats the file names it is given, which tell the fault unless the bundles were made with `--names opaque`. |

### The skill

| ID | Requirement |
| --- | --- |
| RLA-030 | One `SKILL.md`, at `skills/rootlab/SKILL.md` in the repository root, MUST serve every agent. Its front matter MUST have `name: rootlab` and a `description` under 1,024 characters that names when to use it: testing or benchmarking root-cause analysis on traces of AI agents, making traces with a planted fault, scoring root-cause answers. |
| RLA-031 | Its body MUST give the path with exact commands, both as MCP tools and as `npx rootlab` commands for an agent without the server; the answer format by its fields; the rules of a fair result from `docs/llms.txt`; and what each verb writes. It MUST stay under 500 lines. |
| RLA-032 | Every command in it MUST run as written against the package version it names. A test MUST check that each `rootlab` verb and flag it uses exists in that verb's `--help`. |

### Packaging

| ID | Requirement |
| --- | --- |
| RLA-040 | **Claude Code.** The repository MUST be a plugin marketplace: `.claude-plugin/marketplace.json` named `rootlab`, owner `Jesper Karlsson (aka Otrobonita)`, with one plugin `rootlab` whose source is the repository root. `.claude-plugin/plugin.json` MUST declare the server in `mcpServers` (not in a root `.mcp.json`, which would also become the MCP config of everyone who opens the repository) and take the skill from `skills/`. Installed with `/plugin marketplace add otrobonita/rootlab` and `/plugin install rootlab@rootlab`. |
| RLA-041 | **Gemini CLI.** `gemini-extension.json` at the repository root MUST declare the same server and take the same `skills/`. Installed with `gemini extensions install https://github.com/otrobonita/rootlab`. |
| RLA-042 | **Codex.** The README MUST say how: `codex mcp add rootlab -- npx -y rootlab mcp`, and the skill folder copied to `.agents/skills/rootlab/`. Nothing in the repository is written for Codex alone. |
| RLA-043 | Plugin, extension and docs MUST start the server with `npx -y rootlab@<range> mcp`, where the range starts at the first release that has `mcp`, so that an older cached package is never used. |
| RLA-044 | The versions in `plugin.json`, `gemini-extension.json` and `server.json` MUST equal `cli/package.json`'s. A test MUST check it, so that a release that bumps one bumps all. |

### Text that agents and search read

| ID | Requirement |
| --- | --- |
| RLA-050 | `docs/llms-full.txt` MUST hold, in one file, what an agent needs to use Rootlab without following a link: what it is, the path, every verb with its flags, the MCP tools, the answer format, the rules of a fair result. `docs/llms.txt` MUST link to it. |
| RLA-051 | The npm `keywords` MUST include `mcp`, `mcp-server`, `model-context-protocol`, `root-cause-analysis`, `rca`, `opentelemetry`, `ai-agents`, `agent-evaluation`, `benchmark`, `fault-injection`, `observability`, `traces`, `claude-code`, `agent-skills`. |
| RLA-052 | The README's first paragraph MUST say, in plain words, what Rootlab does, for whom, and that it runs as `npx rootlab` or as an MCP server for a coding agent. |
| RLA-053 | `docs/index.html` MUST carry JSON-LD (`SoftwareApplication`) with the name, description, licence, the repository, the npm package, the author as a `Person`, and that it is free. It MUST hold no version, so that a release changes nothing in it. |

### Registries (the owner's step)

| ID | Requirement |
| --- | --- |
| RLA-060 | `cli/server.json` MUST describe the server for the official MCP Registry: name `io.github.otrobonita/rootlab`, the npm package `rootlab`, transport `stdio`, `runtimeHint` `npx`, the argument `mcp`. `cli/package.json` MUST have `"mcpName": "io.github.otrobonita/rootlab"`. |
| RLA-061 | After the npm release that holds `rootlab mcp`, the owner publishes with `mcp-publisher login github` and `mcp-publisher publish` in `cli/`. No build, test or workflow publishes. |
| RLA-062 | Smithery is not listed while it takes no submissions. Other directories that copy the MCP Registry need nothing more. |

## The changes

| File | Change |
| --- | --- |
| `cli/lib/mcp.mjs` | The server (RLA-001..013) |
| `cli/bin/rootlab.mjs` | The verb `mcp`, which starts the server as a process of its own |
| `cli/tests/mcp.test.mjs` | The server, spoken to over standard input and output, through the whole path |
| `cli/package.json` | `lib` in `files`, the keywords, `mcpName` |
| `cli/server.json` | The MCP Registry entry |
| `skills/rootlab/SKILL.md` | The skill |
| `.claude-plugin/marketplace.json`, `.claude-plugin/plugin.json` | The Claude Code marketplace and plugin |
| `gemini-extension.json` | The Gemini CLI extension |
| `docs/llms-full.txt`, `docs/llms.txt`, `docs/index.html`, `README.md`, `cli/README.md` | The text |
| `CHANGELOG.md`, `docs/system-map.html` | The new verb, by the rules |

## Open questions

1. **The release.** `rootlab mcp` arrives in the next minor release, 2.3.0 by the rules (a new verb, no format change). Until
   it is on npm, the plugin and the extension start a package that does not have it. Either the marketplace files land on `main`
   with that release, or they land first and say so in the README.
2. **`npx` on native Windows: answered.** On 2026-12-14, Claude Code 2.1.318 on Windows 11 without WSL started the server
   both as `npx -y <package> mcp` and as `cmd /c npx -y <package> mcp`. Clients built on the MCP SDK start servers with
   `cross-spawn`, which finds `npx.cmd`. The plugin and the extension keep `npx`; `cli/README.md` names `cmd /c` for a client
   that cannot start it.
3. **Gemini CLI or Antigravity CLI.** Google's docs say that unpaid users moved to Antigravity CLI on 2026-06-18. Whether it reads
   `gemini-extension.json` is not documented. The extension is cheap to keep either way.
4. **A blind mode.** `--tools prepare,validate,schema,list` is a list to remember. A named mode, `rootlab mcp --blind`, would be
   easier to put in an agent's config when the agent is the method under test.
5. **Long runs.** A `suite` of hundreds of bundles can take longer than a client waits for one call (Codex waits 60 seconds by
   default). Progress notifications, or a hint in the skill to run large suites as a command, would help.
6. **A Codex plugin.** Codex bundles skills and MCP servers as plugins too; its format was not checked here.
