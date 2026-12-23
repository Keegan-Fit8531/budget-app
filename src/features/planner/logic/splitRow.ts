import { fmtShort, monthName, ordinal, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Budget, Cents, Item } from '../../../core/types';
import { BUFFER_PAYS, bufferLine, potBuffer } from '../../../engine/balances/buffer';
import { envelopeSpentBy } from '../../../engine/balances/estimate';
import { accountMode, keepsBuffer } from '../../../engine/balances/outflows';
import { leftoverBeforeBudget, topsUp } from '../../../engine/balances/topUps';
import { yourShare } from '../../../engine/paidBack';
import { firstBudgetPay, shiftPeriod, type Period } from '../../../engine/periods';
import { dueShare, isAuto, type AccountPlan, type Due } from '../../../engine/plan';
import { envelopeBudget, envelopeSpan, isEnvelope, isHeldInAccount, isSetAside } from '../../../engine/setAside';
import { topUpSum } from './plannerFigures';

// ---------------------------------------------------------------------------------------------
// One account's row in the Planner's payday split (PaydayRow.tsx) and what a tap on it shows: what payday sends it, what
// it ends the pay with, and each cost this pay.
// ---------------------------------------------------------------------------------------------

/** How the Planner is showing amounts: worked out once on the page and passed to each row. */
export interface PlannerView {
  /** Any view but "this period". */
  avg: boolean;
  /** Week / Fortnight: this pay, split by its number of days. */
  split?: 'week' | 'fortnight';
  /** Month avg / Year: what's planned over the next 12 pays. */
  longRun: boolean;
  /** The pay is in (or estimated from the last one received). */
  known: boolean;
  /** An amount for this pay, shown in the view's terms. */
  v: (c: Cents) => Cents;
  /** What's left after the plan, in the view's terms. */
  leftover: Cents;
  /** Month avg / Year: each account's planned average (null in the other views). */
  planned: Map<string, { sent: Cents; need: Cents }> | null;
  period: Period;
  today: ISODate;
}

/** The cost a payment due is for (money put aside and envelopes are listed as `aside-<id>` and `env-<id>`). None for a debt's or a goal's. */
export const dueItem = (b: Budget, d: Due): Item | undefined => b.items.find((i) => i.id === d.item.id.replace(/^(aside|env)-/, ''));

export interface CostRow { key: string; name: string; amount: Cents; note: string; item?: Item }

/** Each cost an account pays this pay, once, at your share (`dueShare`), so the rows add up to what it needs. `per`: the amounts are shown per week or fortnight. */
export function costRows(b: Budget, a: AccountPlan, per?: 'week' | 'fortnight'): CostRow[] {
  const byName = new Map<string, Due[]>();
  for (const d of a.dues) {
    const key = `${isHeldInAccount(d.item)}|${d.item.name}`;
    byName.set(key, [...(byName.get(key) ?? []), d]);
  }
  return [...byName].map(([key, dues]) => {
    const [first] = dues, item = dueItem(b, first), shares = dues.map(dueShare);
    const amount = shares.reduce((t, x) => t + x, 0), whole = dues.reduce((t, d) => t + (d.back ? d.item.amount : 0), 0);
    const when = isEnvelope(first.item) && item ? `${cash(envelopeBudget(item))} a ${envelopeSpan(item) === 'month' ? 'pay' : envelopeSpan(item)}`
      : isSetAside(first.item) ? `put aside${first.item.maxSaved ? `, up to ${cash(first.item.maxSaved)}` : ''}`
      : dues.length === 1 ? fmtShort(first.date)
      : shares.every((x) => x === shares[0]) ? `${dues.length} × ${cash(shares[0])}` : `${dues.length} payments`;
    // Several of a card's plans are one row here: only what's true of all of them is said.
    const said = dues.map((d) => d.item.note?.split(' · ') ?? []), note = said[0].filter((x) => said.every((s) => s.includes(x)));
    return { key, name: first.item.name, amount, item, note: [when, per && `${cash(amount)} this pay`, whole > 0 && `your share of ${cash(whole)}`, ...note].filter(Boolean).join(' · ') };
  });
}

