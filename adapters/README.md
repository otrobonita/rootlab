# Adapters

An adapter runs one root-cause library, command or service on every case of a blind folder and writes one answer per case,
`<answers-dir>/<bundle_id>.answer.json`, that `rootproof score` can score. It runs in a process of its own and reads only the
blind folder: never the bundles, their answer keys or their file names ([`../specs/adapters-spec.md`](../specs/adapters-spec.md),
AD-001..012).

```
rootproof prepare --bundles bundles --out blind
python adapters/python/run_adapter.py --method baro-scipy --blind blind --out answers/baro
rootproof score --bundles bundles --answers answers/baro --out card/baro
```

## The registry

[`registry.json`](registry.json) lists every way to answer a blind folder that Rootlab knows, with
[a schema](registry.schema.json). It is written for an interface that lets the user turn each one on or off:

- `id` is stable, so an interface can store the user's choice under it.
- `command` runs it from the root of the repository. Every entry takes `{blind}` and `{answers}`; other placeholders, such as
  `{url}` or `{command...}`, are what the user fills in, and `needs_configuration` says so.
- `default_enabled` is on only for the baseline and `baro-scipy`, which are fast. The baseline is `locked`: other scores are read
  beside it.
- `sends_off_computer` and `held_out` say what may leave the computer. Nothing that can send a case elsewhere is on by default,
  and no held-out case is ever sent to an address that is not loopback (PRF-BLD-005).

The Python entries are made from `REGISTRY` in `run_adapter.py` (`python adapters/python/run_adapter.py --list-methods`), and a
test on each side checks that the two agree.

## Python: libraries on the table

`adapters/python/run_adapter.py` reads `tabular.json` and `query.json` ([`../schema/tabular.md`](../schema/tabular.md)). Install
its pinned packages from wheels only (AD-005), in an environment of its own:

```powershell
python -m venv adapters/python/.venv
adapters/python/.venv/Scripts/python -m pip install --only-binary=:all: -r adapters/python/requirements.txt
```

| Method | Library | `prior_mode` | How its output becomes suspects (AD-004) |
|---|---|---|---|
| `baro-scipy` | SciPy | `otel_dag` | Flows with and without the outcome compared on every column of a component upstream of it: Kolmogorov-Smirnov and Mann-Whitney U for numbers, Fisher's exact test for 0/1. Benjamini-Hochberg, q ≤ 0.05. A component's score is its largest effect. |
| `causallearn-pc` | causal-learn | `graph_free` | PC-stable (`fisherz`, alpha 0.05, depth 3) on the table alone. A component is a suspect when one of its columns has an edge with the outcome that PC did not point away from it; ranked by \|r\| with the outcome. |
| `dowhy-gcm` | DoWhy | `otel_dag` | One node per upstream component (its column most correlated with the outcome), edges from the telemetry graph, and `gcm.intrinsic_causal_influence` on the outcome. A component is a suspect when its share is at least 0.1 of the total. |
| `econml-dml` | EconML | `otel_dag` | `LinearDML` for each upstream column, with the other candidates as controls (at most 30). Benjamini-Hochberg on the p-values of the effects, q ≤ 0.05. A component's score is its largest \|effect\|. |
| `--plugin file.py:fn` | yours | yours | `fn(case_dir, query)` returns an answer, which is checked against the answer schema. |

Every method writes the library's exact version in `tool.version`, every setting that changes the result in `tool.settings`
(with `prior_mode`, `tabular_version`, the seed and the versions of the packages it uses), and `rootproof-python-adapter` in
`adapter`. A random method has a fixed seed (`--seed`, default 0). A case that fails or runs past `--timeout-s` (default 30)
gets an answer with `status: "error"`, and the next case is run. Fewer than 10 flows, or an outcome with one value, is
`nothing_found`, as for the baseline.

`dowhy-gcm` and `econml-dml` take about 8 seconds a case; `causallearn-pc` about 2; `baro-scipy` a tenth of one.

## Node: any command or service

| Adapter | Reads | What it does |
|---|---|---|
| `node/cli-adapter.mjs` | `traces.otlp.json`, `query.json` | Runs a command once per case, in a fresh folder that holds only those two files, with no shell. `{case_dir}`, `{traces}`, `{query}` and `{answer}` in its arguments become paths. The command prints an answer on standard output, or writes it to `{answer}`. A time-out (`--timeout-ms`, default 30000) stops it and the processes it started. |
| `node/http-adapter.mjs` | `traces.otlp.json`, `query.json` | Posts `{ bundle_id, target_outcome, traces_otlp_jsonl }` to `--url` and reads the answer from the reply. Loopback addresses only, unless `--allow-remote` is given; a held-out folder goes to loopback only, even then. It does not follow a redirect, and writes neither the address nor any header into an answer. |

Both take `--tool-name` and `--tool-version` for the tool they run, `--setting key=value` for its settings, and write
`prior_mode: "raw_otlp"`. A command or service that fails, times out, answers with a status of 400 or above, or returns
something that is not a valid answer gets `status: "error"` for that case.

## Tests

- `rootproof/tests/external-adapters.test.ts` and `rootproof/tests/adapter-registry.test.ts` run with `npm run verify`.
- `adapters/python/.venv/Scripts/python -m pytest adapters/python/tests` runs the Python tests. CI runs them in
  [`.github/workflows/adapters-python.yml`](../.github/workflows/adapters-python.yml) when `adapters/python/`, `schema/` or that
  file changes, since the packages above take minutes to install.
