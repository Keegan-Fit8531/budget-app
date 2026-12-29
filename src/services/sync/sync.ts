import { BANK_URL, readBankConfig, writeBankConfig } from '../bank/bankConfig';
import { readReaderConfig, writeReaderConfig } from '../reader/config';
import type { Budget } from '../../core/types';
import { looksLikeBudget } from '../../core/valid';

/**
 * Sync with a file in a private GitHub repo, so every browser sees the same budget. Each browser keeps
 * the repo name and a GitHub token (one that can only read and write that repo) in its own storage.
 */
export interface SyncConfig {
  /** owner/name of a private repo, e.g. you/budget-data */
  repo: string;
  /** File in the repo the budget is saved to. */
  path: string;
  token: string;
}

const CONF_KEY = 'paydays.sync';

export function readSyncConfig(): SyncConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONF_KEY) ?? 'null') as SyncConfig | null;
    return c && c.repo && c.token ? { ...c, path: c.path || 'budget.json' } : null;
  } catch { return null; }
}

export function writeSyncConfig(c: SyncConfig | null): void {
  try { if (c) localStorage.setItem(CONF_KEY, JSON.stringify(c)); else localStorage.removeItem(CONF_KEY); } catch { /* ignore */ }
}

export class SyncError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

const repoUrl = (c: SyncConfig) => `https://api.github.com/repos/${c.repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')}`;

function url(c: SyncConfig): string {
  return `${repoUrl(c)}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`;
}

