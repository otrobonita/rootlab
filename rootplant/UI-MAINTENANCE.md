# Maintaining the Rootplant panel UI

How to change, extend and verify the **Field Unit** skeuomorphic panel without breaking its finish, its layout or its
accessibility. This guide is for whoever works on Rootplant next. It describes the finish as accepted on 2026-11-03.
Treat the current panel as the reference: change it deliberately, not by drift.

**Read first, in this order:**

1. [specs/root-plant-spec.md](specs/root-plant-spec.md) §10, especially **§10.7 Physical finish** (`RP-UX-057..069`).
   It is normative. This guide explains how to meet it.
2. [ARCHITECTURE.md](ARCHITECTURE.md), the "Field Unit UI" and "Visual capture harness" rows.

---

## 1. The model in five rules

Everything else in this guide follows from these.

1. **One light, top-left.** Highlights sit on top or left edges, and shadows fall bottom-right. This holds for every
   control, lens, screw and gloss. A component lit from another direction is the most visible skeuomorphic defect, and
   the first thing to check.
2. **All depth lives in `:root` tokens.** Shadows, bevels, glows, insets and textures are custom properties in the
   `:root` block of `src/ui/styles.css`. Component rules use `var(--rp-…)`, never a literal `box-shadow` or
   `text-shadow` value. `tests/key-styles.test.ts` fails on a literal.
3. **The finish never moves layout.** Depth is painted (shadows, gradients, pseudo-elements, transforms), never built
   from margins, padding or border widths. Pressing uses `transform: translateY(…)`, never `top`, `margin` or
   `padding`. If you change a border width, the layout below it moves (this happened once: §8.1).
4. **States change light, not geometry.** Hover adds light, pressed inverts the shadow and moves the key 1–2 px by
   transform, latched holds the pressed look, and disabled is *unpowered* (flat and desaturated, not only faded).
5. **Verify against Rootplant itself.** Screenshots are compared with Rootplant's own earlier screenshots, never with
   inspirational images (`RP-UX-062`). A pixel diff against someone else's design measures only the difference in
   designs.

---

## 2. Where things live

