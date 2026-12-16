import { playClick, playDetent, playSwoosh, stopSwoosh } from './sound';
/**
 * Accessible Skeuomorphic Hardware Controls for Field Unit (RP-UX-010..019, RP-UX-024..030, RP-UX-040..044).
 *
 * Every control exposes strict ARIA semantics (slider, radiogroup, switch), full keyboard navigation
 * (Arrow, Shift+Arrow, Home, End), Enter / double-click numeric entry, vertical pointer/touch drag,
 * and an exact text readout (RP-UX-042).
 */

import type { SectionId, ValidationFinding } from '../core/types.ts';
import { getSectionHelp } from './help.ts';

let controlUidCounter = 0;
function nextControlId(prefix: string): string {
  controlUidCounter += 1;
  return `rp-${prefix}-${controlUidCounter}`;
}

// ---------------------------------------------------------------------------
// Popover Manager & Section Header (RP-UX-024..028)
// ---------------------------------------------------------------------------

export class HelpPopoverManager {
  private activePopover: HTMLElement | null = null;
  private activeTrigger: HTMLButtonElement | null = null;
  private boundDocClick: (ev: MouseEvent) => void;
  private boundKeyDown: (ev: KeyboardEvent) => void;

  constructor(private rootContainer: HTMLElement) {
    this.boundDocClick = (ev: MouseEvent) => {
      if (!this.activePopover || !this.activeTrigger) return;
      const target = ev.target as Node | null;
      if (!target) return;
      if (this.activePopover.contains(target) || this.activeTrigger.contains(target)) {
        return;
      }
      this.close(false);
    };

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.activePopover) {
        ev.preventDefault();
        ev.stopPropagation();
        this.close(true);
      }
    };

    document.addEventListener('click', this.boundDocClick);
    document.addEventListener('keydown', this.boundKeyDown);
  }

  toggle(
    trigger: HTMLButtonElement,
    sectionId: SectionId,
    findings: ValidationFinding[],
  ): void {
    if (this.activeTrigger === trigger && this.activePopover) {
      this.close(true);
      return;
    }

    // Ensure at most one popover is open at a time (RP-UX-025)
    if (this.activePopover) {
      this.close(false);
    }

    const help = getSectionHelp(sectionId);
    const isLit = findings.length === 0;

    const pop = document.createElement('div');
    pop.className = 'rp-help-popover';
    pop.setAttribute('role', 'region');
    pop.setAttribute('aria-label', `${help.title} help`);
    pop.dataset.sectionHelp = sectionId;

    const heading = document.createElement('div');
    heading.className = 'rp-help-popover-title';
    heading.textContent = help.title;

    const body = document.createElement('p');
    body.className = 'rp-help-popover-body';
    body.textContent = help.body;

    const ledNote = document.createElement('div');
    ledNote.className = `rp-help-popover-led ${isLit ? 'is-lit' : 'is-off'}`;
    ledNote.textContent = isLit
      ? 'Status light: LIT — all values in this section are valid.'
      : `Status light: OFF — ${findings.length} validation finding${findings.length === 1 ? '' : 's'} to resolve.`;

    pop.append(heading, body, ledNote);

    if (!isLit) {
      const list = document.createElement('ul');
      list.className = 'rp-help-popover-findings';
      for (const f of findings.slice(0, 4)) {
        const li = document.createElement('li');
        li.textContent = `[${f.ruleId}] ${f.message}`;
        list.appendChild(li);
      }
      pop.appendChild(list);
    }

    // The popover anchors to .rp-section-actions, which is position: relative in styles.css
    const headerActions = trigger.parentElement ?? this.rootContainer;
    headerActions.appendChild(pop);

    trigger.setAttribute('aria-expanded', 'true');
    this.activePopover = pop;
    this.activeTrigger = trigger;
  }

  close(restoreFocus: boolean): void {
    const trigger = this.activeTrigger;
    if (this.activePopover) {
      this.activePopover.remove();
      this.activePopover = null;
    }
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      this.activeTrigger = null;
      if (restoreFocus) {
        trigger.focus();
      }
    }
  }

  dispose(): void {
    this.close(false);
    document.removeEventListener('click', this.boundDocClick);
    document.removeEventListener('keydown', this.boundKeyDown);
  }
}

