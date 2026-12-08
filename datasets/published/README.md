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

Only **development** sets are published. A set that engines are judged on is held out (see [`../held-out/`](../held-out/)).
