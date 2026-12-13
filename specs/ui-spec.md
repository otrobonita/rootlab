# Rootlab: the interfaces

Steps 3 and 5 of [next-steps.md](next-steps.md), and the ways to reach them. Draft 0.1, 2026-12-13.

## What it is for

Rootlab has a format, a generator, a scorer, a baseline and adapters. A person who wants to know how well a method finds a
cause should not need to learn five commands to find out. This spec says how people reach those parts: which places they run
in, what each place may do with which data, how a user turns methods on and off, and where a generated set can be sent.

It covers the interfaces around the parts, not the views inside them. The views of the Rootproof app are in
[rootproof-app-spec.md](rootproof-app-spec.md) and [rootproof-spec.md](rootproof-spec.md) §8, and those of Rootgarden in
[rootgarden-spec.md](rootgarden-spec.md).

## Words

| Word | Meaning |
| --- | --- |
| **place** | Where a part runs: the user's computer, the user's browser, a notebook, or the Rootlab server. |
| **reference board** | Scorecards of every registered method on a published set, made once by Rootlab and shown to everyone. |
| **own set** | A set the user made in Rootplant with settings of their own. Nothing about it is known in advance. |
| **fixed sample** | A small set chosen once from a published set, by a seed, always the same bundles. |
| **adapter registry** | `adapters/registry.json`: every way to answer a blind folder that Rootlab knows, with what each needs. |
| **target registry** | The places a generated set can be sent from Rootplant ([analysis-targets.md](../rootplant/specs/analysis-targets.md)). |
| **platform** | An observability platform, hosted or run on the user's computer, such as Langfuse, Grafana or Datadog ([adapters-spec.md](adapters-spec.md), *Platform adapters*). |
| **heavy method** | A method that takes seconds a case or more: today `dowhy-gcm`, `econml-dml` and `causallearn-pc`. |

## Decided

By the owner, 2026-12-13:

1. **Four places, one registry.** The command line on the user's computer, the browser, a notebook (Colab or Kaggle) and a
   Rootlab server all read the same adapter registry and the same published sets. A notebook and the server are added ways,
   not replacements.
2. **No login.** No place has accounts. A job on the server is reached by an id that cannot be guessed, not by a person.
3. **The server is a Hugging Face Space first,** a Docker Space beside the published sets on Hugging Face, at its direct
   address `https://otrobonita-rootlab.hf.space`. A server of Rootlab's own is the fallback when the Space is too slow.
4. **Rootplant stays in the browser,** as today.
5. **Held-out sets and real traces never reach a server or a notebook.** They run on the user's computer, from the command line.

## Places

| Place | Who runs it | Data it may take | What it does |
| --- | --- | --- | --- |
| **Command line** | The user, on their computer | Everything, held-out sets and real traces included | Every command and every adapter |
| **Browser** | The user's browser, from a static site | Published sets and own sets; held-out scorecards as totals | Rootplant; Rootgarden; the Rootproof app: prepare, score, the baseline and light methods in workers |
| **Notebook** | The user, on Colab or Kaggle | Published sets and own sets | The whole flow, cell by cell, with every library method |
| **Server** | Rootlab, on Hugging Face | Published sets and own sets | The reference board; later, heavy methods in a queue |

A published set and an own set are synthetic: they hold no person's data. That is what lets them go to a notebook or a server.
A set that the user marks held out is treated as held out everywhere.

## Requirements

### Data

| ID | Requirement |
| --- | --- |
| UI-001 | A held-out set, a held-out blind folder (`"held_out": true`) and real traces MUST NOT be sent to a notebook or the server. Every place that sends MUST check the flag first and refuse with a reason. |
| UI-002 | An answer key MUST stay in the place that read it. Only the Rootproof scorer and Rootgarden read it; a method gets a blind folder (`SC-005`). |
| UI-003 | A place MUST NOT ask for a name, an address or an account. |
| UI-004 | The browser and the notebook MUST send nothing beyond what the user starts, and say where it goes before it goes. |

