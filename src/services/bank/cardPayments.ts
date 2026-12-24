import { addDays, type ISODate } from '../../core/dates';
import { debtPay, historyOwed } from '../../features/debts/logic/amounts';
import { debtSchedules } from '../../features/debts/logic/schedule';
import { applyPayment } from '../../features/debts/logic/payments';
import { checkKey } from '../../engine/billMatch';
import type { BankPayment, Budget, Cents, Debt, PaidPayment, Txn } from '../../core/types';

// ---------------------------------------------------------------------------------------------
// Card payments seen in your bank accounts. What you pay a card leaves a linked bank account (ANZ) as a
// transfer named after the card ("Q Mastercard Smith Id…", "BP Gem Visa …"). Each new one is noted
// on the card. For a card that isn't linked itself (Q Mastercard), whatever it pays over what was already
// planned (planned payments count as paid automatically) comes off what's owed, the same as recording a
// payment by hand. A card linked to the bank (Gem Visa through Akahu) has its own balance: the payment is
// only noted, and shows as pending until the card shows it received (`features/debts/logic/activity.ts`).
// ---------------------------------------------------------------------------------------------

/** Planned payments from this many days before a transfer to a day after it are taken to be that transfer (it's made on or soon after the day). */
const BEFORE = 4, AFTER = 1;

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** How a card's transfers are worded in a bank account, from its card rules and its name. */
function matcher(debt: Debt): (description: string) => boolean {
  const name = norm(debt.name).trim();
  const tests: RegExp[] = [];
  if (debt.rules === 'gem' || /\bgem\b/.test(name)) tests.push(/ gem (visa |card )?|latitude/);
  // ANZ often shows "Q Mastercard …", "BP Q Mastercard …", "Q Card …", or "Latitude Q …".
  if (debt.rules === 'mastercard' || /^q\b/.test(name) || /\bq (mastercard|card|mc)\b/.test(name)) {
    tests.push(/ q ?(mastercard|card|mc) /, / latitude q /, /\bqcard\b/);
  }
  return (d) => {
    const text = norm(d);
    if (tests.some((t) => t.test(text))) return true;
    // Otherwise its whole name, as words (at least 4 letters, so "Q" or "Sam" alone never match).
    return name.length >= 4 && text.includes(` ${name} `);
  };
}

/** The cards whose payments are looked for: everything not repaid from salary. */
const watched = (b: Budget): Debt[] => (b.debts ?? []).filter((d) => !d.payroll);

/** Linked to the bank connection itself (Gem Visa through Akahu), so what it owes is the card's own balance. */
export const debtLinked = (b: Budget, debtId: string): boolean =>
  b.bankAuto !== false && Object.values(b.bankLinks ?? {}).includes(`debt:${debtId}`);

/** The one card a bank account's name points to ("Gem Visa", institution "Latitude"), for linking it. */
export function debtNamed(b: Budget, text: string): Debt | undefined {
  const hits = watched(b).filter((d) => matcher(d)(text));
  return hits.length === 1 ? hits[0] : undefined;
}

/** The card a bank account's transaction pays, if it's a payment to one. */
export function cardPaid(b: Budget, t: Txn): Debt | undefined {
  if (t.amount >= 0) return undefined;
  const text = `${t.description} ${t.merchant ?? ''}`;
  return watched(b).find((d) => matcher(d)(text));
}

/**
 * The day what a debt owes was last read or checked: its balance, or the orders or plans from a
 * screenshot or statement. A payment made before then is already in those figures. With nothing
 * checked, the oldest purchase it holds: a payment before that can't have paid for any of them.
 */
export function knownSince(debt: Debt): ISODate | undefined {
  const checked = [debt.balance?.asOf, ...debt.plans.filter((p) => p.instalments?.length).map((p) => p.asOf)]
    .filter((d): d is ISODate => !!d).sort();
  if (checked.length) return checked[checked.length - 1];
  return debt.plans.map((p) => p.purchaseDate).filter((d): d is ISODate => !!d).sort()[0];
}

/**
 * Whether a payment made the day a debt's orders were read from a screenshot (Afterpay) came after it, so it still has
 * to come off. What was owed before, with what's been bought since, less what the screenshot shows, had been paid by
 * then: a payment that fits in that, less the ones already noted, is in the screenshot. A card's balance can't say
 * (what was bought isn't known), so there it's taken to be in.
 */
