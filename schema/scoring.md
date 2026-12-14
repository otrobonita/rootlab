# Scoring an answer against a bundle

Version 0.3 of the rules. Licensed under the Apache License, Version 2.0 (`LICENSE`, `NOTICE` in this folder).

A tool that looks for causes reads a bundle and answers. This document says how that answer is written down
(`answer.schema.json`) and how it is scored against the bundle's answer key (`ground-truth.json`, `bundle-format.md`), so that
two people who score the same answers get the same numbers. It does not say how a tool should find a cause.

The words MUST, SHOULD and MAY are used as in RFC 2119.

Below 1.0 a rule or a name may still change (section 9). `rootproof` is the reference program that applies these rules
(`rootproof/README.md`).

## 1. What goes in

- **A folder of bundles**, as in `bundle-format.md` section 7, with or without its `index.json`.
- **A folder of answers**: one JSON file per bundle, each valid against `answer.schema.json`. The file name is free. An answer
  belongs to the bundle whose `bundle_id` it carries.

An answer names the components the tool suspects, most likely first:

```json
{
  "answer_version": "0.1",
  "bundle_id": "47e04b13d4d0",
  "target_outcome": "policy_agent.credit.decision=deny",
  "tool": { "name": "example-rca", "version": "0.3.0" },
  "status": "found",
  "suspects": [{ "component": "tool:sanctions_list_sync" }, { "component": "kyc-agent" }]
}
```

The scorer MUST check every bundle against its manifest (and against `index.json` when there is one) before it reads the answer
key, and MUST refuse to score when a check fails.

The answers MUST come from a fair test (`bundle-format.md` section 2): the tool read the telemetry and the outcome to explain,
and nothing else from the answer key. The scorer cannot check this. A scorecard says that it assumes it.

### Answers that do not fit

| Case | What the scorer does |
| --- | --- |
| No answer for a bundle | Counts it as `error` |
| An answer that is not valid against the schema, or whose `target_outcome` differs from the answer key's | Counts it as `error` and lists why |
| Two files that carry the same `bundle_id`, valid or not | Refuses to score |
| An answer for a bundle that is not in the folder | Ignores it and lists it |
| Answers from more than one tool, by `tool.name` and `tool.version`, or from more than one adapter, by `adapter.name` and `adapter.version` (an answer without `adapter` counts as one more adapter) | Refuses to score: one scorecard measures one tool, run one way |

## 2. Two kinds of bundle

- A bundle **with a cause**: `root_cause` is not `null` and `inert` is not `true`.
- A **negative control**: every other bundle. Nothing was planted, or its effect was cut. Its arm is `negative` in
  `index.json` (`inert` or `shuffled`). When the folder has no index, or the index does not list the bundle, it is `shuffled`
  when `causal_model.shuffle` of its `scenario.yaml` is `true`, and `inert` otherwise.

## 3. Names that match

A suspect names a component by the text of `component`. Before comparing, the scorer **normalises** a name: it trims it, makes
it lower case, and writes `-` as `_`. So `Bureau-Agent` and `bureau_agent` are the same name.

From the answer key the scorer takes these names, each normalised:

| Set | Names in it |
| --- | --- |
| **Cause** | `root_cause.origin` (such as `tool:bureau_feed_sync`) and the part after its colon (`bureau_feed_sync`) |
| **Cause service** | `root_cause.service` |
| **Path** | For each hop of `chain`: its `agent`, `step` and `service` |
| **Decoy** | For each item of `decoys`: its `service` and its `decoy_id` |

A name in more than one set belongs to the first set of this order: cause, cause service, path, decoy.

A suspect's name is looked up whole first. A name in no set that holds a colon, such as `agent:kyc_agent`, is looked up again by
the part after its first colon (`kyc_agent`): there it can be in the cause service, path or decoy set, but not in the cause set,
because the cause is matched only by its origin, with its own kind, or by its bare name. So `agent:kyc_agent` matches the service
`kyc-agent`, while `agent:sanctions_list_sync` does not match the origin `tool:sanctions_list_sync`. A name found in neither way is
**other**.

The cause is the planted origin, not the service it ran in, because a service may hold the cause and the first step of the path
at once. Naming only the service is scored apart (section 4).

## 4. Each bundle with a cause

For each bundle with a cause the scorer finds:

- **Rank** `r`: the position, counted from 1, of the first suspect whose name is in the cause set. No such suspect, or a status
  other than `found`: no rank.
- **Service rank** `s`: the same, for the first suspect whose name is in the cause set or the cause service set.
- **First suspect**: the set that the name of the first suspect is in (cause, cause service, path, decoy or other), or the
  status when there is no suspect (`nothing_found`, `error`).

## 5. The figures

Over the `n` bundles with a cause:

