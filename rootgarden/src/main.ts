/**
 * Rootgarden Standalone Entrypoint (RG-018).
 */

// The page is in English, and a name from a file can be in any language with these letters. What is not in them shows in a font
// of the computer, so no others are shipped.
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-ext-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-ext-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-ext-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-ext-600.css';
import './ui/styles.css';

import { aboutIsDue } from './ui/about.ts';
import { mountRootgarden } from './ui/app.ts';

const appRoot = document.getElementById('app');
if (appRoot) {
  const app = mountRootgarden(appRoot);
  if (aboutIsDue()) app.showAbout();
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Without a worker the app still runs; it just does not work offline
      });
    } else {
      void removeServiceWorkers();
    }
  });
}

async function removeServiceWorkers(): Promise<void> {
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('rootgarden-shell-')).map((k) => caches.delete(k)));
  } catch {
    // Nothing to remove, or the browser does not allow it here
  }
}