| What | Where | Notes |
|---|---|---|
| All styling | `src/ui/styles.css` | One file. `:root` holds every token. Each component section starts with a `/* … */` header that names its requirement IDs |
| Key recipes (all buttons, selects, pips, toggles, safety cover) | `styles.css`, the block starting `/* Physical keys` | The rest, pressed, latched and unpowered rules for every key are kept together here on purpose, so they can be audited in one place |
| Knob drawing | `src/ui/controls.ts`: `KNOB_SIZE`, `KNOB_GEOMETRY`, `MAJOR_TICKS`, `ensureKnobDefs()`, `knobRotor()`, `buildKnobSvg()`, `createRotaryKnob()` | SVG built in TypeScript. The colors are `--rp-knob-*` tokens. The layer styles are in `styles.css` under `/* Knob layers` |
| Knob grabbed state | `controls.ts`: `grabbedKnobLabel`, `KNOB_GRABBING_CLASS` | Module-level, because the dial element is replaced on every value change (§4.1) |
| Fader | `controls.ts` (`createDualFader`, the `makeHandle` closure); `styles.css` `/* Dual Fader` | The track's slot is `.rp-fader-track::before`. Pointer drag: pressing the cap or the track sets the value from the pointer, and `pointermove` on `document` follows it. The track rectangle is read once at press time, because re-rendering replaces the track. Cap states (Q16): `grabbedFaderLabel` and `FADER_GRABBING_CLASS` work like the knob's, so the held cap stays `.is-grabbed` through every rebuild; nothing is grabbed in Auto. The pressed look adds `--rp-press-depth` to the cap's own `translateY(50%)` positioning, as `translateY(calc(50% + …))`; never replace that transform outright, or the cap jumps. Tokens: `--rp-elev-cap`, `-cap-hover`, `-cap-grabbed`. Tests: `tests/fader-states.test.ts` |
| UI sounds | `src/ui/sound.ts`. `main.ts` calls `installSoundUnlock()` and `installButtonSounds()`; `controls.ts` calls `playDetent()`, `playClick()` and `playSwoosh()` | Web Audio, no files and no dependencies. Every call is a silent no-op without `AudioContext` (tests, old browsers). Volume is fixed at `SOUND_VOLUME` (0.2), and there is deliberately no off switch (§4.7) |
| Status lights | `styles.css` `/* Status LED` and `/* Validation Indicator Lamps` | One shared lens rule, colored per light through `--led-hi`, `--led` and `--led-lo` |
| CRT (causal timeline) | `src/ui/scope.ts` (drawing); `styles.css` `/* Dark Oscilloscope Preview` | Scanlines are `::before` and the glass is `::after`, both `pointer-events: none` |
| Inspector, Traces tab | `src/ui/inspector.ts` (tabs, trace keys, card), `trace-graph-data.ts` (reads the generated traces; trace choice, shape values, texts), `trace-graph-scene.ts` (WebGL drawing); `styles.css` `/* Inspector` and `/* Trace graphs in the Inspector` | The graphs are computed from the generated dataset, so do not hand-set a shape value: change the scale in `trace-graph-data.ts` and in `RP-UX-071` together. The graph screens are not CRTs: no scanlines or glass over them, only `--rp-inset-bay` on `::after`, so the colours stay as calculated. The global reduced-motion block does not reach WebGL; the Inspector passes `animate: false` instead (`RP-UX-071`) |
| Tests for the finish | `tests/knob-structure.test.ts`, `tests/key-styles.test.ts` | Stylesheet lint plus knob structure. `tests/ui-a11y.test.ts` covers behavior and axe |
| Screenshot harness | `scripts/visual-capture.mjs`, run as `npm run visual` | Dev only, not part of `npm test`. Output in `specs/ui-polish/captures/` (gitignored) |

---

## 3. Token catalogue

Defined in `:root` in `src/ui/styles.css`. Reuse these before you add one. A new token needs a comment saying what it
is for.

| Group | Tokens | Use |
|---|---|---|
| Light model | `--rp-shadow-rgb` (warm graphite, from `--rp-ink`), `--rp-highlight-rgb` (warm white) | Build new shadows as `rgb(var(--rp-shadow-rgb) / 0.3)`. Avoid pure black on the bone plate. Dark surfaces (CRT, graphite keys) may use `rgb(0 0 0 / …)` |
| Keys | `--rp-key-low`, `--rp-key-pressed`, `--rp-key-raised-dark`, `--rp-key-pressed-dark`, `--rp-key-flat` | Light keys rest on `-low` and press to `-pressed`. Orange and graphite keys rest on `-raised-dark` and press to `-pressed-dark`. Disabled keys are `-flat` |
| Key motion | `--rp-press-depth` (1px), `--rp-press-depth-deep` (2px), `--rp-press-ms` (70ms), `--rp-release-ms` (110ms) | The press is fast and the release a little slower. The CSS transition takes its duration from the state being entered |
| Surfaces | `--rp-elev-chassis`, `--rp-elev-module`, `--rp-elev-plate`, `--rp-elev-popover`, `--rp-elev-modal`, `--rp-bevel-engraved`, `--rp-tex-powder`, `--rp-screw` | `--rp-tex-powder` is a deterministic SVG noise data URI. Layer it first in a `background` list |
| Text | `--rp-text-engraved` (wordmark), `--rp-text-silkscreen` (labels on the plate), `--rp-text-on-dark`, `--rp-text-on-hazard` | `text-shadow` values |
| Fader | `--rp-elev-cap`, `--rp-inset-track`, `--rp-inset-slot` | |
| Lights | `--rp-glow-led-lit`, `--rp-glow-lamp-pass`, `--rp-glow-lamp-warn`, `--rp-glow-lamp-fail`, `--rp-led-unlit`, `--rp-lever-off`, `--rp-lever-on` | A lit glow is two layers: a tight bloom and a wide halo |
| CRT | `--rp-inset-bay`, `--rp-crt-scanlines`, `--rp-crt-glass`, `--rp-phosphor-green`, `-orange`, `-amber`, `-red` | The phosphor tokens are `filter: drop-shadow(…)` values for SVG strokes |
| Knob | `--rp-knob-contact`, `-tick-major`, `-tick-minor`, `-edge`, `-skirt-hi`/`-skirt`/`-skirt-lo`, `-knurl-hi`/`-knurl`/`-knurl-lo`, `-groove`, `-face-hi`/`-face`/`-face-lo`, `-rim`, `-paint` | Colors only. Gradient stops read them through `style="stop-color: var(…)"` |
| Palette (pre-polish) | `--rp-chassis`, `--rp-plate`, `--rp-plate-hi`, `--rp-border*`, `--rp-ink*`, `--rp-knob`, `--rp-orange*`, `--rp-crt-*`, `--rp-surface`, fonts | The Field Unit identity (`RP-UX-004`). Don't change it without an owner decision |

