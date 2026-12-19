/**
 * The legend (RG-023): each mark as it looks on the screen, beside what it means.
 */

import { LEGEND, type Mark, type MarkGroup } from '../content/help.ts';
import { el, svgEl } from './dom.ts';

function sample(mark: Mark): HTMLElement {
  if ('badge' in mark) return el('span', mark.look === 'plain' ? 'rg-badge' : `rg-badge rg-badge-${mark.look}`, mark.badge);
  const bar = svgEl('svg', { class: 'rg-swatch', viewBox: '0 0 48 16', 'aria-hidden': 'true' });
  bar.append(svgEl('rect', { class: mark.bar ? `rg-bar-fill ${mark.bar}` : 'rg-bar-fill', x: 6, y: 4, width: 36, height: 8, rx: 2 }));
  const holder = el('span');
  // a bar has no word of its own: its colour is named for who cannot see it
  const colour = { '': 'Green bar', 'is-error': 'Red bar', 'is-shared': 'Blue bar', 'is-cause': 'Amber bar', 'is-decoy': 'Violet bar' }[mark.bar] ?? 'Bar';
  holder.append(bar, el('span', 'rg-visually-hidden', colour));
  return holder;
}

/** The groups of marks asked for, in the order they are asked for. */
export function legendList(ids: ReadonlyArray<MarkGroup['id']>, heading: 'h4' | 'h5'): HTMLElement[] {
  return ids.flatMap((id) => LEGEND.filter((group) => group.id === id)).flatMap((group) => {
    const list = el('dl', 'rg-marks');
    for (const mark of group.marks) {
      const term = el('dt');
      term.append(sample(mark));
      list.append(term, el('dd', '', mark.means));
    }
    return [el(heading, 'rg-marks-title', group.title), list];
  });
}
