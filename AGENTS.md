# Instructions for a change

This is the one instruction file for everyone who changes Rootlab: people and agents alike. Rootplant has its own rules for its
code in [rootplant/AGENTS.md](rootplant/AGENTS.md); they apply inside `rootplant/`. These rules apply to the whole repository.

## What this repository is

Open tools for testing root-cause analysis on agent traces: the format (`schema/`), the generator (`rootplant/`), the scorer (`rootproof/`: the command is released, the app is planned), and the manifests of datasets (`datasets/`), with the viewer (Rootgarden) planned. What comes next, in order, is in `specs/next-steps.md`. Rootlab is upstream of every tool that looks for causes, ours included. Its formats, generator, viewer and scorer import nothing from any of them; only an adapter runs one (`specs/vision.md`).

## Rules

- **Held-out sets stay out.** `datasets/held-out/` holds `README.md`, `sets.json` and `ACCESS.md` and nothing else: a description, a
  hash and how to ask. Never a bundle, an answer key, a note on a planted fault or a scorer report that names one. `npm run check:repo`
  fails on anything else there.
- **Datasets are manifests here.** The bytes of a published set go to Hugging Face. No `.zip` of a bundle is committed under
  `datasets/`.
- **One direction.** A tool that looks for causes may pin a tag of this repository and use its formats, rules and bundles.
  Nothing here imports a tool's code into Rootplant, Rootgarden or the scorer, or describes how a tool works inside: its
  modules, its rules or its weak points.
- **Tools are named as what is evaluated.** Any tool that looks for causes may be named as a product under evaluation, with its
  public name and address: open-source libraries such as DoWhy, causal-learn, BARO, PyWhy and EconML, commercial products such as
  Datadog, Grafana and Langfuse, and our own, such as Ordinance Examiner. An adapter for it lives in `adapters/` and runs it in a
  process of its own. A result names the tool's version, the adapter, its settings and the set, and is scored by
  `schema/scoring.md` alone. A result for a product is published only when the product's terms allow it.
- **A format change is versioned.** A change to a file in `schema/` changes its version in the file, updates
  `rootplant/public/schemas/rootplant/v1/` and runs `node scripts/compile-schemas.mjs` in `rootplant/`.
- **The changelog follows the change.** A change to a file in `schema/`, to a command or to a release file adds a line under
  *Unreleased* in `CHANGELOG.md`, in the same pull request. A change to a format or a rule goes under *Formats and rules*.
- **The system map follows the code.** A change that adds, moves or removes a part, a command, a format or a flow between
  them updates `MAP` in `docs/system-map.html`, with its `asOf` and `commit`, in the same pull request.
- **Never commit** a secret, a key, an environment file, a path of a computer, or the address of a person. The checks fail on each.
- **Commits** are signed off (DCO), one change each, with a first line under 72 characters that starts with a verb. What lands
  on `main` is signed by a maintainer. A tool that helped may be named, for example with an `Assisted-by:` or `Co-Authored-By:`
  line. The person who signs the commit is responsible for it.
- **Never rewrite `main`.** Fix a published mistake with a new commit.
- **Publishing** (a push to a public remote, a release tag, a dataset upload) is the owner's step. Ask first.

## Checks

From the repository root: `npm run setup` installs both packages without their install scripts, and `npm run verify` runs
`check:repo` and the `verify` of `rootplant/` and of `rootproof/`. `npm run verify:fast` leaves out the builds and the browser
test. Then `node rootplant/scripts/history-check.mjs --require-signed`.
Inside one folder: `npm ci --ignore-scripts`, then `npm run verify`.
