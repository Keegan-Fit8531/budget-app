import { readFileSync } from 'node:fs';
import { build, type Rollup } from 'vite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The app's offline copy (`public/sw.js`), run with a made-up browser around it: a cache, a network and its events.
const SITE = 'https://paydays.example/app/';
const code = readFileSync('public/sw.js', 'utf8');
const file = (text: string, status = 200) => ({ ok: status === 200, status, clone: () => file(text, status), text: async () => text });
type Res = ReturnType<typeof file>;

/** What the network has: a file, a status it answers with, or 'stuck' (it neither answers nor fails). Anything else: no connection. */
let online: Record<string, string | number | undefined>;
let asked: string[];
let kept: Map<string, Res>;
let ask: (name: string, mode?: string) => Promise<Res>;
/** How long something takes to answer (ms), if not at once. */
let wait: Record<string, number>;

beforeEach(() => {
  vi.useFakeTimers();
  online = {}; asked = []; kept = new Map(); wait = {};
  const at = (r: { url: string } | string) => (typeof r === 'string' ? r : r.url);
  const cache = {
    match: async (r: { url: string } | string) => kept.get(at(r)),
    put: async (r: { url: string } | string, res: Res) => void kept.set(at(r), res),
    keys: async () => [...kept.keys()].map((url) => ({ url })),
    delete: async (r: { url: string }) => kept.delete(r.url),
  };
  const net = (r: { url: string } | string): Promise<Res> => {
    const name = at(r).replace(SITE, '');
    asked.push(name);
    const got = online[name];
    if (got === 'stuck') return new Promise(() => {});
    if (got === undefined) return Promise.reject(new TypeError('Failed to fetch'));
    const res = typeof got === 'number' ? file('an error page', got) : file(got);
    return wait[name] ? new Promise((ok) => setTimeout(() => ok(res), wait[name])) : Promise.resolve(res);
  };
  const on: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (what: string, f: (e: unknown) => void) => { on[what] = f; }, registration: { scope: SITE }, skipWaiting: () => {}, clients: { claim: () => {} } };
  new Function('self', 'caches', 'fetch', 'location', code)(self, { ...cache, open: async () => cache }, net, new URL(SITE));
  ask = async (name, mode = 'cors') => {
    let answer: Promise<Res> | undefined; const after: Promise<unknown>[] = [];
    on.fetch({ request: { method: 'GET', url: SITE + name, mode }, respondWith: (p: Promise<Res>) => { answer = p; }, waitUntil: (p: Promise<unknown>) => after.push(p) });
    const late = vi.advanceTimersByTimeAsync(3000 + Math.max(0, ...Object.values(wait))); // as long as a kept copy waits for the network, and the network's own answer
    const res = await answer!;
    await late;
    if (online[name] !== 'stuck') await Promise.all(after);
    return res;
  };
});

/** A version of the app: its page, the files that names, and a page of the app only the main file names. */
const version = (v: string) => ({ '': `<script src="./assets/index-${v}.js">`, [`assets/index-${v}.js`]: `import("./DebtsPage-${v}.js")`, [`assets/DebtsPage-${v}.js`]: 'debts' });
const [ONE, TWO] = [version('aaaaaaaa'), version('bbbbbbbb')];
const names = () => [...kept.keys()].map((k) => k.replace(SITE, '')).sort();

