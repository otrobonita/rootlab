# Provenance

This repository starts from a clean import. No history was carried over.

| | |
|---|---|
| Source of `rootplant/` | `otrobonita-studios/rootplant`, branch `main`, commit `903c443` |
| Source of `schema/` | `schemas/` and `specs/bundle-format.md` of the same commit, moved |
| Import date | 2026-12-02 |
| Copyright holder | Jesper Karlsson (aka Otrobonita) |

Changes made at the import:

- The licence changed from proprietary to Apache-2.0 for the whole repository. The schemas and the format specification were
  already under it.
- The schemas moved to `schema/`, one level up from `rootplant/`; the compile script, the CLI, the tests and the documents that
  name them follow.
- The file check reads the folder of its own package, not the repository root, and reads the pipeline from the repository's
  `.github/`.
- Internal plans were left out: the layout plan of a benchmark and the design of a hosted sign-in. Text that named the results
  of a private analysis engine was made neutral.
- The pipeline moved to `.github/workflows/rootplant.yml` and runs for every pull request and every push to `main`.

How Rootplant got here before this import is in the history of `otrobonita-studios/rootplant`, which stays as the record.
`rootplant/PROVENANCE.md` is the note of the import before this one.
