import { useState } from 'react';
import { addDays, fmtShort } from '../../core/dates';
import { cash, money } from '../../core/money';
import type { Account, Budget, Item } from '../../core/types';
import type { BillTracker } from '../../engine/balances/billTracker';
import { asideLabel, asideSplit, isSetAside, setAsidePerPay } from '../../engine/setAside';
import { txnName } from '../../shared/txnList';
import { useBudget } from '../../state/store';
import { ListGroup, ListLine } from '../../ui/List';
import { PartsBar } from '../../ui/PartsBar';
import { asideSpends, asideSpentSince, unsortedAsideSpends, type AsideSpend } from './logic/asideSpends';
import { Tile, Tiles } from '../../ui/Card';

// An account that only holds money put aside (Car maintenance: WOF / rego, maintenance): what's built up
// for each cost, and what the money has been spent on (asked about as it leaves).

/** A colour per put-aside cost on the bar (Haircut, WOF, maintenance), so neighbours differ. */
const ASIDE_COLORS = ['var(--pal-orchid)', 'var(--pal-plum)', 'var(--pal-indigo)', 'var(--pal-rose)'];
export const asideColor = (i: number) => ASIDE_COLORS[i % ASIDE_COLORS.length];

/**
 * On the card: money out this pay to say about, what's put aside for each cost (a tile each; a bar and a
 * total when there are more than three), and one line on what's been spent. The name line above already
 * says what next payday adds, so it isn't repeated.
 */
export function AsideSummary({ budget, account, t, maxAside, today }: {
  budget: Budget; account: Account; t: BillTracker; maxAside?: number; today: string;
}) {
  const unsorted = unsortedAsideSpends(budget, account.id, today);
  const known = t.balanceKnown && t.balanceSource === 'entered';
  const costs = budget.items.filter((i) => i.accountId === account.id && isSetAside(i));
  const split = new Map(asideSplit(budget, account.id, known ? t.balance : 0, today).map((x) => [x.item.id, x.amount]));
  const sub = (i: Item, have: number) => (i.maxSaved ? (have >= i.maxSaved ? 'full' : `of ${cash(i.maxSaved)}`) : `${cash(setAsidePerPay(i))} a month`);
  const spent = asideSpends(budget, account.id).filter((s) => s.txn.date >= addDays(today, -365));
  const spentTotal = spent.reduce((a, s) => a - s.txn.amount, 0);
  return (
    <div className="stack gap-8">
      {unsorted.map((s) => <SpendQuestion key={s.key} s={s} />)}
      {t.balanceKnown && costs.length > 3 && known && t.balance > 0 && (
        <PartsBar label={`${account.name}: tap a part to see it`} parts={costs.map((i, n) => ({
          label: asideLabel(i.name), value: split.get(i.id) ?? 0, color: asideColor(n), note: sub(i, split.get(i.id) ?? 0),
        }))} />
      )}
      {t.balanceKnown && (
        <Tiles>
          {(costs.length > 3 ? [] : costs).map((i) => (
            <Tile key={i.id} label={asideLabel(i.name)} value={known ? cash(split.get(i.id) ?? 0) : '—'} note={sub(i, split.get(i.id) ?? 0)} clip />
          ))}
          {costs.length > 3 && (
            <Tile label="Put aside" value={known ? cash(maxAside !== undefined ? Math.min(Math.max(0, t.balance), maxAside) : Math.max(0, t.balance)) : '—'} note={<>for {costs.length} costs</>} />
          )}
        </Tiles>
      )}
      {known && maxAside !== undefined && t.balance > maxAside && (
        <p className="small muted">{cash(t.balance - maxAside)} spare above the {cash(maxAside)} max.</p>
      )}
      {spent.length > 0 && (
        <p className="small muted clip">Spent {cash(spentTotal)} in the past year, last on {fmtShort(spent[0].txn.date)}</p>
      )}
    </div>
  );
}

/** The shop a spend paid, else where the money went. */
const shopOf = (s: AsideSpend) => (s.paidFor ? txnName(s.paidFor.txn) : `to ${s.to?.name ?? 'another account'}`);

/** Which put-aside cost did this money out pay for? Your answer is kept (`budget.asideSpends`). */
function SpendQuestion({ s, onDone }: { s: AsideSpend; onDone?: () => void }) {
  const { update } = useBudget();
  const p = s.to && s.paidFor;
  const pick = (id: string) => {
    update((b) => { b.asideSpends = { ...(b.asideSpends ?? {}), [s.key]: id }; return b; });
    onDone?.();
  };
  return (
    <div className="stack gap-6">
      <p className="small">
        <b>{cash(-s.txn.amount)} {s.to ? `moved to ${s.to.name}` : `paid to ${shopOf(s)}`} on {fmtShort(s.txn.date)}.</b> What was it for?
        {p ? <span className="muted"> Probably {shopOf(s)} ({cash(-p.txn.amount)}).</span> : null}
      </p>
      <div className="row wrap gap-6">
        {s.likely.map((i) => <button key={i.id} className="btn small" onClick={() => pick(i.id)}>{asideLabel(i.name)}</button>)}
        <button className="btn small ghost" onClick={() => pick('')}>Something else</button>
        {onDone && <button className="btn small ghost" onClick={onDone}>Cancel</button>}
      </div>
    </div>
  );
}

/** Behind Details: everything the put-aside money paid for, latest first, with each cost's total over the last year. */
export function AsideSpendsDetail({ budget, account, today }: { budget: Budget; account: Account; today: string }) {
  const spends = asideSpends(budget, account.id);
  const year = asideSpentSince(spends, addDays(today, -365));
  const total = [...year.values()].reduce((a, x) => a + x, 0);
  const name = (id?: string) => asideLabel(budget.items.find((i) => i.id === id)?.name ?? 'A removed cost');
  const several = new Set(spends.map((s) => s.itemId)).size > 1;
  return (
    <ListGroup title="What it was spent on" total={total ? `${money(total)} past year` : undefined}>
      {spends.length === 0 && (
        <p className="small muted">Nothing yet. When money leaves {account.name}, the card asks what it was for and keeps it here.</p>
      )}
      {several && <p className="small muted">{[...year].map(([id, amount]) => `${name(id)} ${cash(amount)}`).join(' · ')}</p>}
      {spends.map((s) => <SpentRow key={s.key} s={s} note={[fmtShort(s.txn.date), several && name(s.itemId)].filter(Boolean).join(' · ')} />)}
    </ListGroup>
  );
}

/** "NZ Transport  23 Nov · WOF / rego  $200.00". A tap asks again what it was for. */
function SpentRow({ s, note }: { s: AsideSpend; note: string }) {
  const [changing, setChanging] = useState(false);
  if (changing) return <SpendQuestion s={s} onDone={() => setChanging(false)} />;
  return <ListLine name={shopOf(s)} note={note} amount={money(-s.txn.amount)} onClick={() => setChanging(true)} />;
}
