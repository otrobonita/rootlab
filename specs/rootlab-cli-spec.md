# The `rootlab` command

One command for all of Rootlab. Draft 0.2, 2026-12-13. Built in `cli/`, and published on npm as `rootlab` 2.1.0.

## What it is for

Rootlab has two commands today, `rootplant` and `rootproof`, each a file that is run with Node.js (`node rootplant.mjs list`).
A reader has to learn which verb belongs to which tool, and has to type `node` and a file name before every verb. Rootlab is
released as one whole, with one version per tag, so it can have one command, installed the way `vercel` or `supabase` are:

```
npm install -g rootlab
rootlab list faults
rootlab generate --template credit --fault stale_cache --seed 31 --out bundles
rootlab prepare --bundles bundles --out blind
rootlab score --bundles bundles --answers answers --out card
```

The parts keep their names. Rootplant makes the bundles, Rootproof scores, and Rootgarden will show them. Only the command is one.

## Decided

By the owner, 2026-12-13:

1. **One command, `rootlab`,** with **`rl`** as a short alias for the same thing.
2. **One flat list of verbs,** not groups such as `rootlab plant generate`.
3. **Installed from npm** first. It still needs Node.js 22.12 or later; programs that need nothing installed come later, if at all
   (see the open questions).
4. **The owner publishes** the package. Nothing here is published by a build.
5. **The package is named `rootlab`,** without a scope: `npm install -g rootlab`, `npx rootlab list`. It was free on npm on
   2026-12-13; the scope `@rootlab` belongs to an unrelated project.

## Verbs

| Verb | What it does | From |
| --- | --- | --- |
| `list <kind>` | Prints what can be chosen or read: templates, faults, presets, decoys, signals, annotations, realism, formats, arms; metrics, splits, baselines | both |
| `scenario` | Prints the scenario the flags give, as YAML, after checking it | Rootplant |
| `generate` | Makes one bundle, validated, with its answer key | Rootplant |
| `suite` | Makes a folder of bundles, negative controls and an index | Rootplant |
| `validate <path>` | Checks a bundle, a folder of bundles, an answer, a folder of answers, a scorecard or a comparison | both |
| `schema <name>` | Prints a published JSON Schema | both |
| `prepare` | Writes the blind folder a tool reads | Rootproof |
| `baseline` | Answers every case of a blind folder with the reference baseline | Rootproof |
| `score` | Scores answers against bundles and writes a scorecard | Rootproof |
| `compare` | Compares scorecards of one set, in tiers, without rank | Rootproof |
| `inspect` | Shows one bundle beside one answer: what was planted, and how the scoring rules read each suspect | Rootproof |
| `help [verb]` | The same as `--help`, for the command or for one verb | new |

`view` is kept for Rootgarden.

## Requirements

### The command

| ID | Requirement |
| --- | --- |
| RLC-001 | `rootlab` and `rl` MUST be the same program: the same verbs, flags, output and exit codes. Text and help MUST name it `rootlab`. |
| RLC-002 | Every verb MUST keep the flags, output and exit codes it has today in `rootplant` or `rootproof`, by `cli-conventions.md` (`CLI-010..053`). |
| RLC-003 | `rootlab --version` MUST print the Rootlab release version, the one in the tag. |
| RLC-004 | `rootlab help` MUST print what `rootlab --help` prints, and `rootlab help <verb>` what `rootlab <verb> --help` prints, both on standard output with exit 0. An unknown verb after `help` is exit 2. |
| RLC-005 | With `--json` the document MUST have `"tool": "rootlab"`, and `part` naming `rootplant` or `rootproof`. The formats of bundles, answers and scorecards do not change: a scorecard still names its scorer, Rootproof, and its version. |

### The two verbs in both parts

| ID | Requirement |
| --- | --- |
| RLC-010 | `list` MUST take every kind of both parts. The kinds do not overlap; a kind added later MUST NOT reuse a name the other part has. |
| RLC-011 | `validate` MUST tell what it was given from the thing itself: a `.zip` is a bundle, a folder with `index.json` a folder of bundles, and a JSON file by its version key (`answer_version`, `scorecard_version`, `comparison_version`). `--kind bundle\|bundles\|answer\|answers\|scorecard\|comparison` MUST override it. When it cannot tell, it MUST stop with exit 2 and name `--kind`. |
| RLC-012 | `schema` MUST take the names of both parts: `scenario`, `ground-truth`, `template`, `taxonomy`, `index`, and `answer`, `scorecard`, `comparison`, `tabular`. |

### Keeping the parts apart

The generator writes the answer key; an analysis must never see it (`CLI-001`, `CLI-003`, `SC-010`). One command must not weaken
that.

| ID | Requirement |
| --- | --- |
| RLC-020 | `rootlab` MUST be a thin dispatcher. It MUST read the verb and start the part that owns it as a process of its own, with the arguments unchanged, and return its exit code. It MUST NOT import either part. |
| RLC-021 | Rootplant and Rootproof MUST stay separate bundles with no shared code, as today. `baseline` MUST run in Rootproof's process and load no code of the generator. |
| RLC-022 | For `list`, `validate` and `schema` the dispatcher MUST decide the part from the kind, the input or the name (RLC-010..012), and start only that part. |

### The package

| ID | Requirement |
| --- | --- |
| RLC-030 | The npm package MUST hold the dispatcher and the two built parts, with `"bin": { "rootlab": ..., "rl": ... }` and `"engines": { "node": ">=22.12" }`. |
| RLC-031 | It MUST have no dependencies and no install scripts. Everything it runs is in the package. |
| RLC-032 | It MUST be published from a release tag by the owner, with npm provenance from the tag's build, so that a reader can see which commit made it. |
| RLC-033 | Its files MUST be the same bytes as the release's files for the same tag, and the release MUST list their SHA-256. |

### What stays for a while

| ID | Requirement |
| --- | --- |
| RLC-040 | `rootplant.mjs` and `rootproof.mjs` MUST stay in the releases, and `npm run rootplant` and `npm run rootproof` in a checkout, until v3.0.0. They work as before. |
| RLC-041 | From the release that brings `rootlab`, the two old commands MUST print one line on standard error that names the `rootlab` verb to use instead, after a command that did its work. Nothing after an error, which stays one line (`CLI-032`), and nothing with `--quiet` or `--json`. |

## What changed, and what waits for npm

Changed with the command:

- `cli-conventions.md` `CLI-001`: the generator and an analysis share no code, and may ship in one package only behind a
  dispatcher that runs each in a process of its own (RLC-020..022).
- The system map and `CHANGELOG.md` name `rootlab`.

Changed once the package was on npm, so that no page told a reader to install what was not there yet:

- The README, the front page and `llms.txt` name `rootlab` verbs, with `npm install -g rootlab`.

`adapters/registry.json` keeps the path of a checkout: its commands run from the root of the repository.

## Open questions

1. **`rl` on Linux.** Debian and Ubuntu have a small package, `randomize-lines`, whose command is also `rl`. Whichever is first on
   the path wins. `rootlab` always works.
2. **Programs that need nothing installed.** One program per system (Windows, macOS, Linux), built with Node's single
   executable applications, would need no Node.js, but each is 50 to 100 MB, and unsigned programs are warned against on macOS
   and Windows. A Python package that carries them (`pip install rootlab`) would reach readers who work in Python. Not before
   readers ask for it.
