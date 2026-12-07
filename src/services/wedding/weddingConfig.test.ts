import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWeddingLink, readWeddingCode, readWeddingConfig, takeWeddingLink, weddingLink, writeWeddingConfig } from './weddingConfig';
import { pullChanges, sendCopy } from './weddingApi';

// All made up: a planner at example.supabase.co, with a made-up key.
const KEY = 'k'.repeat(40);
const code = (d: object) => btoa(JSON.stringify(d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const good = { v: 1, url: 'https://example.supabase.co', apikey: 'test-public-key', key: KEY };

/** Just enough of a browser (the tests run in Node): its address, history and storage. */
function fakeBrowser() {
  const saved = new Map<string, string>();
  const loc = { pathname: '/', search: '', hash: '' };
  vi.stubGlobal('location', loc);
  vi.stubGlobal('history', { replaceState: (_s: unknown, _t: string, url: string) => { loc.hash = url.slice(url.indexOf('#')); } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); } });
  const said: string[] = [];
  vi.stubGlobal('window', { dispatchEvent: (e: Event) => said.push(e.type) });
  return { loc, said };
}

describe('the wedding planner’s link', () => {
  let said: string[] = [];
  beforeEach(() => { said = fakeBrowser().said; });
  afterEach(() => { clearWeddingLink(); vi.unstubAllGlobals(); });

  it('reads a code, or a whole link pasted', () => {
    expect(readWeddingCode(code(good))).toEqual({ ok: true, config: { url: 'https://example.supabase.co', apikey: 'test-public-key', key: KEY } });
    expect(readWeddingCode(` https://paydays.example/#/wedding/${code(good)}. `)).toMatchObject({ ok: true });
  });

  it('refuses one that isn’t from the planner, or sends the budget over plain http', () => {
    expect(readWeddingCode('hello')).toMatchObject({ ok: false });
    expect(readWeddingCode(code({ ...good, key: 'short' }))).toMatchObject({ ok: false });
    expect(readWeddingCode(code({ ...good, url: 'http://example.com' }))).toMatchObject({ ok: false });
    expect(readWeddingCode(code({ ...good, url: 'javascript:alert(1)' }))).toMatchObject({ ok: false });
    // A planner being tried out on this computer or your own network.
    expect(readWeddingCode(code({ ...good, url: 'http://127.0.0.1:8787' }))).toMatchObject({ ok: true, config: { url: 'http://127.0.0.1:8787' } });
    expect(readWeddingCode(code({ ...good, url: 'http://192.168.1.20:8787' }))).toMatchObject({ ok: true });
  });

  it('opened from the link: offers it in Settings without connecting, and takes it out of the address', () => {
    location.hash = `#/wedding/${code(good)}`;
    takeWeddingLink();
    expect(location.hash).toBe('#/settings');
    expect(weddingLink()).toMatchObject({ ok: true });
    // The page follows (it was opened with the app already open: replaceState alone says nothing).
    expect(said).toEqual(['hashchange', 'paydays:wedding-link']);
    expect(readWeddingConfig()).toBeNull();
    writeWeddingConfig({ ...good, goalId: 'w' });
    expect(readWeddingConfig()).toMatchObject({ key: KEY, goalId: 'w' });
  });

  it('asks the planner with its key, and says what went wrong in plain words', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ops: [{ id: 'c_1', op: 'edit', fields: { amount: 100 }, at: 't1' }, { id: 'bad' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const conf = { url: good.url, apikey: good.apikey, key: KEY };
    expect(await pullChanges(conf)).toEqual([{ id: 'c_1', op: 'edit', fields: { amount: 100 }, at: 't1' }]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.supabase.co/rest/v1/rpc/paydays_wedding_pull');
    expect(JSON.parse(String(init.body))).toEqual({ p_key: KEY });

    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'P0001', message: 'This connection is no longer valid.' }), { status: 400 }));
    await expect(sendCopy(conf, { costs: [], goal: { name: 'Goal', saved: 0 }, people: [], categories: [] }, [])).rejects.toThrow('This connection is no longer valid.');
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404 }));
    await expect(pullChanges(conf)).rejects.toThrow('The wedding planner isn’t set up to sync yet.');
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(pullChanges(conf)).rejects.toThrow('Offline');
  });
});