export function createSectionHeader(params: {
  sectionId: SectionId;
  displayLabel?: string;
  findings: ValidationFinding[];
  popoverManager: HelpPopoverManager;
}): HTMLElement {
  const help = getSectionHelp(params.sectionId);
  const isLit = params.findings.length === 0;

  const header = document.createElement('div');
  header.className = 'rp-section-header';

  const title = document.createElement('h2');
  title.className = 'rp-section-title';
  title.textContent = params.displayLabel ?? help.title.toUpperCase();

  const actions = document.createElement('div');
  actions.className = 'rp-section-actions';

  const ledWrap = document.createElement('span');
  ledWrap.className = `rp-status-led ${isLit ? 'is-lit' : 'is-off'}`;
  ledWrap.dataset.ledState = isLit ? 'lit' : 'off';
  ledWrap.setAttribute(
    'title',
    isLit ? `${help.title}: valid` : `${help.title}: validation finding`,
  );

  const ledDot = document.createElement('span');
  ledDot.className = 'rp-status-led-dot';
  ledDot.setAttribute('aria-hidden', 'true');

  const ledText = document.createElement('span');
  ledText.className = 'rp-status-led-text';
  ledText.textContent = isLit ? 'OK' : 'ERR';

  ledWrap.append(ledDot, ledText);

  const infoBtn = document.createElement('button');
  infoBtn.type = 'button';
  infoBtn.className = 'rp-info-btn';
  infoBtn.setAttribute('aria-label', `Help: ${help.title}`);
  infoBtn.setAttribute('aria-expanded', 'false');
  infoBtn.textContent = 'i';
  infoBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    params.popoverManager.toggle(infoBtn, params.sectionId, params.findings);
  });

  actions.append(ledWrap, infoBtn);
  header.append(title, actions);
  return header;
}

// ---------------------------------------------------------------------------
// Rotary Knob — Continuous Values (RP-UX-010, RP-UX-040..043)
// ---------------------------------------------------------------------------

export interface RotaryKnobConfig {
  label: string;
  min: number;
  max: number;
  step: number;
  fineStep: number;
  value: number;
  formatValue: (val: number) => string;
  parseInput?: (raw: string) => number | null;
  onChange: (nextVal: number) => void;
}

// Knob drawing (UI-MAINTENANCE.md §4.1, RP-UX-063..065).
// One SVG unit is one CSS pixel: the dial is 62x62 px with its center at 31,31.
// Angles run clockwise from 12 o'clock; the sweep is -135..+135 degrees.
// Light comes from the top-left; every gradient is fixed to the screen, never to a rotor.
const KNOB_SIZE = 62;
const KNOB_C = KNOB_SIZE / 2;
const KNOB_GEOMETRY = {
  // L2 printed scale
  majorTickInner: 26,
  majorTickOuter: 30,
  minorTickInner: 27,
  minorTickOuter: 29.5,
  // L4 skirt, L5 knurl ring, L6 top face (outer radii)
  skirt: 24,
  knurlOuter: 21.5,
  knurlInner: 17.5,
  face: 17.5,
  // L4 skirt index mark, L7 pointer
  indexInner: 21.9,
  indexOuter: 23.5,
  pointerInner: 5,
  pointerOuter: 15.5,
  flutes: 24,
};
const MAJOR_TICKS = new Set([0, 5, 10]);

const SVG_NS = 'http://www.w3.org/2000/svg';
const KNOB_DEFS_ID = 'rp-knob-defs';

// The knob being dragged, keyed by label (RP-UX-066). The dial is rebuilt on every value change,
// so the grabbed look is re-applied from here instead of living on one element. While a drag is
// on, <html> carries KNOB_GRABBING_CLASS so the grabbing cursor holds even off the dial.
let grabbedKnobLabel: string | null = null;
const KNOB_GRABBING_CLASS = 'rp-knob-grabbing';

