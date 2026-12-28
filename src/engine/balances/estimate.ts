import { addDays, todayISO, type ISODate } from '../../core/dates';
import { firstBudgetPay, periodContaining, shiftPeriod, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { depositFor, depositPending } from './deposits';
import { bills, outflows, type Outflow } from './outflows';
import { txnsIn } from '../envelopeMatch';
import { ONE_OFF_WAIT, bankFed, checkKey, leftToSend, matchBills, outflowId } from '../billMatch';
import { leftoverBeforeBudget } from './topUps';
import { envelopeHeld } from '../envelope';
import { envelopeOn, isEnvelope } from '../setAside';

/** Estimated balance at the end of `date`, from the last balance you entered. Undefined if unknown. */
export function estimateBalance(b: Budget, accountId: string, date: ISODate, today: ISODate = todayISO()): Cents | undefined {
  const entry = b.balances?.[accountId];
  if (!entry || date < entry.asOf) return undefined;
  let bal = entry.amount;
  let p = periodContaining(entry.asOf, b.settings);
  // Balance as-of payday: count this payday's deposit when the bank still shows the pre-deposit amount.
  if (entry.asOf === p.start && p.start <= date && depositPending(b, accountId, entry, today)) {
    bal += depositFor(b, accountId, p, today);
  }
  // Paydays after the balance date, up to and including `date`.
  while (p.nextPayday <= date) {
    p = shiftPeriod(p, 1, b.settings);
    bal += depositFor(b, accountId, p, today);
  }
  // Bills up to the balance's day the bank hasn't shown yet are still to come in that pay (the tracker
  // lists them): by the end of that pay they're out too.
  const late = date >= periodContaining(entry.asOf, b.settings).end ? unpaidByBalanceDay(b, accountId, entry.asOf, today) : 0;
  const early = sum(paidBeforeDue(b, accountId, entry.asOf, today).filter((o) => o.date <= date));
  return bal - late + early - sum(outflows(b, accountId, addDays(entry.asOf, 1), date));
}

const sum = (os: Outflow[]): Cents => os.reduce((t, o) => t + o.amount, 0);

/**
 * Costs dated after the balance's day that the bank shows already out of the account by then: paid early,
 * or ahead with another date of the same bill (Kindergarten's $60 for this week and next). The tracker counts
 * them paid and the balance has them out, so what's worked out from the balance adds them back before taking
 * off every cost after it: taken off twice, the next payday sent them again.
 */
export function paidBeforeDue(b: Budget, accountId: string, asOf: ISODate, today: ISODate): Outflow[] {
  if (!bankFed(b, accountId)) return [];
  const p = periodContaining(asOf, b.settings);
  return matchBills(b, accountId, p.start, p.end, today).filter((m) => {
    // The money out of this account: the payment, the transfer for it ('moved'), or the card's make-up.
    const left = m.how === 'card' ? m.cover : m.txn;
    return !!m.outflow.itemId && m.outflow.date > asOf && !!left && left.date <= asOf;
  }).map((m) => m.outflow);
}

/**
 * Bills dated up to the balance's day that the bank hasn't shown leaving yet (bank-connected accounts):
 * their money is still in the balance, as the bill tracker says, so they still come off it. A bill due on
 * the day of a synced balance (a subscription not taken yet) was counted as already out, and the next pay
 * sent that much too little.
 */
export function unpaidByBalanceDay(b: Budget, accountId: string, asOf: ISODate, today: ISODate): Cents {
  if (!bankFed(b, accountId)) return 0;
  const start = periodContaining(asOf, b.settings).start;
  const matches = matchBills(b, accountId, start, asOf, today);
  const out = outByBalance(b, accountId, today);
  const paid = (o: Outflow) => !!b.billChecks?.[checkKey('paid', outflowId(o), o.date)] || out.has(billKey(o));
  return bills(b, accountId, start, asOf).reduce((t, o, i) => t + (matches[i]?.how ? leftToSend(b, matches[i]) : paid(o) ? 0 : o.amount), 0)
    + sum(unseenOneOffs(b, accountId, start, today));
}

/**
 * One-off costs dated before a pay (`start`, its first day) that the bank hasn't shown yet (bank-connected accounts):
 * owed, but the money's still in the account (Apple bills app purchases as one charge days or weeks later). They
 * carry into this pay, still to come (the tracker lists them, projections take them off), until a payment named for
 * them shows up (up to `ONE_OFF_WAIT` days after their date) or you say it's been paid. Dropped at the pay's end,
 * their money would count as spare in the next pay.
 */
export function unseenOneOffs(b: Budget, accountId: string, start: ISODate, today: ISODate): Outflow[] {
  if (!bankFed(b, accountId) || !b.items.some((i) => i.frequency === 'once' && i.accountId === accountId)) return [];
  const from = addDays(start, -ONE_OFF_WAIT), to = addDays(start, -1);
  const once = new Set(b.items.filter((i) => i.frequency === 'once').map((i) => i.id));
  const matches = matchBills(b, accountId, from, to, today);
  return bills(b, accountId, from, to).filter((o, i) => !!o.itemId && once.has(o.itemId) && !matches[i]?.how
    && !b.billChecks?.[checkKey('paid', outflowId(o), o.date)]);
}

export const billKey = (o: Outflow): string => `${outflowId(o)}|${o.date}`;

/**
 * Bills (bank-connected accounts) the synced balance already has out though no transaction shows them yet:
 * the bank's balance arrives before its lines (rent out on the 27th, balance $400 lower, newest line the 20th).
 * Since the last balance before this one, the balance fell by more than the lines seen since explain; unseen
 * bills dated in between count as out, oldest first, while that drop covers them (within $1). Keys: `billKey`.
 * Without it the bill is still "to come", the card says short by it, and the next pay sends it again.
 */
export function outByBalance(b: Budget, accountId: string, today: ISODate): Set<string> {
  const out = new Set<string>();
  const entry = b.balances?.[accountId];
  if (!entry || !bankFed(b, accountId)) return out;
  const prev = (b.accountHistory?.[accountId] ?? []).filter((e) => e.kind === 'balance' && e.date < entry.asOf).pop();
  if (!prev || entry.asOf > addDays(prev.date, 14)) return out;
  const from = addDays(prev.date, 1);
  let drop = prev.amount + txnsIn(b, accountId, from, entry.asOf).reduce((t, x) => t + x.amount, 0) - entry.amount;
  const matches = matchBills(b, accountId, from, entry.asOf, today);
  bills(b, accountId, from, entry.asOf).forEach((o, i) => {
    if (matches[i]?.how || b.billChecks?.[checkKey('paid', outflowId(o), o.date)] || drop + 100 < o.amount) return;
    out.add(billKey(o));
    drop -= o.amount;
  });
  return out;
}

/**
 * What's in an account today, before today's payments come out (a bill dated today may not have left
 * the bank yet, so it counts as still to come). A balance entered today is used as-is; an older one is
 * rolled forward to yesterday, plus today's deposit when today is payday (it lands before the bills).
 * Undefined without an entered balance. The Accounts card's headline and the tracker's "In the account"
 * both show this, so they always agree; `estimateBalance` (end of day) is for projections.
 */
export function balanceToday(b: Budget, accountId: string, today: ISODate = todayISO()): Cents | undefined {
  const entry = b.balances?.[accountId];
  if (!entry || entry.asOf > today) return undefined;
  if (entry.asOf === today) return entry.amount;
  const rolled = estimateBalance(b, accountId, addDays(today, -1), today);
  if (rolled === undefined) return undefined;
  const period = periodContaining(today, b.settings);
  return rolled + (today === period.start ? depositFor(b, accountId, period, today) : 0);
}

export interface PeriodForecast { period: Period; deposit: Cents; out: Cents; end: Cents | undefined }

const sub = (a: Cents | undefined, c: Cents) => (a === undefined ? undefined : a - c);

/** Balance forecast for `count` pay periods starting with the one containing `today`. */
export function forecastBalances(b: Budget, accountId: string, count: number, today: ISODate = todayISO()): PeriodForecast[] {
  const entry = b.balances?.[accountId];
  const pending = !!entry && depositPending(b, accountId, entry, today);
  const early = entry ? paidBeforeDue(b, accountId, entry.asOf, today) : [];
  const rows: PeriodForecast[] = [];
  let p = periodContaining(today, b.settings);
  for (let i = 0; i < count; i++) {
    // Deposit still counts when the balance is as-of this payday but the money hasn't landed yet.
    const received = !entry || p.start > entry.asOf || (p.start === entry.asOf && pending);
    // Envelope money counts as spent: what's unspent now in this pay, then what each later payday funds.
    const spent = envelopeSpentBy(b, accountId, p.end, today);
    const spentBefore = i === 0 ? 0 : envelopeSpentBy(b, accountId, addDays(p.start, -1), today);
    const from = entry && entry.asOf > p.start ? addDays(entry.asOf, 1) : p.start;
    rows.push({
      period: p,
      deposit: received ? depositFor(b, accountId, p, today) : 0,
      out: sum(outflows(b, accountId, from, p.end)) - sum(early.filter((o) => o.date >= from && o.date <= p.end)) + spent - spentBefore,
      end: sub(estimateBalance(b, accountId, p.end, today), spent),
    });
    p = shiftPeriod(p, 1, b.settings);
  }
  return rows;
}

/**
 * Projected balance at the end of `date`. From your entered balance when there is one; otherwise from
 * the budget's first pay, starting with what the pay before it left, adding each payday
 * and taking each payment. Undefined when it can't be told (before the budget, or before your balance).
 */
export function balanceOn(b: Budget, accountId: string, date: ISODate, today: ISODate = todayISO()): Cents | undefined {
  const entry = b.balances?.[accountId];
  if (entry) return entry.asOf <= date ? estimateBalance(b, accountId, date, today) : undefined;
  const s = b.settings;
  const first = firstBudgetPay(b, today);
  if (date < addDays(first.start, -1)) return undefined;
  let bal = leftoverBeforeBudget(b, accountId, today);
  if (date < first.start) return bal;
  for (let q = first; q.start <= date; q = shiftPeriod(q, 1, s)) bal += depositFor(b, accountId, q, today);
  return bal - outflows(b, accountId, first.start, date).reduce((t, o) => t + o.amount, 0);
}

/**
 * Envelope money spent by `date` (Food shop, Car gas): what's unspent today, and what every payday after
 * today up to `date` puts in its envelopes. Envelope spending leaves by transfers the projection can't
 * see, so without this a future pay's balance grows by each payday's envelope money (a food and gas
 * account shows thousands at its end a few pays out when it really ends about $0). 0 for an account with no envelopes.
 */
export function envelopeSpentBy(b: Budget, accountId: string, date: ISODate, today: ISODate = todayISO()): Cents {
  if (!b.items.some((i) => i.accountId === accountId && isEnvelope(i))) return 0;
  let spent = envelopeHeld(b, accountId, today);
  for (let p = shiftPeriod(periodContaining(today, b.settings), 1, b.settings); p.start <= date; p = shiftPeriod(p, 1, b.settings)) {
    spent += envelopeOn(b, accountId, p.start);
  }
  return spent;
}
