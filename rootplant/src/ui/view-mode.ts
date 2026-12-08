/**
 * Simple view or full panel (RP-UX-072). The choice is display only and is remembered per browser.
 * New visitors get the full panel (Advanced on).
 */

export const ADVANCED_VIEW_STORAGE_KEY = 'rootplant.ui.advanced';

export function readAdvancedPreference(storage?: Storage | null): boolean {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return true;
    const stored = s.getItem(ADVANCED_VIEW_STORAGE_KEY);
    return stored === null ? true : stored === 'true';
  } catch {
    return true;
  }
}

export function writeAdvancedPreference(advanced: boolean, storage?: Storage | null): void {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return;
    s.setItem(ADVANCED_VIEW_STORAGE_KEY, advanced ? 'true' : 'false');
  } catch {
    // Storage unavailable (private mode / iframe sandbox): the choice lasts for this page only
  }
}

/**
 * `?view=simple` or `?view=advanced` in the address (RP-UX-072): the view the page opens in, for a link or a frame that
 * embeds Rootplant. It wins over the saved choice and is not saved. Anything else, or nothing, gives undefined: the saved
 * choice applies.
 */
export function readViewParam(search: string): boolean | undefined {
  const view = new URLSearchParams(search).get('view');
  if (view === 'simple') return false;
  if (view === 'advanced') return true;
  return undefined;
}
