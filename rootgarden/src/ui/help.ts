/**
 * The help of Rootgarden, with the ways of Rootplant (RG-007): an info icon on a section opens its text, and the Help
 * window holds the guide and every one of those texts.
 */

import { GUIDE, LEGEND, SECTION_HELP, type SectionId } from '../content/help.ts';
import { el, ownText } from './dom.ts';
import { legendList } from './legend.ts';
import { showModal } from './modal.ts';

export interface InfoIcons {
  /** The icon of a section, to stand last in its header. */
  section(id: SectionId): HTMLElement;
  /** The icon of a field of a file. Its text opens under `row`, in the flow of the page, so that no list cuts it off. */
  field(name: string, text: string, row: HTMLElement): HTMLButtonElement;
  dispose(): void;
}

/** Info icons of which at most one is open (RP-UX-025). */
export function createInfoIcons(): InfoIcons {
  let open: { popover: HTMLElement; button: HTMLButtonElement } | null = null;

  const close = (focusBack: boolean): void => {
    if (!open) return;
    const { popover, button } = open;
    open = null;
    popover.remove();
    button.setAttribute('aria-expanded', 'false');
    if (focusBack) button.focus();
  };
  const onClick = (e: MouseEvent): void => {
    const at = e.target as Node;
    if (open && !open.popover.contains(at) && !open.button.contains(at)) close(false);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    close(true);
  };
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);

  const icon = (title: string, body: string, show: (popover: HTMLElement) => void): HTMLButtonElement => {
    const button = el('button', 'rp-info-btn', 'i');
    button.type = 'button';
    button.setAttribute('aria-label', `Help: ${title}`);
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const again = open?.button === button;
      close(again);
      if (again) return;
      const popover = el('div', 'rp-help-popover');
      popover.setAttribute('role', 'region');
      popover.setAttribute('aria-label', `${title} help`);
      const words = el('p', 'rp-help-popover-body');
      words.append(...ownText(body));
      popover.append(el('div', 'rp-help-popover-title', title), words);
      show(popover);
      button.setAttribute('aria-expanded', 'true');
      open = { popover, button };
    });
    return button;
  };

  return {
    section(id) {
      const { title, body } = SECTION_HELP[id];
      const place = el('div', 'rg-info');
      place.append(icon(title, body, (popover) => place.append(popover)));
      return place;
    },
    field: (name, text, row) =>
      icon(name, text, (popover) => {
        popover.classList.add('is-inline');
        row.after(popover);
        popover.scrollIntoView?.({ block: 'nearest' });
      }),
    dispose() {
      close(false);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    },
  };
}

/** Lines to copy as they are: a long one is broken on the screen, and not in the copy. */
function copyable(title: string, text: string): HTMLElement {
  const box = el('div', 'rg-help-copy');
  const btn = el('button', 'rp-btn', 'Copy');
  btn.type = 'button';
  btn.setAttribute('aria-label', `Copy: ${title}`);
  btn.addEventListener('click', () => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied';
      } catch {
        btn.textContent = 'Select the text to copy it';
      }
    })();
  });
  box.append(el('pre', 'rg-help-commands', text), btn);
  return box;
}

/** The Help window: contents, the guide, and the text of every info icon (RP-UX-056). It opens at a section when one is named. */
export function openHelp(page: HTMLElement, returnTo: HTMLElement, example: (() => void) | null, at: string | null = null): void {
  const dialog = el('div', 'rp-help-modal');
  dialog.setAttribute('aria-labelledby', 'rg-help-title');
  const header = el('div', 'rp-help-header');
  const title = el('h2', 'rp-help-title', 'Help');
  title.id = 'rg-help-title';
  header.append(title);

  const scroll = el('div', 'rp-help-scroll');
  // a browser scrolls an area with the keyboard only when it can have the focus
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Help text');
  const contents = el('nav', 'rp-help-toc');
  contents.setAttribute('aria-label', 'Contents');
  contents.append(el('h3', 'rp-help-subtitle', 'Contents'));
  const groups = el('div', 'rg-toc');
  contents.append(groups);
  scroll.append(contents);

  const goTo = new Map<string, () => void>();
  const addPart = (label: string, entries: ReadonlyArray<{ id: string; title: string; paragraphs: readonly string[]; commands?: readonly string[] }>): HTMLElement => {
    const list = el('ul', 'rp-help-toc-list');
    const group = el('div');
    group.append(el('p', 'rp-help-toc-group', label), list);
    groups.append(group);
    const partHeading = el('h3', 'rp-help-heading', label);
    scroll.append(partHeading);
    for (const entry of entries) {
      const section = el('section', 'rp-help-section');
      section.dataset.help = entry.id;
      const heading = el('h4', 'rp-help-subtitle', entry.title);
      heading.tabIndex = -1;
      section.append(
        heading,
        ...entry.paragraphs.map((text) => {
          const p = el('p', 'rp-help-text');
          p.append(...ownText(text));
          return p;
        }),
      );
      if (entry.commands) section.append(copyable(entry.title, entry.commands.join('\n')));
      scroll.append(section);
      const go = (): void => {
        section.scrollIntoView?.({ block: 'start' });
        heading.focus({ preventScroll: true });
      };
      goTo.set(entry.id, go);
      const link = el('button', 'rg-toc-link', entry.title);
      link.type = 'button';
      link.addEventListener('click', go);
      const item = el('li');
      item.append(link);
      list.append(item);
    }
    return partHeading;
  };
  const headings = GUIDE.map((part) => addPart(part.title, part.sections));
  addPart(
    'What you see on the screen',
    Object.entries(SECTION_HELP).map(([id, { title: name, body }]) => ({ id: `screen-${id}`, title: name, paragraphs: [body] })),
  );

  // the legend, with the marks themselves
  const legend = el('section', 'rp-help-section');
  const legendHeading = el('h3', 'rp-help-heading', 'Legend: the marks and their colours');
  legendHeading.tabIndex = -1;
  legend.append(legendHeading, ...legendList(LEGEND.map((group) => group.id), 'h4'));
  scroll.append(legend);
  const toLegend = el('button', 'rg-toc-link', 'Legend: the marks and their colours');
  toLegend.type = 'button';
  toLegend.addEventListener('click', () => {
    legend.scrollIntoView?.({ block: 'start' });
    legendHeading.focus({ preventScroll: true });
  });
  const legendLine = el('p', 'rg-toc-legend');
  legendLine.append(toLegend);
  contents.append(legendLine);

  const actions = el('div', 'rp-help-actions');
  const closeBtn = el('button', 'rp-btn-primary', 'Close');
  closeBtn.type = 'button';
  actions.append(closeBtn);
  dialog.append(header, scroll, actions);
  const close = showModal(page, dialog, closeBtn, returnTo);
  closeBtn.addEventListener('click', close);
  if (example) {
    const btn = el('button', 'rp-btn', 'Open the example');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      close();
      example();
    });
    headings[0]?.after(el('p', 'rp-help-text', 'You can follow this on the screen, step by step.'), btn);
  }
  if (at) goTo.get(at)?.();
}
