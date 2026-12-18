/**
 * A pane at the side of the waterfall that the reader can put away, for the waterfall to have the room. A narrow strip stays
 * in its place and brings it back. A small screen shows one pane at a time, and there is nothing to put away.
 */

import { el, svgEl } from './dom.ts';

export interface SidePane {
  /** Stands in the pane while it is away. */
  strip: HTMLElement;
  /** Brings the pane back, when something was asked for that shows in it. */
  open(): void;
}

/** A window with its side at the left or the right. */
function icon(side: 'left' | 'right'): SVGSVGElement {
  const svg = svgEl('svg', { class: 'rg-side-icon', viewBox: '0 0 18 14', 'aria-hidden': 'true' });
  svg.append(
    svgEl('rect', { x: 1, y: 1, width: 16, height: 12, rx: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }),
    svgEl('rect', { x: side === 'left' ? 1 : 11, y: 1, width: 6, height: 12, rx: 1.5, fill: 'currentColor' }),
  );
  return svg;
}

export function createSidePane(pane: HTMLElement, head: HTMLElement, name: string, side: 'left' | 'right', changed: (open: boolean) => void): SidePane {
  const button = (label: string, look: string, open: boolean): HTMLButtonElement => {
    const btn = el('button', look);
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-expanded', String(!open));
    btn.append(icon(side));
    btn.addEventListener('click', () => {
      set(open);
      // the button that was pressed is gone: its counterpart takes the focus
      (open ? hide : show).focus();
    });
    return btn;
  };
  const hide = button(`Hide ${name}`, 'rp-btn rg-side-hide', false);
  const show = button(`Show ${name}`, 'rp-btn rg-side-show', true);
  show.append(el('span', '', name));
  const strip = el('div', 'rg-side-strip');
  strip.append(show);
  head.append(hide);

  function set(open: boolean): void {
    pane.classList.toggle('is-away', !open);
    changed(open);
  }
  return { strip, open: () => set(true) };
}
