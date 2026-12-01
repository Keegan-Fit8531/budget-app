import type { Budget, Item, Txn } from '../core/types';
import { ownTransfer } from './transfers';

// Purchases for money put aside, found by their shop: Haircut ← "Smz*Hair" on the Weekly allowance card.
// A capped put-aside (Haircut, up to $60) counts each one as spent without asking (`setAside.ts` → `asideCap`),
// and its account is asked to move the money across (`balances/billTracker.ts` → `toMove`). An uncapped
// one (Car maintenance's WOF) is asked about instead (`features/accounts/logic/asideSpends.ts`).
// Doesn't import `setAside.ts`, which imports this.

/** Shops for a put-aside cost, by its name: rego / WOF → NZ Transport, VTNZ …; haircut → hair salons; maintenance → tyres, mechanics. */
const SHOPS: [RegExp, RegExp][] = [
  [/wof|rego|registration|licen[cs]e/i, /nz ?transport|nzta|waka ?kotahi|vtnz|vinz|\bwof\b|\brego\b|registration|testing station/i],
  [/hair|barber/i, /hair|barber|salon/i],
  [/maint|service|repair|tyre|tire|mechanic|part/i, /tyre|tire|mechanic|automotive|\bauto\b|service|repair|repco|supercheap|midas|beaurepaires|bridgestone|\bparts\b|\bmotors\b/i],
];

/** Whether a purchase looks like it was for this put-aside cost (by its shop, or a word of the cost's name). */
export function asideShopMatch(item: Pick<Item, 'name'>, t: Pick<Txn, 'description' | 'merchant'>): boolean {
  const hay = `${t.description} ${t.merchant ?? ''}`;
  if (SHOPS.some(([name, shops]) => name.test(item.name) && shops.test(hay))) return true;
  const words = item.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !/^(aside|set|money|fund)$/.test(w));
  return words.some((w) => hay.toLowerCase().includes(w));
}

/** A put-aside cost whose purchases count without asking: one with a max (Haircut, up to $60). */
export const autoTracked = (item: Pick<Item, 'setAside' | 'maxSaved'>): boolean => item.setAside === true && (item.maxSaved ?? 0) > 0;

/** A purchase for a put-aside cost, on one of your bank accounts. `key` is how `budget.asideSpends` names it. */
export interface Bought { txn: Txn; accountId: string; key: string }

type Source = Pick<Budget, 'items' | 'accounts' | 'accountTransactions' | 'pendingTransactions' | 'asideSpends'>;
const cache = new WeakMap<object, Map<string, Bought[]>>();

/**
 * Purchases on any of your bank accounts that paid for a capped put-aside cost, oldest first: its shop
 * (`asideShopMatch`) from its start, or one you said was for it (`budget.asideSpends`). One you said was
 * for something else isn't. Posted and pending copies of a purchase count once.
 */
export function asideBought(b: Source, item: Item): Bought[] {
  if (!autoTracked(item)) return [];
  let by = cache.get(b);
  if (!by) cache.set(b, (by = new Map()));
  const hit = by.get(item.id);
  if (hit) return hit;
  const said = b.asideSpends ?? {};
  const seen = new Set<string>();
  const out: Bought[] = [];
  for (const a of b.accounts) {
    if (a.kind !== 'bank') continue;
    for (const t of [...(b.accountTransactions?.[a.id] ?? []), ...(b.pendingTransactions?.[a.id] ?? [])]) {
      if (t.amount >= 0 || t.date < item.start || (item.end && t.date > item.end) || ownTransfer(b, t)) continue;
      const key = `${a.id}|${t.amount}|${t.description}`;
      const answer = said[key];
      if (answer === undefined ? !asideShopMatch(item, t) : answer !== item.id) continue;
      if (seen.has(`${t.date}|${key}`)) continue;
      seen.add(`${t.date}|${key}`);
      out.push({ txn: t, accountId: a.id, key });
    }
  }
  out.sort((x, y) => x.txn.date.localeCompare(y.txn.date));
  by.set(item.id, out);
  return out;
}