function headers(c: SyncConfig): HeadersInit {
  return { Authorization: `Bearer ${c.token.trim()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

function explain(status: number): string {
  if (status === 401) return 'GitHub didn’t accept the token. It may have expired: make a new one.';
  if (status === 403) return 'The token can’t write to that repo. Give it Contents: Read and write.';
  if (status === 404) return 'Couldn’t find that repo. Check the name, and that the token can access it.';
  return `GitHub said ${status}. Try again in a moment.`;
}

export interface Remote { budget: Budget; sha: string }

/** The budget saved in the repo, or null if there's no file yet. */
export async function pullBudget(c: SyncConfig): Promise<Remote | null> {
  let res: Response;
  try { res = await fetch(url(c), { headers: headers(c), cache: 'no-store' }); } catch { throw new SyncError('Offline: couldn’t reach GitHub.', 0); }
  if (res.status === 404) {
    // Tell a missing file apart from a missing (or inaccessible) repo.
    const repo = await fetch(url(c).replace(/\/contents\/.*$/, ''), { headers: headers(c), cache: 'no-store' }).catch(() => null);
    if (repo?.ok) return null;
    throw new SyncError(explain(404), 404);
  }
  if (!res.ok) throw new SyncError(explain(res.status), res.status);
  const json = await res.json() as { content?: string; encoding?: string; sha: string };
  // Over 1 MB GitHub leaves the content out (encoding "none"): read that version's blob as it is instead.
  const text = json.content && json.encoding !== 'none' ? fromBase64(json.content) : await rawBlob(c, json.sha);
  let budget: unknown;
  try { budget = JSON.parse(text); } catch { budget = null; }
  if (!looksLikeBudget(budget)) throw new SyncError('The file in the repo isn’t a budget.', 422);
  return { budget, sha: json.sha };
}

/** One version of the file (by its sha), whatever its size (the blob API serves up to 100 MB). */
async function rawBlob(c: SyncConfig, sha: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${repoUrl(c)}/git/blobs/${encodeURIComponent(sha)}`, { headers: { ...headers(c), Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
  } catch { throw new SyncError('Offline: couldn’t reach GitHub.', 0); }
  if (!res.ok) throw new SyncError(explain(res.status), res.status);
  return res.text();
}

// What this browser and the repo last had in common (the repo's version and the budget's updatedAt), so a
// sync can tell "only one side changed" from "both did" and keep the copy it replaces (state/store.tsx).
const BASE_KEY = 'paydays.sync.base';
export interface SyncBase {
  sha?: string;
  updatedAt?: string;
  /** Disconnected with changes this repo hasn't got (`leaveRepo`). */
  repo?: string;
}
export function readSyncBase(): SyncBase {
  try { return (JSON.parse(localStorage.getItem(BASE_KEY) ?? 'null') as SyncBase | null) ?? {}; } catch { return {}; }
}
export function writeSyncBase(b: SyncBase | null): void {
  try { if (b) localStorage.setItem(BASE_KEY, JSON.stringify(b)); else localStorage.removeItem(BASE_KEY); } catch { /* ignore */ }
}

/**
 * Disconnect this browser, whose budget is from `updatedAt`. If the repo hasn't got its latest changes (the token had
 * expired), that's remembered: connecting again took the repo's copy, and what was changed since the token went was gone.
 */
export function leaveRepo(updatedAt: string | undefined): void {
  const c = readSyncConfig(), base = readSyncBase();
  writeSyncConfig(null);
  writeSyncBase(c && updatedAt !== base.updatedAt ? { ...base, repo: c.repo } : null);
}

/** Connect this browser. True when the repo is new to it, so the repo's copy is the one to use; else it's a sync like any other. */
export function joinRepo(c: SyncConfig): boolean {
  const before = readSyncConfig()?.repo ?? readSyncBase().repo;
  const known = before?.toLowerCase() === c.repo.toLowerCase();
  writeSyncConfig(c);
  if (!known) writeSyncBase(null);
  return !known;
}

export type SyncPlan =
  | { take: 'none' }
  /** Use the repo's copy. `keepLocal`: this browser had changes the repo hasn't, kept as a saved copy first. */
  | { take: 'remote'; keepLocal: boolean }
  /** Save this browser's copy to the repo. `keepRemote`: the repo had changes this browser never saw, kept first. */
  | { take: 'local'; keepRemote: boolean };

/** Which copy a sync keeps: the newest `updatedAt` (or the repo's, just after connecting); the other is kept if it had changes. */
export function planSync(local: Pick<Budget, 'updatedAt'>, remote: { budget: Pick<Budget, 'updatedAt'>; sha: string } | null, base: SyncBase, preferRemote = false): SyncPlan {
  if (!remote) return { take: 'local', keepRemote: false };
  const localChanged = !!local.updatedAt && local.updatedAt !== base.updatedAt;
  const remoteChanged = remote.sha !== base.sha && remote.budget.updatedAt !== base.updatedAt;
  if (preferRemote) return remote.budget.updatedAt === local.updatedAt ? { take: 'none' } : { take: 'remote', keepLocal: !!local.updatedAt };
  if (remote.budget.updatedAt === local.updatedAt) return { take: 'none' };
  if (!local.updatedAt || (remote.budget.updatedAt ?? '') > local.updatedAt) return { take: 'remote', keepLocal: localChanged };
  return { take: 'local', keepRemote: remoteChanged };
}

/** Save the budget to the repo. `sha` is the version being replaced (none for a new file). Returns the new sha. */
export async function pushBudget(c: SyncConfig, budget: Budget, sha?: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url(c), {
      method: 'PUT', headers: headers(c),
      body: JSON.stringify({ message: `Budget saved ${new Date().toISOString()}`, content: toBase64(JSON.stringify(budget, null, 2)), ...(sha ? { sha } : {}) }),
    });
  } catch { throw new SyncError('Offline: couldn’t reach GitHub.', 0); }
  if (!res.ok) throw new SyncError(res.status === 409 || res.status === 422 ? 'Changed in another browser.' : explain(res.status), res.status);
  return ((await res.json()) as { content: { sha: string } }).content.sha;
}

// ---------------------------------------------------------------------------------------------
// Connect another device by QR code: a link to this app carrying the repo and token after the #.
// The part after # is never sent to any server; the app reads it, takes it out of the address, and holds
// it to confirm in Settings — nothing is saved and no budget is sent until you press Connect, so opening
// someone else's link can't repoint your app on its own. The app refuses a link over 10 minutes old, but
// the token in it doesn't expire (base64, not encrypted): SyncCard says so beside the code.
// ---------------------------------------------------------------------------------------------