function paidAfterCheck(debt: Debt, day: ISODate, amount: Cents): boolean {
  const before = (debt.history ?? []).filter((h) => h.asOf < day).pop(), then = historyOwed(debt, day);
  if (!before || then === undefined || !debt.plans.some((p) => p.instalments?.length)) return false;
  const bought = debt.plans.filter((p) => p.purchaseDate > before.asOf).reduce((t, p) => t + p.original, 0);
  const noted = (debt.bankPayments ?? []).filter((p) => p.date > before.asOf && p.date <= day).reduce((t, p) => t + p.amount, 0);
  return before.amount + bought - then - noted < amount / 2;
}

/** The most payments kept on a card. */
const KEPT = 500;

/** The most days after a payment that the bank settles it, under that day's own date (made just before Easter or Christmas). */
const SETTLES = 5;

/** How many there are of each day and amount, and `take`: one of them used up, if there's one left. */
const tally = (list: { date: ISODate; amount: Cents }[]) => {
  const left = new Map<string, number>();
  for (const x of list) { const k = `${x.date}|${x.amount}`; left.set(k, (left.get(k) ?? 0) + 1); }
  return { take: (date: ISODate, amount: Cents) => { const k = `${date}|${amount}`, n = left.get(k) ?? 0; if (n) left.set(k, n - 1); return n > 0; } };
};

/**
 * The transactions among `txns` that pay a card but aren't noted on it yet. Every stored transaction can
 * be given (not only ones just added): a payment that was already in the account before payments were
 * looked for, or before the account's history was trimmed, is still found once. Same-day, same-amount
 * payments count separately. One noted while it was pending is the same payment once it settles, up to
 * `SETTLES` days later: noted again, it came off what's owed twice.
 */
function unseen(b: Budget, accountId: string, txns: Txn[]): { t: Txn; debt: Debt }[] {
  const noted = new Map(watched(b).map((d) => [d.id, tally((d.bankPayments ?? []).filter((p) => p.from === accountId))]));
  let left = txns.flatMap((t) => {
    const debt = cardPaid(b, t);
    // A card's oldest noted payments are dropped once it has many: don't note those again.
    const kept = debt?.bankPayments ?? [];
    return !debt || (kept.length >= KEPT && t.date < kept[0].date) ? [] : [{ t, debt }];
  });
  for (let days = 0; days <= SETTLES; days++) left = left.filter(({ t, debt }) => !noted.get(debt.id)!.take(addDays(t.date, -days), -t.amount));
  return left;
}

/** A paid part of a plan, as `BankPayment.planned` names it. */
const paidKey = (x: PaidPayment) => `${x.date}|${x.amount}|${x.planId ?? x.name}`;

export interface SeenPayment { debt: string; amount: Cents; date: ISODate; from: string; counted: Cents }

/**
 * Note each payment to a card among a bank account's transactions that isn't noted yet, and take what
 * it pays over the planned payments around its date off what the card owes (only if it was paid after
 * what's owed was last checked). A payment already noted is never counted twice.
 */
