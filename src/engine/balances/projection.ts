import { addDays, todayISO, type ISODate } from '../../core/dates';
import { shiftPeriod, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { estimateBalance, balanceOn, billKey, envelopeSpentBy, paidBeforeDue } from './estimate';
import { accountMode, type Outflow, outflows } from './outflows';
import { depositFor } from './deposits';

/**
 * Money an account can spare this pay: its lowest projected balance over the next `pays` pays,
 * minus its largest single payment in that time (kept in reserve). Needs an entered balance.
 * Envelope money (Food shop, Car gas) counts as spent as each payday funds it, or a food and gas
 * account looks like it piles up thousands and balancing trims it short.
 */
export function spareBalance(b: Budget, accountId: string, period: Period, pays = 12, today: ISODate = todayISO()): Cents {
  return spareInfo(b, accountId, period, pays, today)?.spare ?? 0;
}

export interface SpareInfo {
  /** Lowest projected balance over the next pays, and when. */
  low: Cents;
  lowAt: ISODate;
  /** The largest single payment, kept in reserve. */
  reserve: Cents;
  spare: Cents;
}

/**
 * The details behind spareBalance (undefined when no balance is entered).
 * On payday with a balance from a day or two before, the last pay's unspent envelope money counts as spare here
 * once its envelope resets, while a Steady or Build up run (`steady.ts` → `runStart`) holds it as spoken for and
 * sends more. So balancing never trims those accounts for spare (`rebalance.ts` step 1): it took the money twice.
 */
export function spareInfo(b: Budget, accountId: string, period: Period, pays = 12, today: ISODate = todayISO()): SpareInfo | undefined {
  if (!b.balances?.[accountId]) return undefined;
  let low = Infinity;
  let lowAt = period.end;
  let p = period;
  for (let i = 0; i < pays; i++) {
    const est = estimateBalance(b, accountId, p.end, today);
    if (est === undefined) return undefined;
    const end = est - envelopeSpentBy(b, accountId, p.end, today);
    if (end < low) { low = end; lowAt = p.end; }
    if (i < pays - 1) p = shiftPeriod(p, 1, b.settings);
  }
  const reserve = outflows(b, accountId, period.start, p.end).reduce((m, o) => Math.max(m, o.amount), 0);
  return { low, lowAt, reserve, spare: Math.max(0, Math.floor((low - reserve) / 100) * 100) };
}

export interface ProjectedRow extends Outflow { after?: Cents }
export interface PayProjection {
  period: Period;
  /** Money in the account the day before payday: from your balance, or (no balance) built up from empty. */
  start?: Cents;
  startFrom: 'balance' | 'empty' | 'unknown';
  deposit: Cents;
  /** set = a fixed amount; adjusted = a one-pay adjustment; estimated = worked out (steady or exact). */
  depositKind: 'set' | 'adjusted' | 'estimated';
  rows: ProjectedRow[];
  end?: Cents;
  lowest?: { amount: Cents; date: ISODate };
}

/**
 * A future pay for one account, day by day: what's there before payday, what payday puts in,
 * every payment on its date with the balance after it, and what's left at the end.
 */
export function payProjection(b: Budget, accountId: string, p: Period, today: ISODate = todayISO()): PayProjection {
  const entry = b.balances?.[accountId];
  const before = addDays(p.start, -1);
  const start = balanceOn(b, accountId, before, today);
  const startFrom: PayProjection['startFrom'] = start === undefined ? 'unknown' : entry ? 'balance' : 'empty';
  const override = b.overrides?.[p.start]?.[accountId];
  const mode = accountMode(b, accountId);
  const deposit = depositFor(b, accountId, p, today);
  const depositKind: PayProjection['depositKind'] = override !== undefined ? 'adjusted' : mode === 'fixed' ? 'set' : 'estimated';
  const rows: ProjectedRow[] = outflows(b, accountId, p.start, p.end);
  // Paid ahead before the balance's day (the bank shows it out already): listed, but not taken off again.
  const early = new Set(entry ? paidBeforeDue(b, accountId, entry.asOf, today).map(billKey) : []);
  // Balance after each payment: from the start of the pay, or (balance entered part-way through) from that day.
  let lowest: PayProjection['lowest'];
  let bal = start !== undefined ? start + deposit : undefined;
  for (const r of rows) {
    if (bal === undefined && entry && entry.asOf < r.date) bal = balanceOn(b, accountId, addDays(r.date, -1), today);
    if (bal === undefined) continue;
    if (!early.has(billKey(r))) bal -= r.amount;
    r.after = bal;
    if (!lowest || bal < lowest.amount) lowest = { amount: bal, date: r.date };
  }
  const end = balanceOn(b, accountId, p.end, today);
  return { period: p, start, startFrom, deposit, depositKind, rows, end, lowest };
}
