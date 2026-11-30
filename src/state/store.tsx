import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { freezePaySplitFrom, morningFlag, paySplitLocked } from '../engine/balances/freeze';
import { planSync, pullBudget, pushBudget, readSyncBase, readSyncConfig, SyncError, takePairingFromUrl, writeSyncBase, writeSyncConfig, type SyncConfig } from '../services/sync/sync';
import { showToast } from '../ui/toast';
import { todayISO } from '../core/dates';
import { periodContaining } from '../engine/periods';
import { autoBalance } from '../engine/rebalance';
import { seedBudget } from '../core/seed';
import type { Budget } from '../core/types';
import { keepCopy, listCopies, localDay, readCopy, type SavedVersion } from './versions';
import { bringUpToDate, tidy } from './upgrade';

const KEY = 'paydays.budget.v1';

// Only present on your own computer (src/personal is never committed), so the published app has none.
const personal = import.meta.glob<{ migrate: (b: Budget) => void }>('../personal/migrate.ts', { eager: true });

/** Saved copies of a budget that couldn't all be read, as it was saved (Settings \u2192 Your data offers them). */
export const UNREADABLE_PREFIX = `${KEY}.unreadable.`;
function keepUnreadable(raw: string): void {
  try {
    if (Object.keys(localStorage).some((k) => k.startsWith(UNREADABLE_PREFIX) && localStorage.getItem(k) === raw)) return;
    localStorage.setItem(`${UNREADABLE_PREFIX}${Date.now()}`, raw);
  } catch { /* storage full or blocked */ }
}

/** The saved budget, made current, with notes on anything in it that couldn't be read (shown by `app/Notices.tsx`). */
function load(): { budget: Budget; notes: string[] } {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Budget;
      if (parsed.version === 1) {
        const notes: string[] = [];
        tidy(parsed, notes);
        // Your own one-off data updates, when they're on this computer (never in the published app).
        for (const m of Object.values(personal)) m.migrate(parsed);
        const budget = bringUpToDate(parsed);
        // What was set aside can be got back: the budget exactly as it was saved is kept.
        if (notes.length) keepUnreadable(raw);
        return { budget, notes };
      }
    }
  } catch (e) {
    // Couldn't read what's saved: keep a copy before starting blank, so it's never overwritten and lost.
    if (raw) keepUnreadable(raw);
    console.error('Couldn\u2019t load the saved budget', e);
    return { budget: bringUpToDate(structuredClone(seedBudget)), notes: ['the whole saved budget couldn\u2019t be opened, so this is a blank one.'] };
  }
  return { budget: bringUpToDate(structuredClone(seedBudget)), notes: [] };
}

/** Once per locked pay: restore the frozen split from today’s morning copy when the Planner has drifted. */
async function restoreSplitFromMorningCopy(current: Budget): Promise<Budget | null> {
  const today = todayISO();
  const p = periodContaining(today, current.settings);
  if (!paySplitLocked(current, p, today)) return null;
  const flag = morningFlag(p.start);
  if (current.flags?.includes(flag)) return null;
  const infos = await listCopies();
  const day = localDay(new Date());
  // Prefer today’s first-edit copy; on payday itself, the newest earlier copy is “how it stood this morning”.
  const morning = infos.find((i) => localDay(new Date(i.at)) === day) ?? (p.start === today ? infos[0] : undefined);
  if (!morning) return null;
  const copy = await readCopy(morning.at);
  if (!copy?.budget) return null;
  const b = structuredClone(current);
  freezePaySplitFrom(b, p, copy.budget, today);
  b.flags = [...(b.flags ?? []), flag];
  return autoBalance(b);
}

// Saved copies (one a day, kept 3 months) are in versions.ts.

export type SyncStatus =
  | { state: 'off' }
  | { state: 'syncing' }
  | { state: 'synced'; at: string }
  | { state: 'error'; message: string };

interface Store {
  budget: Budget;
  update: (fn: (b: Budget) => Budget) => void;
  replace: (b: Budget) => void;
  reset: () => void;
  /** Put back a saved copy (Settings → Saved copies; the current budget is kept first, so this can be undone too). */
  restoreVersion: (v: SavedVersion) => void;
  /** Syncing with a private GitHub repo, so every browser has the same budget. */
  sync: SyncStatus;
  /** This browser couldn't keep the latest change (its storage is full): the app says so until a save works. */
  saveFailed: boolean;
  /** What couldn't be read in a budget just opened (this browser's, the repo's or a backup) and was set aside. */
  loadNotes: string[];
  connectSync: (c: SyncConfig) => Promise<void>;
  disconnectSync: () => void;
  syncNow: () => void;
}