export function recordCardPayments(b: Budget, accountId: string, txns: Txn[], today: ISODate): SeenPayment[] {
  const out: SeenPayment[] = [];
  for (const { t, debt } of unseen(b, accountId, [...txns].sort((x, y) => x.date.localeCompare(y.date)))) {
    const amount = -t.amount;
    const since = knownSince(debt), after = since === t.date && paidAfterCheck(debt, t.date, amount);
    // The planned payments it stands for: around its date (none from before a screenshot it came after, as that has
    // them paid), and not already taken by an earlier transfer.
    const taken = new Set((debt.bankPayments ?? []).flatMap((p) => p.planned ?? []));
    const from = after ? t.date : addDays(t.date, -BEFORE), to = addDays(t.date, AFTER);
    const near = [
      // Not ones you said are still to send (an extra payment from another account cleared them early).
      ...(debt.paid ?? []).filter((x) => x.date >= from && x.date <= to && !b.billChecks?.[checkKey('unpaid', debt.id, x.date)]).map((x) => ({ key: paidKey(x), date: x.date, amount: x.amount, due: false })),
      // `due`: still to come off, and a bigger payment takes it off now (it pays what's due first).
      ...debtSchedules(debt, b.settings, debtPay(b, debt)).flatMap((sch) => sch.payments
        .filter((p) => p.date >= today && p.date >= from && p.date <= to)
        .map((p) => ({ key: `${p.date}|${p.amount}|${sch.synthetic ? sch.plan.name : sch.plan.id}`, date: p.date, amount: p.amount, due: p.date === t.date || !!sch.plan.instalments?.length }))),
    ].filter((x) => x.amount > 0 && !taken.has(x.key))
      .sort((x, y) => Math.abs(Date.parse(x.date) - Date.parse(t.date)) - Math.abs(Date.parse(y.date) - Date.parse(t.date)));
    const planned: string[] = [];
    let covered = 0, due = 0;
    for (const x of near) {
      if (covered >= amount) break;
      // A $50 transfer must not be swallowed by a nearby $200 planned payday amount — only match
      // planned payments this transfer is large enough to stand for.
      if (x.amount > amount - covered) continue;
      planned.push(x.key);
      covered += x.amount;
      if (x.due) due += x.amount;
    }
    let counted = Math.max(0, amount - covered);
    // What's owed, checked on or after the day it was paid, already has it taken off (an old payment
    // from a bank account's history paid for things long gone, never today's orders).
    if ((since && since >= t.date && !after) || debtLinked(b, debt.id)) counted = 0;
    const before = new Set(debt.paid);
    // With the planned part it pays now: left out, that part never came off (its day had nothing left to take).
    if (counted > 0) applyPayment(debt, counted + due, b.settings, t.date <= today ? t.date : today);
    // What it took off is its own, not a planned payment for the next transfer to stand for (which then took that much less off).
    for (const x of debt.paid ?? []) if (!before.has(x) && !planned.includes(paidKey(x))) planned.push(paidKey(x));
    debt.bankPayments = [...(debt.bankPayments ?? []), { date: t.date, amount, from: accountId, counted, ...(planned.length ? { planned } : {}) }]
      .sort((x, y) => x.date.localeCompare(y.date)).slice(-KEPT);
    out.push({ debt: debt.name, amount, date: t.date, from: accountId, counted });
  }
  return out;
}

/**
 * Make one of each payment noted twice on a card (for `state/upgrade.ts`, once): while pending and again when it
 * settled, or from an export's copy of the bank's row (`copies`, no longer in the account). It stays on the day it
 * was made, with what both took off what's owed, so no balance changes. A note from before the account's saved
 * history is left alone: its row was trimmed.
 */
export function joinTwiceNoted(b: Budget, accountId: string, copies: Txn[]): void {
  const stored = b.accountTransactions?.[accountId] ?? [], first = stored.map((t) => t.date).sort()[0];
  for (const debt of watched(b)) {
    const paid = (list: Txn[]) => tally(list.filter((t) => cardPaid(b, t) === debt).map((t) => ({ date: t.date, amount: -t.amount })));
    const rows = paid([...stored, ...(b.pendingTransactions?.[accountId] ?? [])]), copied = paid(copies);
    const here = (debt.bankPayments ?? []).filter((p) => p.from === accountId && first && p.date >= first);
    const own = here.filter((p) => rows.take(p.date, p.amount)), gone = new Set<BankPayment>();
    for (const p of here.filter((x) => !own.includes(x))) {
      // An export's copy is dated after the bank's row; a pending payment, before the day it settled.
      const way = copied.take(p.date, p.amount) ? -1 : 1;
      let i = -1;
      for (let days = 0; days <= SETTLES && i < 0; days++) i = own.findIndex((x) => x.amount === p.amount && x.date === addDays(p.date, way * days));
      if (i < 0) continue;
      const [x] = own.splice(i, 1), [keep, drop] = p.date < x.date ? [p, x] : [x, p];
      keep.counted = Math.min(keep.amount, keep.counted + drop.counted);
      if (drop.planned) keep.planned = [...new Set([...(keep.planned ?? []), ...drop.planned])];
      gone.add(drop);
    }
    if (gone.size) debt.bankPayments = debt.bankPayments!.filter((p) => !gone.has(p));
  }
}