function svgEl<T extends keyof SVGElementTagNameMap>(
  tag: T,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[T] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

const fmt2 = (n: number): string => n.toFixed(2);

type GradientStop = [offset: string, colorVar: string, opacity?: number];

function gradient(
  tag: 'linearGradient' | 'radialGradient',
  id: string,
  attrs: Record<string, string | number>,
  stops: GradientStop[],
): SVGElement {
  const el = svgEl(tag, { id, ...attrs });
  for (const [offset, colorVar, opacity = 1] of stops) {
    // The colour comes from a class in styles.css (.rp-stop-<token>), so no inline style is needed
    el.appendChild(svgEl('stop', { offset, class: `rp-stop-${colorVar.slice(2)}`, 'stop-opacity': opacity }));
  }
  return el;
}

/**
 * Shared knob gradients (RP-UX-065): one hidden <svg> per document, created on first use and reused
 * by every knob on every render. Colors come from the --rp-knob-* tokens in styles.css.
 */
function ensureKnobDefs(): void {
  if (typeof document === 'undefined' || document.getElementById(KNOB_DEFS_ID)) return;
  // Not display:none: some engines skip gradients defined inside an undisplayed SVG.
  const holder = svgEl('svg', {
    id: KNOB_DEFS_ID,
    width: 0,
    height: 0,
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'rp-knob-defs',
  });
  const defs = svgEl('defs', {});
  defs.append(
    // L1 contact shadow: dense under the skirt edge, gone a few pixels out
    gradient('radialGradient', 'rp-knob-g-contact', {}, [
      // Peak strength is the grabbed value; .rp-knob-contact's CSS opacity scales it down at rest.
      ['0', '--rp-knob-contact', 0.55],
      ['0.84', '--rp-knob-contact', 0.42],
      ['1', '--rp-knob-contact', 0],
    ]),
    // L4 skirt and L5 knurl base: machined graphite lit from the top-left
    gradient('linearGradient', 'rp-knob-g-skirt', { x1: 0.15, y1: 0.1, x2: 0.85, y2: 0.95 }, [
      ['0', '--rp-knob-skirt-hi'],
      ['0.45', '--rp-knob-skirt'],
      ['1', '--rp-knob-skirt-lo'],
    ]),
    gradient('linearGradient', 'rp-knob-g-knurl', { x1: 0.15, y1: 0.1, x2: 0.85, y2: 0.95 }, [
      ['0', '--rp-knob-knurl-hi'],
      ['0.5', '--rp-knob-knurl'],
      ['1', '--rp-knob-knurl-lo'],
    ]),
    // L6 top face: slight dome, brightest toward the light
    gradient('radialGradient', 'rp-knob-g-face', { cx: 0.38, cy: 0.32, r: 0.75 }, [
      ['0', '--rp-knob-face-hi'],
      ['0.55', '--rp-knob-face'],
      ['1', '--rp-knob-face-lo'],
    ]),
    // L8 rim light: a full-circle stroke that fades out past the middle, so only the lit edge shows
    gradient('linearGradient', 'rp-knob-g-rim', { x1: 0, y1: 0, x2: 1, y2: 1 }, [
      // Peak strength is the hover value; the rim layers' CSS opacity scales it down at rest.
      ['0', '--rp-knob-rim', 0.7],
      ['0.5', '--rp-knob-rim', 0],
    ]),
    // L9 specular
    gradient('radialGradient', 'rp-knob-g-specular', {}, [
      ['0', '--rp-knob-rim', 0.22],
      ['1', '--rp-knob-rim', 0],
    ]),
  );
  holder.appendChild(defs);
  document.body.appendChild(holder);
}

/** Group rotated about the knob center. Children are drawn pointing at 12 o'clock. */
function knobRotor(className: string, angleDeg: number): SVGGElement {
  return svgEl('g', { class: className, transform: `rotate(${fmt2(angleDeg)} ${KNOB_C} ${KNOB_C})` });
}

const knobCircle = (className: string, r: number, extra: Record<string, string | number> = {}) =>
  svgEl('circle', { class: className, cx: KNOB_C, cy: KNOB_C, r, ...extra });

const radialLine = (className: string, inner: number, outer: number) =>
  svgEl('line', { class: className, x1: KNOB_C, y1: KNOB_C - inner, x2: KNOB_C, y2: KNOB_C - outer });

/**
 * Layers bottom to top (UI-MAINTENANCE.md §4.1). Fixed: contact shadow, scale, skirt, knurl base, face, rims and
 * specular. Rotors, all at the value angle (RP-UX-063): `.rp-knob-body` (flutes, skirt index) under
 * the face and `.rp-knob-pointer` on it.
 */
function buildKnobSvg(angleDeg: number): SVGSVGElement {
  ensureKnobDefs();
  const g = KNOB_GEOMETRY;
  const svg = svgEl('svg', { viewBox: `0 0 ${KNOB_SIZE} ${KNOB_SIZE}`, 'aria-hidden': 'true' });
  svg.classList.add('rp-knob-svg');

  // L1 contact shadow, offset down-right, away from the light
  svg.appendChild(
    svgEl('ellipse', { class: 'rp-knob-contact', cx: KNOB_C + 1.5, cy: KNOB_C + 2.5, rx: 26, ry: 26 }),
  );

  // L2 printed scale: majors at min, mid and max
  const scale = svgEl('g', { class: 'rp-knob-scale' });
  for (let t = 0; t <= 10; t++) {
    const major = MAJOR_TICKS.has(t);
    const a = ((-135 + t * 27 - 90) * Math.PI) / 180;
    const inner = major ? g.majorTickInner : g.minorTickInner;
    const outer = major ? g.majorTickOuter : g.minorTickOuter;
    scale.appendChild(
      svgEl('line', {
        class: major ? 'rp-knob-tick is-major' : 'rp-knob-tick',
        x1: fmt2(KNOB_C + Math.cos(a) * inner),
        y1: fmt2(KNOB_C + Math.sin(a) * inner),
        x2: fmt2(KNOB_C + Math.cos(a) * outer),
        y2: fmt2(KNOB_C + Math.sin(a) * outer),
      }),
    );
  }
  svg.appendChild(scale);

  // L4 skirt (1 px edge stroke drawn inside its outer radius) and L5 knurl base ring
  svg.appendChild(knobCircle('rp-knob-skirt', g.skirt - 0.5));
  svg.appendChild(knobCircle('rp-knob-skirt-rim', g.skirt - 1.5));
  const knurlMid = (g.knurlOuter + g.knurlInner) / 2;
  const knurlWidth = g.knurlOuter - g.knurlInner;
  svg.appendChild(knobCircle('rp-knob-knurl-base', knurlMid, { 'stroke-width': knurlWidth }));

  // Rotating body under the face: flutes and the skirt index mark
  const body = knobRotor('rp-knob-body', angleDeg);
  const period = (2 * Math.PI * knurlMid) / g.flutes;
  body.appendChild(
    knobCircle('rp-knob-knurl', knurlMid, {
      'stroke-width': knurlWidth,
      'stroke-dasharray': `${fmt2(period * 0.43)} ${fmt2(period * 0.57)}`,
    }),
  );
  body.appendChild(radialLine('rp-knob-index', g.indexInner, g.indexOuter));
  svg.appendChild(body);

  // L6 top face with its chamfer edge, then L8 rim light
  svg.appendChild(knobCircle('rp-knob-cap', g.face - 0.5));
  svg.appendChild(knobCircle('rp-knob-cap-rim', g.face - 1.5));

  // L7 pointer on the face: a dark groove with paint in it
  const pointer = knobRotor('rp-knob-pointer', angleDeg);
  pointer.append(
    radialLine('rp-knob-pointer-groove', g.pointerInner, g.pointerOuter),
    radialLine('rp-knob-needle', g.pointerInner, g.pointerOuter),
  );
  svg.appendChild(pointer);

  // L9 specular, over the paint like gloss over the whole face
  svg.appendChild(
    svgEl('ellipse', {
      class: 'rp-knob-specular',
      cx: KNOB_C - 6,
      cy: KNOB_C - 7,
      rx: 7,
      ry: 4.2,
      transform: `rotate(-35 ${KNOB_C - 6} ${KNOB_C - 7})`,
    }),
  );


  return svg;
}

export function createRotaryKnob(cfg: RotaryKnobConfig): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'rp-control rp-knob-control';

  const labelEl = document.createElement('div');
  labelEl.className = 'rp-control-label';
  labelEl.textContent = cfg.label;

  const clamp = (v: number): number => {
    const clamped = Math.max(cfg.min, Math.min(cfg.max, v));
    const decimals = cfg.fineStep < 0.01 ? 3 : cfg.fineStep < 0.1 ? 2 : cfg.fineStep < 1 ? 1 : 0;
    return Number(clamped.toFixed(decimals));
  };

  const valueFraction = Math.max(
    0,
    Math.min(1, (cfg.value - cfg.min) / Math.max(1e-9, cfg.max - cfg.min)),
  );
  // Sweep from -135 deg to +135 deg
  const angleDeg = -135 + valueFraction * 270;

  const dial = document.createElement('div');
  dial.className = 'rp-knob-dial';
  if (grabbedKnobLabel === cfg.label) dial.classList.add('is-grabbed');
  dial.setAttribute('role', 'slider');
  dial.setAttribute('tabindex', '0');
  dial.setAttribute('aria-label', cfg.label);
  dial.setAttribute('aria-valuemin', String(cfg.min));
  dial.setAttribute('aria-valuemax', String(cfg.max));
  dial.setAttribute('aria-valuenow', String(cfg.value));
  dial.setAttribute('aria-valuetext', cfg.formatValue(cfg.value));

  dial.appendChild(buildKnobSvg(angleDeg));

  // Exact value text readout (RP-UX-042)
  const readout = document.createElement('div');
  readout.className = 'rp-control-readout';
  readout.textContent = cfg.formatValue(cfg.value);

  // Inline numeric entry field opened on Enter or double-click (RP-UX-041)
  const editHost = document.createElement('div');
  editHost.className = 'rp-inline-edit-host';

  const openInlineNumericEntry = () => {
    if (editHost.childElementCount > 0) return;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'rp-inline-number-input';
    input.setAttribute('aria-label', `Enter numeric value for ${cfg.label}`);
    input.min = String(cfg.min);
    input.max = String(cfg.max);
    input.step = String(cfg.fineStep);
    input.value = String(cfg.value);

    const commit = () => {
      const parsed = cfg.parseInput ? cfg.parseInput(input.value) : Number(input.value);
      editHost.replaceChildren();
      if (parsed !== null && Number.isFinite(parsed)) {
        cfg.onChange(clamp(parsed));
      }
    };

    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        editHost.replaceChildren();
        dial.focus();
      }
    });
    input.addEventListener('blur', () => {
      if (editHost.contains(input)) {
        commit();
      }
    });

    editHost.appendChild(input);
    input.focus();
    input.select();
  };

  dial.addEventListener('dblclick', () => openInlineNumericEntry());
  readout.addEventListener('dblclick', () => openInlineNumericEntry());

  dial.addEventListener('keydown', (ev) => {
    const step = ev.shiftKey ? cfg.fineStep : cfg.step;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      playDetent();
      cfg.onChange(clamp(cfg.value + step));
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      playDetent();
      cfg.onChange(clamp(cfg.value - step));
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      cfg.onChange(cfg.min);
    } else if (ev.key === 'End') {
      ev.preventDefault();
      cfg.onChange(cfg.max);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      openInlineNumericEntry();
    }
  });

  // Vertical pointer/touch drag (RP-UX-043). Each change re-renders the panel and replaces
  // `dial`, so the gesture listens on `document` rather than on the element that started it.
  let dragStartY: number | null = null;
  let dragStartVal = cfg.value;
  let lastDragVal = cfg.value;
  const onDragMove = (ev: PointerEvent) => {
    if (dragStartY === null) return;
    const dy = dragStartY - ev.clientY;
    const range = cfg.max - cfg.min;
    const delta = (dy / 120) * range;
    const snapped = Math.round((dragStartVal + delta) / cfg.fineStep) * cfg.fineStep;
    const next = clamp(snapped);
    if (next !== lastDragVal) {
      lastDragVal = next;
      playDetent();
      cfg.onChange(next);
    }
  };
  const endDrag = () => {
    dragStartY = null;
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', endDrag);
    document.removeEventListener('pointercancel', endDrag);
    // The dial that started the drag may have been replaced, so clear whichever one is grabbed now.
    grabbedKnobLabel = null;
    document.documentElement.classList.remove(KNOB_GRABBING_CLASS);
    document.querySelectorAll('.rp-knob-dial.is-grabbed').forEach((el) => el.classList.remove('is-grabbed'));
  };
  dial.addEventListener('pointerdown', (ev) => {
    dragStartY = ev.clientY;
    dragStartVal = cfg.value;
    lastDragVal = cfg.value;
    grabbedKnobLabel = cfg.label;
    dial.classList.add('is-grabbed');
    document.documentElement.classList.add(KNOB_GRABBING_CLASS);
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', endDrag);
    document.addEventListener('pointercancel', endDrag);
  });

  wrap.append(labelEl, dial, readout, editHost);
  return wrap;
}

