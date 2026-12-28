import { dateInMonth, todayISO, type ISODate } from '../../core/dates';
import { debtAdvice } from '../../features/debts/logic/advice';
import { debtPay, projectedOwed } from '../../features/debts/logic/amounts';
import { debtPaymentsIn, heldDebtPaymentsIn, isHoldDisplayAccount } from '../../features/debts/logic/funding';
import type { Debt } from '../../core/types';
import { asideSpareNow, hasEnvelopes, hasSetAsides, isHeldInAccount, envelopesOn, setAsidesOn } from '../setAside';
import { periodContaining, shiftPeriod, type Period } from '../periods';
import { itemDates } from '../occurrences';
import { arrivedHere, paidBackDues } from '../paidBack';
import { savingsNeedIn } from '../../features/savings/logic/savings';
import type { Budget, Cents, PaydayMode, SplitLine } from '../../core/types';
import { paySplitLocked } from './freeze';

export function modeOf(line?: SplitLine): PaydayMode {
  // 'build' (Build up) from a save an older version made since loading: it's the Level amount now.
  if ((line?.mode as string | undefined) === 'build') return 'smooth';
  return line?.mode ?? (line?.auto ? 'exact' : 'fixed');
}

export function accountMode(b: Budget, accountId: string): PaydayMode {
  return modeOf(b.split.find((l) => l.accountId === accountId));
}

/** A Level amount keeps money between pays for the bigger ones (a 5-week pay): its "Buffer" (`buffer.ts`). */
export const keepsBuffer = (b: Budget, accountId: string): boolean => accountMode(b, accountId) === 'smooth';

export interface Outflow {
  date: ISODate; amount: Cents; name: string;
  /** The cost (`Item`) or debt it's for, so a bank transaction can be matched to it (`engine/billMatch.ts`). */
  itemId?: string; debtId?: string;
  /**
   * Money coming in, not out: someone paying back their part of this bill (`engine/paidBack.ts`), as a
   * negative amount, so sums net it off. Lists of bills leave these out: use `bills()`.
   */
  paidBack?: string;
  /**
   * Paid with payday's own money as it arrives: what payday puts aside or into an envelope (`fundedOut`), or
   * a payment out of an outside account (a person you owe, a card), which payday's send itself makes.
   */
  funded?: boolean;
}

/**
 * A payment due on payday comes out of a bank account before that payday's money is in (automatic payments
 * go in the early morning, pay lands later that day), so the pay before has to leave it there. Counted as
 * paid from the new pay, rent on a Friday payday left the account $40 short at 3am (`level.test.ts`).
 */
export const beforeDeposit = (o: Outflow, payday: ISODate): boolean => o.date === payday && !o.funded;

/** Whether `payday`'s money is in by the time `o` comes out: from the day after, and for its own envelopes and money put aside. */
export const paidAfter = (payday: ISODate, o: Outflow): boolean => payday < o.date || (payday === o.date && !beforeDeposit(o, payday));

/**
 * What a pay's money pays for: from its payday (only what that payday funds) to the next payday's bills
 * that come out before its pay is in. Exact mode sends this; the pay's own dates are `fundedOut(start, end)`.
 */
export const paysFor = (b: Budget, accountId: string, p: Period): Outflow[] =>
  fundedOut(b, accountId, p.start, p.nextPayday).filter((o) => paidAfter(p.start, o) && !paidAfter(p.nextPayday, o));

/** Bills on a payday that come out before its pay is in: the pay before keeps them (`beforeDeposit`). */
export const morningBills = (b: Budget, accountId: string, payday: ISODate): Cents =>
  outflows(b, accountId, payday, payday).filter((o) => beforeDeposit(o, payday)).reduce((t, o) => t + o.amount, 0);

/** The bills only: `outflows` without the money others pay back for them. */
export const bills = (b: Budget, accountId: string, from: ISODate, to: ISODate): Outflow[] =>
  outflows(b, accountId, from, to).filter((o) => !o.paidBack);

/**
 * Money leaving an account between two dates (inclusive): its costs and debt plan payments, less what others
 * pay back for a shared bill (`paidBack` rows: negative; `bills()` leaves them out). Money put
 * aside (a WOF, tyres) or held in a month envelope (Gas) stays in the account, so it isn't here; see
 * `fundedOut`.
 */