| Figure | Meaning |
| --- | --- |
| **AC@1** | Share with rank 1 |
| **AC@3** | Share with rank 1, 2 or 3 |
| **MRR** | Mean of 1/r, where a bundle without a rank adds 0 |
| **Service AC@1**, **Service AC@3**, **Service MRR** | The same with the service rank |
| **On the path**, **Misled**, **Other** | Shares whose first suspect is a path, decoy or other name |
| **Nothing found**, **Error** | Shares with those statuses |

AC@1, AC@3 and MRR are the main figures. The rest say how a tool goes wrong.

Over the `m` negative controls:

| Figure | Meaning |
| --- | --- |
| **False alarms** | Share with status `found`. Any suspect is a false alarm, because there is nothing to find |
| **Error** | Share with status `error`. Not a false alarm, and not a pass either |

False alarms are given for all negative controls and for each arm. A negative control has no rank. When its answer names a
suspect, its first suspect is **other**, whatever the name: there is no cause to find, so no name is matched.

Every share is given with its count (`7 of 40`) and a 95 % Wilson interval. MRR is given without an interval. A figure over no
bundles is empty, never 0.

## 6. Splits

Besides the totals, the scorer gives the figures of section 5 for each:

- **template**;
- **fault type** (`fault_type` of the answer key);
- **path length** (`path_length`);
- **size**: the number of flow traces asked for (`traces` in `index.json`), or else the number in the manifest;
- **noise**: `clean`, or `noisy` when any value of the scenario's `realism` is above 0;
- **unseen**: `seen` or `unseen`, when the person scoring names the fault types the tool was not built or tuned on. A tool that
  finds only the faults it was made for does well on `seen` and poorly on `unseen`. Without such a list this split is left out.

A negative control has no fault type and no path length, and is neither seen nor unseen: in those three splits it is in the
value `none`. So every split counts every bundle once, and its values add up to the totals.

Every split says its `n`. A split with few bundles is shown, not hidden: its interval says how little it shows.

## 7. The scorecard

The scorer writes one scorecard as JSON and the same figures as Markdown. It holds:

- `scoring_version` (`"0.3"`) and `answer_version`;
- the tool: `tool.name`, `tool.version` and `tool.settings`, and the adapter that ran it (`adapter`) when there is one;
- the scorer: its name and version;
- what made the bundles: the Rootplant versions in their manifests, and `version` and `args` of `index.json` when there is one;
- the hash of the set: the SHA-256, in hexadecimal, of one line `<bundle_id>:<SHA-256 of its manifest.json>` per bundle, each
  ended by a line feed, sorted;
- the name of the set when the person scoring gives one, such as `rootplant-dev-v1`, and its kind: `public`, `private` or
  `held-out`;
- the list of unseen fault types, when one was given;
- the totals, the splits, and the lists of section 1;
- one row per bundle: its file, `bundle_id`, kind, rank, service rank and first suspect.

A result is reproducible only with all of these: the bundles can be made again from the Rootplant version and the arguments, the
tool and the adapter are named with their versions and settings, and the rules and the scorer are named with theirs.

The same bundles and answers MUST give the same bytes: no time of day, and shares, interval bounds and MRR rounded half up to four decimals.
The JSON is written in the canonical form of RFC 8785 (keys sorted, no white space) in UTF-8, ended by one line feed. The
Markdown uses line feeds only. A split lists its values in sorted order: by number for path length and size, by text for the
rest. Rows are sorted by file name, then `bundle_id`.

### A held-out set

A scorecard of a held-out set MUST NOT name a planted fault or a bundle. It holds the versions of the rules and the answer
format, the tool, the adapter, the scorer, the Rootplant versions, the hash of the set, its kind and the totals of section 5, and
nothing else: no arguments of `index.json` (they can list the faults), no list of unseen fault types, no split, no row and no
list of answers that do not fit. The name of a held-out set MUST NOT name a fault. See `datasets/held-out/`.

## 8. Against what

A figure alone says little. A scorecard SHOULD be read beside a baseline scored by these rules on the same bundles. Version 0.3
does not define a baseline.

## 9. Versions

`scoring_version` and `answer_version` are in the data, because whoever reads a scorecard later has no repository to ask. Below 1.0
a rule or a name may still change, and a scorecard is compared only with one of the same `scoring_version`.

- **0.3**: a suspect's name with a colon that is in no set whole is looked up by the part after the colon too, in every set but
  the cause (section 3). Before, `agent:kyc_agent` never matched a service, a hop or a decoy, so misled and on the path read 0
  for a tool that names components with their kind. AC@1, AC@3 and MRR do not change; service AC, on the path, misled and other
  may.

  From the release after v2.2.0, a negative control in a folder without `index.json` takes its arm from `scenario.yaml` (section 2).
  Before, every such control was counted as `inert`. Only `by_arm` of the negative controls changes; no figure that a
  comparison reads does, so the version stays 0.3.
- **0.2**: the first version published.