// ---------------------------------------------------------------------------
// Detented Rotary Switch — Stepped Numeric Values (RP-UX-011, RP-UX-019, RP-UX-040..042)
// ---------------------------------------------------------------------------

export interface DetentedSwitchConfig {
  label: string;
  steps: number[];
  value: number;
  unit?: string;
  onChange: (nextVal: number) => void;
}

export function createDetentedSwitch(cfg: DetentedSwitchConfig): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'rp-control rp-detented-control';

  const labelEl = document.createElement('div');
  labelEl.className = 'rp-control-label';
  labelEl.textContent = cfg.label;

  const fmt = (v: number) => (cfg.unit ? `${v} ${cfg.unit}` : String(v));

  // RP-UX-019: when only a single length is offered, render as a fixed hardware readout
  if (cfg.steps.length <= 1) {
    const fixed = document.createElement('div');
    fixed.className = 'rp-fixed-readout';
    fixed.setAttribute('aria-label', `${cfg.label}: ${fmt(cfg.value)} (fixed by template)`);
    fixed.textContent = `${fmt(cfg.value)} · Fixed value`;
    wrap.append(labelEl, fixed);
    return wrap;
  }

  const min = cfg.steps[0];
  const max = cfg.steps[cfg.steps.length - 1];
  const currentIdx = Math.max(0, cfg.steps.indexOf(cfg.value));

  const switchEl = document.createElement('div');
  switchEl.className = 'rp-detented-dial';
  switchEl.setAttribute('role', 'slider');
  switchEl.setAttribute('tabindex', '0');
  switchEl.setAttribute('aria-label', cfg.label);
  switchEl.setAttribute('aria-valuemin', String(min));
  switchEl.setAttribute('aria-valuemax', String(max));
  switchEl.setAttribute('aria-valuenow', String(cfg.value));
  switchEl.setAttribute('aria-valuetext', fmt(cfg.value));

  const pipsRow = document.createElement('div');
  pipsRow.className = 'rp-detented-pips';

  cfg.steps.forEach((stepVal) => {
    const pip = document.createElement('span');
    pip.className = 'rp-detented-pip';
    if (stepVal === cfg.value) pip.classList.add('is-active');
    pip.textContent = String(stepVal);
    pip.addEventListener("click", () => {
      playDetent();
      cfg.onChange(stepVal);
    });
    pipsRow.appendChild(pip);
  });

  switchEl.appendChild(pipsRow);

  const readout = document.createElement('div');
  readout.className = 'rp-control-readout';
  readout.textContent = fmt(cfg.value);

  const editHost = document.createElement('div');
  editHost.className = 'rp-inline-edit-host';

  const snapToNearest = (target: number): number => {
    let best = cfg.steps[0];
    let bestDist = Math.abs(target - best);
    for (const s of cfg.steps) {
      const d = Math.abs(target - s);
      if (d < bestDist) {
        best = s;
        bestDist = d;
      }
    }
    return best;
  };

  const openInlineEntry = () => {
    if (editHost.childElementCount > 0) return;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'rp-inline-number-input';
    input.setAttribute('aria-label', `Enter numeric value for ${cfg.label}`);
    input.min = String(min);
    input.max = String(max);
    input.value = String(cfg.value);

    const commit = () => {
      const raw = Number(input.value);
      editHost.replaceChildren();
      if (Number.isFinite(raw)) {
        cfg.onChange(snapToNearest(raw));
      }
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        editHost.replaceChildren();
        switchEl.focus();
      }
    });
    input.addEventListener('blur', () => {
      if (editHost.contains(input)) commit();
    });
    editHost.appendChild(input);
    input.focus();
    input.select();
  };

  switchEl.addEventListener('dblclick', openInlineEntry);
  switchEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const next = cfg.steps[Math.min(cfg.steps.length - 1, currentIdx + 1)];
      cfg.onChange(next);
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      const next = cfg.steps[Math.max(0, currentIdx - 1)];
      cfg.onChange(next);
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      cfg.onChange(cfg.steps[0]);
    } else if (ev.key === 'End') {
      ev.preventDefault();
      cfg.onChange(cfg.steps[cfg.steps.length - 1]);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      openInlineEntry();
    }
  });

  wrap.append(labelEl, switchEl, readout, editHost);
  return wrap;
}

