import { addDays, todayISO, type ISODate } from '../core/dates';
import type { Budget, Cents, Item, Txn } from '../core/types';
import { itemDates } from './occurrences';
import { txnsIn } from './envelopeMatch';
import { ownTransfer } from './transfers';

// ---------------------------------------------------------------------------------------------
// A shared cost (a phone bill with others' plans on it): its `amount` is the whole bill, and people pay you back their part
// (`Item.paidBack`: Ana $40, Ben $30). Their money counts as coming into the cost's account for each
// bill, so payday sends only your share and their money is never counted as spare or buffer.
// ---------------------------------------------------------------------------------------------

/** How far before a bill someone's money can arrive for it, and after. */
export const BEFORE_BILL = 21;
export const AFTER_BILL = 6;

/** One person's part of one bill. */
export interface PaidBackDue {
  item: Item;
  /** The bill's date. */
  date: ISODate;
  who: string;
  amount: Cents;
  /** Where the bank shows it: in the bill's account (`here`, sent or moved there), or still in another account. */
  seen?: { where: 'here' | 'elsewhere'; accountId: string; txn: Txn };
}

export const paidBackTotal = (item: Item): Cents => (item.paidBack ?? []).reduce((t, p) => t + p.amount, 0);

/** The cost less what others pay back: your share of each bill. */
export const yourShare = (item: Item): Cents => item.amount - paidBackTotal(item);

type Seen = PaidBackDue['seen'] | null;
const cache = new WeakMap<Budget, Map<string, Seen>>();

/**
 * Where the bank shows one person's money for one bill: a payment in of exactly their amount, from
 * `BEFORE_BILL` days before the bill to `AFTER_BILL` after. First in the bill's account (they sent it
 * there, or you moved it there), else in another of your accounts from outside (not your own transfer).
 * Each bank line counts for one person's bill only. Bills more than `BEFORE_BILL` days ahead aren't looked for.
 */
function seenFor(b: Budget, item: Item, date: ISODate, i: number, today: ISODate): PaidBackDue['seen'] {
  if (addDays(date, -BEFORE_BILL) > today) return undefined;
  let byBudget = cache.get(b);
  if (!byBudget) cache.set(b, (byBudget = new Map()));
  const key = `${item.id}|${date}|${i}|${today}`;
  if (!byBudget.has(key)) matchItem(b, item, today, byBudget);
  return byBudget.get(key) ?? undefined;
}

/** Matches every recent bill of `item` at once, oldest first, so a bank line isn't counted for two bills. */
function matchItem(b: Budget, item: Item, today: ISODate, into: Map<string, Seen>): void {
  const from = addDays(today, -120);
  const until = addDays(today, BEFORE_BILL);
  const used = new Set<Txn>();
  const ins = (accountId: string, lo: ISODate, hi: ISODate) => txnsIn(b, accountId, lo, hi < today ? hi : today).filter((t) => t.amount > 0 && !used.has(t));
  const others = b.accounts.filter((a) => a.kind === 'bank' && a.id !== item.accountId);
  for (const date of itemDates(item, from, until, b.settings)) {
    const lo = addDays(date, -BEFORE_BILL), hi = addDays(date, AFTER_BILL);
    (item.paidBack ?? []).forEach((p, i) => {
      const key = `${item.id}|${date}|${i}|${today}`;
      let seen: PaidBackDue['seen'];
      const here = ins(item.accountId, lo, hi).find((t) => t.amount === p.amount);
      if (here) seen = { where: 'here', accountId: item.accountId, txn: here };
      else {
        for (const a of others) {
          const t = ins(a.id, lo, hi).find((x) => x.amount === p.amount && !ownTransfer(b, x));
          if (t) { seen = { where: 'elsewhere', accountId: a.id, txn: t }; break; }
        }
      }
      if (seen) used.add(seen.txn);
      into.set(key, seen ?? null);
    });
  }
}

/** Each person's part of each bill of the costs on `accountId` dated `from` to `to`, with where the bank shows it. */
export function paidBackDues(b: Budget, accountId: string, from: ISODate, to: ISODate, today: ISODate = todayISO()): PaidBackDue[] {
  const out: PaidBackDue[] = [];
  if (from > to) return out;
  for (const item of b.items) {
    if (item.accountId !== accountId || !item.paidBack?.length) continue;
    for (const date of itemDates(item, from, to, b.settings)) {
      item.paidBack.forEach((p, i) => out.push({ item, date, who: p.who, amount: p.amount, seen: seenFor(b, item, date, i, today) }));
    }
  }
  return out;
}

/** The bank line that brought someone's money into the bill's account, when it's there already. */
export const arrivedHere = (d: PaidBackDue): Txn | undefined => (d.seen?.where === 'here' ? d.seen.txn : undefined);
