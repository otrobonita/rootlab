/**
 * A button with a menu of its alternatives behind an arrow, by the keys that a menu has: the arrows, Home, End and Escape (RG-021).
 */

import { el, svgEl } from './dom.ts';

export interface SplitChoice {
  label: string;
  /** What it is, in a few words. */
  about: string;
  run(): void;
}

export interface SplitButton {
  root: HTMLElement;
  /** The items of the menu, in order, to be hidden or turned off when they make no sense. */
  items: HTMLButtonElement[];
  dispose(): void;
}

let made = 0;

export function createSplitButton(label: string, run: () => void, menuLabel: string, choices: readonly SplitChoice[]): SplitButton {
  const root = el('div', 'rg-split');
  const main = el('button', 'rp-btn-primary rg-split-main', label);
  main.type = 'button';
  const arrow = el('button', 'rp-btn-primary rg-split-arrow');
  arrow.type = 'button';
  arrow.title = menuLabel;
  arrow.setAttribute('aria-label', menuLabel);
  arrow.setAttribute('aria-haspopup', 'menu');
  arrow.setAttribute('aria-expanded', 'false');
  const sign = svgEl('svg', { viewBox: '0 0 12 8', 'aria-hidden': 'true' });
  sign.append(svgEl('path', { d: 'M1 1l5 5 5-5', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  arrow.append(sign);

  const menu = el('div', 'rg-split-menu');
  menu.id = `rg-split-${++made}`;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', menuLabel);
  menu.hidden = true;
  arrow.setAttribute('aria-controls', menu.id);
  const items = choices.map((choice) => {
    const item = el('button', 'rg-split-item');
    item.type = 'button';
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitem');
    item.append(el('span', 'rg-split-label', choice.label), el('span', 'rg-split-about', choice.about));
    item.addEventListener('click', () => {
      show(false);
      arrow.focus();
      choice.run();
    });
    return item;
  });
  menu.append(...items);
  root.append(main, arrow, menu);

  const usable = (): HTMLButtonElement[] => items.filter((item) => !item.hidden && !item.disabled);
  function show(open: boolean): void {
    menu.hidden = !open;
    arrow.setAttribute('aria-expanded', String(open));
  }
  main.addEventListener('click', () => {
    show(false);
    run();
  });
  arrow.addEventListener('click', () => {
    show(menu.hidden);
    if (!menu.hidden) usable()[0]?.focus();
  });
  root.addEventListener('keydown', (e) => {
    const all = usable();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (menu.hidden) {
      if (e.key !== 'ArrowDown' || document.activeElement !== arrow) return;
      show(true);
      usable()[0]?.focus();
    } else if (e.key === 'Escape') {
      show(false);
      arrow.focus();
    } else if (e.key === 'ArrowDown') all[(at + 1) % all.length]?.focus();
    else if (e.key === 'ArrowUp') all[(at - 1 + all.length) % all.length]?.focus();
    else if (e.key === 'Home') all[0]?.focus();
    else if (e.key === 'End') all[all.length - 1]?.focus();
    else return;
    e.preventDefault();
  });
  // a menu closes when the reader goes on somewhere else, with the mouse or with Tab
  const elsewhere = (e: Event): void => {
    if (!menu.hidden && !root.contains(e.target as Node)) show(false);
  };
  document.addEventListener('click', elsewhere);
  document.addEventListener('focusin', elsewhere);
  return {
    root,
    items,
    dispose() {
      document.removeEventListener('click', elsewhere);
      document.removeEventListener('focusin', elsewhere);
    },
  };
}