// ---------------------------------------------------------------------------
// Dual Fader — Spans Per Trace within the template span range (RP-UX-012, RP-SCN-006, RP-SCN-035, RP-SCN-041)
// ---------------------------------------------------------------------------

export interface DualFaderConfig {
  minVal: number;
  rangeMin: number;
  rangeMax: number;
  auto?: boolean;
  maxVal: number;
  templateMinRequired: number;
  onChange: (nextMin: number, nextMax: number) => void;
}

// The fader handle being dragged, keyed by its label (RP-UX-058, spec Q16). Like the knob, the cap
// is rebuilt on every value change, so the grabbed look is re-applied from here instead of living on
// one element. While a drag is on, <html> carries FADER_GRABBING_CLASS, so the grabbing cursor holds
// even when the pointer leaves the track.
let grabbedFaderLabel: string | null = null;
const FADER_GRABBING_CLASS = 'rp-fader-grabbing';

export function createDualFader(cfg: DualFaderConfig): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'rp-dual-fader';
  if (cfg.auto) wrap.classList.add('is-auto');
  // Auto (RP-SCN-041) sets the range from the template, so the handles do not write values
  const emitSpans = (nextMin: number, nextMax: number) => {
    if (!cfg.auto) {
      cfg.onChange(nextMin, nextMax);
    }
  };

  const scaleRow = document.createElement('div');
  scaleRow.className = 'rp-fader-scale';
  // Label only the ends, the template minimum and every fifth value; the rest are plain ticks,
  // so a 3–30 range stays readable in a narrow column.
  const labelled = (n: number) =>
    n === cfg.rangeMin || n === cfg.rangeMax || n === cfg.templateMinRequired || n % 5 === 0;
  for (let n = cfg.rangeMin; n <= cfg.rangeMax; n++) {
    const forbidden = n < cfg.templateMinRequired;
    const mark = document.createElement('span');
    mark.className = `rp-fader-mark ${forbidden ? 'is-forbidden' : ''}`;
    if (labelled(n)) {
      mark.textContent = forbidden ? `${n}✕` : String(n);
    } else {
      mark.classList.add('rp-fader-tick');
    }
    mark.title = forbidden
      ? `Below template minimum (${cfg.templateMinRequired} mandatory spans)`
      : `${n} spans`;
    scaleRow.appendChild(mark);
  }

  const forbiddenNote = document.createElement('div');
  forbiddenNote.className = 'rp-fader-forbidden-note';
  const rangeLabel = `${cfg.rangeMin}–${cfg.rangeMax}`;
  forbiddenNote.textContent = cfg.auto
    ? `Auto: template range ${rangeLabel}\nTemplate min: ${cfg.templateMinRequired} spans`
    : `Range ${rangeLabel}\nTemplate min: ${cfg.templateMinRequired} spans`;

  const makeHandle = (
    kind: 'min' | 'max',
    label: string,
    val: number,
    lowerBound: number,
    upperBound: number,
  ): HTMLElement => {
    const col = document.createElement('div');
    col.className = 'rp-fader-channel';

    const lbl = document.createElement('div');
    lbl.className = 'rp-control-label';
    lbl.textContent = label;

    const track = document.createElement('div');
    track.className = 'rp-fader-track';

    // Forbidden zone bar (rangeMin .. templateMinRequired)
    if (cfg.templateMinRequired > cfg.rangeMin) {
      const fZone = document.createElement('div');
      fZone.className = 'rp-fader-forbidden-zone';
      const pct = ((cfg.templateMinRequired - cfg.rangeMin) / (cfg.rangeMax - cfg.rangeMin)) * 100;
      fZone.style.height = `${pct}%`;
      track.appendChild(fZone);
    }

    const cap = document.createElement('div');
    cap.className = 'rp-fader-cap';
    if (grabbedFaderLabel === label) cap.classList.add('is-grabbed');
    cap.setAttribute('role', 'slider');
    cap.setAttribute('tabindex', '0');
    cap.setAttribute('aria-label', label);
    cap.setAttribute('aria-valuemin', String(lowerBound));
    cap.setAttribute('aria-valuemax', String(upperBound));
    cap.setAttribute('aria-valuenow', String(val));
    cap.setAttribute('aria-valuetext', `${val} spans`);
    cap.style.bottom = `${((val - cfg.rangeMin) / (cfg.rangeMax - cfg.rangeMin)) * 100}%`;
    cap.textContent = String(val);

    track.appendChild(cap);

    const readout = document.createElement('div');
    readout.className = 'rp-control-readout';
    readout.textContent = `${val} spans`;

    const editHost = document.createElement('div');
    editHost.className = 'rp-inline-edit-host';

    let dragging = false;
    const applyNext = (candidate: number) => {
      const c = Math.round(Math.max(lowerBound, Math.min(upperBound, candidate)));
      // A step that moves the cap: a key press or a press on the track. A drag has its own sound below.
      if (!cfg.auto && c !== val && !dragging) playSwoosh();
      if (kind === 'min') {
        const nextMin = c;
        const nextMax = Math.max(cfg.maxVal, nextMin, cfg.templateMinRequired);
        emitSpans(nextMin, Math.min(cfg.rangeMax, nextMax));
      } else {
        const nextMax = Math.max(cfg.templateMinRequired, c);
        const nextMin = Math.min(cfg.minVal, nextMax);
        emitSpans(Math.max(cfg.rangeMin, nextMin), nextMax);
      }
    };

    // Pointer drag: press the cap or the track and move up or down; the value follows the pointer.
    // The track rectangle is read once at press time, because re-rendering replaces the track.
    const valueAt = (rect: DOMRect, clientY: number): number => {
      const frac = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
      return cfg.rangeMin + frac * (cfg.rangeMax - cfg.rangeMin);
    };
    const startDrag = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const rect = track.getBoundingClientRect();
      let lastPos = Math.max(lowerBound, Math.min(upperBound, valueAt(rect, ev.clientY)));
      const onMove = (mv: PointerEvent) => {
        // The sound follows the cap: it plays while the pointer carries the cap, and not when the cap is held at a stop.
        const pos = Math.max(lowerBound, Math.min(upperBound, valueAt(rect, mv.clientY)));
        if (!cfg.auto && pos !== lastPos) playSwoosh();
        lastPos = pos;
        applyNext(valueAt(rect, mv.clientY));
      };
      const end = () => {
        dragging = false;
        stopSwoosh();
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', end);
        document.removeEventListener('pointercancel', end);
        // The cap that started the drag may have been replaced, so clear whichever one is grabbed now.
        grabbedFaderLabel = null;
        document.documentElement.classList.remove(FADER_GRABBING_CLASS);
        document.querySelectorAll('.rp-fader-cap.is-grabbed').forEach((el) => el.classList.remove('is-grabbed'));
      };
      // In Auto the handles write nothing, so they never look held. Mark the grab before the first
      // value change, so the rebuilt cap is already grabbed.
      if (!cfg.auto) {
        grabbedFaderLabel = label;
        cap.classList.add('is-grabbed');
        document.documentElement.classList.add(FADER_GRABBING_CLASS);
      }
      applyNext(valueAt(rect, ev.clientY));
      dragging = true;
      cap.focus();
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', end);
      document.addEventListener('pointercancel', end);
    };
    track.addEventListener('pointerdown', startDrag);

    const openInline = () => {
      if (editHost.childElementCount > 0) return;
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'rp-inline-number-input';
      input.setAttribute('aria-label', `Enter numeric value for ${label}`);
      input.min = String(lowerBound);
      input.max = String(upperBound);
      input.step = '1';
      input.value = String(val);

      const commit = () => {
        const parsed = Number(input.value);
        editHost.replaceChildren();
        if (Number.isFinite(parsed)) {
          applyNext(parsed);
        }
      };
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commit();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          editHost.replaceChildren();
          cap.focus();
        }
      });
      input.addEventListener('blur', () => {
        if (editHost.contains(input)) commit();
      });
      editHost.appendChild(input);
      input.focus();
      input.select();
    };

    cap.addEventListener('dblclick', openInline);
    cap.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        applyNext(val + 1);
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        applyNext(val - 1);
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        applyNext(lowerBound);
      } else if (ev.key === 'End') {
        ev.preventDefault();
        applyNext(upperBound);
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        openInline();
      }
    });

    col.append(lbl, track, readout, editHost);
    return col;
  };

  // RP-UX-012: upper handle cannot be set below template minimum; handles stay inside the template range
  const minHandle = makeHandle(
    'min',
    'Min spans per trace',
    cfg.minVal,
    cfg.rangeMin,
    cfg.rangeMax,
  );
  const maxHandle = makeHandle(
    'max',
    'Max spans per trace',
    cfg.maxVal,
    cfg.templateMinRequired,
    cfg.rangeMax,
  );

  const channels = document.createElement('div');
  channels.className = 'rp-fader-channels';
  channels.append(minHandle, maxHandle);

  wrap.append(scaleRow, channels, forbiddenNote);
  return wrap;
}

