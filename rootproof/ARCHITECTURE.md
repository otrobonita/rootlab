# Architecture

Where the code of Rootproof lives, and what may import what. The spec is
[`../specs/rootproof-spec.md`](../specs/rootproof-spec.md).

```text
bin/
  rootproof.mjs        the command from a checkout: loads the TypeScript through Vite, then runs shell.mjs
  shell.mjs            the only code that touches files, streams and the process
  single-file.mjs      what scripts/build-cli.mjs bundles into dist-cli/rootproof.mjs
scripts/
  check.mjs            the file check (rules named in SECURITY.md)
  compile-schemas.mjs  the schemas of ../schema/ as plain validator modules, in src/cli/generated/
  build-cli.mjs        the command as one file, with its version and the licences of its packages
  release-cli.mjs      that file and its hash at a release tag, for the owner to attach
  audit-check.mjs      known weaknesses of the packages
  version.mjs          the version, from Git
src/
  core/                pure: no Node, no file system, no clock; runs in a browser too (SC-008)
    version.ts         the version the build read from Git
    types.ts           the shapes of manifests, answer keys, answers and scorecards
    sha256.ts          SHA-256, the same in Node and in a browser
    archive.ts         reads a ZIP under the limits of PRF-SEC-004; checks a bundle against its manifest and a folder
                       against index.json (SC-003)
    canonical-json.ts  JSON in the canonical form of RFC 8785
    wilson.ts          shares, Wilson intervals and the rounding of scoring.md
    scorer.ts          scoring.md 0.2: answers in, a scorecard out
    markdown.ts        the scorecard as Markdown
    blind.ts           the blind folder (PRF-BLD-*)
    otlp.ts            the spans of traces.otlp.json
    tabular.ts         the table of ../schema/tabular.md, from those spans
    baseline.ts        the reference baseline: rank correlation over that table (SC-007)
    compare.ts         scorecards side by side, in tiers where intervals overlap (RF-011, RF-012)
  cli/
    args.ts            flags, errors and exit codes
    banner.ts          the banner above the help in a terminal with colour
    commands.ts        the verbs: list, prepare, baseline, score, compare, validate
    generated/         compiled validators: answer, scorecard, comparison, table, ground truth, bundle index
tests/                 Vitest
```

## Rules

- `src/core/` imports nothing from `src/cli/`, from Node or from Rootplant. The validators are handed to it by the caller, so
  the command and, later, a Web Worker give it the same ones.
- `src/cli/` reads and writes through the `CliIo` that `bin/shell.mjs` gives it, and returns what to print and write.
- Nothing in `src/` or `bin/` starts a process or opens a connection (rule `scorer-offline`).
