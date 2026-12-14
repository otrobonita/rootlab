# Python examples

Two notebooks. Each is an example, not an adapter (`specs/adapters-spec.md`), not Rootproof's baseline and not a result for any
library. Everything they write goes to `examples/python/work/`, which git ignores. They are committed without their outputs:
clear them before you commit a change.

## Your method on the sample of `rootplant-dev-v3`

[`dev-v3-sample.ipynb`](dev-v3-sample.ipynb) is the quickest start. It fetches the fixed sample of
[`rootplant-dev-v3`](https://huggingface.co/datasets/Otrobonita/rootplant-dev-v3), 30 bundles, with
[`fetch_sample.py`](fetch_sample.py), which checks every SHA-256 against
[`datasets/published/dev-v3-sample.json`](../../datasets/published/dev-v3-sample.json). It writes the blind folder with
`rootlab prepare`, runs your method on each case through the Python adapter's `--plugin` contract, scores the answers with
`rootlab score`, and compares the scorecard with the baseline and DoWhy GCM from the [board](../../results/dev-v3-sample/).

Your method is one function, `predict(case_dir, query)` in [`my_method.py`](my_method.py). It reads `tabular.json`
([`schema/tabular.md`](../../schema/tabular.md)) and returns ranked suspects. The method in it is a stand-in, the strongest
correlation of a component's columns with the outcome: replace it with yours. Without the notebook:

```powershell
python examples/python/fetch_sample.py
```

```powershell
rootlab prepare --bundles examples/python/work/dev-v3-sample --out examples/python/work/blind
```

```powershell
python adapters/python/run_adapter.py --plugin examples/python/my_method.py:predict --blind examples/python/work/blind --out examples/python/work/answers
```

```powershell
rootlab score --bundles examples/python/work/dev-v3-sample --answers examples/python/work/answers --set rootplant-dev-v3-sample --out examples/python/work/card
```

## The whole path, from making bundles

[`first-scorecard.ipynb`](first-scorecard.ipynb) makes bundles with Rootplant from a checkout, writes the blind folder, loads a
case into pandas as one row per flow, ranks suspects, writes answers and scores them. The method in it is plain association
with the outcome, in one function, `rank_suspects`.

## Run them

From the root of a checkout, with Python 3.11 or later, and Node.js 22.12 or later for the `rootlab` command:

```powershell
npm install -g rootlab
```

```powershell
python -m pip install -r examples/python/requirements.txt notebook
```

```powershell
python -m jupyter notebook examples/python/dev-v3-sample.ipynb
```

`first-scorecard.ipynb` also needs `npm run setup`, since it runs Rootplant from the checkout. Both were last run with Python 3.12
and pandas 3.0.
