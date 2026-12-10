# Python example

[`first-scorecard.ipynb`](first-scorecard.ipynb) walks the whole path in Python: make bundles with Rootplant, write the blind
folder with Rootproof, load a case into pandas as one row per flow, rank suspects, write answers, and score them.

The method in it is a stand-in, plain association with the outcome, and one function holds it: `rank_suspects`. Replace that
function with a call to your own method or library and the rest stays the same.

It is an example, not an adapter (`specs/adapters-spec.md`), not Rootproof's baseline and not a result for any library.

## Run it

From the root of a checkout, with Node.js 22.12 or later and Python 3.10 or later:

```powershell
npm run setup
```

```powershell
python -m pip install -r examples/python/requirements.txt notebook
```

```powershell
python -m jupyter notebook examples/python/first-scorecard.ipynb
```

Everything it writes goes to `examples/python/work/`, which git ignores. Nothing leaves your computer. It was last run with
Python 3.12 and pandas 3.0. The notebook is committed without its outputs: clear them before you commit a change to it.
