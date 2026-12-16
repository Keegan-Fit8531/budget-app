import { tone } from '../../core/colors';
import { fmtShort } from '../../core/dates';
import { cash, moneyParts } from '../../core/money';
import { PartsBar } from '../../ui/PartsBar';
import type { BandRing } from './PayBand';
import type { PaySoFar, ShortFix } from './logic/soFar';

// ---------------------------------------------------------------------------------------------
// The Planner's top card for the pay you're in, once payday has split it ("So far this pay"): where you
// stand now, from the same figures as Accounts (`logic/soFar.ts`). The page swaps it in for payday's plan.
// ---------------------------------------------------------------------------------------------

/** The band's figure, its label and the ring of days left, for `PayBand`. */
export function soFarBand(now: PaySoFar) {
  const { main, cents } = moneyParts(Math.abs(now.spare));
  const days = now.daysLeft;
  const ring: BandRing = {
    value: days / now.period.days, big: String(days), small: days === 1 ? 'day left' : 'days left',
    label: `${days} day${days === 1 ? '' : 's'} to payday`,
  };
  return {
    label: now.spare < 0 ? 'Short across your accounts' : 'Spare across your accounts',
    main, cents, ring,
    next: { label: 'Next payday', value: fmtShort(now.period.nextPayday) },
  };
}

/** "Move $40 from Misc bills and $20 from Rent", and what nothing covers. */
function fixText(f: ShortFix) {
  const moves = f.moves.map((m) => `${cash(m.amount)} from ${m.from.name}`);
  const list = moves.length > 1 ? `${moves.slice(0, -1).join(', ')} and ${moves[moves.length - 1]}` : moves[0];
  const rest = f.unmet > 0 ? (moves.length ? `the other ${cash(f.unmet)} isn't spare in any account` : 'No other account has spare to cover it') : '';
  return moves.length ? `Move ${list}${rest ? `; ${rest}` : ''}.` : `${rest}.`;
}

/** Under the band: bills paid and still to come (a bar; its key names each account with bills to come), then each short account with the move that covers it. */
export function SoFarDetail({ now }: { now: PaySoFar }) {
  const parts = [
    { label: 'Paid', value: now.paid, color: 'var(--line)', key: 'Paid', note: 'this pay' },
    ...now.bills.map((x) => ({ label: x.account.name, value: x.toCome, color: tone(x.account.color), note: `to come by ${fmtShort(now.period.nextPayday)}` })),
  ];
  return (
    <>
      <div className="stack gap-8">
        <div className="between">
          <span className="small muted">Bills this pay · {now.toCome > 0 ? `${cash(now.toCome)} to come` : 'all paid'}</span>
          <a href="#/accounts" className="btn small ghost">Accounts</a>
        </div>
        {now.paid + now.toCome > 0 && <PartsBar parts={parts} label="Bills this pay: paid, and still to come by account" keyed />}
      </div>

      {now.fixes.map((f) => (
        <div key={f.account.id} className="alert small stack gap-4" role="status">
          <span><b>{f.account.name} is {cash(f.short)} short</b> {f.note}.</span>
          <span>{fixText(f)}</span>
        </div>
      ))}

      {now.unknown.length > 0 && (
        <p className="small muted">{now.unknown.map((a) => a.name).join(' and ')} {now.unknown.length === 1 ? 'isn’t' : 'aren’t'} counted: enter {now.unknown.length === 1 ? 'its balance' : 'their balances'} in Accounts.</p>
      )}
    </>
  );
}
