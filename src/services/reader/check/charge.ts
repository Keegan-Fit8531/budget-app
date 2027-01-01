import { addDays, fmtShort, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import { ONE_OFF_WAIT, bankFed, matchBills, nameMatch } from '../../../engine/billMatch';
import { txnsIn } from '../../../engine/envelopeMatch';
import type { Budget, Cents, Item, Txn } from '../../../core/types';
import type { RawCharge } from '../types';
import { fig, toCents, validDate } from './figures';
import { issueList, type Draft, type DraftCharge, type Review } from './draft';

// An order still to come out of the bank (Apple bills App Store purchases days or weeks later, as one charge)
// becomes a one-off cost on the account the payee last came out of. On a bank-connected account a one-off cost
// stays to come until a payment named for it shows up (`engine/balances/estimate.ts` → `unseenOneOffs`), so its
// name must be the payee's as the bank shows it ("Apple" for "Apple.Com/Bi").

/** The account the bank last showed a payment to `payee` leaving (Apple → where "Apple.Com/Bi" came out), or ''. */
export function payeeAccount(b: Budget, payee: string): string {
  if (!payee.trim()) return '';
  let best: { date: ISODate; id: string } | undefined;
  for (const a of b.accounts) {
    if (a.kind !== 'bank' || a.archived) continue;
    for (const t of b.accountTransactions?.[a.id] ?? []) {
      if (t.amount < 0 && (!best || t.date > best.date) && nameMatch(payee, t) === 2) best = { date: t.date, id: a.id };
    }
  }
  return best?.id ?? '';
}

export function chargeDraft(c: RawCharge | undefined, b: Budget, makeId: () => string): DraftCharge {
  const payee = c?.payee?.trim() ?? '';
  return {
    payee, orderId: c?.orderId?.trim() ?? '', total: fig(c?.total), accountId: payeeAccount(b, payee),
    items: (c?.items ?? []).map((x) => ({ description: x.description ?? '', date: x.date ?? '', amount: x.amount?.amount ?? '' })),
    newId: makeId(),
  };
}

/** How an order's one-off cost is marked, so reading the order again updates it rather than adding it twice. */
export const orderNote = (orderId: string): string => `Order ${orderId}`;

/**
 * The payment the bank shows for this order, if it's come out: named for it, the same to the cent (a shop charges the total it
 * printed, and its prices can be cents apart: an app order for $19.49, iCloud for $19.99) and not another cost's. A one-off
 * cost of the same amount is another's only when both have an order ID: without one it can be this order, read before.
 */
function alreadyOut(b: Budget, name: string, total: Cents, orderId: string, since: ISODate, today: ISODate): { paid: Txn; account: string } | undefined {
  const banks = b.accounts.filter((a) => a.kind === 'bank');
  const others = new Set(b.items.filter((i) => i.frequency !== 'once'
    || (orderId && i.note?.startsWith(orderNote('')) && i.note !== orderNote(orderId))).map((i) => i.id));
  // Costs from well before (an order can come out weeks late) to just after today (a bill can be taken a few days early).
  const taken = new Set(banks.flatMap((a) => matchBills(b, a.id, addDays(since, -ONE_OFF_WAIT), addDays(today, 4), today))
    .filter((m) => m.outflow.amount === total && others.has(m.outflow.itemId ?? '')).map((m) => m.txn));
  for (const a of banks) {
    const paid = txnsIn(b, a.id, since, today).find((t) => -t.amount === total && nameMatch(name, t) > 0 && !taken.has(t));
    if (paid) return { paid, account: a.name };
  }
  return undefined;
}

export function reviewCharge(d: Draft, b: Budget, today: ISODate): Review {
  const c = d.charge;
  const { issues, block, note, blocked } = issueList();
  const done = (): Review => ({ proposal: null, issues, ignored: [] });

  const name = c.payee.trim();
  if (!name) block('Enter the name it comes out as in the bank (like Apple).');
  // The total printed, else its purchases added up.
  const printed = toCents(c.total.value);
  if (printed === null) block('Check the total: it should look like 40.95.');
  let total = printed?.cents ?? 0;
  if (printed === undefined) {
    total = c.items.reduce((t, x) => t + (toCents(x.amount)?.cents ?? 0), 0);
    if (total) note(`No total on it, so it’s its ${c.items.length} purchases added up: ${cash(total)}.`);
  }
  if (printed !== null && !total) block('Enter the total still to come out.');
  const acc = b.accounts.find((a) => a.id === c.accountId && a.kind === 'bank' && !a.archived);
  if (!acc) block('Choose the account it comes out of.');
  if (blocked() || !acc) return done();

  // Already out, since its last purchase.
  const dates = c.items.map((x) => validDate(x.date)).filter((x): x is ISODate => !!x).sort();
  const since = dates[dates.length - 1] ?? addDays(today, -14);
  const out = alreadyOut(b, name, total, c.orderId, since, today);
  if (out) { block(`It’s already come out: ${out.account} shows ${cash(total)} to ${name} on ${fmtShort(out.paid.date)}.`); return done(); }

  // Read before: the same order (by its ID), or the same cost still waiting.
  const mine = b.items.filter((i) => i.frequency === 'once' && i.start >= addDays(today, -ONE_OFF_WAIT));
  const was = c.orderId ? mine.find((i) => i.note === orderNote(c.orderId)) : mine.find((i) => i.name === name && i.accountId === acc.id && i.amount === total);
  if (was && was.amount === total && was.accountId === acc.id && was.name === name) {
    block(`Already added: ${name}, ${cash(total)} from ${acc.name}. Nothing changes.`);
    return done();
  }
  if (was) note(`You added this order before at ${cash(was.amount)}: it becomes ${cash(total)}.`);
  if (!bankFed(b, acc.id)) note(`${acc.name} isn’t linked to the bank, so the app can’t see when it comes out: it counts as paid after today.`);

  const item: Item = {
    id: was?.id ?? c.newId, name, amount: total, frequency: 'once', start: was?.start ?? today, accountId: acc.id, onOrder: true,
    ...(c.orderId ? { note: orderNote(c.orderId) } : {}),
  };
  return { proposal: { kind: 'charge', item, ...(was ? { replaces: was.id } : {}) }, issues, ignored: [] };
}
