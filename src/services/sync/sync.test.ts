import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedBudget } from '../../core/seed';
import { joinRepo, leaveRepo, planSync, pullBudget, pushBudget, readSyncBase, readSyncConfig, SyncError, writeSyncBase, writeSyncConfig, type SyncConfig } from './sync';

const c: SyncConfig = { repo: 'me/budget-data', path: 'budget.json', token: 't' };

/** A pretend GitHub contents API holding one file. `big`: answer as GitHub does for a file over 1 MB (no content). */
function fakeGitHub({ big = false } = {}) {
  const file: { content?: string; sha?: string } = {};
  let n = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/git/blobs/')) {
      const raw = (init?.headers as Record<string, string>)?.Accept?.includes('raw');
      return url.endsWith(`/${file.sha}`) && raw ? new Response(new TextDecoder().decode(Uint8Array.from(atob(file.content!), (ch) => ch.charCodeAt(0)))) : new Response('{}', { status: 404 });
    }
    if (big && !init?.method && file.sha) return Response.json({ content: '', encoding: 'none', sha: file.sha });
    if (!url.includes('/contents/')) return new Response('{}', { status: 200 }); // the repo exists
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as { content: string; sha?: string };
      if (file.sha !== body.sha) return new Response('{}', { status: 409 });
      file.content = body.content; file.sha = `v${++n}`;
      return Response.json({ content: { sha: file.sha } });
    }
    return file.sha ? Response.json({ content: file.content, sha: file.sha }) : new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('sync with a private GitHub repo', () => {
  it('no file yet: pull gives nothing, and the first push creates it', async () => {
    fakeGitHub();
    expect(await pullBudget(c)).toBeNull();
    const b = { ...structuredClone(seedBudget), updatedAt: '2026-11-13T00:00:00Z' };
    const sha = await pushBudget(c, b);
    expect(sha).toBe('v1');
    expect((await pullBudget(c))!.budget).toEqual(b);
  });
  it('keeps names and symbols intact (e.g. "Café · ā")', async () => {
    fakeGitHub();
    const b = structuredClone(seedBudget);
    b.accounts[0].name = 'Café · ā';
    await pushBudget(c, b);
    expect((await pullBudget(c))!.budget.accounts[0].name).toBe('Café · ā');
  });
  it('a file over 1 MB (GitHub sends no content) is read from its blob, the same version', async () => {
    const fetch = fakeGitHub({ big: true });
    const b = { ...structuredClone(seedBudget), updatedAt: '2026-12-20T00:00:00Z' };
    const sha = await pushBudget(c, b);
    const got = await pullBudget(c);
    expect(got).toEqual({ budget: b, sha });
    expect(fetch.mock.calls.some(([u]) => String(u).endsWith(`/git/blobs/${sha}`))).toBe(true);
  });
  it('saving over a copy changed in another browser is refused, so nothing is lost', async () => {
    fakeGitHub();
    const first = await pushBudget(c, seedBudget);
    await pushBudget(c, seedBudget, first); // another browser saves
    await expect(pushBudget(c, seedBudget, first)).rejects.toMatchObject({ status: 409 });
  });
  it('a bad token says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(pullBudget(c)).rejects.toBeInstanceOf(SyncError);
    await expect(pullBudget(c)).rejects.toThrow(/token/);
  });
});

