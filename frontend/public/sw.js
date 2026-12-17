/* Preparation Mate service worker.
   Caches the app shell and static assets only. API and auth requests
   are never cached, so offline mode can open the shell but cannot
   show stale account data. Bump VERSION to ship a new shell.

   Cache-poisoning rule: only successful (response.ok) responses are
   ever stored. A 404/500 navigation or asset must not become the
   offline shell or a cache-first "asset" that sticks after the
   deploy is fixed. */
const VERSION = 'pm-shell-v5';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg'];

self.addEventListener('install', (event) => {
  // cache.addAll rejects if any shell URL is not a 2xx, so a broken
  // deploy fails install and the previous worker keeps serving.
  // No skipWaiting here: the new worker waits until the user accepts
  // the update prompt (see registerSW.js), so it never swaps the
  // shell under an in-progress quiz.
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never cache API, auth, or cross-origin requests.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navigations: network first, cached shell when offline. Only an
  // ok HTML response refreshes the cached shell; an error page is
  // returned to the user but never stored.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response.headers.get('content-type') || '';
          if (response.ok && contentType.includes('text/html')) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static assets: cache first, then network and store ok responses
  // only. A missing hashed asset now 404s (asset-aware SPA fallback
  // in vercel.json) and that 404 is not cached.
  if (['script', 'style', 'image', 'font'].includes(request.destination)
      || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      }))
    );
  }
});
