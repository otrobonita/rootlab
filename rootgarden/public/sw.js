/**
 * Rootgarden Offline App-Shell Service Worker (RG-018).
 * Caches the app's own files so the viewer works offline after the first load.
 */
const CACHE_NAME = 'rootgarden-shell-__ROOTGARDEN_VERSION__';
const SHELL = ['./', './index.html', './favicon.svg', './powder.svg', './example/medicine-orders.zip', './example/simple-tool.answer.json'];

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
    event.respondWith(
      fetch(req)
        .then((res) => remember(req, res))
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match('./index.html')).then((page) => page || Response.error()),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req)
        .then((res) => remember(req, res))
        .catch(() => cached || Response.error());
      return cached || fresh;
    }),
  );
});