describe('connect another device by QR code', () => {
  function stubBrowser(hash = '') {
    const store = new Map<string, string>();
    const loc = { origin: 'https://me.github.io', pathname: '/budget-app/', hash };
    const replaceState = vi.fn((_: unknown, __: string, url: string) => { loc.hash = url.slice(url.indexOf('#')); });
    vi.stubGlobal('location', loc);
    vi.stubGlobal('history', { replaceState });
    vi.stubGlobal('window', { dispatchEvent: () => {} });
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    return { loc, replaceState };
  }
  it('a link is held to confirm and cleared from the address, but connects nothing on its own', async () => {
    const { pairingLink, takePairingFromUrl, pairingOffer, readSyncConfig } = await import('./sync');
    stubBrowser();
    const link = pairingLink({ repo: 'me/budget-data', path: 'budget.json', token: 'secret' }, 1_000);
    expect(link.startsWith('https://me.github.io/budget-app/#/connect/')).toBe(true);
    expect(link).not.toContain('secret'); // encoded, not readable at a glance
    const b = stubBrowser(link.slice(link.indexOf('#')));
    takePairingFromUrl(2_000);
    expect(pairingOffer()).toMatchObject({ ok: true, offer: { config: { repo: 'me/budget-data', token: 'secret' } } });
    expect(b.loc.hash).toBe('#/settings');
    // The crux: opening the link saves no repo or token. That happens only when you press Connect in Settings.
    expect(readSyncConfig()).toBeNull();
  });
  it('a bank passphrase it carries is saved only when the link is applied', async () => {
    const { pairingLink, takePairingFromUrl, pairingOffer, applyPairingKeys } = await import('./sync');
    const { readBankConfig } = await import('../bank/bankConfig');
    stubBrowser();
    const link = pairingLink({ repo: 'me/budget-data', path: 'budget.json', token: 'secret' }, 1_000, undefined, 'four random words here');
    expect(link).not.toContain('four random');
    stubBrowser(link.slice(link.indexOf('#')));
    takePairingFromUrl(2_000);
    const o = pairingOffer();
    expect(o).toMatchObject({ ok: true });
    expect(readBankConfig()).toBeNull(); // held, not saved
    if (o?.ok) applyPairingKeys(o.offer);
    expect(readBankConfig()).toMatchObject({ key: 'four random words here' });
  });
  it('an old code (over 10 minutes) is refused and saves nothing', async () => {
    const { pairingLink, takePairingFromUrl, pairingOffer, readSyncConfig } = await import('./sync');
    stubBrowser();
    const link = pairingLink({ repo: 'me/budget-data', path: 'budget.json', token: 'secret' }, 0);
    stubBrowser(link.slice(link.indexOf('#')));
    takePairingFromUrl(11 * 60_000);
    expect(pairingOffer()).toMatchObject({ ok: false });
    expect(readSyncConfig()).toBeNull();
  });
  it('can carry the Google key, applied only on confirm; without it, the key on this device is left alone', async () => {
    const { pairingLink, takePairingFromUrl, pairingOffer, applyPairingKeys } = await import('./sync');
    const { readReaderConfig, writeReaderConfig } = await import('../reader/config');
    stubBrowser();
    const withKey = pairingLink({ repo: 'me/budget-data', path: 'budget.json', token: 'secret' }, 1_000, 'AIza-test-key');
    expect(withKey).not.toContain('AIza');
    stubBrowser(withKey.slice(withKey.indexOf('#')));
    takePairingFromUrl(2_000);
    const o1 = pairingOffer();
    expect(o1).toMatchObject({ ok: true, offer: { aiKey: 'AIza-test-key' } });
    expect(readReaderConfig()).toBeNull(); // held, not saved
    if (o1?.ok) applyPairingKeys(o1.offer);
    expect(readReaderConfig()).toMatchObject({ key: 'AIza-test-key' });
    // A link without the key keeps the key already on this device when applied.
    const without = pairingLink({ repo: 'me/budget-data', path: 'budget.json', token: 'secret' }, 1_000);
    stubBrowser(without.slice(without.indexOf('#')));
    writeReaderConfig({ provider: 'gemini', key: 'already-here' });
    takePairingFromUrl(2_000);
    const o2 = pairingOffer();
    expect(o2).toMatchObject({ ok: true });
    if (o2?.ok) { expect(o2.offer.aiKey).toBeUndefined(); applyPairingKeys(o2.offer); }
    expect(readReaderConfig()).toMatchObject({ key: 'already-here' });
    // An old-style link, made before the key field existed.
    const old = `#/connect/${btoa(JSON.stringify({ r: 'me/budget-data', p: 'budget.json', t: 'secret', e: 5_000 })).replace(/=+$/, '')}`;
    stubBrowser(old);
    takePairingFromUrl(2_000);
    expect(pairingOffer()).toMatchObject({ ok: true, offer: { config: { token: 'secret' } } });
  });
  it('a normal address is left alone', async () => {
    const { takePairingFromUrl, pairingOffer, clearPairingOffer } = await import('./sync');
    clearPairingOffer();
    const b = stubBrowser('#/planner');
    takePairingFromUrl();
    expect(pairingOffer()).toBeNull();
    expect(b.replaceState).not.toHaveBeenCalled();
  });
});

