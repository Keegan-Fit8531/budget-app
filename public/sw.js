// Network first, falling back to cache, so the app opens offline. On a weak signal, where a request neither
// answers nor fails, the network gets 3 seconds before the kept copy is used (its answer still refreshes it).
// Built files are the other way round: a file that changes gets a new name, so a kept copy is used without asking.
const CACHE = 'paydays-v1';
const WAIT_MS = 3000;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  let page = null;
  let slow = false;
  const get = () => fetch(e.request).then((res) => {
    // Only a good, whole response is kept for offline: an error page must never replace the app.
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      if (e.request.mode === 'navigate') page = res.clone();
    }
    return res;
  });
  if (isBuilt(e.request.url)) { e.respondWith(caches.match(e.request).catch(() => null).then((r) => r || get())); return; }
  const got = get();
  const late = new Promise((_, no) => setTimeout(() => { slow = true; no(); }, WAIT_MS));
  // The kept copy: the page itself stands in only for the page (a script given the page fails to load).
  // Nothing kept yet (the first open, a new build's file): it waits for the network after all.
  const kept = () => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match(self.registration.scope) : r));
  e.respondWith(Promise.race([got, late]).catch(() => kept().then((r) => r || got)));
  // A fresh copy of the page, opened: forget the files older builds used (every build's file names are new), so the
  // offline copy doesn't grow by a whole build on every update. Not when the kept page opened: it still needs its files.
  if (e.request.mode === 'navigate') e.waitUntil(got.then(() => !slow && page && page.text().then(prune)).catch(() => {}));
});

// A built file's name: name-hash.ext (Vite's 8-character hash), as the page and the files name each other.
const BUILT = /[\w.]+-[\w-]{8}\.(?:m?js|css|wasm|woff2?|png|svg)/g;
const isBuilt = (url) => {
  const path = new URL(url).pathname;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return path.includes('/assets/') && (name.match(BUILT) || [])[0] === name;
};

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
    if (isBuilt(req.url) && !keep.has(req.url.slice(req.url.lastIndexOf('/') + 1))) await cache.delete(req);
  }
}
