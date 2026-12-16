import { addDays, fmtShort, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import { ONE_OFF_WAIT, bankFed, nameMatch, sameAmount } from '../../../engine/billMatch';
import type { Budget, Item } from '../../../core/types';
import type { RawCharge } from '../types';
import { fig, toCents, validDate } from './figures';
import type { Draft, DraftCharge, Issue, Review } from './draft';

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

export function reviewCharge(d: Draft, b: Budget, today: ISODate): Review {
  const c = d.charge;
  const issues: Issue[] = [];
  const block = (text: string) => issues.push({ level: 'block', text });
  const note = (text: string) => issues.push({ level: 'note', text });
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
  if (issues.some((i) => i.level === 'block') || !acc) return done();

  // Already out: a payment named for it, of about its total, since its last purchase.
  const dates = c.items.map((x) => validDate(x.date)).filter((x): x is ISODate => !!x).sort();
  const since = dates[dates.length - 1] ?? addDays(today, -14);
  for (const a of b.accounts.filter((x) => x.kind === 'bank')) {
    const paid = [...(b.accountTransactions?.[a.id] ?? []), ...(b.pendingTransactions?.[a.id] ?? [])]
      .find((t) => t.date >= since && t.amount < 0 && sameAmount(-t.amount, total) && nameMatch(name, t) > 0);
    if (paid) { block(`It’s already come out: ${a.name} shows ${cash(-paid.amount)} to ${name} on ${fmtShort(paid.date)}.`); return done(); }
  }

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
    id: was?.id ?? c.newId, name, amount: total, frequency: 'once', start: was?.start ?? today, accountId: acc.id,
    ...(c.orderId ? { note: orderNote(c.orderId) } : {}),
  };
  return { proposal: { kind: 'charge', item, ...(was ? { replaces: was.id } : {}) }, issues, ignored: [] };
}
