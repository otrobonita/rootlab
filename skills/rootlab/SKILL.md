---
name: rootlab
description: Test, benchmark or score root-cause analysis (RCA) on OpenTelemetry traces of AI agents with Rootlab. Use when asked to evaluate a root-cause or causal-discovery method, an observability tool or an AIOps engine on agent traces; to make synthetic traces with a planted fault and a known answer key; to hide the key and give a method only what it may see; or to score root-cause answers (AC@1, AC@3, MRR, misled, false alarms) and compare tools fairly against a baseline. Runs locally with Node.js 22.12+ as the rootlab MCP server or npx rootlab; no account, key or network needed.
license: Apache-2.0
---

# Rootlab: test root-cause analysis on agent traces

Rootlab makes failures with a known cause, hides the cause, lets a method answer, and scores the answers by public rules.
Rootplant makes **bundles**: OpenTelemetry traces (and logs, metrics) of an AI-agent system with one planted fault, and the
answer key `ground-truth.json` inside. Rootproof writes the **blind folder** a method reads, and **scores** its answers.

Use the `rootlab` MCP tools when they are there (`list`, `schema`, `validate`, `generate`, `suite`, `prepare`, `baseline`,
`score`, `compare`, `inspect`). Otherwise run the same verbs as commands: `npx -y rootlab <verb> ... --json`. Both take the same
settings; a tool's property `time_anchor` is the flag `--time-anchor`.

## The path

1. **See what can be made.** `list` with kind `templates`, then `faults` (with `template`). Commands:

   ```
   npx -y rootlab list templates --json
   npx -y rootlab list faults --template credit --json
   ```

2. **Make bundles.** One with `generate`, or a set with `suite` (with negative controls, which have no fault). Use 200 or more
   traces; statistical methods need 60 or more. The same scenario and seed give the same bytes.

   ```
   npx -y rootlab generate --template credit --fault stale_cache --seed 31 --traces 200 --out bundles
   npx -y rootlab suite --templates credit,logistics --faults all --seeds 31 --sizes 400 --negatives inert,shuffled --names opaque --out set1
   ```

   Or fetch a published set: `rootplant-dev-v3` (432 bundles) on Hugging Face, user `Otrobonita`.

3. **Hide the key.** `prepare` writes the blind folder: per case `query.json` (the bundle id and the outcome to explain),
   `traces.otlp.json`, `logs.otlp.json` and the same as a table, `tabular.json`.

   ```
   npx -y rootlab prepare --bundles bundles --out blind
   ```

4. **Let the method answer.** It reads only `blind/`, and writes one JSON file per case into an answers folder (any file name),
   valid against `schema` `answer`:

   ```json
   {
     "answer_version": "0.1",
     "bundle_id": "47e04b13d4d0",
     "target_outcome": "policy_agent.credit.decision=deny",
     "tool": { "name": "my-rca", "version": "0.3.0", "settings": { "alpha": 0.05 } },
     "status": "found",
     "suspects": [
       { "component": "tool:sanctions_list_sync", "reason": "the list age jumps from 2 to 27 hours" },
       { "component": "kyc-agent" }
     ]
   }
   ```

   `bundle_id` and `target_outcome` come from the case's `query.json`. `suspects` are components by names read in the telemetry
   (`kind:name`, the bare name, or a `service.name`), most likely first, at most 20. `status` is `found`, `nothing_found` (no
   suspects: a valid answer, and the right one on a negative control) or `error` (the method failed; say why in `error`).

5. **Check the answers.** `validate` with the answers folder:

   ```
   npx -y rootlab validate answers
   ```

6. **Answer with the baseline too,** the yardstick every score is read beside:

   ```
   npx -y rootlab baseline --blind blind --out answers-baseline
   ```

7. **Score.** `score` writes `scorecard.json` and `scorecard.md`: AC@1 (the cause named first), AC@3, MRR, misled (a decoy named
   above the cause), false alarms on negative controls, each with a 95 % Wilson interval.

   ```
   npx -y rootlab score --bundles bundles --answers answers --set my-set --out card
   npx -y rootlab score --bundles bundles --answers answers-baseline --set my-set --out card-baseline
   ```

8. **Compare** two or more scorecards of the same set. Methods whose intervals overlap share a tier; there is no rank.

   ```
   npx -y rootlab compare --scorecards card,card-baseline --out compared
   ```

Read `card/scorecard.md` and `compared/` and report the figures with their counts and intervals, beside the baseline.

9. **See why a case was missed.** `inspect` shows one bundle beside its answer: the planted origin, the path of harm and the
   decoys, and each suspect read by the scoring rules (the cause, on the path, a decoy, other, or a false alarm on a negative
   control). It prints the key, so it is for the person improving the method, after scoring, never for the method itself.

   ```
   npx -y rootlab inspect --bundle bundles/<one>.zip --answer answers
   ```

## Rules for a fair result

- **The method never sees the key.** Give it only the blind folder: never a bundle, `ground-truth.json`, `scenario.yaml`,
  `manifest.json`, `index.json`, or the result of `generate` or `suite`, which name the fault. Use `--names opaque` in `suite`
  so that file names tell nothing either.
- **If you are the method under test**, do not make the bundles yourself in the same session. Work from a blind folder made by
  someone else, with the server started as `rootlab mcp --tools prepare,validate,schema,list`.
- **Do not tune on a held-out set.** Choose settings on the published sets and write them down before scoring.
- **Write the method's exact version and every setting** that changes its answer in `tool`. A failure is `error`, never
  `nothing_found`.
- **Read every score beside the baseline,** with its count and interval. Do not call one method better when their intervals
  overlap. A handful of bundles says almost nothing: use a set.

## What each verb writes

| Verb | Writes | Holds the key |
| --- | --- | --- |
| `generate` | `<out>/<name>.zip`, with `unpack` also its files | yes |
| `suite` | `<out>/*.zip` and `<out>/index.json` | yes |
| `prepare` | `<out>/blind-index.json`, `<out>/cases/<bundle_id>/` | no |
| `baseline` | one answer per case in `<out>/` | no |
| `score` | `<out>/scorecard.json`, `<out>/scorecard.md` | figures only |
| `compare` | the comparison in `<out>/` | no |
| `inspect` | nothing; prints the key beside an answer | yes |
| `list`, `schema`, `validate` | nothing | no |

Every verb refuses to write over an earlier run unless `force` (`--force`) is given. Exit 0 is done, 1 a check failed, 2 the
input was wrong before any work.

## More

- Scoring rules: https://github.com/otrobonita/rootlab/blob/main/schema/scoring.md
- Bundle format, and what a method may see: https://github.com/otrobonita/rootlab/blob/main/schema/bundle-format.md
- Adapters that run DoWhy, causal-learn, EconML and SciPy methods on a blind folder: https://github.com/otrobonita/rootlab/blob/main/adapters/README.md
- Everything in one file for agents: https://otrobonita.github.io/rootlab/llms-full.txt