### The adapter registry in an interface

| ID | Requirement |
| --- | --- |
| UI-010 | Every place that runs methods MUST list them from `adapters/registry.json`, with title, description, `default_enabled` and `locked` as the registry has them. |
| UI-011 | The baseline MUST always run and MUST NOT be turned off (`locked`). Every other score is read beside it. |
| UI-012 | A user's choice of methods MUST be kept in the place itself only (browser storage, a notebook's form), never sent. |
| UI-013 | Each method MUST say beside its switch what it needs (`requirements`, `needs_configuration`) and how long it takes a case, measured on the published set. |
| UI-014 | A method that runs a command of the user's, asks a service, loads a plugin, or sends to a platform (`cli-command`, `http-service`, `--plugin`, kind `platform`) MUST NOT be offered on the server. |

### The fixed sample

| ID | Requirement |
| --- | --- |
| UI-020 | For each published set there MUST be one fixed sample of about 30 bundles, chosen by a seed that is published, with every template, several fault types and negative controls of both arms. |
| UI-021 | The fixed sample MUST be a set of its own, with its own manifest and `bundles_sha256`, so that Rootproof never lays its scorecards over those of the whole set (`RF-012`). |
| UI-022 | The reference board MUST hold scorecards of every registered method on the fixed sample as well as on the whole set. |
| UI-023 | Every place that offers the fixed sample MUST say that its intervals are wide: with 30 cases an AC@1 near one third has a 95 % interval of about ±17 percentage points. |

### Own sets

| ID | Requirement |
| --- | --- |
| UI-030 | A set made in Rootplant MUST be scorable in the browser without leaving it: prepare, the baseline and scoring, in workers (`PRF-SEC-006`). |
| UI-031 | For a heavy method the interface MUST offer, in this order: a command to run on the user's computer, a notebook link, and, when the server's queue exists, the queue. |
| UI-032 | A scorecard of an own set MUST name the Rootplant version and the arguments that made it, as every scorecard does. |

### Send targets

| ID | Requirement |
| --- | --- |
| UI-040 | Rootplant's Send MUST read its targets from a target registry, as the methods come from the adapter registry. The gateway stays a target. |
| UI-041 | A target other than Rootproof MUST get the traces only, plus the outcome to explain when it is to answer (analysis-targets.md §1). |
| UI-042 | Rootproof as a target MUST get the whole bundle and MUST stay in the user's browser, because it hides the key before any method sees the case. |
| UI-043 | A user MAY add a target of their own (a name, a kind, an address), kept in the browser only. A target off the computer MUST need a choice of its own, as `--allow-remote` does. |
| UI-044 | The target registry MUST ship with neutral kinds only (OTLP, HTTP, download). It MUST NOT ship with a target that names a company or a brand. |

### Platforms as add-ons

| ID | Requirement |
| --- | --- |
| UI-070 | Platforms MUST be listed from the registry entries of kind `platform`, in a group of their own, each off until the user turns it on and points it at their own platform (an address and keys). |
| UI-071 | A platform MUST be offered on the command line and in a notebook only, never in the browser app or on the server, because it needs the user's keys. |
| UI-072 | The keys MUST be given where the platform runs: environment variables on the command line, the notebook's own store of secrets. They MUST NOT be typed into the browser, stored by Rootlab or sent to the Rootlab server. |
| UI-073 | Before the first case goes to a platform, the interface MUST say what goes (the traces and the outcome to explain), to which address, and whether it leaves the computer. An address on loopback is offered first. |
| UI-074 | A scorecard made with a platform MUST be marked private, and MUST NOT go on the reference board unless the user publishes it and the platform's terms allow it (AD-016), which the interface shows beside the platform. |
| UI-075 | A method on top of a platform MUST be shown under the method's name, with the platform beside it ("on Langfuse"), as AD-017 writes it. |
| UI-076 | A held-out folder MUST go to a platform on loopback only (AD-013, UI-001). |