**The four-layer rule.** Every key recipe has exactly four comma-separated shadow layers: bevel highlight, bevel shade,
contact, ambient. Pressed and flat recipes keep zero-size placeholder layers (`0 0 0 rgb(… / 0)`). `box-shadow`
transitions only interpolate between lists of equal length; otherwise the change jumps. The test *"gives every key
recipe four layers"* enforces this, and it splits on top-level commas. So write colors as `rgb(r g b / a)` (space and
slash syntax), never `rgba(r, g, b, a)` inside a recipe.

---

## 4. Recipes

### 4.1 The knob (`createRotaryKnob`, `buildKnobSvg`)

The knob reads as a machined graphite control: a printed scale, a fluted skirt, a slightly domed face and a pointer
painted into a groove. Its layers, bottom to top (geometry in CSS px from the center at 31, 31; the numbers live in
`KNOB_GEOMETRY`):

| Layer | Turns with the value? | Drawing |
|---|---|---|
| Contact shadow | no | Radial gradient under the knob, offset down and right. No `filter`, because there are several knobs |
| Scale | no | 11 ticks: 3 majors 2 px wide (min, mid, max), 8 minors 1 px |
| Skirt | only its index mark | Linear gradient top-left to bottom-right with a 1 px dark edge. Spun metal's sheen follows the light, so only the mark turns |
| Knurl | the flutes, not their base | A fixed lit ring under a turning ring of 24 grooves |
| Face | no | Radial gradient off-center toward the top-left, a 1 px dark chamfer |
| Pointer | yes | Paint over a wider dark groove, so a little groove shows on each side |
| Rim light | no | 1 px strokes on the face and the skirt, lit on the top-left arc only |
| Specular | no | A soft white ellipse up and left of the center, over the pointer |

Review questions for a change to the knob: does the highlight stay put from min to max; do the flutes read as flutes
at DPR 1, not as a blur; is the pointer readable at a glance, stronger than the ticks; and do all knobs still look like
one family, at the height of the fader caps and keys?

Facts you must know before you touch it:

- **The dial is rebuilt on every value change.** The whole panel re-renders, and the old dial element is gone. So:
  - Value changes cannot be animated (`RP-UX-067`). Do not add `transition` to rotor transforms or needle attributes.
  - Any state that must survive a drag (grabbed) lives outside the element: `grabbedKnobLabel`, keyed by the knob's
    label, is re-applied as `.is-grabbed` when the knob is rebuilt. The drag listeners sit on `document` for the same
    reason. Knob labels must therefore stay unique.
- **1 SVG unit = 1 CSS pixel.** `viewBox="0 0 62 62"` at 62×62 px, center at (31, 31). Keep the geometry in
  `KNOB_GEOMETRY`, in whole or half pixels. A 1 px stroke sits on a half-pixel radius, which is why the skirt is drawn
  at `skirt - 0.5`.
