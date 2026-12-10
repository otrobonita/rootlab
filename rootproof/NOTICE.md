# Notices

Rootproof is © 2026 Jesper Karlsson (aka Otrobonita) and is licensed under the Apache License, Version 2.0 (see [LICENSE](LICENSE)).

The command built as one file (`npm run build:cli`, `dist-cli/rootproof.mjs`) bundles the projects below. Each keeps its own
licence; the build writes their licence texts at the end of the file. `npm run check` (rule `notice-complete`) fails when a
bundled package is missing from this list or has another version.

| Package | Version | Licence | Copyright | Used for |
|---|---|---|---|---|
| `ajv` | 8.20.0 | MIT | 2015-2021 Evgeny Poberezkin | Schema validation |
| `fast-deep-equal` | 3.1.3 | MIT | 2017 Evgeny Poberezkin | Used by `ajv` |
| `fast-uri` | 3.1.9 | BSD-3-Clause | 2011-2021 Gary Court, and contributors | Used by `ajv` |
| `json-schema-traverse` | 1.0.0 | MIT | 2017 Evgeny Poberezkin | Used by `ajv` |
| `require-from-string` | 2.0.2 | MIT | Vsevolod Strukchinsky | Used by `ajv` |
| `fflate` | 0.8.3 | MIT | 2026 Arjun Barrett | Zip archives |
| `yaml` | 2.9.1 | ISC | Eemeli Aro | Scenario files |

Development tools (Vite, Vitest, TypeScript and their dependencies) are not part of the built command.
