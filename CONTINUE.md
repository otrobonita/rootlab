# Continue here

Work that is decided but not started, written so that a person or an agent can pick it up without asking. Remove a section when
it is done.

## Rootplant: make the text readable

**Asked for by the owner on 2026-12-18**, after the same work in Rootgarden. It is a task of its own: nothing of it has to be in
the release of Rootgarden 0.2.

**The problem.** Most text in Rootplant is too small, above all on a 4K or UHD screen. Of the 92 text sizes in
`rootplant/src/ui/styles.css`, most are between `0.65rem` and `0.8rem`, which is 10 to 13 pixels; `0.72rem` alone stands 20
times, and one is `9px`. Whole sentences are that small: `.rp-help-popover` (`0.76rem`), `.rp-help-text` (`0.8rem`),
`.rp-about-modal` and `.rp-help-modal` (`0.83rem`), `.rp-about-privacy` (`0.78rem`), `.rp-cartridge-purpose` and `.rp-name-hint`
(`0.7rem`).

**What the owner wants.**

- What is read as sentences is `1rem`: help, explanations, descriptions, hints, messages.
- Compact tables, lists and charts keep their small text. Larger text makes those harder to read, not easier. In Rootgarden they
  were first made larger, and had to go back.
- Count on a reader with a 4K or UHD screen.
- What is chosen or on is marked in dark green, `#154c03`, not in black. The owner chose it for Rootgarden; ask before it goes
  into Rootplant.

**How Rootgarden does it**, to copy or to share:

- Four named sizes at the top of `rootgarden/src/ui/styles.css`, by what a text is for: `--rg-text`, `--rg-control`, `--rg-dense`
  and `--rg-compact`. If both apps are to share them, `design-system/tokens.css` is the place.
- No fixed base size in pixels, so that `1rem` is what the reader has chosen in the browser. It grows on a window of 2,200 and of
  3,000 pixels.
- The rule `readable-text` in `rootgarden/scripts/check.mjs` refuses a smaller size.

**Watch out for.**

- Rootplant is a panel with parts of fixed size. The print on a knob, a fader or a lamp belongs to the drawing and is not a
  sentence: look at those one by one.
- `rootplant/UI-MAINTENANCE.md` says how a change to the look is made, and `RP-UX-062` in `rootplant/specs/root-plant-spec.md` asks
  for pictures from before and after (`npm run visual`).
- Larger text made three things break in Rootgarden. Look for the same here: an explanation cut off by the part it stands in, a
  window taller than a phone so that its buttons could not be reached, and a tab under another button.

**Done when** no sentence is under `1rem`, the tables and the panel look as compact as before, nothing is cut off at 390, 1440,
2560 and 3840 pixels, and `npm run verify` passes in `rootplant/`.

## Rootgarden: clock yourself

**An idea of the owner, 2026-12-18**, for after the release of Rootgarden 0.2. It is a *could*, not a *should*: let a first-time
reader try what is there before it is built.

**The idea.** Rootgarden is also a training tool. On the start page a second button stands beside the example:

```
OPEN THE EXAMPLE  |  CLOCK YOURSELF
```

A clock starts when the reader begins, and stops when they find the root cause: "Found in 4 min 12 s, with 2 guesses."

**What is there to build on.** A reader can already guess (`RG-022`). `guess()` in `rootgarden/src/ui/app.ts` knows the moment a
guess is right (`cause`, or `nothing_right` when there is nothing to find) and how many guesses it took.

**To think about.**

- Only for those who ask for it. A clock that starts by itself puts pressure on the newcomers that the app wants to welcome.
- The example tells the answer as it goes. The clock needs a test case that the reader has not seen, so decide which one.
- What happens when the reader gives up and shows the key: the clock stops, and says so kindly.
- Nothing is sent or compared with others. A time that is kept in the browser has to be listed in `rootgarden/SECURITY.md`.

## Wrap up Rootgarden 0.2

Written on 2026-12-18, for the release that the owner calls when it is ready ([next-steps.md](specs/next-steps.md)).

1. Merge the branch with the answer key into `main`, and check that both sites show the new serial in About.
2. On the owner's machine: `npm run verify` in `rootgarden`, and `npm run bench` on the reference machine.
3. A first-time reader goes through the example (RG-ACC-009), and a person drags a real folder onto the start page.
4. Finish the release notes. The tag is `v2.4.0`, and not `v0.2.0`: a tag releases all of Rootlab.
5. Attach `rootplant.mjs` and `SHA256SUMS` to the GitHub release: the `/cli` links of the Rootplant site point at the latest one.
6. Publish `rootlab` 2.4.0 to npm. Version 2.3.0 refuses a bundle with a twin, and lacks fixes that the help relies on.
