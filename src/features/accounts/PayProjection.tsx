import type { ReactNode } from 'react';
import { keepsBuffer } from '../../engine/balances/outflows';
import { balanceOn } from '../../engine/balances/estimate';
import { payProjection } from '../../engine/balances/projection';
import { fmtDay, fmtShort, monthName, todayISO } from '../../core/dates';
import { type Period } from '../../engine/periods';
import { cash, money } from '../../core/money';
import { dayMark } from '../../core/order';
import type { Account, Budget, Cents } from '../../core/types';
import { Icon } from '../../ui/Icon';
import { Collapse } from '../../ui/components';
import { Tile, Tiles } from '../../ui/Card';
import { ListGroup, ListLine } from '../../ui/List';

/**
 * A pay for one account, as projected, seen from a chosen day. Always shown: the balance that day,
 * what's been paid by then and what's still to come. With `open`: every payment on its date, with
 * the balance after it.
 */
export function PayProjectionView({ budget, account, period, day, today = todayISO(), open, toggle }: {
  budget: Budget; account: Account; period: Period; day: string; today?: string; open: boolean; toggle?: ReactNode;
}) {
  const pr = payProjection(budget, account.id, period, today);
  const onDay = balanceOn(budget, account.id, day, today);
  const paidRows = pr.rows.filter((r) => r.date <= day);
  const comeRows = pr.rows.filter((r) => r.date > day);
  const paid = paidRows.reduce((t, r) => t + r.amount, 0);
  const toCome = comeRows.reduce((t, r) => t + r.amount, 0);
  const left = onDay !== undefined ? onDay - toCome : undefined;
  const showAfter = pr.rows.some((r) => r.after !== undefined);
  const kind = pr.depositKind === 'set' ? 'set amount' : pr.depositKind === 'adjusted' ? 'adjusted for this pay' : 'estimated';
  const steady = keepsBuffer(budget, account.id);
  const whole = (c?: Cents) => (c === undefined ? '' : <span className={c < 0 ? 'neg' : undefined}>{cash(c, { whole: true })}</span>);
  // Payday first, then every payment on its day: up to the chosen one, and after it.
  const payday = { date: period.start, name: 'Payday', note: kind, amount: -pr.deposit, after: pr.start !== undefined ? pr.start + pr.deposit : undefined };
  const part = (title: string, total: Cents, rows: { date: string; name: string; note?: string; amount: Cents; after?: Cents }[]) => rows.length > 0 && (
    <ListGroup title={title} total={money(total)}>
      {rows.map((r, i) => <ListLine key={`${r.date}-${r.name}-${i}`} day={dayMark(rows, i)} name={r.name} note={r.note} amount={r.amount < 0 ? `+${money(-r.amount)}` : money(r.amount)} after={showAfter ? whole(r.after) : undefined} />)}
    </ListGroup>
  );

  return (
    <>
      <Tiles>
        <Tile label={<>On {fmtShort(day)}</>} value={onDay !== undefined ? cash(onDay, { whole: true }) : '—'} note={onDay === undefined ? 'enter a balance' : day > today ? 'estimated' : 'from your balance'} valueClass={onDay !== undefined && onDay < 0 ? 'neg' : ''} />
        <Tile label="Paid by then" value={cash(paid, { whole: true })} note={<>{paidRows.length} payment{paidRows.length === 1 ? '' : 's'}</>} />
        <Tile label="Still to come" value={cash(toCome, { whole: true })} note={<>{left === undefined ? `${comeRows.length} payment${comeRows.length === 1 ? '' : 's'}` : left < 0 ? `${cash(-left, { whole: true })} short` : `${steady ? 'buffer' : 'leaves'} ${cash(left, { whole: true })}`}</>} noteClass={left !== undefined && left < 0 ? 'neg' : 'muted'} />
      </Tiles>

      {pr.lowest && pr.lowest.amount < 0 && (
        <div className="alert small" role="status"><Icon name="alert" /><span>Projected to be <b>{cash(-pr.lowest.amount)} short</b> on {fmtDay(pr.lowest.date)}.</span></div>
      )}

      {toggle}
      <Collapse open={open} stacked>
        <div className="stack gap-8">
          <div className="list">
            {part(`Paid by ${fmtDay(day)}`, paid, [payday, ...paidRows])}
            {part('Still to come', toCome, comeRows)}
            {pr.rows.length === 0 && <p className="small muted">Nothing comes out of this account this pay.</p>}
            <ListGroup title={`Ends with on ${fmtDay(period.end)}`} total={pr.end !== undefined ? <span className={pr.end < 0 ? 'neg' : undefined}>{money(pr.end)}</span> : '—'} />
          </div>
          <p className="small muted">
            {monthName(period.start)} pay, {fmtShort(period.start)} – {fmtShort(period.end)}. Dates are when each payment is set to come out. Balances carry on from earlier pays ({pr.startFrom === 'balance' ? 'starting from the balance you entered' : pr.startFrom === 'empty' ? 'starting empty before the next payday' : 'no starting balance'}), so they're estimates
            {pr.depositKind === 'estimated' ? ', and so is the payday amount (it adjusts to what’s left by then)' : ''}.
            {pr.startFrom === 'unknown' ? ' Enter this account’s balance to see a balance for each day.' : ''}
          </p>
        </div>
      </Collapse>
    </>
  );
}
