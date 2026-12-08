# Held-out sets

A held-out set is a set of bundles that is **not published**. It exists to answer one question about an engine: does it find a
fault it has never seen, or has it only learned the published sets?

If the bundles, or the answer key, were public, engines could be tuned to them, and the score would measure the tuning. A set that
has been public once counts as seen, even if it is deleted. So the bundles of a held-out set are only sent to whoever asks for a
score, its answer key never leaves the maintainers, and only a description and a hash are public.

## What is here

- [`sets.json`](sets.json): for each set, an id, its size, its domain, the date it was made and the SHA-256 hash of its files.
  The hash is published before the set is first used, so anyone can check later that the set was not changed.
- [`ACCESS.md`](ACCESS.md): how to get a score for an engine, and how to ask for more.

## What is not here

The bundles, the answer keys, notes on individual planted faults, and scorer reports that name one. `npm run check:repo` fails when
this folder holds anything but these three files.

## When a set is retired

When a newer held-out set replaces one, the older one may be published as a development set, with a manifest in
[`../published/`](../published/). The public pile grows over time, and the current held-out set stays unseen.
