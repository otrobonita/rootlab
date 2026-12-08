// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Stylesheet lint for the physical keys (UI-MAINTENANCE.md §3 and §4.2). jsdom does not compute
// shadows, so these checks read the CSS text: they pin the rules down, the visual harness judges the look.

const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule {
  selectors: string[];
  body: string;
}

function rules(): Rule[] {
  const out: Rule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.matchAll(re)) {
    out.push({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2] });
  }
  return out;
}

const RULES = rules();
const bodiesFor = (pred: (sel: string) => boolean) =>
  RULES.filter((r) => r.selectors.some(pred)).map((r) => r.body);

const KEYS = [
  '.rp-btn',
  '.rp-link-btn',
  '.rp-info-btn',
  '.rp-radio-btn',
  '.rp-detented-pip',
  '.rp-toggle-btn',
  '.rp-btn-primary',
  '.rp-btn-eject',
  '.rp-safety-cover-btn',
];

describe('Physical keys (RP-UX-057..061)', () => {
  it.each(KEYS)('%s has a pressed rule that moves it with a transform and swaps its shadow', (key) => {
    const pressed = bodiesFor((s) => s.startsWith(`${key}:active`)).join('\n');
    expect(pressed).toMatch(/transform:\s*translateY\(var\(--rp-press-depth/);
    expect(pressed).toMatch(/box-shadow:\s*var\(--rp-key-pressed/);
    expect(pressed).not.toMatch(/\b(margin|padding|top|border-width)\s*:/);
  });

  it.each(['.rp-radio-btn.is-selected', '.rp-detented-pip.is-active', '.rp-toggle-btn.is-on:not(:disabled)'])('%s stays latched down', (sel) => {
    const latched = bodiesFor((s) => s === sel).join('\n');
    expect(latched).toMatch(/box-shadow:\s*var\(--rp-key-pressed/);
    expect(latched).toMatch(/transform:\s*translateY/);
  });

  it.each(['.rp-btn', '.rp-btn-primary', '.rp-btn-eject', '.rp-toggle-btn'])('%s:disabled is unpowered, not only faded', (key) => {
    const disabled = bodiesFor((s) => s === `${key}:disabled`).join('\n');
    expect(disabled).toMatch(/box-shadow:\s*var\(--rp-key-flat\)/);
    expect(disabled).toMatch(/filter:\s*saturate/);
  });

  it('keeps every shadow value in :root tokens', () => {
    const literals = RULES.filter((r) => !r.selectors.includes(':root'))
      .flatMap((r) => r.body.split(';'))
      .filter((decl) => /^\s*(box|text)-shadow\s*:/.test(decl))
      .filter((decl) => !/:\s*(var\(--rp-[a-z0-9-]+\)|none)\s*$/.test(decl.trim()));
    expect(literals).toEqual([]);
  });

  it('gives every key recipe four layers, so shadow transitions interpolate', () => {
    const root = RULES.find((r) => r.selectors.includes(':root'))!.body;
    for (const name of ['low', 'pressed', 'raised-dark', 'pressed-dark', 'flat']) {
      const value = new RegExp(`--rp-key-${name}:([^;]+);`).exec(root)?.[1];
      expect(value, name).toBeDefined();
      // Commas inside rgb() use spaces/slashes here, so top-level commas separate layers.
      expect(value!.split(',').length, name).toBe(4);
    }
  });
});

describe('Stylesheet integrity for the polish (RP-UX-044, RP-UX-057)', () => {
  it('defines every custom property the stylesheet uses', () => {
    const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
    const missing = [...used].filter((name) => !defined.has(name));
    expect(missing).toEqual([]);
  });

  it('still neutralises every transition and animation under prefers-reduced-motion', () => {
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(block).toMatch(/transition-duration:\s*0\.001ms\s*!important/);
    expect(block).toMatch(/animation-duration:\s*0\.001ms\s*!important/);
  });

  it('keeps the CRT screen border 2 px wide, so the polish does not move the layout below it', () => {
    const screen = bodiesFor((s) => s === '.rp-scope-screen').join('\n');
    expect(screen).toMatch(/border:\s*2px\s/);
  });
});
