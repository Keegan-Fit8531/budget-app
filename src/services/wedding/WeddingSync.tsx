import { useCallback, useEffect, useRef, useState } from 'react';
import { todayISO } from '../../core/dates';
import { useBudget } from '../../state/store';
import { showToast } from '../../ui/toast';
import { pullChanges, sendCopy, WeddingError } from './weddingApi';
import { applyChanges, checkChanges, fingerprint, weddingCopy } from './weddingCosts';
import { readWeddingConfig, takeWeddingLink, WEDDING_CHANGED, writeWeddingConfig } from './weddingConfig';
import { setWeddingStatus as setStatus, WEDDING_SYNC_NOW } from './weddingStatus';

// Opened from the wedding planner's link? Keep it for Settings before the page is drawn (it connects only there).
takeWeddingLink();

const said = (e: unknown) => (e instanceof WeddingError ? e.message : 'Couldn’t sync with the wedding planner.');
const listed = (done: string[]) => (done.length > 3 ? `${done.slice(0, 3).join(', ')} and ${done.length - 3} more` : done.join(', ').replace(/, ([^,]*)$/, ' and $1'));
const same = (a: { id: string; at: string }, b: { id: string; at: string }) => a.id === b.id && a.at === b.at;

/**
 * Keeps the chosen goal and the wedding planner the same while the app is open. Changes made in the planner are
 * taken when the app opens or comes back on screen (and on Sync now), once the budget has synced with GitHub, so
 * they're made to the newest budget, never an old copy that would then replace another device's changes.
 * This app's copy goes to the planner after those, and a moment after any change to the goal.
 */
export function WeddingAutoSync() {
  const { budget, update, sync, syncNow } = useBudget();
  const [conf, setConf] = useState(readWeddingConfig);
  const on = !!conf?.goalId && !!budget.savings?.some((g) => g.id === conf.goalId);
  const latest = useRef(budget);
  latest.current = budget;
  /** When changes from the planner were asked for (0: not now). */
  const asked = useRef(0);
  const busy = useRef(false);
  /** Send the copy even if it hasn't changed: after taking changes, it reports them made. */
  const force = useRef(false);
  const problems = useRef<string[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ask = () => { asked.current = Date.now(); setTick((n) => n + 1); };
    const changed = () => setConf(readWeddingConfig());
    const now = () => { changed(); ask(); syncNow(); };
    const back = () => { if (document.visibilityState === 'visible') ask(); };
    ask();
    window.addEventListener(WEDDING_CHANGED, changed);
    window.addEventListener(WEDDING_SYNC_NOW, now);
    window.addEventListener('hashchange', takeWeddingLink);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener(WEDDING_CHANGED, changed);
      window.removeEventListener('hashchange', takeWeddingLink);
      window.removeEventListener(WEDDING_SYNC_NOW, now);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [syncNow]);

  const pull = useCallback(async () => {
    const c = readWeddingConfig();
    if (!c?.goalId) return;
    busy.current = true;
    setStatus({ state: 'syncing' });
    try {
      const held = c.acks ?? [];
      const ops = (await pullChanges(c)).filter((o) => !held.some((a) => same(a, o)));
      const goal = latest.current.savings?.find((g) => g.id === c.goalId);
      const now = readWeddingConfig();
      if (!goal || now?.key !== c.key) return; // disconnected or changed while it waited
      const checked = checkChanges(goal, ops);
      if (checked.make.length) update((b) => { applyChanges(b, goal.id, checked.make, todayISO()); return b; }, { say: '' });
      if (checked.acks.length) writeWeddingConfig({ ...now, acks: [...(now.acks ?? []), ...checked.acks] });
      if (checked.done.length) showToast(`From the wedding planner: ${listed(checked.done)}.`);
      problems.current = checked.problems;
      force.current = true;
    } catch (e) {
      setStatus({ state: 'error', message: said(e) });
    } finally {
      busy.current = false;
      setTick((n) => n + 1);
    }
  }, [update]);

  const send = useCallback(async () => {
    const c = readWeddingConfig();
    const goal = c?.goalId ? latest.current.savings?.find((g) => g.id === c.goalId) : undefined;
    if (!c || !goal || busy.current) return;
    const copy = weddingCopy(latest.current, goal, todayISO());
    const print = fingerprint(copy);
    const acks = c.acks ?? [];
    if (!force.current && !acks.length && print === c.lastSent) return;
    busy.current = true;
    setStatus({ state: 'syncing' });
    let ok = false;
    try {
      const r = await sendCopy(c, copy, acks);
      force.current = false;
      ok = true;
      const now = readWeddingConfig();
      if (now?.key === c.key) writeWeddingConfig({ ...now, acks: (now.acks ?? []).filter((a) => !acks.some((x) => same(a, x))), lastSent: print, lastSync: r.syncedAt });
      setStatus({ state: 'synced', at: r.syncedAt, waiting: r.waiting, problems: problems.current });
    } catch (e) {
      setStatus({ state: 'error', message: said(e) });
    } finally {
      busy.current = false;
      // Look again for a change made while it was sending (not after a failure: that waits for the next change or open).
      if (ok) setTick((n) => n + 1);
    }
  }, []);

  // Take the planner's changes once the budget is current: just synced with GitHub, or not syncing with it at all.
  useEffect(() => {
    if (!conf) { setStatus({ state: 'off' }); return; }
    if (!on || !asked.current || busy.current || sync.state === 'syncing') return;
    if (sync.state === 'error') { setStatus({ state: 'waiting' }); return; }
    if (sync.state === 'synced' && Date.parse(sync.at) < asked.current - 5000) return; // a sync from before it was asked
    asked.current = 0;
    void pull();
  }, [conf, on, sync, tick, pull]);

  // Send this app's copy a moment after the goal changes (unchanged copies aren't sent).
  useEffect(() => {
    if (!on || asked.current || busy.current || sync.state === 'syncing') return;
    const t = setTimeout(() => { void send(); }, 800);
    return () => clearTimeout(t);
  }, [on, budget, sync, tick, send]);

  return null;
}
