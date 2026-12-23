import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The app's offline copy (`public/sw.js`), run with a made-up browser around it: a cache, a network and its events.
const SITE = 'https://paydays.example/app/';
const code = readFileSync('public/sw.js', 'utf8');
const file = (text: string, status = 200) => ({ ok: status === 200, status, clone: () => file(text, status), text: async () => text });
type Res = ReturnType<typeof file>;

/** What the network has: a file, a status it answers with, or 'stuck' (it neither answers nor fails). Anything else: no connection. */
let online: Record<string, string | number>;
let asked: string[];
let kept: Map<string, Res>;
let ask: (name: string, mode?: string) => Promise<Res>;

beforeEach(() => {
  vi.useFakeTimers();
  online = {}; asked = []; kept = new Map();
  const cache = {
    match: async (r: { url: string } | string) => kept.get(typeof r === 'string' ? r : r.url),
    put: async (r: { url: string }, res: Res) => void kept.set(r.url, res),
    keys: async () => [...kept.keys()].map((url) => ({ url })),
    delete: async (r: { url: string }) => kept.delete(r.url),
  };
  const net = (r: { url: string } | string): Promise<Res> => {
    const name = (typeof r === 'string' ? r : r.url).replace(SITE, '');
    asked.push(name);
    const got = online[name];
    if (got === 'stuck') return new Promise(() => {});
    return got === undefined ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(typeof got === 'number' ? file('an error page', got) : file(got));
  };
  const on: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (what: string, f: (e: unknown) => void) => { on[what] = f; }, registration: { scope: SITE }, skipWaiting: () => {}, clients: { claim: () => {} } };
  new Function('self', 'caches', 'fetch', 'location', code)(self, { ...cache, open: async () => cache }, net, new URL(SITE));
  ask = async (name, mode = 'cors') => {
    let answer: Promise<Res> | undefined; const after: Promise<unknown>[] = [];
    on.fetch({ request: { method: 'GET', url: SITE + name, mode }, respondWith: (p: Promise<Res>) => { answer = p; }, waitUntil: (p: Promise<unknown>) => after.push(p) });
    const late = vi.advanceTimersByTimeAsync(3000); // as long as a kept copy waits for the network
    const res = await answer!;
    await late;
    if (online[name] !== 'stuck') await Promise.all(after);
    return res;
  };
});

describe('the offline copy (public/sw.js)', () => {
  it('a built file that’s kept is used without asking: a changed one gets a new name', async () => {
    online = { 'assets/DebtsPage-a1b2c3d4.js': 'debts' };
    expect(await (await ask('assets/DebtsPage-a1b2c3d4.js')).text()).toBe('debts');
    online = { 'assets/DebtsPage-a1b2c3d4.js': 'stuck' };
    expect(await (await ask('assets/DebtsPage-a1b2c3d4.js')).text()).toBe('debts');
    expect(asked).toEqual(['assets/DebtsPage-a1b2c3d4.js']);
  });

  it('the page is asked for first, and the kept one stands in when there’s no answer or no connection', async () => {
    online = { '': 'page one' };
    await ask('', 'navigate');
    online = { '': 'page two' };
    expect(await (await ask('', 'navigate')).text()).toBe('page two');
    for (const net of [{ '': 'stuck' }, {}] as Record<string, string>[]) { online = net; expect(await (await ask('', 'navigate')).text()).toBe('page two'); }
  });

  it('an error page is never kept', async () => {
    online = { 'assets/DebtsPage-a1b2c3d4.js': 404 };
    expect((await ask('assets/DebtsPage-a1b2c3d4.js')).status).toBe(404);
    expect(kept.size).toBe(0);
  });

  it('a new version’s page drops the files only the old one used, and keeps those the new one names, a file inside another too', async () => {
    online = { '': '<script src="./assets/index-aaaaaaaa.js">', 'assets/index-aaaaaaaa.js': 'import("./DebtsPage-bbbbbbbb.js")', 'assets/DebtsPage-bbbbbbbb.js': 'debts', 'icon.svg': 'icon' };
    for (const f of ['', 'assets/index-aaaaaaaa.js', 'assets/DebtsPage-bbbbbbbb.js', 'icon.svg']) await ask(f, f ? 'cors' : 'navigate');
    online = { '': '<script src="./assets/index-cccccccc.js">', 'assets/index-cccccccc.js': 'import("./DebtsPage-bbbbbbbb.js")' };
    await ask('', 'navigate');
    expect([...kept.keys()].map((k) => k.replace(SITE, ''))).toEqual(['', 'assets/DebtsPage-bbbbbbbb.js', 'icon.svg']);
  });
});

it('nothing from another site holds up the first draw (index.html): the app stayed blank until the web font answered', () => {
  const links = readFileSync('index.html', 'utf8').match(/<(?:link|script)\b[^>]*https:[^>]*>/g) ?? [];
  expect(links.filter((l) => /rel="stylesheet"|<script/.test(l) && !/media="print" onload="this\.media = 'all'"/.test(l)), 'fetch it as media="print" and switch it on when it comes').toEqual([]);
  expect(links.some((l) => l.includes('rel="stylesheet"'))).toBe(true);
});
