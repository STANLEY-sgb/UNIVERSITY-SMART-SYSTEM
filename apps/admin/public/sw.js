/* App-shell cache so the console still loads with no network. API data is saved separately, per signed-in person (lib/api.ts). */
const CACHE = 'kiu-console-shell-v3';
const SCOPE = new URL(self.registration.scope).pathname;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'manifest.webmanifest', 'favicon.ico', 'icon-192.png'].map((p) => new URL(p, self.registration.scope).href)))); });
// drop older caches (earlier versions could hold API answers when the API is proxied under /api on the same origin)
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // only the app shell: API answers (personal records, the live event stream) are never stored or intercepted here
  // nor another app's pages when the apps share one domain (console at /, wallet at /wallet/, reader at /reader/)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || !url.pathname.startsWith(SCOPE) || (SCOPE === '/' && /^\/(wallet|reader)\//.test(url.pathname))) return;
  e.respondWith(
    fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreVary: true }).then((r) => r || caches.match(self.registration.scope, { ignoreVary: true }))),
  );
});

// The page tells the worker which hashed assets it loaded, so a later offline reload can serve the whole app shell.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'CACHE' && Array.isArray(e.data.urls)) {
    e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => undefined)))));
  }
});