export function outflows(b: Budget, accountId: string, from: ISODate, to: ISODate): Outflow[] {
  if (from > to) return [];
  const out: Outflow[] = [];
  for (const item of b.items) {
    if (item.accountId !== accountId || isHeldInAccount(item)) continue;
    for (const date of itemDates(item, from, to, b.settings)) out.push({ date, amount: item.amount, name: item.name, itemId: item.id });
  }
  // Others' part of a shared bill (a flatmate's plan on a shared phone bill) comes in for it, on the bill's day. Already
  // in this account before `from`: it's in the balance this starts from, so it isn't counted again.
  for (const d of paidBackDues(b, accountId, from, to)) {
    const got = arrivedHere(d);
    if (got && got.date < from) continue;
    out.push({ date: d.date, amount: -d.amount, name: d.who, itemId: d.item.id, paidBack: d.who });
  }
  for (const p of debtPaymentsIn(b, accountId, from, to)) {
    // Hold account (Misc bills): show the debt name so Accounts can note Gem Visa on the 21st.
    const name = p.debt.holdAccountId === accountId ? p.debt.name : p.plan.name;
    out.push({ date: p.date, amount: p.amount, name, debtId: p.debt.id });
  }
  // Gem held here: reserve at least Latitude's recommended amount (and a frozen payday send).
  topUpGemHoldOutflows(b, accountId, from, to, out);
  joinHeld(b, accountId, out);
  // Held-elsewhere debts (Gem → Misc bills): still count on the debt card for need/display.
  if (isHoldDisplayAccount(b, accountId)) {
    for (const p of heldDebtPaymentsIn(b, accountId, from, to)) out.push({ date: p.date, amount: p.amount, name: p.plan.name, debtId: p.debt.id });
  }
  // An outside account (a person you owe, a card) is paid by payday's send itself, so nothing there comes out before it.
  if (b.accounts.find((x) => x.id === accountId)?.kind !== 'bank') for (const o of out) o.funded = true;
  return out.sort((x, y) => x.date.localeCompare(y.date) || y.amount - x.amount);
}

/**
 * A held debt's statement amount you set yourself (`heldPay`) replaces its payments that day.
 * Misc bills must keep enough for Gem's statement-day send: Gem's own recommended allocation, or
 * what this pay already froze for Gem — whichever is higher — so leftover isn't shown as spare.
 */
function topUpGemHoldOutflows(b: Budget, accountId: string, from: ISODate, to: ISODate, out: Outflow[]): void {
  const today = todayISO();
  for (const debt of b.debts ?? []) {
    if (debt.holdAccountId !== accountId || !debt.statementDay) continue;
    // The amount you said you'll send for this statement: it, and nothing else, for that day.
    const set = gemStatementInRange(debt, from, to);
    if (set && debt.heldPay?.[set] !== undefined) {
      for (let i = out.length - 1; i >= 0; i--) if (out[i].debtId === debt.id && out[i].date === set) out.splice(i, 1);
      if (debt.heldPay[set] > 0) out.push({ date: set, amount: debt.heldPay[set], name: debt.name, debtId: debt.id });
      continue;
    }
    if (debt.rules !== 'gem') continue;
    const perPay = debtPay(b, debt);
    const mine = out.filter((o) => o.name === debt.name);
    // Each pay in the range on its own (a projection asks for many pays at once).
    for (let period = periodContaining(from, b.settings); period.start <= to; period = shiftPeriod(period, 1, b.settings)) {
      const lo = period.start < from ? from : period.start;
      const hi = period.end > to ? to : period.end;
      // Never more than Gem is projected to still owe: once it's paid off, nothing is kept for it
      // (otherwise its recommended amount kept being held, and the hold account built up by that much every month).
      let need = Math.min(debtAdvice(b, debt, period).recommended, projectedOwed(debt, b.settings, period.start, perPay));
      const frozen = b.splitSent?.[period.start]?.[debt.accountId];
      if (frozen !== undefined && paySplitLocked(b, period, today)) need = Math.max(need, frozen);
      if (need <= 0) continue;
      const rows = mine.filter((o) => o.date >= lo && o.date <= hi);
      const sum = rows.reduce((t, o) => t + o.amount, 0);
      if (need <= sum) continue;
      const stmt = gemStatementInRange(debt, lo, hi) ?? rows[0]?.date;
      if (!stmt) continue;
      const hit = rows.find((o) => o.date === stmt) ?? rows[0];
      if (hit) hit.amount += need - sum;
      else out.push({ date: stmt, amount: need - sum, name: debt.name, debtId: debt.id });
    }
  }
}

