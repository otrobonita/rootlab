# Command-line conventions

| | |
|---|---|
| Status | Draft 0.1 |
| Date | 2026-11-30 |
| Owner | Jesper Karlsson (aka Otrobonita) |
| Language | US English |

Rules that the command-line tools of Rootplant and an analysis engine both follow, so that a person or an agent who knows one can
use the other. Each tool has its own spec, which cites this page: [cli-spec.md](cli-spec.md) for `rootplant`, and the
spec of an engine's own tool, in that engine's repository.

Keywords MUST, MUST NOT, SHOULD and MAY follow RFC 2119. IDs are `CLI-<NNN>` and are never reused.

## 1. Two tools, one style

`rootplant` makes data: a scenario goes in, a bundle comes out. An analysis engine (such as a causal discovery library or an observability platform's root-cause feature) answers: traces and an outcome go in, a finding comes out. They are two separate tools. Each is useful alone.

| ID | Rule |
|---|---|
| CLI-001 | The two tools MUST NOT share code. They MAY ship in one package only behind a dispatcher that imports neither and starts each in a process of its own (`specs/rootlab-cli-spec.md` RLC-020..022). What they share is this page. |
| CLI-002 | The only thing that passes between them is files in the formats of §6. Neither tool calls the other. |
| CLI-003 | **The answer key stays on one side.** A command that analyses MUST read only telemetry (`traces.otlp.json`, and logs and metrics where present). It MUST NOT open `ground-truth.json`, `scenario.yaml`, `manifest.json` or an index file, and MUST NOT use the name of a file as input to the analysis. Only a command whose purpose is scoring MAY read the answer key, and its help text MUST say that it does. |

## 2. Shape of a command

| ID | Rule |
|---|---|
| CLI-010 | A command is `<tool> <verb> [arguments] [flags]`. Verbs are one lowercase word: `generate`, `suite`, `list`, `validate`, `analyze`, `score`. |
| CLI-011 | Flags are long and in kebab-case: `--out`, `--seed`. Both `--flag value` and `--flag=value` MUST work. The only short flag is `-h` for `--help`. |
| CLI-012 | A flag that takes several values takes them separated by commas, with no spaces: `--seeds 11,12,13`. A flag is never repeated to build a list. The one exception is a flag whose value may itself hold a comma, such as a JSON value; the tool's spec names it. |
| CLI-013 | An unknown verb or flag, a missing value or a value of the wrong kind is bad input (CLI-031). A tool MUST NOT guess what was meant, and MUST NOT ignore a flag it does not know. |
| CLI-014 | `--help` on the tool and on every verb prints usage to standard output and exits 0. The help of a verb lists every flag with its default, and one example. |
| CLI-015 | `--version` prints the version alone on one line. The version comes from Git, as the repository's own rules say. |
| CLI-016 | Where a tool offers named things to choose from (templates, fault types, presets, checks), `<tool> list <kind>` MUST print them, so that a caller never has to read source code to learn a valid value. |
| CLI-017 | A tool MUST NOT ask a question, wait for a key or open a browser. Everything it needs comes from arguments, flags and files. |
| CLI-018 | A tool MUST NOT use the network. A verb that sends data somewhere is the exception; it MUST be named for that, MUST say where it sends, and is described in the tool's own spec. |

## 3. Flags with one meaning

Where a tool has one of these, it has this name and this meaning.

| Flag | Meaning |
|---|---|
| `--out <path>` | Where the result is written: a folder for commands that write several files, a file for those that write one. |
| `--seed <n>` / `--seeds <n,n>` | A whole number from 0 to 4294967295. |
| `--json` | Standard output is one JSON document (CLI-021). |
| `--quiet` | Nothing on standard error except an error. |
| `--force` | Allow writing over what is already there (CLI-041). |
| `--help`, `-h` | CLI-014. |
| `--version` | CLI-015. |

## 4. Output and exit codes

| ID | Rule |
|---|---|
| CLI-020 | Standard output carries the result and nothing else. Progress, warnings and errors go to standard error. A caller can always pipe standard output to a file or to another program. |
| CLI-021 | With `--json`, standard output is exactly one JSON document, ended by a newline, also when the command fails. It has `tool`, `version`, `command`, `ok` (a boolean) and either the result under a key named in the tool's spec or `error` (CLI-032). Keys are in snake_case. |
| CLI-022 | Without `--json`, standard output is plain text for a person: short lines, no color codes unless standard output is a terminal, and none when `NO_COLOR` is set. Its wording may change between versions. The JSON form is the one a program relies on. |
| CLI-023 | A JSON result MUST be the same for the same input and the same version: no clock time, no duration, no absolute path, and lists in a stated order. How long the work took goes to standard error. |
| CLI-024 | A path in a JSON result is relative to `--out` and uses `/`, on every operating system. |
| CLI-030 | Exit 0: the command did what it was asked. This includes an analysis that finds no cause, and a negative control. An answer of "nothing found" is an answer. |
| CLI-031 | Exit 2: bad input. The command line, a scenario, a file that is missing or cannot be read. Nothing was written. |
| CLI-033 | Exit 1: the input was fine and the work failed: a bundle that does not pass validation, a check that fails, a file that could not be written, or an error the tool did not foresee. |
| CLI-032 | An error is one line on standard error, `<tool>: <message>`, that names what was wrong and where: the flag, the file, or the JSON Pointer in a scenario with the rule it broke. With `--json` the same goes to standard output as `error: { code, message, pointer?, rule? }`. `code` is a stable word in snake_case (`unknown_flag`, `invalid_scenario`, `exists`), listed in the tool's spec. A stack trace is shown only when `ROOTPLANT_DEBUG` (or the tool's own `<TOOL>_DEBUG` variable) is set. |

