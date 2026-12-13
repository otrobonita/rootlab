# Published sets

One manifest per set, named `<id>.json`. The bytes of the set are on Hugging Face (user `Otrobonita`, collection [Rootlab Datasets](https://huggingface.co/collections/Otrobonita/rootlab-datasets)); this
folder holds only what is needed to check them and to make them again.

A manifest holds:

| Field | Meaning |
|---|---|
| `id` | The set's id, the same as the dataset's name on Hugging Face without the `rootplant-` prefix, which says the set was made by Rootplant (for example `rootplant-dev-v1` has the id `dev-v1`) |
| `rootplant` | The tag or commit of Rootplant that made it |
| `command` | The exact `rootplant suite` or `generate` command, with its seed |
| `bundles` | How many bundles it holds |
| `files` | The SHA-256 hash of each file, from the set's `index.json` |
| `huggingface` | The address of the dataset |
| `licence` | `CC-BY-4.0` |
| `made` | The date, as YYYY-MM-DD |

A **fixed sample** of a set (`<id>-sample.json`, [`../../specs/ui-spec.md`](../../specs/ui-spec.md) UI-020..023) has the same
fields but `made`; its `command` is the one that chose it, and it adds `sample_of` (the set it is taken from), `seed` and
`rule`. It holds about 30
bundles of that set, chosen by `scripts/fixed-sample.mjs` from the manifest alone; the same script copies them out of a folder
of the whole set and checks each hash:

```
node scripts/fixed-sample.mjs --manifest datasets/published/dev-v2-sample.json --from dev-v2 --copy-to dev-v2-sample
```

Only **development** sets are published. A set that engines are judged on is held out (see [`../held-out/`](../held-out/)).