describe('connecting again (the token expired, so a new one goes in)', () => {
  const kept = { sha: 'v1', updatedAt: 'T1' };
  /** Connected to me/budget-data with a token that has expired: it last synced at T1. */
  const connected = () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    writeSyncConfig(c); writeSyncBase(kept);
  };
  const renewed = { ...c, token: 'new' };

  it('with changes the repo hasn’t got: they’re still changes to sync, not replaced by the repo’s older copy', () => {
    connected();
    leaveRepo('T5');
    expect(readSyncConfig()).toBeNull();
    expect(joinRepo({ ...renewed, repo: 'Me/Budget-Data' })).toBe(false); // not new here
    expect(readSyncBase()).toMatchObject(kept);
    expect(planSync({ updatedAt: 'T5' }, { budget: { updatedAt: 'T1' }, sha: 'v1' }, readSyncBase())).toEqual({ take: 'local', keepRemote: false });
  });
  it('by code, without disconnecting first: the same', () => {
    connected();
    expect(joinRepo(renewed)).toBe(false);
    expect(readSyncConfig()).toEqual(renewed);
    expect(readSyncBase()).toEqual(kept);
  });
  it('nothing left to send, another repo, or never connected: the repo’s copy is the one to use', () => {
    connected();
    leaveRepo('T1');
    expect(joinRepo(renewed)).toBe(true);
    connected();
    leaveRepo('T5');
    expect(joinRepo({ ...renewed, repo: 'me/another' })).toBe(true);
    expect(readSyncBase()).toEqual({});
    writeSyncConfig(null);
    expect(joinRepo(c)).toBe(true);
  });
});

describe('which copy a sync keeps (planSync)', () => {
  const at = (t: string) => ({ updatedAt: t });
  const remote = (t: string, sha: string) => ({ budget: at(t), sha });
  const base = { sha: 'v1', updatedAt: 'T1' };
  it('nothing changed since the last sync: nothing to do', () => {
    expect(planSync(at('T1'), remote('T1', 'v1'), base)).toEqual({ take: 'none' });
  });
  it('only this browser changed: it is saved, nothing to keep', () => {
    expect(planSync(at('T2'), remote('T1', 'v1'), base)).toEqual({ take: 'local', keepRemote: false });
  });
  it('only the repo changed: its copy is used, nothing to keep', () => {
    expect(planSync(at('T1'), remote('T2', 'v2'), base)).toEqual({ take: 'remote', keepLocal: false });
  });
  it('both changed and this browser is newer: the repo’s changes are kept as a saved copy before saving over them', () => {
    expect(planSync(at('T3'), remote('T2', 'v2'), base)).toEqual({ take: 'local', keepRemote: true });
  });
  it('both changed and the repo is newer: this browser’s changes are kept as a saved copy', () => {
    expect(planSync(at('T2'), remote('T3', 'v2'), base)).toEqual({ take: 'remote', keepLocal: true });
  });
  it('no record of the last sync (first run): whichever copy is replaced is kept', () => {
    expect(planSync(at('T3'), remote('T2', 'v2'), {})).toEqual({ take: 'local', keepRemote: true });
    expect(planSync(at('T2'), remote('T3', 'v2'), {})).toEqual({ take: 'remote', keepLocal: true });
  });
  it('just connected: the repo’s copy comes in, and what this browser had is kept', () => {
    expect(planSync(at('T5'), remote('T2', 'v2'), {}, true)).toEqual({ take: 'remote', keepLocal: true });
  });
  it('a blank browser (never changed) takes the repo’s copy without keeping the blank one', () => {
    expect(planSync({}, remote('T2', 'v2'), {})).toEqual({ take: 'remote', keepLocal: false });
  });
  it('no file in the repo yet: this browser’s copy is saved', () => {
    expect(planSync(at('T1'), null, {})).toEqual({ take: 'local', keepRemote: false });
  });
});
