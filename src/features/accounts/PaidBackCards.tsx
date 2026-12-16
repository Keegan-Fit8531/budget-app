import { fmtShort, type ISODate } from '../../core/dates';
import { cash } from '../../core/money';
import type { BillRow, BillTracker } from '../../engine/balances/billTracker';
import type { PaidBackDue } from '../../engine/paidBack';
import type { Budget } from '../../core/types';
import { Icon } from '../../ui/Icon';
import { PartsBar, type Part } from '../../ui/PartsBar';
import { paidBackState, sharedBills, type PaidBackState } from './logic/sharedBills';

// A shared bill (a phone bill) on an account's tracker: your share and others' part of it (Ana, Ben), and
// whether their money is here yet (`engine/paidBack.ts`; the tracker's `paidBack`; `logic/sharedBills.ts`).

const accName = (b: Budget, id: string) => b.accounts.find((a) => a.id === id)?.name ?? 'another account';

const theirs = (state: PaidBackState) => (state === 'here'
  ? { color: 'var(--pal-plum)', key: 'Paid back' }
  : state === 'expected' ? { color: 'var(--pal-stone)', key: 'Expected' } : { color: 'var(--bad)', key: 'Missing' });

/**
 * A bill's part of the tracker bar, split: your share (the bill's own part, smaller), then each person's part:
 * in the account ("Paid back"), not here with the bill close ("Missing", red), or further off ("Expected").
 */
export function withPaidBack(r: BillRow, part: Part, dues: PaidBackDue[], today: ISODate): Part[] {
  const mine = dues.filter((d) => d.item.id === r.itemId && d.date === r.date);
  if (!mine.length) return [part];
  const back = mine.reduce((t, d) => t + d.amount, 0);
  return [
    { ...part, label: `${r.name} · your share`, value: Math.max(0, part.value - back) },
    ...mine.map((d): Part => {
      const state = paidBackState(d, today);
      // Only "Paid back" is in the key (one line on a phone): the shared bill's own lines below say what's missing.
      return { label: `${d.who} for ${r.name}`, value: d.amount, ...theirs(state), noKey: state !== 'here', note: state === 'here' ? `in ${fmtShort(d.seen!.txn.date)}` : 'not in the account' };
    }),
  ];
}

/** Others' money here for a later pay's shared bill (`keptAhead`), as the tracker bar's parts: one each, cut to what's kept. */
export function aheadParts(dues: PaidBackDue[], kept: number): Part[] {
  let left = kept;
  return dues.map((d): Part => {
    const value = Math.min(d.amount, left);
    left -= value;
    return { label: `${d.who} for ${d.item.name}`, value, ...theirs('here'), note: `in ${fmtShort(d.seen!.txn.date)}` };
  });
}

/** Where one person's money for a bill is: "in Misc bills 1 Dec", "in Weekly allowance 1 Dec", "missing", "expected by 5 Jan". */
function where(b: Budget, d: PaidBackDue, state: PaidBackState): string {
  if (d.seen) return `in ${accName(b, d.seen.accountId)} ${fmtShort(d.seen.txn.date)}`;
  return state === 'missing' ? 'missing' : `expected by ${fmtShort(d.date)}`;
}

/**
 * Each shared bill this pay, and a later one someone's money is here for already (`t.ahead`), on the card: the whole
 * bill, a thin bar of your share and each person's part, a line each, and under it a flag for money that isn't in the
 * account (came into another account: move it; not seen with the bill a week away or past: missing).
 */
export function SharedBillCards({ budget, t, today, color }: { budget: Budget; t: BillTracker; today: ISODate; color: string }) {
  const dues = [...t.paidBack, ...t.ahead];
  const bills = sharedBills(dues, today);
  const account = accName(budget, dues[0]?.item.accountId ?? '');
  return (
    <>
      {bills.map((s) => (
        <div className="stack gap-4" key={`${s.item.id}-${s.date}`}>
          <div className="env-line">
            <span><b>{s.item.name}</b> <span className="small muted">· shared · {fmtShort(s.date)}</span></span>
            <b className="num">{cash(s.total)}</b>
          </div>
          <PartsBar thin label={`${s.item.name}: your share and others' parts`} parts={[
            { label: 'Your share', value: s.yours, color },
            ...s.people.map((p) => ({ label: p.due.who, value: p.due.amount, ...theirs(p.state) })),
          ]} />
          <div className="env-line"><span className="small muted">Your share</span><b className="num">{cash(s.yours)}</b></div>
          {s.people.map((p, i) => (
            <div className="env-line" key={i}>
              <span className="small muted">{p.due.who} · {where(budget, p.due, p.state)}</span>
              <b className={`num ${p.state === 'here' ? 'pos' : p.state === 'expected' ? '' : 'neg'}`}>{cash(p.due.amount)}</b>
            </div>
          ))}
          {s.people.filter((p) => p.state === 'moved' || p.state === 'missing').map((p, i) => (
            <div className="alert small" role="status" key={`flag-${i}`}>
              <Icon name="alert" />
              <span>{p.state === 'moved'
                ? <><b>{p.due.who}’s {cash(p.due.amount)}</b> came into {accName(budget, p.due.seen!.accountId)} on {fmtShort(p.due.seen!.txn.date)}: move it to {account} for {s.item.name}.</>
                : <><b>{p.due.who}’s {cash(p.due.amount)}</b> for {s.item.name} hasn’t come in. {account} is short of it for the bill on {fmtShort(s.date)}.</>}</span>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
