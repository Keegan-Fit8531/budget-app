// Network first, falling back to cache, so the app opens offline.
const CACHE = 'paydays-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  let page = null;
  const got = fetch(e.request).then((res) => {
    // Only a good, whole response is kept for offline: an error page must never replace the app.
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      if (e.request.mode === 'navigate') page = res.clone();
    }
    return res;
  });
  e.respondWith(got.catch(() => caches.match(e.request).then((r) => r || caches.match(self.registration.scope))));
  // A fresh copy of the page: forget the files older builds used (every build's file names are new), so the
  // offline copy doesn't grow by a whole build on every update.
  if (e.request.mode === 'navigate') e.waitUntil(got.then(() => page && page.text().then(prune)).catch(() => {}));
});

// A built file's name: name-hash.ext (Vite's 8-character hash), as the page and the files name each other.
const BUILT = /[\w.]+-[\w-]{8}\.(?:m?js|css|wasm|woff2?|png|svg)/g;

/** Keep the files this build reaches from its page (and what those load, a few levels down); drop other built files. */
async function prune(html) {
  const cache = await caches.open(CACHE);
  const keep = new Set(html.match(BUILT) || []);
  const todo = [...keep];
  for (let n = 0; todo.length && n < 60; n++) {
    const name = todo.shift();
    if (!/\.(?:m?js|css)$/.test(name)) continue;
    const url = new URL(`assets/${name}`, self.registration.scope).href;
    const res = (await cache.match(url)) || (await fetch(url).catch(() => null));
    if (!res || !res.ok) continue;
    for (const more of (await res.clone().text()).match(BUILT) || []) if (!keep.has(more)) { keep.add(more); todo.push(more); }
  }
  // Nothing found (an odd page): keep everything rather than lose the offline copy.
  if (!keep.size) return;
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (path.includes('/assets/') && (name.match(BUILT) || [])[0] === name && !keep.has(name)) await cache.delete(req);
  }
}
