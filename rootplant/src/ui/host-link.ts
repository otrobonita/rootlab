/**
 * The link to a host that embeds Rootplant in a frame (RP-ARC-008).
 *
 * Rootplant announces itself to the parent window, and offers "Analyse in Ordinance" only after the parent says that it
 * can take a bundle, so the button is never a dead end. Every message goes only to and from the parent window, and only on
 * the same origin: a message from anywhere else is ignored. A bundle handed to the parent stays in the browser.
 */

export type HostId = 'ordinance';

/** `?host=ordinance` in the address, nothing else */
export function readHost(search: string): HostId | undefined {
  return new URLSearchParams(search).get('host') === 'ordinance' ? 'ordinance' : undefined;
}

/** What the parent says when it can take a bundle */
export interface HostReady {
  source: 'ordinance';
  type: 'ordinance:ready';
  accepts: string[];
}

export function isHostReady(data: unknown): data is HostReady {
  if (typeof data !== 'object' || data === null) return false;
  const m = data as Record<string, unknown>;
  return m.source === 'ordinance' && m.type === 'ordinance:ready' && Array.isArray(m.accepts) && m.accepts.every((a) => typeof a === 'string');
}

export interface HostLink {
  /** Posts the zip to the parent, once, as a transferred buffer. False when the parent has not said it takes bundles. */
  sendBundle: (filename: string, zip: Uint8Array) => boolean;
  dispose: () => void;
}

/**
 * Announces Rootplant to the parent and listens for its answer. `onReady` runs each time the parent says that it takes
 * bundles. Without a parent (the page is not in a frame) nothing is announced and `onReady` never runs.
 */
export function connectHost(win: Window, version: string, onReady: () => void): HostLink {
  const parent = win.parent;
  const origin = win.location.origin;
  let ready = false;
  const framed = parent !== win && origin !== 'null';

  const onMessage = (ev: MessageEvent): void => {
    if (ev.source !== parent || ev.origin !== origin || !isHostReady(ev.data)) return;
    ready = ev.data.accepts.includes('bundle');
    if (ready) onReady();
  };

  if (framed) {
    win.addEventListener('message', onMessage);
    parent.postMessage({ source: 'rootplant', type: 'rootplant:hello', version }, origin);
  }

  return {
    sendBundle: (filename, zip) => {
      if (!framed || !ready) return false;
      // a copy, so the transfer leaves the bytes of the download untouched
      const buffer = zip.slice().buffer;
      parent.postMessage({ source: 'rootplant', type: 'rootplant:bundle', filename, zip: buffer }, origin, [buffer]);
      return true;
    },
    dispose: () => {
      if (framed) win.removeEventListener('message', onMessage);
    },
  };
}
