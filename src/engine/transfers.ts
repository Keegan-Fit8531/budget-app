import { remember } from '../core/remember';
import type { Account, Budget, Cents, Txn } from '../core/types';

// Transfers between your own accounts, read from the account number the bank puts in the description:
// "To: 12-3456-0654321-55 Debit Transfer 093012", "From: 12-3456-0654321-00 Credit Transfer 061544", or an
// older export's "12-3456-0654321-00 DEBIT TRANSFER". The one place that reads them.

/** An account number as numbers (bank, branch, account, suffix), so 12-3456-0654321-055 and -55 are the same. */
export const numberKey = remember((n): string | undefined => {
  const m = n.match(/(\d{2})\D?(\d{4})\D?(\d{7})\D?(\d{2,3})/);
  return m ? m.slice(1).map((x) => String(Number(x))).join('-') : undefined;
});

/** The account number in a description, and which way it says the money went. */
const numberIn = remember((description) => {
  const m = description.match(/(?:\b(to|from)\b:?\s*)?(\d{2}-?\d{4}-?\d{7}-?\d{2,3})/i);
  return { key: m ? numberKey(m[2]) : undefined, said: m?.[1]?.toLowerCase() as 'to' | 'from' | undefined };
});

/**
 * The account at the other end of a transfer between your own accounts, and which way it went ('to' it or
 * 'from' it: from the description's "To:" / "From:", else from the amount's sign). Undefined when the
 * description has no account number, or the number isn't one of your accounts.
 */
export function ownTransfer(b: Pick<Budget, 'accounts'>, t: Pick<Txn, 'description'> & { amount?: Cents }): { account: Account; dir?: 'to' | 'from' } | undefined {
  const { key, said } = numberIn(t.description);
  const account = key ? b.accounts.find((a) => a.number && numberKey(a.number) === key) : undefined;
  if (!account) return undefined;
  return { account, dir: said ?? (t.amount === undefined || t.amount === 0 ? undefined : t.amount < 0 ? 'to' : 'from') };
}
