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
reader try what is there before it is built. Drafted further the same day; what is under *To decide* is still the owner's call.

**The idea.** Rootgarden is also a training tool. On the start page a second button stands beside the example:

```
OPEN THE EXAMPLE  |  CLOCK YOURSELF
```

A clock starts when the reader begins, and stops when they find the root cause: "Found in 4 min 12 s, with 2 guesses."

**What is there to build on.**

- A reader can already guess (`RG-022`), on a sealed bundle while the key is hidden. `guess()` in `rootgarden/src/ui/app.ts`
  gets the reply, and a reply of kind `cause`, or `nothing_right` when there is nothing to find, is a right guess. After it,
  no more guesses are offered (`canGuess`).
- `guesses` in the same file holds every guess on the open bundle, so the number of guesses is known.
- Showing the key goes through `setKeyVisibleState()`, so the moment the reader gives up is known too.
- The start page builds **Open the example** in `app.ts` (`exampleBtn`, in the box *New here?*). The second button goes beside it.

**How it could work.**

1. **Clock yourself** opens a case that the reader has not seen, with the key hidden and without the tour of the example.
2. A clock shows in the top bar from the moment the case is open.
3. The first right guess stops it, and the result says the time and the number of guesses: "Found in 4 min 12 s, with 2
   guesses." On a case with nothing to find, the right guess is that there is nothing to find.
4. If the reader shows the key first, the clock stops and says so kindly. It is not a failure: the key is how one learns.
5. The time is kept in the browser beside the case, so the reader sees it the next time. A button clears every time that is kept.

**To decide.**

- **Which cases.** The example tells the answer as it goes, so it cannot be clocked. A practice set of about six bundles of
  rising difficulty would serve both, made with fixed seeds and shipped like the example in `rootgarden/public/`. Without it,
  one bundle made for the clock. Each adds to the offline cache: the example alone is 325 KB.
- **Only the cases that come with Rootgarden,** or also a bundle that the reader opens? Rootgarden cannot know whether the
  reader has seen a bundle of their own.
- **Kept in the browser** (`localStorage`), or only until the tab closes (`sessionStorage`)?
- **Time while the tab is hidden:** counted, or paused?

**Watch out for.**

- Only for those who ask for it. A clock that starts by itself puts pressure on the newcomers that the app wants to welcome.
- Nothing is sent or compared with others. A key that the browser keeps goes in the table of `rootgarden/SECURITY.md`, or the
  rule `storage-documented` in `rootgarden/scripts/check.mjs` fails. It holds times only, never anything from a file.
- A held-out set has no key and takes no guess (RG-017). The clock is not offered there, and keeps nothing of it.
- A screen reader that hears every second is no help (RG-021). Only the start and the result are announced.
- Measure with `performance.now()`, not the time of day, and test with a fake clock.

**Done when** the button opens a case with a running clock, the clock stops at the first right guess or when the key is shown,
nothing is timed for a reader who did not press it, the kept times can be cleared, a requirement with the next free number is in
`specs/rootgarden-spec.md`, and `npm run verify` passes in `rootgarden/`.

## Rootgarden: drag the panes

**Asked for by the owner on 2026-12-18**, as draggable containers. A draft: what a drag does is not decided yet (see *To
decide*). It is for after the release of Rootgarden 0.2. Rootplant stays as it is.

**What is there now.** Once something is open, `.rg-workspace` in `rootgarden/src/ui/styles.css` sets three panes side by side:

- the traces;
- the waterfall;
- **Details**, with the tabs Span, Answer key, Tool's answer, Signals and Files.

The columns are fixed at about 26 : 43 : 31, through `--rg-left` and `--rg-right`, and the two side panes are at least `21rem`
and `22rem` wide. The page does not scroll; each pane does. Under `76rem` one pane shows at a time, chosen with buttons
(`setView()`). The panes are built in `rootgarden/src/ui/app.ts` (`traceListSection`, `waterfallSection` and `inspector`).

**What a drag could do.** Two things, which can be built apart:

- **Size.** A handle in each gap between two panes. Dragging it makes one pane wider and its neighbour narrower, and a
  double-click puts the default back. It changes only `--rg-left` and `--rg-right`, so it is the smaller of the two.
- **Move.** Take a pane by its title and put it in another of the three places, and the others make room: Details on the left,
  for example.

What the reader sets is kept, with **Reset the layout** to go back to the default.

**To decide.**

- Size, move, or both.
- Only the three panes, or also the tabs of Details, taken out as a pane of their own.
- Kept in the browser (`localStorage`), or only until the tab closes (`sessionStorage`).

**Watch out for.**

- **A drag needs another way.** Each drag also works with one click (WCAG 2.2, 2.5.7 Dragging Movements) and with the
  keyboard alone (RG-021):
  - a handle is a focusable `separator` with `aria-valuenow`, moved with the arrow keys;
  - a pane moves with a button or a menu, such as "Move to the left".
- **A dropped file must still open.** The chassis takes dropped files: `dragover` and `drop` on `chassis` in `app.ts`. Drag the
  panes with pointer events, not with the browser's own drag and drop (`draggable`), or a dropped pane reaches the file
  handler.
- **Moving keeps what was there.** The order of the keyboard must follow what is seen, so move the elements, not only their
  place on screen. Each pane keeps its scroll and its selection. The trace list draws only the rows that show, and
  `resizeWatch` draws them again when the pane changes size: keep that working.
- **Text stays readable.** Sentences are `1rem` (rule `readable-text`), so a pane keeps a least width. Look at 1440, 2560 and
  3840 pixels.
- **The narrow layout stays.** Under `76rem` there is nothing to drag, and a layout kept from a wide screen must not change it.
- **The key is listed.** A key that the browser keeps goes in the table of `rootgarden/SECURITY.md` (rule
  `storage-documented`). It holds the layout only.

**Done when** the layout can be changed with a mouse, with the keyboard and with one click, it is kept and reset as decided, a
dropped file still opens, nothing is cut off at 1440, 2560 and 3840 pixels, the narrow layout is as before, a requirement with
the next free number is in `specs/rootgarden-spec.md`, and `npm run verify` passes in `rootgarden/`.

## Wrap up Rootgarden 0.2

Written on 2026-12-18, for the release that the owner calls when it is ready ([next-steps.md](specs/next-steps.md)).

1. Merge the branch with the answer key into `main`, and check that both sites show the new serial in About.
2. On the owner's machine: `npm run verify` in `rootgarden`, and `npm run bench` on the reference machine.
3. A first-time reader goes through the example (RG-ACC-009), and a person drags a real folder onto the start page.
4. Finish the release notes. The tag is `v2.4.0`, and not `v0.2.0`: a tag releases all of Rootlab.
5. Attach `rootplant.mjs` and `SHA256SUMS` to the GitHub release: the `/cli` links of the Rootplant site point at the latest one.
6. Publish `rootlab` 2.4.0 to npm. Version 2.3.0 refuses a bundle with a twin, and lacks fixes that the help relies on.
