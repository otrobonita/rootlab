// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ABOUT_HIDDEN_STORAGE_KEY } from '../src/ui/about-modal.ts';
import { mountRootplant, type RootplantAppInstance } from '../src/ui/app.ts';
import { createRotaryKnob, type RotaryKnobConfig } from '../src/ui/controls.ts';

// Knob structure (UI-MAINTENANCE.md §4.1): fixed light, rotating body, 1:1 pixel grid.

function knob(overrides: Partial<RotaryKnobConfig> = {}): HTMLElement {
  return createRotaryKnob({
    label: 'Blast radius',
    min: 0,
    max: 1,
    step: 0.05,
    fineStep: 0.01,
    value: 0.5,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    onChange: () => undefined,
    ...overrides,
  });
}

function rotation(el: Element | null): number {
  const match = /^rotate\((-?[\d.]+) 31 31\)$/.exec(el?.getAttribute('transform') ?? '');
  expect(match, `rotate transform on ${el?.getAttribute('class')}`).not.toBeNull();
  return Number(match![1]);
}

const ROTORS = 'g.rp-knob-body, g.rp-knob-pointer';
const ROTATING = ['.rp-knob-knurl', '.rp-knob-index', '.rp-knob-needle', '.rp-knob-pointer-groove'];
const FIXED = [
  '.rp-knob-contact',
  '.rp-knob-tick',
  '.rp-knob-skirt',
  '.rp-knob-skirt-rim',
  '.rp-knob-knurl-base',
  '.rp-knob-cap',
  '.rp-knob-cap-rim',
  '.rp-knob-specular',
];

describe('Rotary knob structure (RP-UX-063..065)', () => {
  it('draws on a 62-unit viewBox so one SVG unit is one CSS pixel', () => {
    const svg = knob().querySelector('svg.rp-knob-svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 62 62');
  });

  it('puts flutes, index and pointer in rotors, and every light layer outside them', () => {
    const el = knob();
    for (const sel of ROTATING) {
      expect(el.querySelector(sel)?.closest(ROTORS), sel).not.toBeNull();
    }
    for (const sel of FIXED) {
      const layer = el.querySelector(sel);
      expect(layer, sel).not.toBeNull();
      expect(layer!.closest('g[transform]'), sel).toBeNull();
    }
    expect(el.querySelectorAll('.rp-knob-scale .rp-knob-tick').length).toBe(11);
    expect(el.querySelectorAll('.rp-knob-tick.is-major').length).toBe(3);
  });

  it('turns every rotor to the same angle: -135, 0 and +135 degrees at min, mid and max', () => {
    for (const [value, angle] of [
      [0, -135],
      [0.5, 0],
      [1, 135],
    ]) {
      const rotors = [...knob({ value }).querySelectorAll(ROTORS)];
      expect(rotors.length).toBe(2);
      for (const rotor of rotors) expect(rotation(rotor)).toBe(angle);
    }
  });

  it('keeps every fixed layer identical whatever the value', () => {
    const fixedMarkup = (value: number) => {
      const svg = knob({ value }).querySelector('svg')!.cloneNode(true) as SVGSVGElement;
      svg.querySelectorAll('g[transform]').forEach((rotor) => rotor.remove());
      return svg.outerHTML;
    };
    expect(fixedMarkup(0)).toBe(fixedMarkup(1));
  });

  it('defines the knob gradients once per document, however many knobs render', () => {
    knob();
    knob({ value: 0 });
    knob({ value: 1 });
    expect(document.querySelectorAll('#rp-knob-defs').length).toBe(1);
    for (const id of ['contact', 'skirt', 'knurl', 'face', 'rim', 'specular']) {
      expect(document.getElementById(`rp-knob-g-${id}`), id).not.toBeNull();
    }
  });

  it('marks the dial grabbed for the whole drag, even when it is rebuilt mid-drag (RP-UX-066)', () => {
    const first = knob({ label: 'Noise' });
    const other = knob({ label: 'Blast radius' });
    document.body.append(first, other);
    try {
      first
        .querySelector('.rp-knob-dial')!
        .dispatchEvent(new MouseEvent('pointerdown', { clientY: 100, bubbles: true }));
      expect(first.querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(true);
      expect(document.documentElement.classList.contains('rp-knob-grabbing')).toBe(true);

      // A value change rebuilds the knob: the new dial for the same control stays grabbed.
      const rebuilt = knob({ label: 'Noise', value: 0.6 });
      first.replaceWith(rebuilt);
      expect(rebuilt.querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(true);
      expect(knob({ label: 'Seed' }).querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(false);
      expect(other.querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(false);

      document.dispatchEvent(new MouseEvent('pointerup'));
      expect(rebuilt.querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(false);
      expect(document.documentElement.classList.contains('rp-knob-grabbing')).toBe(false);
      expect(knob({ label: 'Noise' }).querySelector('.rp-knob-dial')!.classList.contains('is-grabbed')).toBe(false);
    } finally {
      document.querySelectorAll('.rp-knob-control').forEach((el) => el.remove());
    }
  });

  it('keeps slider semantics on the dial', () => {
    const dial = knob({ value: 0.3 }).querySelector('.rp-knob-dial')!;
    expect(dial.getAttribute('role')).toBe('slider');
    expect(dial.getAttribute('aria-valuenow')).toBe('0.3');
    expect(dial.getAttribute('aria-valuetext')).toBe('30%');
  });
});

// Panel level (RP-UX-065): the knobs inside a mounted panel share one gradient block, and every
// gradient the stylesheet points at exists, across re-renders and a second mounted panel.
describe('Knob gradients in a mounted panel (RP-UX-065)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/ui/styles.css'), 'utf8');
  const referencedIds = [...new Set([...css.matchAll(/url\(#([a-z0-9-]+)\)/g)].map((m) => m[1]))];
  const apps: RootplantAppInstance[] = [];

  const mount = (): HTMLElement => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    apps.push(mountRootplant(host, { forceInProcessWorker: true, viewportWidthOverride: 1360, advanced: true }));
    return host;
  };

  afterEach(() => {
    apps.splice(0).forEach((app) => app.dispose());
    document.body.innerHTML = '';
  });

  it('defines every gradient the stylesheet references, once, through re-renders and a second panel', () => {
    window.localStorage.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    expect(referencedIds.length).toBeGreaterThan(0);

    const host = mount();
    const knobCount = host.querySelectorAll('.rp-knob-dial').length;
    expect(knobCount).toBeGreaterThan(0);
    const check = () => {
      expect(document.querySelectorAll('#rp-knob-defs').length).toBe(1);
      for (const id of referencedIds) {
        expect(document.querySelectorAll(`#${id}`).length, `#${id}`).toBe(1);
      }
    };
    check();

    // A value change rebuilds the panel's knobs; nothing may pile up.
    const dial = host.querySelector<HTMLElement>('.rp-knob-dial')!;
    const before = dial.getAttribute('aria-valuenow');
    dial.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(host.querySelector('.rp-knob-dial')!.getAttribute('aria-valuenow')).not.toBe(before);
    expect(host.querySelectorAll('.rp-knob-dial').length).toBe(knobCount);
    check();

    mount();
    check();
  });
});
