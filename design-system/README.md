# Rootlab Field Unit Design System

Shared visual language, design tokens, and hardware-panel primitives for **Rootlab** tools (**Rootplant** and **ROOTPROOF**).

## Five Core Rules

1. **One light, top-left.** Highlights sit on top and left edges; shadows fall bottom-right.
2. **All depth lives in `:root` tokens.** Components reference `var(--rp-*)` tokens from `tokens.css`, never literal `box-shadow` or `text-shadow` values.
3. **Finish never moves layout.** Depth is painted via shadows, gradients, and `transform: translateY(...)`, never margins, padding, or border widths.
4. **States change light, not geometry.** Hover adds light, active inverts the shadow and translates `1px–2px`, latched holds the pressed state, and disabled is unpowered (`--rp-key-flat` + desaturated).
5. **Zero external network requests.** Typography (`Barlow Condensed`, `IBM Plex Mono`) and textures (`textures/powder.svg`) are bundled locally for strict CSP environments.

## Files

- `tokens.css` — Canonical `:root` palette, typography, light model, elevations, four-layer key recipes, LED glows, and CRT bay tokens.
- `field-unit.css` — Reusable hardware chassis, engraved topbar, module bay, detented selector tray, physical key, status LED, and recessed CRT bay classes.
- `textures/powder.svg` — Deterministic SVG powder-coat noise texture.