- **Fixed light, rotating body (`RP-UX-063`).** Two rotors, both at the value angle:
  - `.rp-knob-body` sits under the face and holds the flutes and the skirt index mark.
  - `.rp-knob-pointer` sits on the face and holds the pointer groove and paint.
  - Everything that depends on light stays outside every rotor: the contact shadow, scale, skirt shading, knurl base,
    face, rims and specular.

  Draw rotating parts pointing at 12 o'clock and let `knobRotor()` turn them. A new layer that depends on light must
  never go inside a rotor.
- **Shared gradients (`RP-UX-065`).** `ensureKnobDefs()` adds one hidden `<svg id="rp-knob-defs">` to `document.body`
  on first use. To add a gradient:
  1. Add it there with an id `rp-knob-g-<name>`, its stops reading `--rp-knob-*` tokens.
  2. Reference it from CSS as `url(#rp-knob-g-<name>)`.

  The panel-level test checks that every `url(#…)` in the stylesheet exists exactly once. Never put `display: none` on
  the holder, because some engines skip gradients inside an undisplayed SVG.
- **A gradient can't vary per knob.** Hover and grabbed need stronger light on one knob. So the shared gradient peaks
  at the strongest state, and the layer's CSS `opacity` scales it down at rest:
  - The rim stop is 0.70, with face rim opacity 0.5 at rest (35% effective) and 1 on hover.
  - The contact stop is 0.55, with opacity 0.91 at rest and 1 when grabbed.

  Keep the products when you retune: if you change a stop, change the resting opacity with it, or the resting look
  shifts.
- **States (`RP-UX-066`)** change light only: hover (rim), grabbed (rim, contact shadow 1 px closer, specular 45%,
  `html.rp-knob-grabbing` cursor) and focus (the shared outline, kept round by `border-radius: 50%`).
- **Contrast (`RP-UX-069`).** The pointer paint against the face's lightest point, and the ticks against the plate,
  must each reach at least 3:1. Recheck this whenever you change the face or tick colors.

To add a layer to the knob:

1. Decide whether it turns with the value. That decides whether it goes in a rotor.
2. Add its geometry to `KNOB_GEOMETRY`.
3. Draw it in `buildKnobSvg()` in the right z-order: contact, scale, skirt, skirt rim, knurl base, body rotor, face,
   face rim, pointer rotor, specular.
4. Style it in the `/* Knob layers` block with tokens.
5. Add its class to the `FIXED` or `ROTATING` list in `tests/knob-structure.test.ts`.

### 4.2 A new key or button

1. Give it its base style (font, padding, fill, border) in its own section.
2. Add its selector to the `/* Physical keys` block:
   - **Resting:** the `--rp-key-low` group, or the `--rp-key-raised-dark` group for an orange or graphite action key.
   - **Transition:** the transition group.
   - **Pressed:** the `:active` group (`:active:not(:disabled)` if it can be disabled), with `--rp-press-depth` or
     `-deep`.
   - **Latched**, if it has a selected or on state: the latched group.
   - **Disabled**, if it can be disabled: the unpowered group.
3. Add it to `KEYS` in `tests/key-styles.test.ts`, and to the latched or disabled lists if they apply.
4. Keep its fill colors in its own section. Latched and unpowered change light, not fill, so contrast stays as audited.

### 4.3 A new indicator light

Use the lens rule. Give the element `border-radius: 50%`, a 1 px dark bezel, and add it to the selector list that sets
the lens `radial-gradient` (`.rp-status-led-dot, .rp-val-bulb`). Then set per state:

- **Lit:** `--led-hi` (near white), `--led` (the LED color) and `--led-lo` (a darker rim), plus a two-layer glow
  token.
- **Unlit:** a dark lens tinted in the LED's own color, not grey, plus `--rp-led-unlit`.

The meaning of a light must also be stated in text (`RP-UX-028`, `RP-UX-042`).

