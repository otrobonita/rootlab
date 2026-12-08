// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDualFader, type DualFaderConfig } from '../src/ui/controls.ts';

// Fader cap states (spec Q16, RP-UX-058): the cap looks pressed while it is held, even though the
// whole fader is rebuilt on every value change during the drag.

function fader(overrides: Partial<DualFaderConfig> = {}): HTMLElement {
  return createDualFader({
    minVal: 10,
    maxVal: 12,
    rangeMin: 3,
    rangeMax: 30,
    templateMinRequired: 10,
    onChange: () => undefined,
    ...overrides,
  });
}

const caps = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.rp-fader-cap')];
const grabbed = (root: HTMLElement) => caps(root).map((c) => c.classList.contains('is-grabbed'));
const press = (root: HTMLElement, index: number) =>
  root
    .querySelectorAll('.rp-fader-track')
    [index].dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientY: 50, bubbles: true, cancelable: true }));

afterEach(() => {
  document.dispatchEvent(new MouseEvent('pointerup'));
  document.body.innerHTML = '';
});

describe('Fader cap states (RP-UX-058, Q16)', () => {
  it('holds the pressed cap grabbed through rebuilds, and only that cap, until release', () => {
    let current = fader();
    document.body.appendChild(current);

    press(current, 1); // the Max handle
    expect(grabbed(current)).toEqual([false, true]);
    expect(document.documentElement.classList.contains('rp-fader-grabbing')).toBe(true);

    // A value change rebuilds the fader; the new Max cap must still be grabbed, the Min cap not.
    const rebuilt = fader({ maxVal: 14 });
    current.replaceWith(rebuilt);
    current = rebuilt;
    expect(grabbed(current)).toEqual([false, true]);

    document.dispatchEvent(new MouseEvent('pointerup'));
    expect(grabbed(current)).toEqual([false, false]);
    expect(document.documentElement.classList.contains('rp-fader-grabbing')).toBe(false);
    expect(grabbed(fader())).toEqual([false, false]);
  });

  it('never looks held in Auto, where the handles write nothing', () => {
    const auto = fader({ auto: true });
    document.body.appendChild(auto);
    press(auto, 0);
    expect(grabbed(auto)).toEqual([false, false]);
    expect(document.documentElement.classList.contains('rp-fader-grabbing')).toBe(false);
  });

  it('keeps slider semantics on the cap', () => {
    const [min, max] = caps(fader());
    expect(min.getAttribute('role')).toBe('slider');
    expect(max.getAttribute('aria-valuenow')).toBe('12');
    expect(max.getAttribute('aria-valuetext')).toBe('12 spans');
  });
});

describe('Fader cap stylesheet (RP-UX-057, RP-UX-058)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/ui/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const ruleFor = (selector: string) =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1].split(',').map((s) => s.trim()).includes(selector))
      .map((m) => m[2])
      .join('\n');

  it('presses the grabbed cap down without moving its layout box', () => {
    for (const sel of ['.rp-fader-cap.is-grabbed', '.rp-fader-cap:active']) {
      const body = ruleFor(sel);
      expect(body, sel).toMatch(/box-shadow:\s*var\(--rp-elev-cap-grabbed\)/);
      // Adds the shared press depth on top of the cap's own translateY(50%) positioning.
      expect(body, sel).toMatch(/transform:\s*translateY\(calc\(50% \+ var\(--rp-press-depth\)\)\)/);
      expect(body, sel).not.toMatch(/\b(margin|padding|top|bottom|height|border-width)\s*:/);
    }
  });

  it('gives every cap recipe four layers, so its shadow transitions interpolate', () => {
    const root = ruleFor(':root');
    for (const name of ['--rp-elev-cap', '--rp-elev-cap-hover', '--rp-elev-cap-grabbed']) {
      const value = new RegExp(`${name}:([^;]+);`).exec(root)?.[1];
      expect(value, name).toBeDefined();
      expect(value!.split(',').length, name).toBe(4);
    }
  });
});
