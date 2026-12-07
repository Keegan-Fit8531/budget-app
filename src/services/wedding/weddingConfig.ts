// The wedding planner connection's settings in this browser, and reading the link or code the planner gives
// (kept apart from the sync, so the app can read a link as it opens without loading the rest).

const CONF_KEY = 'paydays.wedding';
/** The planner's link is this app's address, then this and the code. */
const LINK_PREFIX = '#/wedding/';

/** A change from the planner made here, to report back with the next copy sent (`at` names that version of it). */
export interface WeddingAck { id: string; at: string }

export interface WeddingConfig {
  /** The planner's server (its Supabase project) and that project's public key. */
  url: string;
  apikey: string;
  /** The key the planner made for this app: it reads and changes the wedding budget, so it stays in this browser. */
  key: string;
  /** The savings goal kept the same as the planner's budget. */
  goalId?: string;
  /** Changes from the planner already made here, not yet reported back. */
  acks?: WeddingAck[];
  /** When the planner last took this browser's copy, and that copy's fingerprint (an unchanged copy isn't sent again). */
  lastSync?: string;
  lastSent?: string;
}

/** Said when the connection is changed (Settings), so the sync picks it up; and when a link is opened. */
export const WEDDING_CHANGED = 'paydays:wedding-changed';
export const WEDDING_LINK = 'paydays:wedding-link';

export function readWeddingConfig(): WeddingConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONF_KEY) ?? 'null') as WeddingConfig | null;
    return c?.url && c.key ? c : null;
  } catch { return null; }
}

/** Save (or with null, forget) the connection. `announce`: tell the sync it changed. */
export function writeWeddingConfig(c: WeddingConfig | null, announce = false): void {
  try { if (c) localStorage.setItem(CONF_KEY, JSON.stringify(c)); else localStorage.removeItem(CONF_KEY); } catch { /* storage blocked */ }
  if (announce) window.dispatchEvent(new Event(WEDDING_CHANGED));
}

export type WeddingCode = { ok: true; config: WeddingConfig } | { ok: false; reason: string };

/** The planner's address only (shown when connecting, so you can see where the wedding budget goes). */
export function plannerHost(c: Pick<WeddingConfig, 'url'>): string {
  try { return new URL(c.url).host; } catch { return c.url; }
}

/** Plain http only for a planner on this computer or your own network (testing it before it goes live). */
const LOCAL = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/;

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

/** Read the planner's link or code (pasted, or the link the app was opened from). */
export function readWeddingCode(text: string): WeddingCode {
  const code = text.trim().replace(/^.*#\/wedding\//, '').replace(/[\s.]+$/, '');
  const notOne: WeddingCode = { ok: false, reason: 'That isn’t a code from the wedding planner. Copy it again from its Budget page.' };
  if (!/^[\w-]+$/.test(code)) return notOne;
  let d: { v?: number; url?: unknown; apikey?: unknown; key?: unknown };
  try { d = JSON.parse(fromBase64Url(code)) as typeof d; } catch { return notOne; }
  if (d?.v !== 1 || typeof d.url !== 'string' || typeof d.apikey !== 'string' || typeof d.key !== 'string') return notOne;
  let url: URL;
  try { url = new URL(d.url); } catch { return notOne; }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.test(url.hostname))) return notOne;
  if (!/^[\w-]{32,200}$/.test(d.key) || !d.apikey || d.apikey.length > 500) return notOne;
  return { ok: true, config: { url: url.origin, apikey: d.apikey, key: d.key } };
}

// A link from the planner the app was opened with: offered in Settings, where you choose the goal and
// connect. Nothing connects by itself, as the link says where the wedding goal's costs are sent.
let offered: WeddingCode | null = null;

/**
 * If the app was opened from the planner's link (as it starts, or pasted in its address bar while open): keep it
 * to offer in Settings, and go there, taking the link out of the address and history.
 */
export function takeWeddingLink(): void {
  if (!location.hash.startsWith(LINK_PREFIX)) return;
  offered = readWeddingCode(location.hash);
  history.replaceState(null, '', `${location.pathname}${location.search}#/settings`);
  // replaceState says nothing: tell the page (app/App.tsx follows hashchange) and the card.
  window.dispatchEvent(new Event('hashchange'));
  window.dispatchEvent(new Event(WEDDING_LINK));
}

/** The link the app was opened from, until it's used or put aside (`clearWeddingLink`). */
export const weddingLink = (): WeddingCode | null => offered;
export const clearWeddingLink = (): void => { offered = null; };
