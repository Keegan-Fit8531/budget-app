import { fmtShort, type ISODate } from '../../core/dates';
import { cash } from '../../core/money';
import type { BillRow, BillTracker } from '../../engine/balances/billTracker';
import { sentKey, type PaidBackDue } from '../../engine/paidBack';
import type { Budget, Cents } from '../../core/types';
import { useBudget } from '../../state/store';
import { Icon } from '../../ui/Icon';
import { PartsBar, type Part } from '../../ui/PartsBar';
import { expectedBy, paidBackFlag, paidBackState, sharedBills, type PaidBackFlag, type PaidBackState } from './logic/sharedBills';

// A shared bill (a phone bill) on an account's tracker: your share and others' part of it (Ana, Ben), and
// whether their money is here yet (`engine/paidBack.ts`; the tracker's `paidBack`; `logic/sharedBills.ts`).

const accName = (b: Budget, id: string) => b.accounts.find((a) => a.id === id)?.name ?? 'another account';

/** A person's part in a bar: in the account (plum), short or in another account (red), else still to come (stone). */
const theirs = (state: PaidBackState, flag?: PaidBackFlag) => (state === 'here'
  ? { color: 'var(--pal-plum)', key: 'Paid back' }
  : flag === 'short' || flag === 'move' ? { color: 'var(--bad)', key: 'Missing' } : { color: 'var(--pal-stone)', key: 'Expected' });

/**
 * A bill's part of the tracker bar, split: your share (the bill's own part, smaller), then each person's part:
 * in the account ("Paid back"), red when the account is short of it, else still to come ("Expected").
 * `own`: what's left without others' money still to come (`standing.ts` → `ownLeft`).
 */
export function withPaidBack(r: BillRow, part: Part, dues: PaidBackDue[], today: ISODate, own: Cents): Part[] {
  const mine = dues.filter((d) => d.item.id === r.itemId && d.date === r.date);
  if (!mine.length) return [part];
  const back = mine.reduce((t, d) => t + d.amount, 0);
  return [
    { ...part, label: `${r.name} · your share`, value: Math.max(0, part.value - back) },
    ...mine.map((d): Part => {
      const state = paidBackState(d, today);
      // Only "Paid back" is in the key (one line on a phone): the shared bill's own lines below say what's missing.
      return { label: `${d.who} for ${r.name}`, value: d.amount, ...theirs(state, paidBackFlag(d, state, today, own)), noKey: state !== 'here', note: state === 'here' ? `in ${fmtShort(d.seen!.txn.date)}` : 'not in the account' };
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

/** Where one person's money for a bill is: "in Misc bills 1 Dec", "missing", "sent, not in the bank yet", "expected by 30 Dec". */
function where(b: Budget, d: PaidBackDue, state: PaidBackState): string {
  if (d.seen) return `in ${accName(b, d.seen.accountId)} ${fmtShort(d.seen.txn.date)}`;
  return state === 'sent' ? 'sent, not in the bank yet' : state === 'missing' ? 'missing' : `expected by ${fmtShort(expectedBy(d))}`;
}

/**
 * Each shared bill this pay, and a later one someone's money is here for already (`t.ahead`), on the card: the whole
 * bill, a thin bar of your share and each person's part, a line each, and under it what needs doing (`paidBackFlag`):
 * money in another account to move across (red); money the account is short of (red); money missing that the account
 * covers for now (a plain line). The last two offer "It's been sent", for money the bank doesn't show yet.
 */
export function SharedBillCards({ budget, t, today, color, own }: { budget: Budget; t: BillTracker; today: ISODate; color: string; own: Cents }) {
  const { update } = useBudget();
  const dues = [...t.paidBack, ...t.ahead];
  const bills = sharedBills(dues, today, own);
  const account = accName(budget, dues[0]?.item.accountId ?? '');
  // Kept with the bill check's answers (`budget.billChecks`), so the Bill check's "Your answers" can undo it.
  const markSent = (d: PaidBackDue) => update((b) => { b.billChecks = { ...(b.billChecks ?? {}), [sentKey(d)]: today }; return b; });
  const sentButton = (d: PaidBackDue) => <div><button className="btn small" onClick={() => markSent(d)}>It’s been sent</button></div>;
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
            ...s.people.map((p) => ({ label: p.due.who, value: p.due.amount, ...theirs(p.state, p.flag) })),
          ]} />
          <div className="env-line"><span className="small muted">Your share</span><b className="num">{cash(s.yours)}</b></div>
          {s.people.map((p, i) => (
            <div className="env-line" key={i}>
              <span className="small muted">{p.due.who} · {where(budget, p.due, p.state)}</span>
              <b className={`num ${p.state === 'here' ? 'pos' : p.flag === 'short' || p.flag === 'move' ? 'neg' : ''}`}>{cash(p.due.amount)}</b>
            </div>
          ))}
          {s.people.filter((p) => p.flag).map(({ due: d, state, flag }, i) => {
            const whose = <b>{d.who}’s {cash(d.amount)}</b>;
            if (flag === 'covered') return (
              <div className="stack gap-6" key={`flag-${i}`}>
                <p className="small muted">{whose} for {s.item.name} hasn’t come in. {account} covers it until it does.</p>
                {sentButton(d)}
              </div>
            );
            return (
              <div className="alert small" role="status" key={`flag-${i}`}>
                <Icon name="alert" />
                <div className="stack gap-6">
                  <span>{flag === 'move'
                    ? <>{whose} came into {accName(budget, d.seen!.accountId)} on {fmtShort(d.seen!.txn.date)}: move it to {account} for {s.item.name}.</>
                    : state === 'missing'
                    ? <>{whose} for {s.item.name} hasn’t come in. {account} is short of it for the bill on {fmtShort(s.date)}.</>
                    : <>{whose} for {s.item.name} usually comes in by {fmtShort(expectedBy(d))}, after the bill on {fmtShort(s.date)}. {account} is short of it until then.</>}</span>
                  {flag === 'short' && sentButton(d)}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