// ---------------------------------------------------------------------------
// Selector Switch — Radiogroup (RP-UX-015, RP-UX-040)
// ---------------------------------------------------------------------------

export interface SelectorOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
}

export function createRadioSelector<T extends string>(params: {
  label: string;
  options: ReadonlyArray<SelectorOption<T>>;
  value: T;
  onChange: (val: T) => void;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'rp-control rp-selector-control';

  const lblId = nextControlId('radiogroup-lbl');
  const lbl = document.createElement('div');
  lbl.id = lblId;
  lbl.className = 'rp-control-label';
  lbl.textContent = params.label;

  const group = document.createElement('div');
  group.className = 'rp-radio-group';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', lblId);

  const buttons: HTMLButtonElement[] = [];

  params.options.forEach((opt, idx) => {
    const selected = opt.value === params.value;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `rp-radio-btn ${selected ? 'is-selected' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    btn.setAttribute('tabindex', selected ? '0' : '-1');
    btn.textContent = opt.sublabel ? `${opt.label} (${opt.sublabel})` : opt.label;

    btn.addEventListener("click", () => {
      playClick();
      params.onChange(opt.value);
    });
    btn.addEventListener('keydown', (ev) => {
      let nextIdx: number | null = null;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
        nextIdx = (idx + 1) % params.options.length;
      } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
        nextIdx = (idx - 1 + params.options.length) % params.options.length;
      } else if (ev.key === 'Home') {
        nextIdx = 0;
      } else if (ev.key === 'End') {
        nextIdx = params.options.length - 1;
      }
      if (nextIdx !== null) {
        ev.preventDefault();
        const nextOpt = params.options[nextIdx];
        playClick();
        params.onChange(nextOpt.value);
      }
    });

    buttons.push(btn);
    group.appendChild(btn);
  });

  wrap.append(lbl, group);
  return wrap;
}

// ---------------------------------------------------------------------------
// Hardware Toggle Switch (RP-UX-015, RP-UX-018, RP-UX-040)
// ---------------------------------------------------------------------------

export function createToggleSwitch(params: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onText?: string;
  offText?: string;
  onChange: (next: boolean) => void;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'rp-control rp-toggle-control';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `rp-toggle-btn ${params.checked ? 'is-on' : 'is-off'}`;
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', params.checked ? 'true' : 'false');
  // No aria-label: the accessible name comes from the visible text, so it always matches what is shown.
  btn.dataset.focusKey = params.label;
  if (params.disabled) {
    btn.disabled = true;
  }

  const lever = document.createElement('span');
  lever.className = 'rp-toggle-lever';
  lever.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'rp-toggle-text';
  text.textContent = `${params.label}: ${
    params.checked ? (params.onText ?? 'ON') : (params.offText ?? 'OFF')
  }`;

  btn.append(lever, text);
  btn.addEventListener('click', () => {
    if (!params.disabled) {
      playClick();
      params.onChange(!params.checked);
    }
  });

  wrap.appendChild(btn);
  return wrap;
}

// ---------------------------------------------------------------------------
// Flip-Up Safety Cover Switch for Annotation Mode (RP-UX-017)
// ---------------------------------------------------------------------------

export function createSafetyCoverModeSwitch(params: {
  mode: 'blind' | 'annotated';
  coverOpen: boolean;
  onToggleCover: (open: boolean) => void;
  onChangeMode: (mode: 'blind' | 'annotated') => void;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `rp-safety-box ${params.coverOpen ? 'is-cover-open' : 'is-cover-closed'}`;

  const coverBtn = document.createElement('button');
  coverBtn.type = 'button';
  coverBtn.className = 'rp-safety-cover-btn';
  coverBtn.setAttribute('aria-expanded', params.coverOpen ? 'true' : 'false');
  // The name starts with the visible text (WCAG 2.5.3); hidden text after it says what the button does.
  coverBtn.textContent = params.coverOpen ? 'SAFETY COVER OPEN (CLOSE)' : 'LIFT SAFETY COVER';
  const coverHint = document.createElement('span');
  coverHint.className = 'rp-sr-only';
  coverHint.textContent = params.coverOpen
    ? ', closes the cover of annotated mode'
    : ', unlocks annotated mode';
  coverBtn.appendChild(coverHint);
  coverBtn.addEventListener('click', () => {
    params.onToggleCover(!params.coverOpen);
  });

  const modeSwitch = document.createElement('button');
  modeSwitch.type = 'button';
  modeSwitch.className = `rp-toggle-btn rp-annotated-switch ${
    params.mode === 'annotated' ? 'is-on' : 'is-off'
  }`;
  modeSwitch.setAttribute('role', 'switch');
  modeSwitch.setAttribute('aria-checked', params.mode === 'annotated' ? 'true' : 'false');
  // No aria-label: the readout text is the name, so it always matches what is shown.
  modeSwitch.dataset.focusKey = 'Annotated mode';
  // RP-UX-017: Enabling annotated mode MUST take two deliberate actions (lift cover -> toggle switch)
  if (!params.coverOpen && params.mode === 'blind') {
    modeSwitch.disabled = true;
  }

  const readout = document.createElement('span');
  readout.className = 'rp-toggle-text';
  readout.textContent =
    params.mode === 'annotated' ? 'MODE: ANNOTATED (ANSWER EXPOSED)' : 'MODE: BLIND (TEST READY)';
  modeSwitch.appendChild(readout);

  modeSwitch.addEventListener('click', () => {
    if (modeSwitch.disabled) return;
    params.onChangeMode(params.mode === 'blind' ? 'annotated' : 'blind');
  });

  wrap.append(coverBtn, modeSwitch);
  return wrap;
}
