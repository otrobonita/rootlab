# Instructions for a change

This is the one instruction file for everyone who changes Rootplant: people and agents alike. There is no other.

## What Rootplant is

A static web app that generates synthetic OpenTelemetry traces for AI agent systems, with a planted root cause and a
ground truth file. It runs in the browser, alone or as a plugin inside Ordinance. It has no server, no accounts and no
AI. The same core also runs from a shell, as the `rootplant` command ([specs/cli-spec.md](specs/cli-spec.md)). The
normative spec is [specs/root-plant-spec.md](specs/root-plant-spec.md).

## Read first

1. [specs/root-plant-spec.md](specs/root-plant-spec.md), the section your change touches.
2. [ARCHITECTURE.md](ARCHITECTURE.md), for where the code lives.
3. [UI-MAINTENANCE.md](UI-MAINTENANCE.md), before you change the panel.
4. [SECURITY.md](SECURITY.md), for what must keep holding.

## Work

- Work on a branch, never on `main`.
- Run `npm run verify` after every change: typecheck, the file check, the tests, the build and the browser test. It must
  pass before you commit.
- A change to the spec, the code that enforces it and its tests belong in the same commit.
- After changing a file in `../schema/`, run `node scripts/compile-schemas.mjs` and copy the schema to
  `public/schemas/rootplant/v1/`.
- After adding or upgrading a package, update `NOTICE.md`. Use one exact version, and install with
  `npm ci --ignore-scripts`.

## Never commit

- A secret, a key, a token or a password. Secrets live in a secrets manager, never in a file here.
- An environment file (`.env*`), build output (`dist/`, `dist-cli/`) or `node_modules/`.
- A path of someone's computer, or the email address of a person.
- HTML built from strings (`innerHTML` and the like), code built from strings (`eval`, `new Function`), a `data:` URL,
  or an address of another server in the app. `npm run check` fails on each of these.
- Words that claim what nothing checks: "compliant", "certified", "guaranteed", "100 %".

## Commits

- One commit is one change with one reason. If the message needs "and" to say why, make two commits.
- Each commit passes `npm run verify` by itself. Fix an earlier commit rather than adding a fix-up, as long as it is not
  pushed.
- The first line is under 72 characters and starts with a verb. The body says why.
- Every commit is signed off (`git commit -s`, the Developer Certificate of Origin) and uses the code host's noreply
  address. What lands on `main` is signed with SSH by a maintainer (see [CONTRIBUTING.md](CONTRIBUTING.md)).
- The person who signs a commit is responsible for it. A tool that helped may be named, for example with an
  `Assisted-by:` or `Co-Authored-By:` line.
- Never rewrite `main`. Fix a published mistake with a new commit.

## Versions

- The version of Rootplant comes from Git and from nowhere else: a commit that carries a release tag `vX.Y.Z` is that version, and any other commit
  is its short id (`scripts/version.mjs`). The build gives it to the code (`src/core/version.ts`), to the offline cache's
  name and to the bill of materials.
- No version number is typed by hand. `package.json` stays at `0.0.0`. `npm run check` (rule `version-from-git`) fails on a
  typed one.
- A release is a signed tag `vX.Y.Z` on a commit of `main`, placed by the owner. It is a release of all of Rootlab: Rootplant and
  Rootproof carry the same version. No tag is made for the past.
- The version of a data format stays in the data, because whoever reads the file later has no Git to ask: `schema_version`, `manifest_version`, the version of the semantic conventions.

## Pull requests

- One purpose per pull request, under 400 changed lines where possible.
- Fill in the template. Run `node scripts/history-check.mjs --require-signoff main..HEAD` before opening it.
- If the pull request changes a rule in `scripts/check.mjs` or `security-headers.json`, say so in the first line.

## When a request is open

Ask the owner before anything hard to undo: publishing, pushing, deleting, downloading, or anything that involves a
credential.