/** An account's row: its amounts are in the view's terms (`PlannerView`). */
export function splitRow(b: Budget, a: AccountPlan, view: PlannerView) {
  const { avg, split, longRun, known, v, leftover, planned, period, today } = view;
  const id = a.account.id, nextDay = fmtShort(period.nextPayday);
  const isPay = id === b.settings.payAccountId;
  const auto = isAuto(b, id);
  const steady = accountMode(b, id) === 'smooth';
  const funded = !avg ? a.funded : isPay ? leftover : split ? v(a.funded) : v(planned?.get(id)?.sent ?? 0);
  const need = split ? v(a.need) : longRun ? v(planned?.get(id)?.need ?? 0) : a.need;
  // With a balance entered: what it ends the pay with, after what its envelopes hold (assumed spent: unspent now, and in a later pay what each payday till then funds).
  const rawEnds = !avg ? a.endBalance : undefined;
  const envelopes = rawEnds !== undefined ? envelopeSpentBy(b, id, period.end, today) : 0;
  const ends = rawEnds !== undefined ? rawEnds - envelopes : undefined;
  const diff = ends !== undefined || a.diff === null || auto ? null : funded - need;
  // Bills on the next payday go out that morning, before its pay is in, so this pay keeps them: they aren't money to spare.
  const early = a.early ?? 0;
  const morning = early > 0 ? `, once ${cash(early)} comes out on ${nextDay} before pay is in` : '';
  // Level amount (e.g. rent): "Buffer" is what the pays after this one need of what it ends with, as a running
  // balance from this pay's end (which includes what earlier pays built up), not the whole ending balance.
  const pot = ends !== undefined && ends > 0 && keepsBuffer(b, id) ? potBuffer(b, id, period, ends, BUFFER_PAYS, today) : undefined;
  const bufferFor = pot && pot.buffer > 0 ? pot.lowest : undefined;
  // No buffer: ending with less than the next payday morning's bills is short then.
  const morningShort = !pot && ends !== undefined && ends >= 0 && early > ends ? early - ends : 0;

  // What to say beside its name, whether that's a problem (red), and the sentence behind it.
  let says: { text: string; short?: boolean; why?: string } = { text: '' };
  if (diff !== null && diff !== 0) says = { text: `${cash(Math.abs(diff))} ${diff < 0 ? 'short' : 'spare'}`, short: diff < 0 };
  else if (ends === undefined) says = { text: isPay ? (known ? 'what’s left' : 'once pay is in') : '' };
  else if (ends < 0) says = { text: `${cash(early - ends)} short`, short: true,
    why: envelopes > 0 ? `Short after bills and ${cash(envelopes)} budgeted for envelopes (assumed spent).` : early > 0 ? `Ends ${cash(ends)}, and ${cash(early)} comes out on ${nextDay} before pay is in.` : 'Estimated balance at the end of this pay.' };
  else if (pot && bufferFor) says = { text: pot.free < 0 ? `${cash(-pot.free)} short by ${fmtShort(bufferFor.period.start)}` : `buffer ${cash(pot.buffer)}`, short: pot.free < 0,
    why: `${bufferLine(pot)}${envelopes ? ` (after ${cash(envelopes)} for envelopes)` : ''}.` };
  else if (morningShort > 0) says = { text: `${cash(morningShort)} short by ${nextDay}`, short: true, why: `Ends ${cash(ends)}, but ${cash(early)} comes out on ${nextDay} before pay is in.` };
  else says = { text: `ends with ${cash(ends - early)}`,
    why: envelopes > 0 ? `Ends about ${cash(ends - early)} after ${cash(envelopes)} for envelopes (assumed spent)${morning}.` : `Estimated balance at the end of this pay${morning}${steady ? ' (a level amount evens out 4- and 5-week pays)' : ''}.` };

  // The line under its amount in the pop-up: what payday's amount is made of. Money put aside (a WOF, tyres) isn't a payment, so it's counted on its own.
  const paying = a.dues.filter((d) => !isHeldInAccount(d.item));
  const asideTotal = a.need - paying.reduce((t, d) => t + dueShare(d), 0);
  const asidePart = asideTotal > 0 ? `${cash(asideTotal)} put aside` : '';
  const bills = a.breakdown.filter((x) => !isHeldInAccount(x.item));
  // "5 × $275" when every cost repeats the same number of times (weekly food and gas), else a count.
  const sameCount = bills.length > 0 && bills.every((x) => x.count === bills[0].count);
  const times = [sameCount && bills[0].count > 1
    ? `${bills[0].count} × ${cash(bills.reduce((s, x) => s + yourShare(x.item), 0))}`
    : paying.length || !asidePart ? `${paying.length} payment${paying.length === 1 ? '' : 's'} due` : '', asidePart].filter(Boolean).join(' + ');
  // An account that tops up: this pay's costs + the next payday's morning bills − what's already there (`topUpSum`).
  const topUp = auto && !longRun && !steady && topsUp(b, id);
  const madeOf = auto
    ? (longRun ? (steady ? 'Level amount' : 'Average')
      : topUp ? topUpSum(a, period) ?? (asidePart ? times : `${a.dues.length} bill${a.dues.length === 1 ? '' : 's'}, nothing left over`)
      : times)
    : isPay ? (known ? 'Pay lands here · what’s left' : 'Pay lands here · shows once pay is in')
    : a.diff === null ? (a.account.kind === 'external' ? 'Sent on payday' : 'No costs set')
    : longRun ? `${cash(need)} needed on average`
    : sameCount && bills[0].item.frequency !== 'monthly' ? times
    : asidePart && !paying.length ? `${asidePart} · nothing paid out` : `${paying.length} costs due · ${cash(a.need)}${asidePart ? `, incl. ${asidePart}` : ''}`;

  // A debt whose payment stays in another account until its statement day.
  const debt = (b.debts ?? []).find((d) => d.accountId === id);
  const holder = debt?.holdAccountId ? b.accounts.find((x) => x.id === debt.holdAccountId)?.name : undefined;
  const held = holder && debt?.statementDay ? { in: holder, until: `the ${ordinal(debt.statementDay)}` } : undefined;
  // The budget's first pay starts from what the pay before it left in the account (or left short).
  const carry = avg || isPay || period.start !== firstBudgetPay(b, today).start || !(keepsBuffer(b, id) || topsUp(b, id)) ? 0 : leftoverBeforeBudget(b, id);

  return {
    isPay, funded, says, madeOf, held, isDebt: !!debt, isGoal: (b.savings ?? []).some((g) => g.accountId === id),
    carry: { amount: carry, from: monthName(shiftPeriod(period, -1, b.settings).start) },
    costs: longRun ? [] : costRows(b, a, split).map((r) => ({ ...r, amount: v(r.amount) })),
  };
}