/**
 * A held debt (Gem) is paid in one go, whatever its plans: one row per day, not one per plan. Split up, the card showed a
 * Gem Visa for each, and a payment from another account near one plan's amount could stand for it.
 */
function joinHeld(b: Budget, accountId: string, out: Outflow[]): void {
  const held = new Set((b.debts ?? []).filter((d) => d.holdAccountId === accountId).map((d) => d.id));
  const first = new Map<string, Outflow>();
  for (let i = 0; i < out.length; i++) {
    const o = out[i];
    if (!o.debtId || !held.has(o.debtId)) continue;
    const one = first.get(`${o.debtId}|${o.date}`);
    if (!one) { first.set(`${o.debtId}|${o.date}`, o); continue; }
    one.amount += o.amount;
    out.splice(i--, 1);
  }
}

function gemStatementInRange(debt: Debt, from: ISODate, to: ISODate): ISODate | undefined {
  if (!debt.statementDay) return undefined;
  const y = Number(from.slice(0, 4));
  const m0 = Number(from.slice(5, 7)) - 1;
  for (let i = 0; i < 3; i++) {
    const d = dateInMonth(y, m0 + i, debt.statementDay);
    if (d >= from && d <= to) return d;
  }
  return undefined;
}

/**
 * What payday has to fund between two dates: the payments (`outflows`), plus what each payday in that
 * time puts aside or funds into a month envelope, as if it were paid out on payday. Working out the
 * payday amounts this way means that money is never counted as free to pay the bills (or as spare).
 */
export function fundedOut(b: Budget, accountId: string, from: ISODate, to: ISODate): Outflow[] {
  const out = outflows(b, accountId, from, to);
  if (from > to || (!hasSetAsides(b, accountId) && !hasEnvelopes(b, accountId))) return out;
  const s = b.settings;
  let p = periodContaining(from, s);
  if (p.start < from) p = shiftPeriod(p, 1, s);
  // Running spare so maxSaved caps apply across several pays without re-reading the same balance.
  let spare = asideSpareAt(b, accountId, p.start);
  for (; p.start <= to; p = shiftPeriod(p, 1, s)) {
    const asides = setAsidesOn(b, accountId, p.start, spare === undefined ? undefined : { spare });
    for (const x of asides) {
      if (x.amount <= 0) continue;
      out.push({ date: p.start, amount: x.amount, name: x.item.name, funded: true });
      if (spare !== undefined) spare += x.amount;
    }
    for (const x of envelopesOn(b, accountId, p.start)) {
      out.push({ date: p.start, amount: x.amount, name: x.item.name, funded: true });
    }
  }
  // On a payday, its bills before what it funds: they come out before its money is in (`paidAfter` reads the list in order).
  return out.sort((x, y) => x.date.localeCompare(y.date) || Number(!!x.funded) - Number(!!y.funded) || y.amount - x.amount);
}

/**
 * Money put aside in an account by `payday`: what was spare on the day you entered its balance, plus what
 * each payday since puts aside (capped at each cost's max). Rolling that figure forward by bills alone
 * (`asideSpareNow`) lost the paydays' money, so a later pay never reached a cost's max and kept putting money aside.
 */
function asideSpareAt(b: Budget, accountId: string, payday: ISODate): Cents | undefined {
  const entry = b.balances?.[accountId];
  if (!entry || payday <= entry.asOf) return asideSpareNow(b, accountId, payday);
  let spare = asideSpareNow(b, accountId, entry.asOf);
  if (spare === undefined) return undefined;
  for (let p = shiftPeriod(periodContaining(entry.asOf, b.settings), 1, b.settings); p.start < payday; p = shiftPeriod(p, 1, b.settings)) {
    for (const x of setAsidesOn(b, accountId, p.start, { spare })) spare += Math.max(0, x.amount);
  }
  return spare;
}

/** What 'exact' mode sends in a period: what it pays for (`paysFor`: costs, debt payments, money put aside) and savings-goal amounts. */
export function exactNeed(b: Budget, accountId: string, p: Period): Cents {
  return paysFor(b, accountId, p).reduce((t, o) => t + o.amount, 0) + savingsNeedIn(b, accountId, p.start);
}
