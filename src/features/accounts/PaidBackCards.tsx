import { fmtShort } from '../../core/dates';
import { cash } from '../../core/money';
import type { BillRow, BillTracker } from '../../engine/balances/billTracker';
import type { PaidBackDue } from '../../engine/paidBack';
import type { Budget } from '../../core/types';
import type { Part } from '../../ui/PartsBar';

// A shared bill (a phone bill) on an account's tracker: others' part of it (Ana, Ben) and whether their
// money is here yet (`engine/paidBack.ts`; the tracker's `paidBack` and `waiting`).

const accName = (b: Budget, id: string) => b.accounts.find((a) => a.id === id)?.name ?? 'another account';

const forRow = (r: BillRow, dues: PaidBackDue[]) => dues.filter((d) => d.item.id === r.itemId && d.date === r.date);

/**
 * A bill's part of the tracker bar, split: your share (the bill's own part, smaller), then each person's part.
 * Theirs in the account reads "Paid back"; not here yet, "Waiting" (grey), as it isn't in the balance.
 */
export function withPaidBack(r: BillRow, part: Part, dues: PaidBackDue[]): Part[] {
  const mine = forRow(r, dues);
  if (!mine.length) return [part];
  const theirs = mine.reduce((t, d) => t + d.amount, 0);
  return [
    { ...part, label: `${r.name} · your share`, value: Math.max(0, part.value - theirs) },
    ...mine.map((d): Part => d.seen?.where === 'here'
      ? { label: `${d.who} for ${r.name}`, value: d.amount, color: 'var(--pal-plum)', key: 'Paid back', note: `in ${fmtShort(d.seen.txn.date)}` }
      : { label: `${d.who} for ${r.name}`, value: d.amount, color: 'var(--pal-stone)', key: 'Waiting', note: 'not here yet' }),
  ];
}

/** Where one person's money for a bill is: "in Misc bills 1 Dec", "in Weekly allowance 1 Dec: move it here", "not here yet". */
export function paidBackWhere(b: Budget, d: PaidBackDue): string {
  if (d.seen?.where === 'here') return `in ${accName(b, d.seen.accountId)} ${fmtShort(d.seen.txn.date)}`;
  if (d.seen) return `in ${accName(b, d.seen.accountId)} ${fmtShort(d.seen.txn.date)}: move it here`;
  return `not here yet · bill ${fmtShort(d.date)}`;
}

/** One line per person per shared bill this pay, on the card: who, for what, where their money is, and how much. */
export function PaidBackLines({ budget, t }: { budget: Budget; t: BillTracker }) {
  if (!t.paidBack.length) return null;
  return (
    <div className="stack gap-4">
      {t.paidBack.map((d, i) => (
        <div className="env-line" key={`${d.item.id}-${d.date}-${i}`}>
          <span className="small muted">{d.who} for {d.item.name} · {paidBackWhere(budget, d)}</span>
          <b className={`num${d.seen?.where === 'here' ? ' pos' : ''}`}>{cash(d.amount)}</b>
        </div>
      ))}
    </div>
  );
}