### 4.4 A new dark display

Match the CRT:
- **Bezel:** keep the existing 2 px border *width* (change only its style and color) and add `--rp-inset-bay`.
- **Surface:** add `position: relative`, `::before` scanlines and `::after` glass, both `pointer-events: none` with
  `border-radius: inherit`.
- **Traces:** glow them with `--rp-phosphor-*` filters.

Do not put anything focusable inside a display with `overflow: hidden`: the focus ring would be clipped.

### 4.5 A new panel surface

Layer `--rp-tex-powder` first in its `background`. Raise it with an `--rp-elev-*` token, or engrave it with
`--rp-bevel-engraved`. Labels painted on the plate get `--rp-text-silkscreen`.

### 4.6 Decorative text (taglines, quotes)

Text that decorates rather than informs, like the quote above Validation Lights, is set as a tagline:
- **Right-aligned**, in the label face (`--rp-font-label`), upright. Only upright Barlow Condensed is loaded.
- **Silver ink** (`--rp-ink-silver`), with a sheen from `--rp-silver-hi` to `--rp-silver-lo` that repeats per line
  (`background-size` = the line height, `background-clip: text`).
- **Silk-screened with `--rp-silkscreen-drop`**, not `--rp-text-silkscreen`: a `text-shadow` paints over gradient
  text.

Its silver sits near 3:1 on the plate on purpose, so it reads as decoration. Never use this style for anything
a user must read to work the panel.

### 4.7 Sound for a new control

Sound belongs to the same physical model as the finish: a sound for each kind of contact, never decoration.