const Ctx = createContext<Store | null>(null);

const stamp = (b: Budget): Budget => { b.updatedAt = new Date().toISOString(); return b; };
const newer = (a: Budget, b: Budget) => (a.updatedAt ?? '') > (b.updatedAt ?? '');
const REPLACED_HERE = 'The budget was changed in another browser too, more recently, so that copy is in use. What this browser had is kept in Settings → Saved copies.';
const REPLACED_THERE = 'The budget was changed in another browser too, but this browser’s changes are newer, so they’re in use. The other browser’s copy is kept in Settings → Saved copies.';

// Opened from a "connect this device" QR code? Save that connection before anything else runs.
const pairing = takePairingFromUrl();

export function BudgetProvider({ children }: { children: ReactNode }) {
  const [opened] = useState(load);
  const [budget, setBudget] = useState<Budget>(opened.budget);
  const [loadNotes, setLoadNotes] = useState<string[]>(opened.notes);
  /** A budget from elsewhere (the repo, a backup, a saved copy) made current; anything set aside is said. */
  const takeIn = useCallback((b: Budget): Budget => {
    const notes: string[] = [];
    const next = bringUpToDate(structuredClone(b), notes);
    if (notes.length) { setLoadNotes(notes); keepUnreadable(JSON.stringify(b)); }
    return next;
  }, []);
  const [sync, setSync] = useState<SyncStatus>(() => pairing && !pairing.ok
    ? { state: 'error', message: pairing.reason }
    : readSyncConfig() ? { state: 'syncing' } : { state: 'off' });
  // A device that's just been connected takes the budget from the repo (what it had is kept in Saved copies).
  const preferRemote = useRef(!!pairing?.ok);
  // The repo file's version and the change last saved there, so only real changes are sent.
  const sha = useRef<string | undefined>(undefined);
  const savedAt = useRef<string | undefined>(undefined);
  const latest = useRef(budget);
  latest.current = budget;
  const busy = useRef(false);
  // Bumped to try a save again when a sync was already running.
  const [retry, setRetry] = useState(0);

  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    // A full storage refuses the save: say so (App shows it), rather than lose the change on the next reload.
    try { localStorage.setItem(KEY, JSON.stringify(budget)); setSaveFailed(false); } catch { setSaveFailed(true); }
  }, [budget]);

  // Another tab of this app saved a newer budget: take it, so this tab's next save doesn't put the old one back.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || !e.newValue) return;
      try {
        const other = JSON.parse(e.newValue) as Budget;
        if (other.version === 1 && newer(other, latest.current)) setBudget(() => bringUpToDate(other));
      } catch { /* not readable: keep ours */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  /** Bring this browser and the repo together: the newest copy wins, and the one replaced is kept as a saved copy (`planSync`). */
  const reconcile = useCallback(async () => {
    const c = readSyncConfig();
    // No connection: off (but a connect link that failed keeps its message).
    if (!c) { setSync((s) => (s.state === 'error' ? s : { state: 'off' })); return; }
    if (busy.current) return;
    busy.current = true;
    setSync({ state: 'syncing' });
    try {
      const remote = await pullBudget(c);
      const local = latest.current;
      const connecting = preferRemote.current;
      const plan = planSync(local, remote, readSyncBase(), connecting);
      preferRemote.current = false;
      if (plan.take === 'remote' && remote) {
        // Changes this browser had are kept even if a copy was taken earlier today (force).
        const next = takeIn(remote.budget);
        setBudget((cur) => { keepCopy(cur, plan.keepLocal); return next; });
        if (plan.keepLocal && !connecting) showToast(REPLACED_HERE, 10_000);
        sha.current = remote.sha;
        savedAt.current = remote.budget.updatedAt;
      } else if (plan.take === 'local') {
        if (plan.keepRemote && remote) { keepCopy(remote.budget, true); showToast(REPLACED_THERE, 10_000); }
        sha.current = await pushBudget(c, local, remote?.sha);
        savedAt.current = local.updatedAt;
      } else {
        sha.current = remote?.sha;
        savedAt.current = local.updatedAt;
      }
      writeSyncBase({ sha: sha.current, updatedAt: savedAt.current });
      setSync({ state: 'synced', at: new Date().toISOString() });
    } catch (e) {
      setSync({ state: 'error', message: e instanceof SyncError ? e.message : 'Couldn\u2019t sync.' });
    } finally {
      busy.current = false;
    }
  }, [takeIn]);

  // Sync when the app opens and whenever you come back to it (e.g. after using it in another browser).
  useEffect(() => {
    void reconcile();
    const onShow = () => { if (document.visibilityState === 'visible') void reconcile(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('online', onShow);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('online', onShow); };
  }, [reconcile]);

  // Left open past midnight (or reopened another day): payments that have fallen due since count as paid.
  useEffect(() => {
    let day = todayISO();
    const check = () => {
      if (todayISO() === day) return;
      day = todayISO();
      setBudget((cur) => bringUpToDate(structuredClone(cur)));
    };
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, []);

  // Locked pay this cycle: put back this morning’s split from the daily copy when the Planner has drifted.
  // Re-checks after saves so the first-edit-of-day copy (taken before the change) can restore the split.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = await restoreSplitFromMorningCopy(latest.current);
      if (cancelled || !next) return;
      setBudget(() => stamp(next));
    })();
    return () => { cancelled = true; };
  }, [budget.updatedAt]);

  // Save your changes to the repo a moment after you make them.
  useEffect(() => {
    const c = readSyncConfig();
    if (!c || !budget.updatedAt || budget.updatedAt === savedAt.current) return;
    const t = setTimeout(async () => {
      if (busy.current) { setRetry((n) => n + 1); return; } // a sync is running: try again shortly
      busy.current = true;
      setSync({ state: 'syncing' });
      try {
        const b = latest.current;
        sha.current = await pushBudget(c, b, sha.current);
        savedAt.current = b.updatedAt;
        writeSyncBase({ sha: sha.current, updatedAt: b.updatedAt });
        setSync({ state: 'synced', at: new Date().toISOString() });
        busy.current = false;
      } catch (e) {
        busy.current = false;
        // Changed in another browser since: work out which copy is newest.
        if (e instanceof SyncError && (e.status === 409 || e.status === 422)) void reconcile();
        else setSync({ state: 'error', message: e instanceof SyncError ? e.message : 'Couldn\u2019t sync.' });
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [budget, reconcile, retry]);

  const update = useCallback((fn: (b: Budget) => Budget) => setBudget((b) => { keepCopy(b); return stamp(autoBalance(fn(structuredClone(b)))); }), []);
  const replace = useCallback((b: Budget) => { const next = takeIn(b); setBudget((cur) => { keepCopy(cur, true); return stamp(next); }); }, [takeIn]);
  const reset = useCallback(() => setBudget((cur) => { keepCopy(cur, true); return stamp(autoBalance(structuredClone(seedBudget))); }), []);
  const restoreVersion = useCallback((v: SavedVersion) => { const next = takeIn(v.budget); setBudget((cur) => { keepCopy(cur, true); return stamp(next); }); }, [takeIn]);

  const connectSync = useCallback(async (c: SyncConfig) => {
    await pullBudget(c); // checks the repo and token before saving them
    writeSyncConfig(c);
    writeSyncBase(null);
    sha.current = undefined;
    savedAt.current = undefined;
    preferRemote.current = true; // connecting: the repo's budget comes to this browser
    await reconcile();
  }, [reconcile]);
  const disconnectSync = useCallback(() => { writeSyncConfig(null); writeSyncBase(null); sha.current = undefined; setSync({ state: 'off' }); }, []);
  const syncNow = useCallback(() => { void reconcile(); }, [reconcile]);

  return <Ctx.Provider value={{ budget, update, replace, reset, restoreVersion, sync, saveFailed, loadNotes, connectSync, disconnectSync, syncNow }}>{children}</Ctx.Provider>;
}

export function useBudget(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useBudget must be inside BudgetProvider');
  return s;
}

export function newId(): string {
  return crypto.randomUUID().slice(0, 8);
}
