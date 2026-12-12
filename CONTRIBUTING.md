# Contributing

Thank you for helping. A change is welcome when it fits one of the folders in the table of the [README](README.md) and keeps the rules in [AGENTS.md](AGENTS.md).

A question, or an idea that is not yet a plan, goes to [Discussions](https://github.com/otrobonita/rootlab/discussions). A bug
or a change you mean to make goes to an issue. An issue or a pull request is answered normally within a week. Who decides is
in [GOVERNANCE.md](GOVERNANCE.md).

1. Open an issue first for anything larger than a fix, so that the direction is agreed before the work.
2. Work on a branch of your fork and open a pull request. One purpose for each.
3. Run the checks of the folder you changed: `npm run verify` in `rootplant/` or in `rootproof/`, and `npm run check:repo`
   at the root. Each folder is installed by itself, with `npm ci --ignore-scripts` in it. Rootproof's tests make bundles
   with Rootplant's command, so install `rootplant/` too before you run them. From the root, `npm run setup` installs both
   and `npm run verify` runs everything; `npm run verify:fast` leaves out the builds and the browser test.
4. Sign off each commit (`git commit -s`): this states the Developer Certificate of Origin (https://developercertificate.org/), that
   you wrote the change or have the right to submit it under the licence of the repository. There is no other agreement to sign.
   CI checks it with `node rootplant/scripts/history-check.mjs --require-signoff origin/main..HEAD`.

You do not need a signing key. A maintainer lands your change in commits they sign, with you as the author and your
sign-off kept, and then closes the pull request with a comment that names those commits. GitHub then shows the pull request
as closed, not as merged. That is not a refusal: the change is on `main`, you are the author of its commits, and they count
as yours on GitHub. It is done this way because every commit on `main` carries a maintainer's signature, and GitHub's merge
buttons would sign in GitHub's name or not at all. How the maintainers sign is in
[rootplant/CONTRIBUTING.md](rootplant/CONTRIBUTING.md).

You may not add a published dataset, a held-out set, or an answer key for either in a pull request. Datasets go through the
maintainers, with a manifest and a Hugging Face upload.
