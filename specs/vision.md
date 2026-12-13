# Vision

Why Rootlab exists, what it holds to, and what it will not become. [next-steps.md](next-steps.md) says what is built next; this
file says why.

## The problem

Systems of AI agents fail in ways that are hard to trace: a stale cache, a feed that synced late, a setting that changed name, a
model that drifted. Tools that look for the cause of such a failure, whether libraries, engines or observability platforms, are
judged today on demonstrations and anecdotes. There is no shared set of failures with a known cause, and no shared way to score
an answer. Two tools cannot be compared, and a tool cannot be compared with its own last version.

## What Rootlab is

An open way to evaluate root-cause analysis, for anyone who builds or chooses a tool that looks for causes:

1. **Make failures with a known cause.** Rootplant plants a fault in a causal world and writes the traces together with the
   answer key.
2. **Run any tool on them.** The tool gets the telemetry and the outcome to explain, and nothing else.
3. **Score its answer by public rules.** The rules and the answer format are in `schema/`, so anyone can apply them without
   Rootlab's code. Rootproof is the reference scorer.
4. **Look at the evidence.** Rootgarden shows the traces, and on request the planted cause, the decoys and the tool's suspects.
5. **Compare the results.** Rootproof shows scorecards side by side: tools, versions and sets.

Rootplant makes the challenges, Rootgarden shows them, and Rootproof scores and compares. The rules belong to none of them.

## Principles

- **Rules before code.** The answer format and the scoring rules are written down and versioned before any program applies them.
  A scorer that disagrees with the rules is wrong.
- **Every result can be made again.** A result names the bundles and the program that made them, the tool and its settings, and
  the versions of the rules and the scorer. Anyone with those gets the same numbers.
- **The answer key is independent of the tool.** It is made without the tool under test and never shown to it. A tool that learns
  the key learns the benchmark, not root-cause analysis.
- **Finding nothing is an answer.** Negative controls are part of every set, and a false alarm counts against a tool as much as a
  miss.
- **Unseen faults count.** Results on unseen fault types and on held-out sets are reported beside the rest, because a tool
  tuned to the published sets proves little.
- **Held-out sets stay held out.** Their bundles and answer keys are never published, and their results are totals only.
- **Neutral.** Rootlab is upstream of every tool it can evaluate. It depends on none of them, favours none of
  them, and describes none of their insides.
- **Local and plain.** Everything runs without AI, and anything private on the user's computer. A server may show published
  results and run methods on synthetic sets ([ui-spec.md](ui-spec.md)). The same input gives the same bytes.
- **Open.** Code, formats and rules are under the Apache License 2.0; published sets under CC BY 4.0.

## What success looks like

- Authors of root-cause tools publish Rootlab scorecards with their releases, false alarms and unseen faults included.
- People who choose a tool ask for its scorecard, and can make it again themselves.
- Other people write bundles in the format, and the sets grow beyond what Rootplant makes.
- In time, real traces with a cause that people reviewed sit beside the synthetic ones.

## What Rootlab is not

- **Not a root-cause tool.** It measures tools; it does not compete with them.
- **Not a hosted service for private data.** There is no account. Held-out sets and real traces stay on the user's computer.
- **Not a leaderboard of single numbers.** Every figure carries its count and interval, and two figures whose intervals overlap
  are not ranked.
- **Not proof that a tool works on real traffic.** A good score on synthetic failures is necessary, not sufficient. The models
  behind them were written by people.
