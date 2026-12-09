# Instructions for a change

This is the one instruction file for everyone who changes Rootlab: people and agents alike. Rootplant has its own rules for its
code in [rootplant/AGENTS.md](rootplant/AGENTS.md); they apply inside `rootplant/`. These rules apply to the whole repository.

## What this repository is

Open tools for testing root-cause analysis on agent traces: the format (`schema/`), the generator (`rootplant/`), and the manifests of datasets (`datasets/`), with the scorer (`rootproof/`) and the viewer (Rootgarden) planned. What comes next, in order, is in `specs/next-steps.md`. Rootlab is upstream of every tool that looks for causes, ours included, and imports nothing from any of them (`specs/vision.md`).

## Rules

- **Held-out sets stay out.** `datasets/held-out/` holds `README.md`, `sets.json` and `ACCESS.md` and nothing else: a description, a
  hash and how to ask. Never a bundle, an answer key, a note on a planted fault or a scorer report that names one. `npm run check:repo`
  fails on anything else there.
- **Datasets are manifests here.** The bytes of a published set go to Hugging Face. No `.zip` of a bundle is committed under
  `datasets/`.
- **One direction.** A tool that looks for causes may pin a tag of this repository and use its formats, rules and bundles.
  Nothing here imports a tool's code or describes how one works inside: its modules, its rules, its weak points or its results.
  A tool may be named as a product, with its public address. No other company's product is named as a comparison.
- **A format change is versioned.** A change to a file in `schema/` changes its version in the file, updates
  `rootplant/public/schemas/rootplant/v1/` and runs `node scripts/compile-schemas.mjs` in `rootplant/`.
- **Never commit** a secret, a key, an environment file, a path of a computer, or the address of a person. The checks fail on each.
- **Commits** are signed off (DCO), one change each, with a first line under 72 characters that starts with a verb. What lands
  on `main` is signed by a maintainer. A tool that helped may be named, for example with an `Assisted-by:` or `Co-Authored-By:`
  line. The person who signs the commit is responsible for it.
- **Never rewrite `main`.** Fix a published mistake with a new commit.
- **Publishing** (a push to a public remote, a release tag, a dataset upload) is the owner's step. Ask first.

## Checks

From the repository root: `npm run check:repo` and `node rootplant/scripts/history-check.mjs --require-signed`.
Inside `rootplant/`: `npm ci --ignore-scripts`, then `npm run verify`.
