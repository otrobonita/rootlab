# Notices

Rootplant is © 2026 Jesper Karlsson (aka Otrobonita) and is licensed under the Apache License, Version 2.0 (see [LICENSE](LICENSE)).

The built app bundles the projects below. Each keeps its own licence. The build copies the full licence text of every
one of them into `dist/licenses/<package>/`, and lists them with their versions in `dist/sbom.cdx.json` (CycloneDX).
`npm run check` (rule `notice-complete`) fails when a bundled package is missing from this list or has another version.

| Package | Version | Licence | Copyright | Used for |
|---|---|---|---|---|
| `@fontsource/barlow-condensed` | 5.3.0 | OFL-1.1 | 2017 The Barlow Project Authors | The label typeface |
| `@fontsource/ibm-plex-mono` | 5.3.0 | OFL-1.1 | 2017 IBM Corp. | The value typeface |
| `ajv` | 8.20.0 | MIT | 2015-2021 Evgeny Poberezkin | Schema validation |
| `fast-deep-equal` | 3.1.3 | MIT | 2017 Evgeny Poberezkin | Used by `ajv` |
| `fast-uri` | 3.1.9 | BSD-3-Clause | 2011-2021 Gary Court, and contributors | Used by `ajv` |
| `json-schema-traverse` | 1.0.0 | MIT | 2017 Evgeny Poberezkin | Used by `ajv` |
| `require-from-string` | 2.0.2 | MIT | Vsevolod Strukchinsky | Used by `ajv` |
| `fflate` | 0.8.3 | MIT | 2026 Arjun Barrett | Zip archives |
| `three` | 0.187.0 | MIT | 2010-2026 three.js authors | The trace graphs in the Inspector |
| `yaml` | 2.9.1 | ISC | Eemeli Aro | Scenario and content files |

The two typefaces are licensed under the SIL Open Font License 1.1, which requires that its text travels with the
fonts. It does: `dist/licenses/@fontsource/barlow-condensed/LICENSE` and `dist/licenses/@fontsource/ibm-plex-mono/LICENSE`.

The command line built as one file (`npm run build:cli`, `dist-cli/rootplant.mjs`) holds `ajv`, `fflate` and `yaml` from the
list above, and no typeface. The build writes their licence texts at the end of the file.

Development tools (Vite, Vitest, TypeScript, jsdom, axe-core, Playwright and their dependencies) are not part of the
built app.
