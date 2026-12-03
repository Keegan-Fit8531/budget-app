import { diffDays, type ISODate } from '../../../core/dates';
import type { Cents, Item } from '../../../core/types';
import type { PaidBackDue } from '../../../engine/paidBack';

/**
 * here: their money is in the bill's account. moved: it came into another account and is still there (move it).
 * missing: not seen anywhere and the bill is a week away or past. expected: not seen, the bill is further off.
 */
export type PaidBackState = 'here' | 'moved' | 'missing' | 'expected';

/** How close a bill has to be before money not seen for it is flagged as missing. */
export const FLAG_DAYS = 7;

export interface SharedBill {
  item: Item;
  date: ISODate;
  /** The whole bill. */
  total: Cents;
  /** Your share: the bill less everyone's part. */
  yours: Cents;
  people: { due: PaidBackDue; state: PaidBackState }[];
  /** Their parts not in the account yet and flagged (moved or missing). */
  flagged: Cents;
}

export function paidBackState(d: PaidBackDue, today: ISODate): PaidBackState {
  if (d.seen?.where === 'here') return 'here';
  if (d.seen) return 'moved';
  return diffDays(today, d.date) <= FLAG_DAYS ? 'missing' : 'expected';
}

/** This pay's shared bills (a phone bill with others' plans on it), one per bill date: your share and each person's part. */
export function sharedBills(dues: PaidBackDue[], today: ISODate): SharedBill[] {
  const out: SharedBill[] = [];
  for (const d of dues) {
    let bill = out.find((x) => x.item.id === d.item.id && x.date === d.date);
    if (!bill) out.push((bill = { item: d.item, date: d.date, total: d.item.amount, yours: d.item.amount, people: [], flagged: 0 }));
    const state = paidBackState(d, today);
    bill.people.push({ due: d, state });
    bill.yours -= d.amount;
    if (state === 'moved' || state === 'missing') bill.flagged += d.amount;
  }
  return out;
}
