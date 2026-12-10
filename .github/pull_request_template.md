<!-- A maintainer lands a contributor's pull request in commits they sign, with you as the author, and then closes it.
     Closed with a comment that names the commits means landed, not refused (CONTRIBUTING.md). -->

## What changes

<!-- One or two sentences. One pull request has one purpose. -->

## Why

<!-- The reason, or the issue that this answers. -->

## How to review

<!-- The commits in the order to read them, one line each. Say where to look hardest. -->

1.

## What could go wrong

<!-- What this could break, and how to undo it. Say what you did not do, and what you could not test. -->

## Checked

- [ ] Each commit is one change, and passes `npm run verify` by itself
- [ ] `npm run verify` passes (typecheck, check, tests, build, browser test)
- [ ] `npm run audit` reports no moderate or worse vulnerability
- [ ] Each commit is signed off (`git commit -s`), and `node rootplant/scripts/history-check.mjs --require-signoff origin/main..HEAD` passes
- [ ] The spec, `NOTICE.md` and `SECURITY.md` say what the code now does
- [ ] `CHANGELOG.md` has a line under *Unreleased*, if a format, a rule, a command or a release file changed
- [ ] The change holds no secret, no personal data and no path of a computer
- [ ] I am responsible for this change, whatever tools helped make it.