## 5. Files

| ID | Rule |
|---|---|
| CLI-040 | A command writes only under `--out`. It MUST NOT write beside its input, in the working directory or in a temporary folder that it leaves behind. |
| CLI-041 | A command MUST NOT write over a file or a folder that exists unless `--force` is given. A command that makes a whole folder with an index (a bundle folder) MUST NOT write into one that is not empty. Without `--force` the command stops with exit 2 and code `exists`, before any work. |
| CLI-042 | A file is written whole or not at all: under another name first, then renamed. A run that is stopped leaves no half file under a final name. |
| CLI-043 | The same input and the same version MUST give the same bytes in every file written, on every operating system. |
| CLI-044 | Paths given by the caller work with `/` and with `\` on Windows, and with spaces. A tool MUST NOT depend on the shell to expand `*`. |

## 6. What passes between the tools

**A bundle** is the zip that Rootplant's spec defines (RP-OUT-001, RP-OUT-002). The telemetry in it is OTLP as JSON Lines,
which any tool can read without knowing Rootplant.

**A bundle folder** is a folder of bundles with one `index.json` beside them. Rootplant's `suite` writes it. An engine's
`score` reads it.

| ID | Rule |
|---|---|
| CLI-050 | `index.json` has `index_version`, the `tool` and `version` that wrote it, and `bundles`: one entry per bundle, in the order of the file names. An entry has at least `file`, `sha256`, `bytes`, `template`, `seed`, `flow_traces`, `spans`, `negative` (`false` or the name of the arm), and `fault` (the fault type, or `null` for a negative control). |
| CLI-051 | `index.json` is part of the answer key: it names the fault. CLI-003 applies to it. |
| CLI-052 | A bundle's file name MAY name the fault, for a person's convenience. A tool that writes a bundle folder MUST also offer names that tell nothing (`--names opaque`), for a set that is handed to an analysis whose author must not learn the fault from a listing of the folder. |
| CLI-053 | A reader of `index.json` MUST ignore a key it does not know, and MUST refuse an `index_version` whose first number it does not know. |

## 7. Together and alone

```
rootplant suite --templates credit --faults stale_cache --seeds 5309 --sizes 800 --out set1
<engine> analyze --traces set1/rootplant-credit-stale_cache-800-5309.zip --outcome policy_agent.credit.decision=deny --json
<engine> score --bundles set1 --json
```

The first line needs no engine. The second needs no Rootplant: `--traces` takes any OTLP traces, in a zip or as a file.
Only the third needs both products' files, and it is the only one that reads the answer key.
