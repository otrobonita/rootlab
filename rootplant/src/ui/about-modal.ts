/**
 * "About Rootplant" Startup & Reference Modal (RP-UX-050..055, Appendix B).
 *
 * - Shown on startup unless localStorage['rootplant.about.hidden'] === 'true', and at most once per browser
 *   session (sessionStorage['rootplant.about.shownThisSession']).
 * - Gracefully handles unavailable/throwing localStorage (RP-UX-052).
 * - Traps Tab / Shift+Tab focus while open, closes on Escape or "Start", and restores focus (RP-UX-054).
 * - Displays the Rootplant version and no third-party branding (RP-UX-055).
 */

import { displayVersion } from '../core/version.ts';
import { el } from './dom.ts';

export const ABOUT_HIDDEN_STORAGE_KEY = 'rootplant.about.hidden';

export function readAboutHiddenPreference(storage?: Storage | null): boolean {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return false;
    return s.getItem(ABOUT_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Set once the startup About modal has been shown in this browser session (RP-UX-050). */
export const ABOUT_SHOWN_SESSION_KEY = 'rootplant.about.shownThisSession';

export function readAboutShownThisSession(): boolean {
  try {
    return window.sessionStorage.getItem(ABOUT_SHOWN_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markAboutShownThisSession(): void {
  try {
    window.sessionStorage.setItem(ABOUT_SHOWN_SESSION_KEY, 'true');
  } catch {
    // Storage unavailable: the modal may then show again on the next load, which is the safe side
  }
}

export function writeAboutHiddenPreference(hidden: boolean, storage?: Storage | null): void {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return;
    if (hidden) {
      s.setItem(ABOUT_HIDDEN_STORAGE_KEY, 'true');
    } else {
      s.removeItem(ABOUT_HIDDEN_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable (private mode / iframe sandbox) — fail silently per RP-UX-052
  }
}

export class AboutModalController {
  private backdrop: HTMLElement | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private boundKeyDown: ((ev: KeyboardEvent) => void) | null = null;

  constructor(
    private mountRoot: HTMLElement,
    private version: string,
    private storage?: Storage | null,
  ) {}

  isOpen(): boolean {
    return this.backdrop !== null;
  }

  open(triggerEl?: HTMLElement | null, fallbackFocusSelector = '.rp-header-about-btn'): void {
    if (this.backdrop) return;

    this.returnFocusEl =
      triggerEl ??
      (this.mountRoot.querySelector<HTMLElement>(fallbackFocusSelector) || null);

    const backdrop = document.createElement('div');
    backdrop.className = 'rp-modal-backdrop';
    backdrop.dataset.testid = 'about-modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'rp-about-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'rp-about-modal-title');

    const storedHidden = readAboutHiddenPreference(this.storage);

    const checkbox = el('input', {
      id: 'rp-about-hide-checkbox',
      className: 'rp-about-checkbox',
      attrs: { type: 'checkbox' },
    });
    checkbox.checked = storedHidden;
    const startBtn = el('button', { className: 'rp-btn-primary rp-about-start-btn', attrs: { type: 'button' } }, 'Start');

    dialog.append(
      el(
        'div',
        { className: 'rp-about-header' },
        el('h2', { id: 'rp-about-modal-title', className: 'rp-about-title' }, 'About Rootplant'),
        el('span', { className: 'rp-about-serial' }, `SN // RP-${displayVersion(this.version)}`),
      ),
      el(
        'p',
        { className: 'rp-about-lead' },
        'Rootplant creates synthetic OpenTelemetry traces for AI agent systems, with a hidden root cause planted inside. Every dataset comes with a ground truth file that names the real cause, so you can check whether an analysis finds it.',
      ),
      el('h3', { className: 'rp-about-subtitle' }, 'How it works'),
      el(
        'ol',
        { className: 'rp-about-steps' },
        el('li', {}, 'Pick a scenario, or set the controls yourself.'),
        el('li', {}, 'Press ', el('strong', {}, 'Generate dataset'), ' to create the data.'),
        el('li', {}, 'Press ', el('strong', {}, 'Download dataset'), ' to download it.'),
        el('li', {}, 'Load the files into your observability tool, or upload them to your analysis platform.'),
      ),
      el(
        'p',
        { className: 'rp-about-privacy' },
        el('strong', {}, 'Your data stays with you.'),
        ' Everything runs in your browser. A dataset leaves it only when you press Send. To learn more about what Rootplant is for, visit ordinance.eu.',
      ),
      el(
        'p',
        { className: 'rp-about-privacy' },
        el('strong', {}, 'Open source (Apache-2.0).'),
        ' Rootplant is part of Rootlab—its JSON Schemas, CLI, and source code live at ',
        el(
          'a',
          {
            className: 'rp-link-btn',
            attrs: {
              href: 'https://github.com/otrobonita/rootlab',
              target: '_blank',
              rel: 'noopener noreferrer',
            },
          },
          'github.com/otrobonita/rootlab',
        ),
        '.',
      ),
      el(
        'div',
        { className: 'rp-about-actions' },
        el(
          'label',
          { className: 'rp-about-checkbox-label', attrs: { for: 'rp-about-hide-checkbox' } },
          checkbox,
          el('span', {}, "Don't show this on startup"),
        ),
        startBtn,
      ),
      el('div', { className: 'rp-about-footer' }, el('em', {}, `Rootplant ${displayVersion(this.version)}`)),
    );


    checkbox.addEventListener('change', () => {
      writeAboutHiddenPreference(checkbox.checked, this.storage);
    });

    startBtn.addEventListener('click', () => {
      writeAboutHiddenPreference(checkbox.checked, this.storage);
      this.close();
    });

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
            'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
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
        } else {
          if (!active || active === last || !dialog.contains(active)) {
            ev.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', this.boundKeyDown);
    const chassis = this.mountRoot.querySelector<HTMLElement>('.rp-chassis');
    chassis?.setAttribute('aria-hidden', 'true');
    backdrop.appendChild(dialog);
    this.mountRoot.appendChild(backdrop);
    this.backdrop = backdrop;

    startBtn.focus();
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
      this.returnFocusEl ??
      this.mountRoot.querySelector<HTMLElement>('.rp-header-about-btn');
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
}
