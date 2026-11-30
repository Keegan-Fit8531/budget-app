import { addDays, diffDays, fmtShort, todayISO, type ISODate } from '../core/dates';
import { periodContaining } from './periods';
import { envelopeBudget, envelopeSpan, envelopeWindow, isEnvelope } from './setAside';
import { envelopesAt, isTransferOut, purchaseEnvelope, transferEnvelope, transferKey, txnsIn } from './envelopeMatch';
export { envelopesAt, guessTransfer, isTransferOut, matchesEnvelope, purchaseEnvelope, transferKey, type TransferGuess } from './envelopeMatch';
import { shopMap } from '../features/insights/logic/spending';
import type { Budget, Cents, EnvelopeSpan, Item, Txn } from '../core/types';

export {
  envelopeBudget, envelopeOn, envelopePerPay, envelopeSpan, envelopesOn, envelopeWindow, hasEnvelopes, spanWord,
} from './setAside';

/**
 * Purchases (and transfers you counted for it) on the account in one span that count against the envelope.
 * A transfer the app only guessed stops counting once the span's budget is used up: Food's $200 moved, then
 * a 17c top-up near a shop isn't Food going over (the allowance paid the rest). One you chose always counts.
 */
export function envelopeTxns(b: Budget, item: Item, { from, to }: { from: ISODate; to: ISODate }): Txn[] {
  const mine = shopMap(b);
  const budget = envelopeBudget(item);
  let spent = 0;
  const out: Txn[] = [];
  for (const t of txnsIn(b, item.accountId, from, to).reverse()) {
    if (isTransferOut(t, mine)) {
      if (transferEnvelope(b, item.accountId, t, mine) !== item.id) continue;
      if (spent >= budget && b.envelopeTransfers?.[transferKey(item.accountId, t)] === undefined) continue;
    } else if (purchaseEnvelope(envelopesAt(b, item.accountId, t.date), t, mine)?.id !== item.id) continue;
    spent -= t.amount;
    out.push(t);
  }
  return out.reverse();
}

export interface EnvelopeStatus {
  item: Item;
  /** The span being tracked (this week, fortnight or pay). */
  from: ISODate;
  to: ISODate;
  /** "21 Nov – 27 Nov". */
  label: string;
  /** How long it lasts before starting fresh. */
  span: EnvelopeSpan;
  budget: Cents;
  spent: Cents;
  left: Cents;
  over: boolean;
  txns: Txn[];
  /**
   * Weeks or fortnights still to start before payday: this pay funded them too (Food $200/week on a
   * 5-Thursday pay put $1,000 in), so that money is spoken for as well. 0 for a month (pay) envelope.
   */
  laterCount: number;
  later: Cents;
}

/** Budget / spent / left for one envelope in the span (week, fortnight or month) holding `today`. */
export function envelopeStatus(b: Budget, item: Item, today: ISODate = todayISO()): EnvelopeStatus {
  const { from, to } = envelopeWindow(item, today, b.settings);
  const span = envelopeSpan(item);
  const budget = envelopeBudget(item);
  const txns = envelopeTxns(b, item, { from, to });
  const spent = txns.reduce((s, t) => s - t.amount, 0);
  const left = budget - spent;
  let laterCount = 0;
  if (span !== 'month') {
    const end = periodContaining(today, b.settings).end;
    const len = diffDays(from, to) + 1;
    for (let d = addDays(to, 1); d <= end && (!item.end || d <= item.end); d = addDays(d, len)) laterCount++;
  }
  return {
    item,
    from,
    to,
    label: `${fmtShort(from)} – ${fmtShort(to)}`,
    span,
    budget,
    spent,
    left,
    over: left < 0,
    txns,
    laterCount,
    later: laterCount * budget,
  };
}

/** Every envelope on an account, for the Accounts card. */
export function accountEnvelopes(b: Budget, accountId: string, today: ISODate = todayISO()): EnvelopeStatus[] {
  return b.items
    .filter((i) => i.accountId === accountId && isEnvelope(i) && i.start <= today && (!i.end || today <= i.end))
    .map((i) => envelopeStatus(b, i, today))
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
}

/**
 * Transfers out of the account during its envelopes' current spans that you haven't sorted yet: each
 * could be spending done on another card (food, gas) or just moving money, so the Accounts card asks.
 */
export function unsortedTransfers(b: Budget, accountId: string, today: ISODate = todayISO()): Txn[] {
  const envelopes = accountEnvelopes(b, accountId, today);
  if (!envelopes.length) return [];
  // From the earliest current span (no earlier than the cost's first date).
  const from = envelopes.reduce((d, e) => { const f = e.from < e.item.start ? e.item.start : e.from; return f < d ? f : d; }, today);
  const mine = shopMap(b);
  return txnsIn(b, accountId, from, today)
    .filter((t) => isTransferOut(t, mine) && transferEnvelope(b, accountId, t, mine) === undefined);
}

/** Envelope money on an account that's spoken for: what's unspent this span, plus later weeks this pay funded. */
export function envelopeHeld(b: Budget, accountId: string, today: ISODate = todayISO()): Cents {
  return accountEnvelopes(b, accountId, today).reduce((t, e) => t + Math.max(0, e.left) + e.later, 0);
}