const PAIR_PREFIX = '#/connect/';
const PAIR_MINUTES = 10;

const b64url = (s: string) => toBase64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/'));

/**
 * A link that connects another device to the same repo (shown as a QR code). With `aiKey`, it also
 * carries the Google key for reading documents (field `a`; older versions of the app ignore it).
 */
export function pairingLink(c: SyncConfig, now = Date.now(), aiKey?: string, bankKey?: string): string {
  const payload = b64url(JSON.stringify({ r: c.repo, p: c.path, t: c.token, e: now + PAIR_MINUTES * 60_000, ...(aiKey ? { a: aiKey } : {}), ...(bankKey ? { k: bankKey } : {}) }));
  return `${location.origin}${location.pathname}${PAIR_PREFIX}${payload}`;
}

/** A connect link waiting to be confirmed in Settings: the repo and token, and any keys it also carried. */
export interface PairingOffer { config: SyncConfig; aiKey?: string; bankKey?: string }
export type PairingResult = { ok: true; offer: PairingOffer } | { ok: false; reason: string } | null;

/** Fired when a connect link is read (opened from, or pasted while open), so SyncCard shows it to confirm. */
export const PAIR_LINK = 'paydays:pair-link';

// A connect link that was opened but not yet confirmed. Held here (never saved) until you press Connect in
// Settings, so opening someone else's link can't repoint your app or send your budget anywhere on its own.
let offered: PairingResult = null;

function readPairing(payload: string, now: number): PairingResult {
  try {
    const d = JSON.parse(unb64url(payload)) as { r: string; p?: string; t: string; e: number; a?: string; k?: string };
    if (!d.r || !d.t) return { ok: false, reason: 'That QR code isn’t a connect code.' };
    if (now > d.e) return { ok: false, reason: 'That QR code has expired. Show a new one on your other device.' };
    return {
      ok: true,
      offer: {
        config: { repo: d.r, path: d.p || 'budget.json', token: d.t },
        aiKey: typeof d.a === 'string' && d.a.trim() ? d.a.trim() : undefined,
        bankKey: typeof d.k === 'string' && d.k.trim() ? d.k.trim() : undefined,
      },
    };
  } catch {
    return { ok: false, reason: 'That QR code couldn’t be read.' };
  }
}

/**
 * If the app was opened from (or a connect link was pasted into) the address bar: hold it to confirm in
 * Settings, and take it out of the address and history. Nothing is saved and no budget is sent until you
 * press Connect (`state/store.tsx` → `connectSync`, then `applyPairingKeys`): a link alone can't connect you.
 */
export function takePairingFromUrl(now = Date.now()): void {
  if (!location.hash.startsWith(PAIR_PREFIX)) return;
  const payload = location.hash.slice(PAIR_PREFIX.length);
  history.replaceState(null, '', `${location.pathname}#/settings`);
  offered = readPairing(payload, now);
  window.dispatchEvent(new Event('hashchange'));
  window.dispatchEvent(new Event(PAIR_LINK));
}

/** The connect link waiting to be confirmed, or null. A bad or expired one is `{ ok: false }` with a reason. */
export const pairingOffer = (): PairingResult => offered;
/** Drop the waiting connect link (once confirmed, or dismissed). */
export const clearPairingOffer = (): void => { offered = null; };

/**
 * Save the Google key and bank passphrase a confirmed connect link carried (the repo and token go through
 * `connectSync`, which checks them first). The model chosen on this device is kept.
 */
export function applyPairingKeys(offer: PairingOffer): void {
  if (offer.aiKey) writeReaderConfig({ provider: 'gemini', key: offer.aiKey, model: readReaderConfig()?.model });
  if (offer.bankKey) writeBankConfig({ ...(readBankConfig() ?? {}), url: BANK_URL, key: offer.bankKey });
}
