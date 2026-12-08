/**
 * "Help" window (RP-UX-056). One place for all help:
 *
 * - A table of contents at the top. Each entry scrolls to its section.
 * - The guide (src/content/guide.en.yaml), then the control help texts that
 *   the info buttons show (src/content/help.en.yaml).
 * - Traps Tab / Shift+Tab focus while open, closes on Escape or "Close", and
 *   restores focus to the element that opened it (same rules as RP-UX-054).
 */

import { GUIDE_ENTRIES, HELP_ENTRIES } from './help.ts';

const GUIDE_ID_PREFIX = 'rp-help-guide-';
const CONTROL_ID_PREFIX = 'rp-help-control-';

export class HelpModalController {
  private backdrop: HTMLElement | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private boundKeyDown: ((ev: KeyboardEvent) => void) | null = null;

  constructor(private mountRoot: HTMLElement) {}

  isOpen(): boolean {
    return this.backdrop !== null;
  }

  open(triggerEl?: HTMLElement | null): void {
    if (this.backdrop) return;

    this.returnFocusEl = triggerEl ?? null;

    const backdrop = document.createElement('div');
    backdrop.className = 'rp-modal-backdrop';
    backdrop.dataset.testid = 'help-modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'rp-help-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'rp-help-modal-title');

    const header = document.createElement('div');
    header.className = 'rp-help-header';
    const title = document.createElement('h2');
    title.id = 'rp-help-modal-title';
    title.className = 'rp-help-title';
    title.textContent = 'Help';
    header.appendChild(title);

    const scroll = document.createElement('div');
    scroll.className = 'rp-help-scroll';

    const toc = this.buildToc(scroll);
    const guideSection = this.buildGuide();
    const controlSection = this.buildControlHelp();
    scroll.append(toc, guideSection, controlSection);

    const footer = document.createElement('div');
    footer.className = 'rp-help-actions';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'rp-btn-primary rp-help-close-btn';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => this.close());
    footer.appendChild(closeBtn);

    dialog.append(header, scroll, footer);

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (ev.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            ev.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          ev.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', this.boundKeyDown);
    const chassis = this.mountRoot.querySelector<HTMLElement>('.rp-chassis');
    chassis?.setAttribute('aria-hidden', 'true');
    backdrop.appendChild(dialog);
    this.mountRoot.appendChild(backdrop);
    this.backdrop = backdrop;

    closeBtn.focus();
  }

  close(): void {
    if (!this.backdrop) return;
    if (this.boundKeyDown) {
      document.removeEventListener('keydown', this.boundKeyDown);
      this.boundKeyDown = null;
    }
    this.backdrop.remove();
    this.backdrop = null;
    const chassis = this.mountRoot.querySelector<HTMLElement>('.rp-chassis');
    chassis?.removeAttribute('aria-hidden');

    const target =
      this.returnFocusEl ?? this.mountRoot.querySelector<HTMLElement>('.rp-header-help-btn');
    this.returnFocusEl = null;
    target?.focus();
  }

  dispose(): void {
    if (this.boundKeyDown) {
      document.removeEventListener('keydown', this.boundKeyDown);
      this.boundKeyDown = null;
    }
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
  }

  private buildToc(scroll: HTMLElement): HTMLElement {
    const nav = document.createElement('nav');
    nav.className = 'rp-help-toc';
    nav.setAttribute('aria-label', 'Contents');

    const heading = document.createElement('h3');
    heading.className = 'rp-help-subtitle';
    heading.textContent = 'Contents';
    nav.appendChild(heading);

    const addGroup = (label: string, items: { id: string; title: string }[]) => {
      const groupTitle = document.createElement('p');
      groupTitle.className = 'rp-help-toc-group';
      groupTitle.textContent = label;
      const list = document.createElement('ul');
      list.className = 'rp-help-toc-list';
      for (const item of items) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rp-link-btn rp-help-toc-link';
        btn.textContent = item.title;
        btn.addEventListener('click', () => {
          const target = scroll.querySelector<HTMLElement>(`#${item.id}`);
          target?.scrollIntoView?.({ block: 'start' });
        });
        li.appendChild(btn);
        list.appendChild(li);
      }
      nav.append(groupTitle, list);
    };

    addGroup(
      'Guide',
      GUIDE_ENTRIES.map((g) => ({ id: GUIDE_ID_PREFIX + g.id, title: g.title })),
    );
    addGroup(
      'Controls',
      Object.entries(HELP_ENTRIES).map(([id, entry]) => ({
        id: CONTROL_ID_PREFIX + id,
        title: entry.title,
      })),
    );
    return nav;
  }

  private buildGuide(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'rp-help-guide';
    for (const entry of GUIDE_ENTRIES) {
      const section = document.createElement('section');
      section.className = 'rp-help-section';
      section.id = GUIDE_ID_PREFIX + entry.id;

      const h3 = document.createElement('h3');
      h3.className = 'rp-help-subtitle';
      h3.textContent = entry.title;
      section.appendChild(h3);

      for (const text of entry.paragraphs) {
        const p = document.createElement('p');
        p.className = 'rp-help-text';
        p.textContent = text;
        section.appendChild(p);
      }
      wrap.appendChild(section);
    }
    return wrap;
  }

  private buildControlHelp(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'rp-help-controls';

    const heading = document.createElement('h3');
    heading.className = 'rp-help-heading';
    heading.textContent = 'Controls';
    wrap.appendChild(heading);

    for (const [id, entry] of Object.entries(HELP_ENTRIES)) {
      const section = document.createElement('section');
      section.className = 'rp-help-section';
      section.id = CONTROL_ID_PREFIX + id;

      const h4 = document.createElement('h4');
      h4.className = 'rp-help-subtitle';
      h4.textContent = entry.title;
      const p = document.createElement('p');
      p.className = 'rp-help-text';
      p.textContent = entry.body;
      section.append(h4, p);
      wrap.appendChild(section);
    }
    return wrap;
  }
}
