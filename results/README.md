# Results

The scorecards behind the [reference board](https://otrobonita.github.io/rootlab/board.html), and how each was made
([`../specs/public-results-spec.md`](../specs/public-results-spec.md), PR-001..009).

| Folder | Set | Bundles |
|---|---|---|
| [`dev-v3/`](dev-v3/) | `rootplant-dev-v3`, the whole set ([manifest](../datasets/published/dev-v3.json)) | 432 |
| [`dev-v3-sample/`](dev-v3-sample/) | `rootplant-dev-v3-sample`, its fixed sample, seed 2027 ([manifest](../datasets/published/dev-v3-sample.json)) | 30 |
| [`dev-v2/`](dev-v2/) | `rootplant-dev-v2`, the whole set ([manifest](../datasets/published/dev-v2.json)) | 234 |
| [`dev-v2-sample/`](dev-v2-sample/) | `rootplant-dev-v2-sample`, its fixed sample, seed 2026 ([manifest](../datasets/published/dev-v2-sample.json)) | 30 |

Each folder has one sub-folder per method, named by its id in [`../adapters/registry.json`](../adapters/registry.json), with
`scorecard.json` and `scorecard.md`, and `comparison.json` and `comparison.md` for all of them. Every method ran with the
settings of the registry, which each scorecard names under `tool.settings`. None was tuned on this set (PR-009). The page,
[`../docs/board.html`](../docs/board.html), is made from these files by `node scripts/board.mjs`.

`dev-v3` was made and answered on 2026-12-14 with Rootlab `v2.2.0`. The answers for `dev-v2` were made on 2026-12-13 with
`v2.1.0`. All four sets were scored on 2026-12-14 with `v2.2.1` (scoring rules 0.3), which counts each negative control in its
own arm. All of it ran on Node.js 24 and Python 3.12 on Windows
x64, with the packages pinned in [`../adapters/python/requirements.txt`](../adapters/python/requirements.txt).

## Make it again

From the root of a checkout, with Node.js 22.12 or later, the Python environment of
[`../adapters/README.md`](../adapters/README.md), and the bytes of `rootplant-dev-v3` from
[Hugging Face](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v3) in a folder `dev-v3-download` (with its `clean400/`,
`noisy400/` and `clean800/` folders). For `dev-v2`, put `dev-v2` where these lines say `dev-v3`, and its seed 2026 where they
say 2027. PowerShell, bash and zsh take the same lines; on Windows the Python is
`adapters/python/.venv/Scripts/python`.

0. Or make the set itself again instead of downloading it: the three `rootlab suite` commands in
   [`../datasets/published/dev-v3.json`](../datasets/published/dev-v3.json) give the same bytes, which that manifest's hashes
   check. The noisy part uses seed 3042: with noise at 400 flows, some seeds (3041, 3044, 3045) make no bundle at all, because a
   dropped link can leave a flow with none of the links its template needs, and Rootplant `v2.2.0` refuses such a bundle. From `v2.2.1` it keeps it, with a warning; for 3042 they make the same telemetry, apart from the version they write.

1. The two sets, each a flat folder of bundles, every hash checked against its manifest:

   ```
   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v3.json --from dev-v3-download --copy-to work/dev-v3
   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v3-sample.json --from dev-v3-download --copy-to work/dev-v3-sample
   ```

   The sample's manifest itself comes from the whole set's, by its seed:
   `node scripts/fixed-sample.mjs --manifest datasets/published/dev-v3.json --seed 2027 --faults-per-template 8`.

2. The blind folders:

   ```
   rootlab prepare --bundles work/dev-v3 --out work/blind/dev-v3
   rootlab prepare --bundles work/dev-v3-sample --out work/blind/dev-v3-sample
   ```

3. The answers of each method, here for `dev-v3`; the same with `dev-v3-sample`:

   ```
   rootlab baseline --blind work/blind/dev-v3 --out work/answers/dev-v3/rootproof-baseline
   python adapters/python/run_adapter.py --method baro-scipy --blind work/blind/dev-v3 --out work/answers/dev-v3/baro-scipy
   python adapters/python/run_adapter.py --method causallearn-pc --blind work/blind/dev-v3 --out work/answers/dev-v3/causallearn-pc
   python adapters/python/run_adapter.py --method dowhy-gcm --blind work/blind/dev-v3 --out work/answers/dev-v3/dowhy-gcm
   python adapters/python/run_adapter.py --method econml-dml --blind work/blind/dev-v3 --out work/answers/dev-v3/econml-dml
   ```

   The baseline takes seconds and `baro-scipy` about a minute on the whole set. One process takes about 3 seconds a case with
   `causallearn-pc` and `econml-dml`, and about 20 with `dowhy-gcm`, so split the blind folder: the Python adapter reads only the folders
   under `cases/`, so a folder holding any share of them in its own `cases/` can be answered alone, into the same answers folder. On 64 cores, with 16
   processes, `dowhy-gcm` took 10 minutes and `econml-dml` 4 minutes on the 432 cases.

4. A scorecard for each, and the comparison:

   ```
   rootlab score --bundles work/dev-v3 --answers work/answers/dev-v3/rootproof-baseline --set rootplant-dev-v3 --out results/dev-v3/rootproof-baseline --force
   ```

   and so on for `baro-scipy`, `causallearn-pc`, `dowhy-gcm` and `econml-dml`, then

   ```
   rootlab compare --scorecards results/dev-v3/rootproof-baseline/scorecard.json,results/dev-v3/baro-scipy/scorecard.json,results/dev-v3/causallearn-pc/scorecard.json,results/dev-v3/dowhy-gcm/scorecard.json,results/dev-v3/econml-dml/scorecard.json --out results/dev-v3 --force
   node scripts/board.mjs
   ```

The sample is scored with `--set rootplant-dev-v3-sample`. A scorecard's `bundles_provenance.bundles_sha256` says which bundles
it was made on; two scorecards are compared only when it is the same.

The baseline, `baro-scipy` and `causallearn-pc` give the same answers on any system. `dowhy-gcm` and `econml-dml` fit models
with a fixed seed, so another system or another build of a package may move a figure by a case. Each scorecard names the
versions it was made with.
