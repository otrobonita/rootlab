/**
 * Rootplant Standalone Entrypoint (RP-ARC-001, RP-ARC-004, RP-ARC-005).
 */

import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './ui/styles.css';

import { mountRootplant, registerRootplantElement } from './ui/app.ts';
import { readHost } from './ui/host-link.ts';
import { readViewParam } from './ui/view-mode.ts';
import { installButtonSounds, installSoundUnlock } from './ui/sound.ts';

registerRootplantElement();

const appRoot = document.getElementById('app');
if (appRoot) {
  // ?host=ordinance: embedded in Ordinance's frame (RP-ARC-008). ?view=simple or ?view=advanced: the view it opens in (RP-UX-072)
  mountRootplant(appRoot, { host: readHost(window.location.search), advanced: readViewParam(window.location.search) });
}

// UI sounds are on from the start at 20 % volume; the first click or key press unlocks audio
installSoundUnlock();
installButtonSounds();

// The offline service worker is for the built app only (RP-ARC-004). The dev server's files keep their names when they
// change, so a worker there would keep serving old code after an edit; in dev, a worker left from earlier is removed.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      // Relative to the page, so it also works when the app is served from a sub-folder (as a plugin in Ordinance)
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Without a worker the app still runs; it just doesn't work offline
      });
    } else {
      void removeServiceWorkers();
    }
  });
}

/** Removes every worker and offline cache of this origin, so the dev server's newest code is what runs. */
async function removeServiceWorkers(): Promise<void> {
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('rootplant-shell-')).map((k) => caches.delete(k)));
  } catch {
    // Nothing to remove, or the browser doesn't allow it here
  }
}
