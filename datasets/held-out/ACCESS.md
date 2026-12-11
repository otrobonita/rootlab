# Getting a score on a held-out set

Not open yet: no set is listed in [`sets.json`](sets.json). The scorer, Rootproof, is released, but no held-out set has been
made for it.

How it will work:

1. You run your engine on the published development sets and compare its scorecard with others.
2. When you want a score on a held-out set, you ask the maintainers, by an issue form that is added when access opens.
3. The maintainers send you the bundles of the set: the traces, logs and metrics, without the ground truth or the answer key.
   The set is made with a secret salt, so the public generator does not make the same bundles, or their answers, from a seed.
   Some of its fault types are not in the public catalogue.
4. You run your engine on the bundles and send back its answers, in the answer format of Rootproof, and nothing else. One
   submission per set is scored.
5. The maintainers score the answers against the private answer key and send back the scorecard: the share of faults named first,
   false alarms on bundles with nothing planted, and the fault types it did not see. A scorecard is labelled with the set and the
   date, and is not a proof about the engine in other settings.

You agree not to publish the bundles or pass them on. The answer key is never sent to anyone.

## How long a set lasts

A set wears out as it is handed out: the people who have its bundles can study them by hand, and over time its fault types become
known. When that happens, or once a year, a new set with new fault types replaces it, and the old one is published as a
development set (see [`README.md`](README.md)).

## Later

When several engines are scored on the same set and their scores are compared, each one may get its own copy of the set, made
with its own salt: the same fault types, other values and other flows. Bundles that are passed on then help no one else, and a
copy that leaks can be traced to whoever received it.
