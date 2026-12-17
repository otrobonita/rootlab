/**
 * The help of Rootgarden, with the ways of Rootplant (RG-007): an info icon on a section opens its text, and the Help
 * window holds the guide and every one of those texts.
 */

import { GUIDE, SECTION_HELP, type SectionId } from '../content/help.ts';
import { el } from './dom.ts';
import { showModal } from './modal.ts';

export interface InfoIcons {
  /** The icon of a section, to stand last in its header. */
  icon(section: SectionId): HTMLElement;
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

  return {
    icon(section) {
      const { title, body } = SECTION_HELP[section];
      const place = el('div', 'rg-info');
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
        popover.append(el('div', 'rp-help-popover-title', title), el('p', 'rp-help-popover-body', body));
        place.append(popover);
        button.setAttribute('aria-expanded', 'true');
        open = { popover, button };
      });
      place.append(button);
      return place;
    },
    dispose() {
      close(false);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    },
  };
}

/** The Help window: contents, the guide, and the text of every info icon (RP-UX-056). */
export function openHelp(page: HTMLElement, returnTo: HTMLElement): void {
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
  scroll.append(contents);

  const addPart = (label: string, entries: Array<{ title: string; paragraphs: readonly string[] }>): void => {
    const list = el('ul', 'rp-help-toc-list');
    contents.append(el('p', 'rp-help-toc-group', label), list);
    scroll.append(el('h3', 'rp-help-heading', label));
    for (const entry of entries) {
      const section = el('section', 'rp-help-section');
      const heading = el('h4', 'rp-help-subtitle', entry.title);
      heading.tabIndex = -1;
      section.append(heading, ...entry.paragraphs.map((text) => el('p', 'rp-help-text', text)));
      scroll.append(section);
      const link = el('button', 'rp-btn', entry.title);
      link.type = 'button';
      link.addEventListener('click', () => {
        section.scrollIntoView?.({ block: 'start' });
        heading.focus({ preventScroll: true });
      });
      const item = el('li');
      item.append(link);
      list.append(item);
    }
  };
  addPart('Find your first root cause', [...GUIDE]);
  addPart('What you see on the screen', Object.values(SECTION_HELP).map(({ title: name, body }) => ({ title: name, paragraphs: [body] })));

  const actions = el('div', 'rp-help-actions');
  const closeBtn = el('button', 'rp-btn-primary', 'Close');
  closeBtn.type = 'button';
  actions.append(closeBtn);
  dialog.append(header, scroll, actions);
  const close = showModal(page, dialog, closeBtn, returnTo);
  closeBtn.addEventListener('click', close);
}
