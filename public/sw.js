// Network first, falling back to cache, so the app opens offline. On a weak signal, where a request neither
// answers nor fails, the network gets 3 seconds before the kept copy is used (its answer still refreshes it).
// Built files are the other way round: a file that changes gets a new name, so a kept copy is used without asking.
const CACHE = 'paydays-v1';
const WAIT_MS = 3000;
let keeping = Promise.resolve();
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const opening = e.request.mode === 'navigate';
  let page = null;
  let slow = false;
  const get = () => fetch(e.request).then((res) => {
    // Only a good, whole response is kept for offline: an error page must never replace the app.
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      if (opening) page = copy; // kept once its files are, below
      else caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
    }
    return res;
  });
  if (isBuilt(e.request.url)) { e.respondWith(caches.match(e.request).catch(() => null).then((r) => r || get())); return; }
  const got = get();
  const late = new Promise((_, no) => setTimeout(() => { slow = true; no(); }, WAIT_MS));
  // The kept copy: the page itself stands in only for the page (a script given the page fails to load).
  // Nothing kept yet (the first open, a new build's file): it waits for the network after all.
  const kept = () => caches.match(e.request).then((r) => r || (opening ? caches.match(self.registration.scope) : r));
  e.respondWith(Promise.race([got, late]).catch(() => kept().then((r) => r || got)));
  // One at a time: opened twice, either side of an update, each would drop the other's files.
  const keep = () => {
    const wasSlow = slow; // not once it's waited its turn
    if (page) keeping = keeping.then(() => keepVersion(e.request, page, wasSlow)).catch(() => {});
    return keeping;
  };
  if (opening) e.waitUntil(got.then(keep, () => {}));
});

// A built file's name: name-hash.ext (Vite's 8-character hash), as the page and the files name each other.
const BUILT = /[\w.]+-[\w-]{8}\.(?:m?js|css|wasm|woff2?|png|svg)/g;
const isBuilt = (url) => {
  const path = new URL(url).pathname;
  const name = path.slice(path.lastIndexOf('/') + 1);
  return path.includes('/assets/') && (name.match(BUILT) || [])[0] === name;
};

/**
 * Keep the version just opened: every file its page reaches (and what those load, a few levels down), even those not asked
 * for yet, as the app may be locked or closed before it asks. Then the page itself, then forget the files only older
 * versions used, so the offline copy doesn't grow with every update. In that order, so what's kept is always one whole
 * version: when the connection goes half way, or a file is gone (another version is already live), that's still the last one.
 * `slow`: the kept page opened instead, so the files it uses stay until next time.
 */
async function keepVersion(request, page, slow) {
  const cache = await caches.open(CACHE);
  const named = (await page.clone().text()).match(BUILT) || [];
  // Not the app (a Wi-Fi sign-in page): what's kept stays.
  if (!named.length) return;
  const keep = new Set(named);
  const todo = [...keep];
  for (let n = 0; todo.length && n < 200; n++) {
    const name = todo.shift();
    if (!/\.(?:m?js|css)$/.test(name)) continue;
    const url = new URL(`assets/${name}`, self.registration.scope).href;
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url); // No connection: this stops here.
      if (!res.ok) return;
      await cache.put(url, res.clone());
    }
    for (const more of (await res.text()).match(BUILT) || []) if (!keep.has(more)) { keep.add(more); todo.push(more); }
  }
  await cache.put(request, page);
  if (slow) return;
  for (const req of await cache.keys()) {
    if (isBuilt(req.url) && !keep.has(req.url.slice(req.url.lastIndexOf('/') + 1))) await cache.delete(req);
  }
}
