import { useSyncExternalStore } from 'react';

// How the sync with the wedding planner is going (WeddingSync.tsx sets it, Settings → Wedding planner shows it),
// and Sync now, kept apart from both so the card doesn't load the sync.

export type WeddingStatus =
  | { state: 'off' }
  | { state: 'syncing' }
  /** The budget isn't syncing with GitHub: changes from the planner wait, so they're made to the newest budget. */
  | { state: 'waiting' }
  | { state: 'synced'; at: string; waiting: number; problems: string[] }
  | { state: 'error'; message: string };

let status: WeddingStatus = { state: 'off' };
const watchers = new Set<() => void>();

export function setWeddingStatus(s: WeddingStatus): void {
  status = s;
  watchers.forEach((f) => f());
}

export function useWeddingStatus(): WeddingStatus {
  return useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, () => status);
}

/** Said to sync with the planner now (Sync now, and on connecting): the budget syncs with GitHub first. */
export const WEDDING_SYNC_NOW = 'paydays:wedding-sync';
export const syncWeddingNow = (): void => { window.dispatchEvent(new Event(WEDDING_SYNC_NOW)); };