### The server

| ID | Requirement |
| --- | --- |
| UI-050 | The first version MUST serve static files only: the reference board and the published scorecards. It runs no method on request. |
| UI-051 | A later queue for heavy methods MUST take only published sets and own sets, only methods of kind `builtin` or `library`, and a case count and time limit per job. |
| UI-052 | A job MUST be reached by an id of at least 128 random bits. Its files MUST be deleted 24 hours after it ends. |
| UI-053 | The server MUST keep no log beyond what running it needs. An address MAY be counted to limit jobs per hour, and MUST NOT be kept longer than that hour. |
| UI-054 | The server MUST NOT load scripts, fonts or images from another server, as the app does (`PRF-SEC-002`). |

### The notebook

| ID | Requirement |
| --- | --- |
| UI-060 | One notebook MUST go from a published set to a scorecard: install, fetch the set from Hugging Face, prepare, look at the table, run methods, score, and a cell for a method of the user's own (`--plugin`). |
| UI-061 | Its choice of methods MUST be form fields that mirror the adapter registry, with the same defaults, and the fixed sample chosen first. |
| UI-062 | It MUST fetch the release files of a tagged Rootlab version and check their SHA-256, not build from `main`. |
| UI-063 | It MUST open from a link in the README ("Open in Colab"), from `examples/python/`. |

## Two flows

**The reference board.** Rootlab runs every registered method on each published set and its fixed sample, from the command line,
and publishes the scorecards. The server and the Rootproof app show them. Nothing runs when a reader looks.

**An own set.**

1. The user changes settings in Rootplant and makes a set.
2. **Send to Rootproof** opens the set in the Rootproof app, in the same browser. It hides the key, runs the baseline and the
   light methods, and shows a scorecard in seconds.
3. **Run more methods** offers the heavy ones: a command for the user's computer, a notebook link with the set, or the queue.

## What this changes

- [rootproof-app-spec.md](rootproof-app-spec.md) `RF-009`: the app still runs in the browser and sends nothing, but the server may
  serve the reference board beside it.
- [rootproof-spec.md](rootproof-spec.md) §1.3: a hosted service is no longer out of scope; accounts and collection of use
  still are.
- [vision.md](vision.md) and [next-steps.md](next-steps.md): "without a server" becomes "without a server for anything private".
- [analysis-targets.md](../rootplant/specs/analysis-targets.md): Rootproof comes back as a target, in the browser only (UI-042),
  and the targets come from a registry (UI-040). Not built.
- `adapters/registry.json` may need a field that says where an entry may run (UI-014); see the open questions. The first
  platform adapter adds the fields of AD-016 and a new `registry_version`.
- The kind `product` in `adapters/registry.schema.json` is now `platform`. No entry used it.

## Open questions

1. **Where an entry may run.** UI-014 can be read from `kind` today. A field such as `runs_on: ["local", "notebook", "server"]`
   would say it outright, at the cost of a new version of the registry.
2. **Light methods in the browser.** `baro-scipy` could be written again in TypeScript, or run in Pyodide. The first is small
   and fast; the second keeps one implementation.
3. **How Rootplant hands a set to Rootproof.** Both are static sites. A link cannot carry a bundle of megabytes; a shared origin,
   a window message or a file the user drops are the choices. Proposed: one site with Rootplant, Rootgarden and Rootproof as
   three views (`rootproof-app-spec.md`, open question 2), so that a set moves between them inside the browser.
4. **A domain of its own.** The direct address of the Space is enough to start. A domain needs a custom domain on Hugging Face or
   a relay in front of it.
5. **When the queue is worth it.** UI-050 runs nothing on request. The queue is built when people ask for heavy methods on own
   sets, not before.
