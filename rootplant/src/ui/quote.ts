/**
 * The quote above Validation Lights. One quote for a whole browser session, so that it never changes while the panel
 * re-renders (and with it the height of the section). A new session shows the other one.
 */

export const QUOTES = [
  { text: 'To find out what happens when you change something, it is necessary to change it.', by: 'George E. P. Box' },
  { text: 'Behind every causal conclusion there must lie some causal assumption that is not testable by observation alone.', by: 'Judea Pearl' },
];

const LAST_KEY = 'rootplant.quote';
const SESSION_KEY = 'rootplant.quote.session';

/** The session's quote. Storage may be unavailable: then it shows the first quote. */
export function sessionQuoteIndex(session?: Storage, local?: Storage): number {
  try {
    const s = session ?? window.sessionStorage;
    const l = local ?? window.localStorage;
    const chosen = s.getItem(SESSION_KEY);
    if (chosen === '0' || chosen === '1') return Number(chosen);
    const index = Number(l.getItem(LAST_KEY)) === 0 ? 1 : 0;
    l.setItem(LAST_KEY, String(index));
    s.setItem(SESSION_KEY, String(index));
    return index;
  } catch {
    return 0;
  }
}