describe('the offline copy (public/sw.js)', () => {
  it('a built file that’s kept is used without asking: a changed one gets a new name', async () => {
    online = { 'assets/DebtsPage-a1b2c3d4.js': 'debts' };
    expect(await (await ask('assets/DebtsPage-a1b2c3d4.js')).text()).toBe('debts');
    online = { 'assets/DebtsPage-a1b2c3d4.js': 'stuck' };
    expect(await (await ask('assets/DebtsPage-a1b2c3d4.js')).text()).toBe('debts');
    expect(asked).toEqual(['assets/DebtsPage-a1b2c3d4.js']);
  });

  it('the page is asked for first, and the kept one stands in when there’s no answer or no connection', async () => {
    online = ONE;
    await ask('', 'navigate');
    online = TWO;
    expect(await (await ask('', 'navigate')).text()).toBe(TWO['']);
    for (const net of [{ '': 'stuck' }, {}] as Record<string, string>[]) { online = net; expect(await (await ask('', 'navigate')).text()).toBe(TWO['']); }
  });

  it('an error page is never kept', async () => {
    online = { 'assets/DebtsPage-a1b2c3d4.js': 404 };
    expect((await ask('assets/DebtsPage-a1b2c3d4.js')).status).toBe(404);
    expect(kept.size).toBe(0);
  });

  it('opening the app keeps every file of its version, asked for or not (still locked, closed at once), and drops the last one’s', async () => {
    online = { ...ONE, 'icon.svg': 'icon' };
    await ask('icon.svg');
    for (const v of [ONE, TWO]) {
      online = v;
      await ask('', 'navigate');
      expect(names()).toEqual([...Object.keys(v), 'icon.svg'].sort());
    }
  });

  it.each([['a connection lost', undefined], ['a file gone (another version is already live)', 404]])('%s before all of a new version is here: the last one is still kept, whole', async (_, status) => {
    online = ONE;
    await ask('', 'navigate');
    for (const file of ['assets/index-bbbbbbbb.js', 'assets/DebtsPage-bbbbbbbb.js']) {
      online = { ...TWO, [file]: status };
      expect(await (await ask('', 'navigate')).text()).toBe(TWO['']);
      expect(kept.get(SITE)).toBeDefined();
      expect(await kept.get(SITE)!.text()).toBe(ONE['']);
      expect(names()).toEqual(expect.arrayContaining(Object.keys(ONE)));
    }
  });

  it('a new version that answers too late: the kept one opens and still has its files; the new one is there, whole, next time', async () => {
    online = ONE;
    await ask('', 'navigate');
    online = TWO; wait = { '': 5000 };
    expect(await (await ask('', 'navigate')).text()).toBe(ONE['']);
    expect(names()).toEqual([...new Set([...Object.keys(ONE), ...Object.keys(TWO)])].sort());
    expect(await kept.get(SITE)!.text()).toBe(TWO['']);
  });

  it.each([['its files', 'assets/DebtsPage-aaaaaaaa.js'], ['its page', '']])('opened again after an update while %s of the first are still arriving: what’s kept is one whole version', async (_, late) => {
    wait = { [late]: 2000 };
    online = { ...TWO, ...ONE };
    const first = ask('', 'navigate');
    if (!late) wait = {};
    online = { ...ONE, ...TWO };
    await Promise.all([first, ask('', 'navigate')]);
    const page = await kept.get(SITE)!.text();
    expect(names()).toEqual(Object.keys(page === ONE[''] ? ONE : TWO).sort());
  });

  it('a page that isn’t the app (a Wi-Fi sign-in page) doesn’t replace it', async () => {
    online = ONE;
    await ask('', 'navigate');
    online = { '': 'Sign in to the café’s Wi-Fi' };
    await ask('', 'navigate');
    online = {};
    expect(await (await ask('', 'navigate')).text()).toBe(ONE['']);
  });

  it('the real app: all its files are kept, and none is looked for that isn’t there, or no update would ever be kept', async () => {
    vi.useRealTimers();
    vi.stubEnv('NODE_ENV', 'production'); // as it's published
    const { output } = await build({ logLevel: 'silent', build: { write: false } }) as Rollup.RollupOutput;
    vi.unstubAllEnvs();
    online = Object.fromEntries(output.map((f) => [f.fileName === 'index.html' ? '' : f.fileName, f.type === 'chunk' ? f.code : Buffer.from(f.source).toString()]));
    vi.useFakeTimers();
    await ask('', 'navigate');
    expect(asked.filter((name) => online[name] === undefined), 'only looks like a built file’s name (BUILT in sw.js): change the text it’s in').toEqual([]);
    expect(names()).toEqual(Object.keys(online).sort());
  }, 120000);
});

it('nothing from another site holds up the first draw (index.html): the app stayed blank until the web font answered', () => {
  const links = readFileSync('index.html', 'utf8').match(/<(?:link|script)\b[^>]*https:[^>]*>/g) ?? [];
  expect(links.filter((l) => /rel="stylesheet"|<script/.test(l) && !/media="print" onload="this\.media = 'all'"/.test(l)), 'fetch it as media="print" and switch it on when it comes').toEqual([]);
  expect(links.some((l) => l.includes('rel="stylesheet"'))).toBe(true);
});
