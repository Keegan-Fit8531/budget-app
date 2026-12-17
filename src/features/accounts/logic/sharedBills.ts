import { addDays, diffDays, type ISODate } from '../../../core/dates';
import type { Cents, Item } from '../../../core/types';
import { arrivedHere, type PaidBackDue } from '../../../engine/paidBack';

/**
 * here: their money is in the bill's account. moved: it came into another account and is still there (move it).
 * sent: not seen, but you said it's been sent (on its way: still counted as coming in).
 * missing: not seen, and the bill is a week away or past; for someone who pays after the bill, their usual day has gone.
 * expected: not seen, and not due yet.
 */
export type PaidBackState = 'here' | 'moved' | 'sent' | 'missing' | 'expected';

/**
 * What the card says about a part that isn't in the account. move: it's in another account. short (red): the account
 * can't pay the bill without it. covered: missing, but the account's own money covers it until it comes (not red:
 * red only means short).
 */
export type PaidBackFlag = 'move' | 'short' | 'covered';

/** How close a bill has to be before money not seen for it is flagged as missing. */
export const FLAG_DAYS = 7;

export interface SharedBill {
  item: Item;
  date: ISODate;
  /** The whole bill. */
  total: Cents;
  /** Your share: the bill less everyone's part. */
  yours: Cents;
  people: { due: PaidBackDue; state: PaidBackState; flag?: PaidBackFlag }[];
}

export function paidBackState(d: PaidBackDue, today: ISODate): PaidBackState {
  if (d.seen?.where === 'here') return 'here';
  if (d.seen) return 'moved';
  if (d.sent) return 'sent';
  return today >= missingFrom(d) ? 'missing' : 'expected';
}

/** When money not seen for a bill counts as missing: a week before the bill, or the day after someone's usual day. */
const missingFrom = (d: PaidBackDue): ISODate => (d.usual ? addDays(d.usual, 1) : addDays(d.date, -FLAG_DAYS));

/** The day the card says someone's money is expected by: their usual day if they pay after the bill, else the bill's. */
export const expectedBy = (d: PaidBackDue): ISODate => d.usual ?? d.date;

/**
 * Whether the card flags a part not in the account. `own`: what the account has left after this pay's bills without
 * others' money still to come (`standing.ts` → `ownLeft`). With that at $0 or more, the account pays every bill itself
 * until their money comes, so nothing's short. Less, and the bill needs it: red once it's missing, or (someone who pays
 * after the bill) once the bill is a week away, as the bill comes out before their money.
 */
export function paidBackFlag(d: PaidBackDue, state: PaidBackState, today: ISODate, own: Cents): PaidBackFlag | undefined {
  if (state === 'moved') return 'move';
  if (state === 'missing') return own < 0 ? 'short' : 'covered';
  if (state === 'expected' && d.usual && own < 0 && diffDays(today, d.date) <= FLAG_DAYS) return 'short';
  return undefined;
}

/**
 * Others' money here already for a later pay's shared bill (`BillTracker.ahead`: next month's phone bill, paid back early):
 * theirs for that bill, so it's kept out of what's left after this pay (`left`), and Spare is your own money only. Up to
 * `left`: when this pay's costs used some of it (an exact top-up counts money in before its payday toward that pay, so sent
 * less), the next payday makes it up, so the account isn't short for it.
 */
export function keptAhead(ahead: PaidBackDue[], left: Cents): { dues: PaidBackDue[]; kept: Cents } {
  const dues = ahead.filter((d) => arrivedHere(d));
  return { dues, kept: Math.min(dues.reduce((t, d) => t + d.amount, 0), Math.max(0, left)) };
}

/** Shared bills (a phone bill with others' plans on it), one per bill date: your share and each person's part. */
export function sharedBills(dues: PaidBackDue[], today: ISODate, own: Cents): SharedBill[] {
  const out: SharedBill[] = [];
  for (const d of dues) {
    let bill = out.find((x) => x.item.id === d.item.id && x.date === d.date);
    if (!bill) out.push((bill = { item: d.item, date: d.date, total: d.item.amount, yours: d.item.amount, people: [] }));
    const state = paidBackState(d, today);
    bill.people.push({ due: d, state, flag: paidBackFlag(d, state, today, own) });
    bill.yours -= d.amount;
  }
  return out;
}
