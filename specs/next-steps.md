# Next steps

Rootlab is an open way to evaluate root-cause analysis: make failures with a known cause, run any tool on them, score its answers
against the cause by public rules, look at the evidence, and compare the results. This file says what is built next, in order.
Each step has a specification that starts as a draft: what it is for, what it must do, and what is still open. Why Rootlab
exists and what it holds to is in [vision.md](vision.md).

## Who does what

| Part | Its job | Where |
| --- | --- | --- |
| **Rootlab** | The project and this repository: the formats, the rules, and the parts below | the repository |
| The rules | How a bundle, an answer and a scorecard are written, and how an answer is scored | `schema/` |
| **Rootplant** | Makes the challenges: bundles of traces with a planted fault and its answer key | `rootplant/` |
| **Rootgarden** | Shows what grew: a bundle's traces, and on request its planted fault, its answer key and a tool's answer | `rootgarden/`: version 0.1 works |
| **Rootproof** | Scores answers by the rules, and later shows and compares scorecards | `rootproof/`: the command works (phase A), the app planned |
| Datasets | Published sets as manifests, held-out sets as a description and a hash | `datasets/` |

The rules are not owned by Rootproof. They live in `schema/`, so that anyone can score a tool without Rootlab's code and check
Rootproof against them.

## The work, in order

| # | Work | Delivers | Specification | Status |
| --- | --- | --- | --- | --- |
| 1 | **Scoring rules** | The answer format and the scoring rules | [`schema/scoring.md`](../schema/scoring.md), [`schema/answer.schema.json`](../schema/answer.schema.json) | Version 0.3, in use; may change before 1.0 |
| 2 | **Scorer** | The `rootproof` command, scorecards and a baseline | [rootproof-scorer-spec.md](rootproof-scorer-spec.md), [rootproof-spec.md](rootproof-spec.md) | Done: the command, and from `v2.1.0` the table and the baseline |
| 3 | **Rootgarden** | Open a bundle and look at its traces, its answer key and an answer | [rootgarden-spec.md](rootgarden-spec.md), [rootgarden-v0.1.md](rootgarden-v0.1.md) | Version 0.2 in `v2.4.0`: traces, logs and metrics, folders and scorecards, help with an example, the key in plain words, and a guess of the reader's own. Now: the training tool, below |
| 4 | **Adapters** | Run existing root-cause libraries on bundles and write their answers | [adapters-spec.md](adapters-spec.md), [rootproof-spec.md](rootproof-spec.md) | Built from `v2.1.0`: DoWhy, causal-learn, EconML, SciPy, any command and a local service |
| 5 | **Rootproof app** | Explore scorecards, compare tools and versions, open a case in Rootgarden | [rootproof-app-spec.md](rootproof-app-spec.md), [rootproof-spec.md](rootproof-spec.md), [ui-spec.md](ui-spec.md) | Draft |
| 6 | **Public results** | Versioned sets with baseline scorecards and the exact runs to make them again | [public-results-spec.md](public-results-spec.md) | The board for `rootplant-dev-v3` and `rootplant-dev-v2` published |
| 7 | **Real traces** | Traces from real systems with a cause that people reviewed, licensed and safe to share | [real-traces-spec.md](real-traces-spec.md) | Draft |

## Why this order

1. **Rules before code.** The format of an answer is the part that is hardest to change once tools write it.
2. **A scorer next,** so that a score means the same to everyone, with a baseline to read it against.
3. **Then Rootgarden.** A score says how often a tool was right, not why it was wrong. To see that, a person looks at the traces,
   the planted cause, the decoys and the tool's suspects together.
4. **Then adapters.** With rules, a scorer and a viewer, an adapter is all it takes to measure a library.
5. **Then the Rootproof app,** once several tools have scorecards worth comparing.
6. **Then public results,** made with all of the above and published so that anyone can make them again.
7. **Real traces last.** It is a question of research, licences and privacy more than of code.

## Now: Rootgarden as a training tool

Decided by the owner on 2026-12-18, after Rootgarden 0.2: for a while, the work is on Rootgarden as a tool to learn root-cause
analysis with, and not only to look at a test case.

**What it is for**, in the owner's words to a neighbour: Rootgarden shows you what each agent did, step by step, so that you can
find the one that went wrong, and keep it from happening again.

**What 0.2 already has.** An example that leads through a real case, and warns of the red error that is not the cause. The answer
key in plain words, with a hidden root cause marked in amber. A guess of the reader's own (RG-022), judged by the rules that score
a tool. One drop zone that finds out what a file is.

**Next, in order.**

1. **A first-time reader** (RG-ACC-009). Someone who has never read a trace goes through the example, and says what each file is
   for. What they stumble on is the work of the next step. A person also drags a real folder onto the start page: the one thing
   no test has done.
2. **Help and the screen, from what the reader found.** Known already: whether the example teaches how to find out that it was
   not one unlucky trace, and the owner's way, from another project, of going from the spans to a cause in plain English, to set
   beside the rules in `rootgarden/src/core/plain-cause.ts`.
3. **Clock yourself**, as written in [CONTINUE.md](../CONTINUE.md): a second button beside the example, only for those who ask
   for it.

**A rule for the screen**, decided on 2026-12-18: what has something behind it is grey until it can be used, such as *Answer* in
the Open menu before a test case is open; what has nothing behind it is hidden, such as *Back* on the first step of the example.

## What makes a result reproducible

Every published result names:

- the Rootplant version and the arguments that made the bundles, seeds included;
- the set: its name, its version, its hashes, and whether it is public, private or held out;
- the tool, its version and its settings;
- the adapter, its version and its settings, when one was used;
- the versions of the answer format and the scoring rules;
- the scorer and its version.

And one principle holds throughout: the answer key is made without the tool under test and is never shown to it. A tool that
learns the key learns the benchmark, not root-cause analysis.

## Rules for every step

- Everything runs without AI, and anything private on the reader's computer. A server may show published results and run
  methods on synthetic sets ([ui-spec.md](ui-spec.md)).
- Rootlab imports nothing from any tool it evaluates and describes nothing of how one works inside (`AGENTS.md`).
- A held-out set never shows more than its totals (`datasets/held-out/`).
