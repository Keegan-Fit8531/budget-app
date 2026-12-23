import type { Budget, Cents, Txn } from '../core/types';
import { ownTransfer } from '../engine/transfers';
import { TRANSFER, tidy } from '../features/debts/logic/gem/cardPlans';
import { CATEGORY_LABEL, categorize, categorizeTxn, RULES, type ShopCategories } from '../features/insights/logic/spending';
import type { MonthRow } from './monthRows';

// ---------------------------------------------------------------------------------------------
// What the Transactions list shows (Transactions.tsx): each row's name, the order and what was spent. No row is ever
// left out or added up differently: the list holds what the bank sent.
// ---------------------------------------------------------------------------------------------

export interface TxnRow extends MonthRow {
  /** Money moving between your own accounts, or a card moving a purchase onto a plan: not spending. */
  moved: boolean;
  txn: Txn;
}

/** The shops the rules have a tidy name for (Pak’nSave), leaving out the names that stand for many shops. */
const KNOWN = new Set(RULES.flatMap(([, , name]) => (name && name !== 'Fuel' && name !== 'Food delivery' ? [name] : [])));

/** The bank's text without what only the bank needs: the card's number, long references, a card's "Thank you", a code after a star, words said twice. */
const bankName = (description: string): string => tidy(description)
  .replace(/\s*Card number:.*$/i, '').replace(/\s+\S*\d{6,}\S*/g, '')
  .replace(/^(Payment received)\b.*$/i, '$1').replace(/^(\w{3}.*?)\s*\*\s*(\S*\d\S*|\w)(\s.*)?$/, '$1').replace(/\b(.{3,}?)( \1)+$/i, '$1').trim();

/**
 * What a row calls a transaction: the shop's own name when it's known, or the bank's text tidied. A payment or a fee
 * keeps the bank's text (the bank's own name for it can be whoever holds the money), and so does a star that says who
 * was paid through someone else ("Paypal *Books"). Only for reading: a shop's category is found from the whole text
 * (`categorizeTxn`), which saved choices are kept by.
 */
export function txnName(t: Pick<Txn, 'description' | 'merchant'>): string {
  const bank = bankName(t.description);
  if (bank.includes('*') || ['transfers', 'fees'].includes(categorize(t.description).category)) return bank || t.description;
  const { shop } = categorize(t.merchant ?? t.description);
  return KNOWN.has(shop) ? shop : t.merchant?.trim() || bank || t.description;
}

/** Every transaction, latest first, the ones not settled yet in their place among them. */
export function txnRows(b: Pick<Budget, 'accounts'>, items: readonly Txn[], pending: readonly Txn[] = []): TxnRow[] {
  const row = (t: Txn, i: number, waiting: boolean): TxnRow => {
    const own = ownTransfer(b, t);
    return {
      id: `${waiting ? 'p' : 't'}${i}`, date: t.date, amount: t.amount, pending: waiting, txn: t,
      name: own ? `${own.dir === 'to' ? 'To' : own.dir === 'from' ? 'From' : 'Moved:'} ${own.account.name}` : txnName(t),
      moved: !!own || TRANSFER.test(t.description),
    };
  };
  // Within a day the bank's own order holds, latest first. It sends what's settled oldest first (as it's kept), but
  // what's pending latest first.
  const all = [...items.map((t, i) => row(t, i, false)), ...pending.map((t, i) => row(t, i, true)).reverse()];
  return all.map((r, i) => [r, i] as const).sort(([a, i], [c, j]) => c.date.localeCompare(a.date) || j - i).map(([r]) => r);
}

/** Money out that was spent, not moved: the same rule as the card's Spent tile (`features/accounts/logic/moneyFlow.ts`). */
export const spentIn = (rows: readonly Pick<TxnRow, 'amount' | 'moved'>[]): Cents => rows.reduce((t, r) => (r.amount < 0 && !r.moved ? t - r.amount : t), 0);

/** What a row was spent on, for a purchase. */
export const categoryOf = (r: TxnRow, mine: ShopCategories): string => (r.moved || r.amount > 0 ? '' : CATEGORY_LABEL[categorizeTxn(r.txn, mine).category]);
