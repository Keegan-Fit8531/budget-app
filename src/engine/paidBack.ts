import { addDays, diffDays, todayISO, type ISODate } from '../core/dates';
import type { Budget, Cents, Item, PaidBack, Txn } from '../core/types';
import { itemDates } from './occurrences';
import { txnsIn } from './envelopeMatch';
import { ownTransfer } from './transfers';

// ---------------------------------------------------------------------------------------------
// A shared cost (a phone bill with others' plans on it): its `amount` is the whole bill, and people pay you back their part
// (`Item.paidBack`: Ana $40, Ben $30). Their money counts as coming into the cost's account for each
// bill, so payday sends only your share. In before the pay its bill falls in, it's in the balance, so that payday sends less
// by it; it's still theirs: the Accounts card keeps it out of Spare (`billTracker`'s `ahead`), and the pay's costs say your share (`plan.ts` → `dueShare`).
// ---------------------------------------------------------------------------------------------

/** How far before a bill someone's money can arrive for it, and after (people often pay back a week after they see the charge). */
export const BEFORE_BILL = 21;
export const AFTER_BILL = 10;
/** How long after their money lands in another of your accounts you might move it on to the bill's account. */
const MOVE_DAYS = 14;

/** One person's part of one bill. */
export interface PaidBackDue {
  item: Item;
  /** The bill's date. */
  date: ISODate;
  who: string;
  amount: Cents;
  /** Where the bank shows it: in the bill's account (`here`, sent or moved there), or still in another account. */
  seen?: { where: 'here' | 'elsewhere'; accountId: string; txn: Txn };
  /** Not seen yet, from someone who pays after the bill: the day it's usually in by (`usualDay`). */
  usual?: ISODate;
  /** Not seen yet, but you said it's been sent (`sentKey`): the day you said so. Still counted as coming in. */
  sent?: ISODate;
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
 * Each bank line counts for one person's bill only, and so does their money on its way: their payment into
 * another account and your move of it on to the bill's account are the same money, not two people's parts.
 * A payment with their name on it is theirs first (named as the bank shows it, "A Smith (Ana)"): two people
 * paying the same amount are told apart by that alone. Bills more than `BEFORE_BILL` days ahead aren't looked for.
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
  const movedFrom = (t: Txn) => ownTransfer(b, t)?.account.id;
  // The same money seen twice: their payment into another account (`original`) and your move of it on to this one (`movedOn`).
  const original = (move: Txn) => {
    const src = movedFrom(move);
    return src ? ins(src, addDays(move.date, -MOVE_DAYS), move.date).find((t) => t.amount === move.amount && !movedFrom(t)) : undefined;
  };
  const movedOn = (t: Txn, src: string) => ins(item.accountId, t.date, addDays(t.date, MOVE_DAYS)).reverse().find((m) => m.amount === t.amount && movedFrom(m) === src);
  const named = (p: PaidBack, t: Txn) => { const by = movedFrom(t) ? original(t) : t; return !!by && nameOn(p.who, by); };
  /** One person's money, in the bill's account or another (followed on if you moved it); `byName`: only one with their name. */
  const seek = (p: PaidBack, lo: ISODate, hi: ISODate, byName: boolean): PaidBackDue['seen'] => {
    const fits = (t: Txn) => t.amount === p.amount && (!byName || named(p, t));
    const here = ins(item.accountId, lo, hi).find(fits);
    if (here) {
      const was = original(here);
      if (was) used.add(was);
      used.add(here);
      return { where: 'here', accountId: item.accountId, txn: here };
    }
    for (const a of others) {
      const t = ins(a.id, lo, hi).find((x) => !movedFrom(x) && fits(x));
      if (!t) continue;
      used.add(t);
      const moved = movedOn(t, a.id);
      if (moved) used.add(moved);
      return moved ? { where: 'here', accountId: item.accountId, txn: moved } : { where: 'elsewhere', accountId: a.id, txn: t };
    }
    return undefined;
  };
  for (const date of itemDates(item, from, until, b.settings)) {
    const lo = addDays(date, -BEFORE_BILL), hi = addDays(date, AFTER_BILL);
    const people = item.paidBack ?? [];
    const found: Seen[] = people.map(() => null);
    for (const byName of [true, false]) people.forEach((p, i) => { if (!found[i]) found[i] = seek(p, lo, hi, byName) ?? null; });
    people.forEach((_, i) => into.set(`${item.id}|${date}|${i}|${today}`, found[i]));
  }
}

/** How many of someone's last bills say when their money usually comes. */
const HABIT_BILLS = 3;

/**
 * When someone who pays back after the bill usually has it in by, for this bill: as many days after it as the latest of
 * their last `HABIT_BILLS` (Ana sends Streamo's money a week after the charge). None for someone who pays before the bill.
 */
function usualDay(b: Budget, item: Item, date: ISODate, i: number, today: ISODate): ISODate | undefined {
  const before = itemDates(item, addDays(today, -120), addDays(date, -1), b.settings).slice(-HABIT_BILLS);
  const after = before.map((d) => { const s = seenFor(b, item, d, i, today); return s ? diffDays(d, s.txn.date) : 0; });
  const late = Math.min(Math.max(0, ...after), AFTER_BILL);
  return late > 0 ? addDays(date, late) : undefined;
}

/**
 * Your answer that someone's part of one bill has been sent, though the bank doesn't show it yet (Accounts: "Ana's sent it"),
 * in `budget.billChecks` like the bill check's answers (`engine/billMatch.ts` → `checkKey`; listed with Undo by `answeredChecks`).
 */
export const sentKey = (d: { item: Item; date: ISODate; who: string }): string => `back|${d.item.id}|${d.date}|${d.who}`;

/** Their name on a bank line: a word of it, 3 letters or more ("A Smith (Ana)" on "A Smith Streamo"). */
function nameOn(who: string, t: Txn): boolean {
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const on = new Set(words(`${t.description} ${t.merchant ?? ''}`));
  return words(who).some((w) => on.has(w));
}

/** Each person's part of each bill of the costs on `accountId` dated `from` to `to`, with where the bank shows it. */
export function paidBackDues(b: Budget, accountId: string, from: ISODate, to: ISODate, today: ISODate = todayISO()): PaidBackDue[] {
  const out: PaidBackDue[] = [];
  if (from > to) return out;
  for (const item of b.items) {
    if (item.accountId !== accountId || !item.paidBack?.length) continue;
    for (const date of itemDates(item, from, to, b.settings)) {
      item.paidBack.forEach((p, i) => {
        const d: PaidBackDue = { item, date, who: p.who, amount: p.amount, seen: seenFor(b, item, date, i, today) };
        if (!d.seen) Object.assign(d, { usual: usualDay(b, item, date, i, today), sent: b.billChecks?.[sentKey(d)] });
        out.push(d);
      });
    }
  }
  return out;
}

/** The bank line that brought someone's money into the bill's account, when it's there already. */
export const arrivedHere = (d: PaidBackDue): Txn | undefined => (d.seen?.where === 'here' ? d.seen.txn : undefined);
