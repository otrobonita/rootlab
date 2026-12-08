/**
 * Rootplant Offline App-Shell Service Worker (RP-ARC-004).
 * Caches the app's own files so the generator, validator and UI work offline after the first load.
 *
 * - Every path is relative to this file, so the app also works offline when it is served from a sub-folder, as a
 *   plugin inside Ordinance.
 * - A page (a navigation) is fetched from the network first and taken from the cache only offline, so a new version is
 *   used as soon as it is deployed. Other files are taken from the cache and refreshed in the background.
 * - The cache name carries the app version, which the build writes in from Git (scripts/postbuild.mjs), so every build
 *   replaces the cache of the build before it. Served without a build, the name keeps its placeholder.
 */
const CACHE_NAME = 'rootplant-shell-__ROOTPLANT_VERSION__';
const SHELL = ['./', './index.html', './favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

/** Keeps a good same-origin answer in the cache. */
function remember(req, res) {
  if (res && res.status === 200 && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Network first for pages, so the newest deploy wins; the cache is the offline fallback
    event.respondWith(
      fetch(req)
        .then((res) => remember(req, res))
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match('./index.html')).then((page) => page || Response.error()),
        ),
    );
    return;
  }

  // Cache first for files (their names carry a content hash), refreshed in the background. With no copy and no
  // network, the answer is a network error, which the page sees as a failed load.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req)
        .then((res) => remember(req, res))
        .catch(() => cached || Response.error());
      return cached || fresh;
    }),
  );
});
