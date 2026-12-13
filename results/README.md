# Results

The scorecards behind the [reference board](https://otrobonita.github.io/rootlab/board.html), and how each was made
([`../specs/public-results-spec.md`](../specs/public-results-spec.md), PR-001..009).

| Folder | Set | Bundles |
|---|---|---|
| [`dev-v2/`](dev-v2/) | `rootplant-dev-v2`, the whole set ([manifest](../datasets/published/dev-v2.json)) | 234 |
| [`dev-v2-sample/`](dev-v2-sample/) | `rootplant-dev-v2-sample`, its fixed sample, seed 2026 ([manifest](../datasets/published/dev-v2-sample.json)) | 30 |

Each folder has one sub-folder per method, named by its id in [`../adapters/registry.json`](../adapters/registry.json), with
`scorecard.json` and `scorecard.md`, and `comparison.json` and `comparison.md` for all of them. Every method ran with the
settings of the registry, which each scorecard names under `tool.settings`. None was tuned on this set (PR-009). The page,
[`../docs/board.html`](../docs/board.html), is made from these files by `node scripts/board.mjs`.

The answers were made on 2026-12-13 with Rootlab `v2.1.0`, and scored on 2026-12-14 with `v2.2.0` (Rootproof 2.2.0, scoring rules
0.3), Node.js 24 and Python 3.12 on Windows x64, with
the packages pinned in [`../adapters/python/requirements.txt`](../adapters/python/requirements.txt).

## Make it again

From the root of a checkout, with Node.js 22.12 or later, the Python environment of
[`../adapters/README.md`](../adapters/README.md), and the bytes of `rootplant-dev-v2` from
[Hugging Face](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v2) in a folder `dev-v2-download` (with its `clean/`
and `noisy/` folders). PowerShell, bash and zsh take the same lines; on Windows the Python is
`adapters/python/.venv/Scripts/python`.

1. The two sets, each a flat folder of bundles, every hash checked against its manifest:

   ```
   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2.json --from dev-v2-download --copy-to work/dev-v2
   node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2-sample.json --from dev-v2-download --copy-to work/dev-v2-sample
   ```

   The sample's manifest itself comes from the whole set's, by its seed:
   `node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2.json --seed 2026 --faults-per-template 8`.

2. The blind folders:

   ```
   rootlab prepare --bundles work/dev-v2 --out work/blind/dev-v2
   rootlab prepare --bundles work/dev-v2-sample --out work/blind/dev-v2-sample
   ```

3. The answers of each method, here for `dev-v2`; the same with `dev-v2-sample`:

   ```
   rootlab baseline --blind work/blind/dev-v2 --out work/answers/dev-v2/rootproof-baseline
   python adapters/python/run_adapter.py --method baro-scipy --blind work/blind/dev-v2 --out work/answers/dev-v2/baro-scipy
   python adapters/python/run_adapter.py --method causallearn-pc --blind work/blind/dev-v2 --out work/answers/dev-v2/causallearn-pc
   python adapters/python/run_adapter.py --method dowhy-gcm --blind work/blind/dev-v2 --out work/answers/dev-v2/dowhy-gcm
   python adapters/python/run_adapter.py --method econml-dml --blind work/blind/dev-v2 --out work/answers/dev-v2/econml-dml
   ```

   The baseline and `baro-scipy` take seconds; `causallearn-pc` about 3 seconds a case, `dowhy-gcm` and `econml-dml` about 8.

4. A scorecard for each, and the comparison:

   ```
   rootlab score --bundles work/dev-v2 --answers work/answers/dev-v2/rootproof-baseline --set rootplant-dev-v2 --out results/dev-v2/rootproof-baseline --force
   ```

   and so on for `baro-scipy`, `causallearn-pc`, `dowhy-gcm` and `econml-dml`, then

   ```
   rootlab compare --scorecards results/dev-v2/rootproof-baseline/scorecard.json,results/dev-v2/baro-scipy/scorecard.json,results/dev-v2/causallearn-pc/scorecard.json,results/dev-v2/dowhy-gcm/scorecard.json,results/dev-v2/econml-dml/scorecard.json --out results/dev-v2 --force
   node scripts/board.mjs
   ```

The sample is scored with `--set rootplant-dev-v2-sample`. A scorecard's `bundles_provenance.bundles_sha256` says which bundles
it was made on; two scorecards are compared only when it is the same.

The baseline, `baro-scipy` and `causallearn-pc` give the same answers on any system. `dowhy-gcm` and `econml-dml` fit models
with a fixed seed, so another system or another build of a package may move a figure by a case. Each scorecard names the
versions it was made with.
