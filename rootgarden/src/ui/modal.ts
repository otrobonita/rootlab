/**
 * One window over the page: it keeps Tab inside, closes on Escape, and gives focus back (RG-007, RP-UX-054, RP-UX-056).
 */

import { el } from './dom.ts';

let openModal: { close: () => void } | null = null;

const FOCUSABLE = 'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Shows `dialog` over `page`. The caller gives it its content and calls the returned function from its own button.
 * `returnTo` gets the focus when the window closes.
 */
export function showModal(page: HTMLElement, dialog: HTMLElement, focus: HTMLElement, returnTo: HTMLElement): () => void {
  openModal?.close();
  const backdrop = el('div', 'rp-modal-backdrop');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  backdrop.append(dialog);

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    const outside = !dialog.contains(at);
    if (e.shiftKey ? at === first || outside : at === last || outside) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  };
  const close = (): void => {
    if (openModal !== mine) return;
    openModal = null;
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    page.removeAttribute('aria-hidden');
    returnTo.focus();
  };
  const mine = { close };

  openModal = mine;
  document.addEventListener('keydown', onKey);
  page.setAttribute('aria-hidden', 'true');
  page.after(backdrop);
  focus.focus();
  return close;
}