- **Stepping a value** (knob, detent) plays `playDetent()`. During a drag, play it once per step that changes the
  value, never once per pointer event (see the knob's drag handler). Keyboard steps and pip clicks currently play on
  every press, even when the value is already at its limit.
- **Latching a key** (toggle, radio key) plays `playClick()`.
- **Push buttons** get `playThunk()` automatically through `installButtonSounds()`; don't add a second sound to them.
- **Sliding a part** (a fader's cap, a sheet or a drawer) calls `playSwoosh()` on every movement. The sound starts once, lasts
  as long as the part moves, and fades with a falling pitch about 0.1 s after the last call, or at once on `stopSwoosh()`. It
  is silent while the cap is held at a stop. To retune it, render `buildSwoosh()` in an `OfflineAudioContext` and measure it.
  It sustains below its first peak and fades in about 0.36 s, so don't raise either.

Import from `./sound`, and never create an `AudioContext` elsewhere. Sound must never be the only feedback: every
change still shows as text and light (`RP-UX-042`). `installButtonSounds()` runs in `main.ts`, so a panel embedded
through `mountRootplant()` without `main.ts` gets control sounds but no push-button thunk.

**No off switch, by decision** (spec Q17, 2026-11-03). The sounds stand in for the physical feedback a real control
would give, like the click of a mouse button, which you can't switch off either. Anyone who wants silence mutes the
system. That decision only holds while every sound stays discreet, so:

- Keep new sounds as short and quiet as the existing ones, played through the shared `master` gain at
  `SOUND_VOLUME`. Never raise the volume for a single sound.
- Sound marks a physical contact, never an event or a notification. No sound for "done", errors or messages.
- Don't add a mute toggle or a stored sound preference. If a sound ever seems to need one, it is too loud or too
  frequent: fix the sound, or take it to the owner as a new decision.

---

## 5. Hard constraints

- **Identity:** keep the Field Unit palette and type (`RP-UX-004`), and keep it original. Use generic hardware
  anatomy, and never imitate a specific product, plugin or instrument (`RP-UX-003`). No third-party brand colors, type or branding
  (`RP-UX-001`).
- **Stack:** vanilla TypeScript, Vite and one stylesheet. Do not add React, Tailwind, a component library or a runtime
  dependency for styling. The only polish dependencies are the dev-only `playwright`, `pixelmatch` and `pngjs`.
  `three` is a runtime dependency for the trace graphs in the Inspector only (`RP-UX-071`). Import it only from
  `src/ui/trace-graph-scene.ts`, which is loaded on demand, and do not use it for the panel.
- **No external assets:** textures are inline SVG data URIs, so the app works offline (`RP-ARC-004`). Do not commit
  third-party images, and do not diff against them.
- **Accessibility:** WCAG 2.1 Level A is required (`RP-NFR-002`). No value may rely on color or position alone
  (`RP-UX-042`). The focus-visible outline (`2px solid var(--rp-ink)`, offset 2 px) must stay visible above shadows. Orange is the safety accent, not a focus colour, so it must not be used for focus. The CRT's info button uses `--rp-crt-green` instead, because the ink ring cannot be seen on the dark panel.
  Under `prefers-reduced-motion`, the global block in `styles.css` (`/* Respect reduced motion preference`) neutralizes
  every transition and animation with `!important`, wherever in the file a transition is declared. Keep its selector
  covering `*, *::before, *::after`; the test *"still neutralises every transition and animation"* checks this.
- **Behavior is out of scope for a finish change.** If polishing seems to need new behavior (fader drag, for example),
  stop and record it as an open question in the main spec instead of building it inside a style change.

---

## 6. Verification workflow

Run all commands from this folder (`rootplant/`) in PowerShell.

### 6.1 Every change

```powershell
npm test            # 83+ tests on main, including the finish lint and knob structure
npm run typecheck
npm run build
```

### 6.2 Every visual change

Install the browser once:

```powershell
npx playwright install chromium
```

Capture before your change (or check out the previous commit), then after it:

```powershell
npm run visual -- capture before-my-change
# ...make the change...
npm run visual -- capture after-my-change
npm run visual -- diff before-my-change after-my-change
```

Read the diff output like this:

- **`size AxB -> CxD` on any image means the layout moved.** Treat it as a bug unless the change was meant to
  resize something.
- **Pixels changed outside the targeted component** means a side effect. Open the sheet in
  `specs/ui-polish/captures/diff-<a>-vs-<b>/`, where each image shows before, after and the diff.
- **For a change meant to be invisible** (refactors, new tokens with old values), require
  `npm run visual -- diff <a> <b> --expect-zero`.
- **The diff threshold is 0.1, so very subtle changes can show 0.** The grain, faint engraving and silk-screen
  offsets all register as 0 at this threshold. When you change something subtle, measure with threshold 0 in a quick
  script (`pixelmatch(..., { threshold: 0 })`) and check that the maximum channel change is what you expect.
- **Two captures of the same build must diff to zero.** If they don't, the harness or the app has become
  nondeterministic. Fix that first: an animation, random data, a clock, or a non-seeded texture.

What the harness captures (51 images): the panel at 1440×900 at 2× and 1×, and at 1280×800 at 2×; the List View at
390×844 at 3×; 14 component crops at 1× and 2×; every knob dial at 1× and 2×; an 8× macro of the first dial; and the
first dial at rest, hover, grabbed and focus. It does **not** capture pressed keys, modals, or the off, warn and fail
lights. Check those by hand, or with a throwaway specimen page that links the real `styles.css` (that is how the light
states were reviewed).

### 6.3 Layout guard (before you merge a finish change)

The strongest check is element geometry against the last accepted build:

1. Check out the accepted commit into a temporary worktree.
2. Serve both trees with Vite.
3. In Chromium, add `*, *::before, *::after { transform: none !important; transition: none !important; }` to both,
   so deliberate press offsets are ignored.
4. Compare `getBoundingClientRect()` of every HTML element under `#app` at 1440, 1280 and 390 px.

The expected result is 0 moved elements. Step 12 did this against `9451a59` (367 elements, 0 moved). The procedure and
its traps are in §8.

### 6.4 Review checklist

Before calling a visual change done, check:

- [ ] Light from the top-left on every touched component (highlight top or left, shadow bottom-right).
- [ ] 1 px lines crisp at DPR 1 and 2: whole-pixel sizes, half-pixel radii for 1 px SVG strokes.
- [ ] No layout shift (§6.2 sizes, §6.3 guard).
- [ ] Pressed, latched, hover and disabled states still distinct, and press by transform only.
- [ ] Text still centered in keys, and contrast unchanged (latched and unpowered must not change fills).
- [ ] Focus ring visible and not clipped by an `overflow` ancestor.
- [ ] No gradient banding on large dark areas (stretch the contrast of a crop 8× to look).
- [ ] Reduced motion still neutralizes the new motion.
- [ ] For the knob: the highlight stays put from min to max, the flutes read at DPR 1, the pointer is clearly stronger
      than the ticks, and all knobs stay one family.
- [ ] `npm test`, `npm run typecheck` and `npm run build` pass.

---

## 7. Commits and records

- Commit conventions:
  - Atomic commits, one logical change per commit, `<type>(rootplant): <imperative, lower case>`.
  - Inspect the staged list for `.env*`, `.vercel/` and capture files before every commit.
  - Push and deploy only when the owner asks.
- Split harness changes (`chore`) from UI changes (`feat`).
- Put what you verified in the commit body: the capture diff result, the test count, and anything not verified.
- A new or changed visual requirement goes into `specs/root-plant-spec.md` §10.7 with the next free `RP-UX-` number.
  IDs are never reused.
- Record a lasting visual decision in the spec's decision log, and an open question in its §13.

---

## 8. Known pitfalls (learned the hard way)

### 8.1 Layout and rendering

- **Changing a border width moves everything below it.** The CRT went from a 2 px `inset` border to 1 px solid, and
  the whole panel below shifted 2 px. Change border *style and color*, never width. `tests/key-styles.test.ts` pins
  the CRT border at 2 px.
- **`offsetLeft`/`offsetTop` lie after a finish change.** A `transform`, `filter` or `position: relative` on an
  ancestor makes it the containing block, and summed offsets then skip its border. A layout check built that way
  reports false moves. Measure with `getBoundingClientRect()` under the transform-neutralizing style instead (§6.3).

### 8.2 Screenshot harness

- **Clipped screenshots only cover the viewport.** The first knob sits below the fold at 1440×900. Scroll the element
  into view, then measure, then shoot, every time. Tabbing scrolls the page.
- **Mouse focus shows no focus ring.** After clicking a control, `:focus-visible` is off. To capture the ring, press
  `Tab` then `Shift+Tab` back. The harness throws if the dial isn't keyboard-focused.
- **Holding the mouse down on a real key can trigger it.** A press becomes a click if the pointer is released on the
  same element. Move the pointer away before releasing. The owner has declined harness changes that hold keys down, so
  pressed states are checked by hand.

### 8.3 Tooling on Windows

- **The layout guard's worktree.** It needs the dependencies:
  - Link them in with a junction (`New-Item -ItemType Junction`, or `mklink /J`). Vite then resolves them to their real
    path, so allow both trees in `server.fs.allow`. Otherwise the baseline loads without fonts, and every element
    "moves".
  - When you clean up, **remove the junction first** (`cmd /c rmdir <junction>`, which removes only the link), and
    check that the real `node_modules` is intact before you delete the worktree.
- **Node-environment tests.** `tests/key-styles.test.ts` reads the stylesheet through `import.meta.url`, so it runs
  under `// @vitest-environment node`. jsdom gives a non-file URL.

### 8.4 Code

- **Never lose an unrelated file.** This working copy has carried other sessions' uncommitted specs. Stage only your
  own files by path, never `git add -A`.

---

## 9. Open items

- **Pressed states** have never been screenshotted. They are covered only by the stylesheet lint and a hand check.
- **Modals** (About, Help, Trace Garden) and **Firefox** are not covered by the harness. Safari can't be tested on
  Windows.
