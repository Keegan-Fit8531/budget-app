import type { ReactNode } from 'react';
import { keepsBuffer } from '../../engine/balances/outflows';
import { billTracker } from '../../engine/balances/billTracker';
import { BUFFER_PAYS, bufferLine, potBuffer } from '../../engine/balances/buffer';
import { fmtShort, ordinal, todayISO } from '../../core/dates';
import { debtAdvice } from '../debts/logic/advice';
import { accountEnvelopes, envelopeHeld, transferKey } from '../../engine/envelope';
import { EnvelopeDetails, EnvelopeSummary } from './EnvelopeCards';
import { MovesSummary, OtherMoves, OverNotes, ToMoveNotes, paidHow } from './BankSeen';
import { SharedBillCards, aheadParts, withPaidBack } from './PaidBackCards';
import { keptAhead } from './logic/sharedBills';
import { asideMaxes, asideSplit, hasSetAsides, isHeldInAccount } from '../../engine/setAside';
import { AsideSpendsDetail, AsideSummary, asideColor } from './AsideCards';
import { asideSpends } from './logic/asideSpends';
import { asideNames } from '../../engine/rebalance';
import { PALETTE, sameColor, tone } from '../../core/colors';
import { cash } from '../../core/money';
import type { Account, Budget } from '../../core/types';
import { Icon } from '../../ui/Icon';
import { PartsBar, type Part } from '../../ui/PartsBar';
import { Collapse, Disclosure, FlatDetails, ShortList } from '../../ui/components';
import { DateRow, DetailTabs } from '../../ui/DetailParts';
import { Tile, Tiles } from '../../ui/Card';

/** Takes `amount` off the last parts (what's not covered when the account is short), so the bar ends at the balance. */
function trimEnd(parts: Part[], amount: number) {
  for (let i = parts.length - 1; i >= 0 && amount > 0; i--) {
    const cut = Math.min(parts[i].value, amount);
    parts[i] = { ...parts[i], value: parts[i].value - cut };
    amount -= cut;
  }
}

const when = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 ? `in ${days} days` : days === -1 ? 'yesterday' : `${-days} days ago`);

/**
 * An account across the pay you're in. Always shown, kept short: the three figures that matter (paid,
 * still to come, what's left) with one bar, a line per envelope, and anything that needs doing. Then
 * `toggle` (the card's Details button, so it stays at the top of what it opens). With `open`: the
 * explanations and every payment behind the figures.
 */
export function MonthTracker({ budget, account, today = todayISO(), open, toggle, more }: {
  budget: Budget; account: Account; today?: string; open: boolean; toggle?: ReactNode;
  /** The card's other lists, as tabs after This pay: the next 6 pays (under Next pay), history, transactions. */
  more?: { next?: ReactNode; history?: ReactNode; bank?: ReactNode };
}) {
  const t = billTracker(budget, account.id, today);
  const toCome = t.rows.filter((r) => r.status !== 'paid');
  const paid = t.rows.filter((r) => r.status === 'paid');
  const total = t.paid + t.toCome;
  const envelopes = accountEnvelopes(budget, account.id, today);
  // Unspent envelope budget (Gas left this pay, Food left this week) is assumed spent — reserved until it resets.
  const gasHeld = envelopeHeld(budget, account.id, today);
  // After bills and reserved gas: negative = short for this pay + this pay's gas.
  const afterReserved = t.spare - gasHeld;
  // Bills paid on another account's card: their money is still here, waiting to be moved across.
  const moveOut = t.toMove.reduce((s, m) => s + m.amount, 0);
  // A steady account (e.g. rent) builds a buffer for pays with an extra week; what's left isn't spare.
  // Money put aside here (a car fund: WOF, tyres) builds up until it's needed; it isn't spare either —
  // unless every set-aside has a max (Haircut $60) and the account is already over it.
  const aside = hasSetAsides(budget, account.id);
  const paysBills = budget.items.some((i) => i.accountId === account.id && !isHeldInAccount(i));
  const steady = !aside && keepsBuffer(budget, account.id);
  const names = aside ? asideNames(budget, account.id) : '';
  // Below its max after money was spent on it (Haircut $0 the day it's paid): building back up, a pay at a time.
  const caps = aside ? asideMaxes(budget, account.id, today) : undefined;
  const maxAside = caps?.now, rebuilding = !!caps && caps.now < caps.full;
  // The next payday's bills come out that morning, before its pay is in, so what's left pays them first, like this
  // pay's (a Steady account's Buffer counts them itself). Counted as spare, a payday's internet bill read as money to move out.
  const earlyRows = steady ? [] : t.next.early;
  const early = earlyRows.reduce((s, r) => s + r.amount, 0);
  // Others' money here for a later pay's shared bill is theirs for it, not spare (a Steady account's Buffer counts it itself).
  const keep = keptAhead(steady ? [] : t.ahead, afterReserved - early);
  const spareAmt = Math.max(0, afterReserved - early - keep.kept);
  const overAsideMax = maxAside !== undefined && spareAmt > maxAside;
  const asideHeld = maxAside !== undefined ? Math.min(spareAmt, maxAside) : spareAmt;
  const short = afterReserved < 0;
  // Steady: "Buffer" is what later pays need of what's left after this pay's bills (and gas), as a running
  // balance (`engine/balances/buffer.ts`). More than is left: short by that much, for a later pay.
  const pot = steady && !short ? potBuffer(budget, account.id, t.period, spareAmt, BUFFER_PAYS, today) : undefined;
  const bufferFor = pot && pot.buffer > 0 ? pot.lowest : undefined;
  const bufferShort = pot && pot.free < 0 ? -pot.free : undefined;
  const bufferShown = bufferFor && bufferShort === undefined ? pot!.buffer : undefined;
  const morningShort = !short && afterReserved < early ? early - afterReserved : undefined;
  const nextDay = fmtShort(t.next.period.start);
  const leftAmount = short ? Math.abs(afterReserved)
    : bufferShort !== undefined ? bufferShort
    : morningShort !== undefined ? morningShort
    : overAsideMax ? spareAmt - maxAside!
    : aside && maxAside !== undefined ? asideHeld
    : bufferShown !== undefined ? bufferShown
    : spareAmt;
  const leftLabel = short || bufferShort !== undefined || morningShort !== undefined ? 'Short'
    : overAsideMax ? 'Spare'
    : aside ? 'Put aside'
    : bufferShown !== undefined ? 'Buffer'
    : steady ? 'Ends'
    : 'Spare';
  const envNames = envelopes.map((e) => e.item.name).join(' and ');
  // Only envelopes here (no bills, nothing to move): their lines say it all, so no bar or figures.
  const envOnly = envelopes.length > 0 && total === 0 && moveOut === 0;
  // Accounts = this pay with what's in the account now. Planner's "Buffer" is often the *next* pay's end.
  const leftNote = short
    ? (gasHeld > 0 ? `after bills and ${envNames || 'envelopes'}` : 'this pay after bills')
    : bufferShort !== undefined && bufferFor ? `for ${fmtShort(bufferFor.period.start)}`
    : morningShort !== undefined ? `for ${cash(early)} out on ${nextDay}, before pay is in`
    : overAsideMax ? (rebuilding ? `after ${cash(maxAside!)} put aside for ${names} since it was spent` : `above ${names} max ${cash(maxAside!)}`)
    : aside && maxAside !== undefined ? `for ${names} · max ${cash(maxAside)}`
    : aside ? `for ${names}`
    : bufferShown !== undefined && bufferFor ? `for ${fmtShort(bufferFor.period.start)}`
    : gasHeld > 0 ? `after bills and ${envNames}`
    : steady ? 'this pay after bills'
    : 'this pay after bills';
  // An exact account that tops up (Misc bills): what's spare stays for the next pay, whose payday sends that much less.
  // Said on the tile, or a bill moved to the next pay (its money sent already) reads as money to spend.
  const spareNext = leftLabel === 'Spare' && t.catchUp && leftAmount > 0;
  // Behind Details: what stays for the next pay (spare, others' money kept for a later bill) and what payday sends on top.
  const kept = keep.kept ? `${cash(keep.kept)} paid back for ${[...new Set(keep.dues.map((d) => d.item.name))].join(' and ')}` : '';
  const stays = [spareNext && 'Spare', t.catchUp && kept && `${spareNext ? 'the' : 'The'} ${kept}`].filter(Boolean);
  const staysNote = stays.length ? `${stays.join(' and ')} ${stays.length > 1 ? 'stay' : 'stays'} here for the next pay: payday on ${nextDay}`
    + ` sends ${cash(t.next.deposit)} on top of ${stays.length > 1 ? 'them' : 'it'}.` : undefined;
  // The figure tiles are narrow on a phone: a short note there, the full one behind Details.
  const namesShort = names.length <= 18 ? names : 'later costs';
  const tileNote = short ? (gasHeld > 0 ? 'after envelopes' : 'after bills')
    : bufferShort !== undefined && bufferFor ? `for ${fmtShort(bufferFor.period.start)}`
    : morningShort !== undefined ? `for ${nextDay}`
    : spareNext ? `toward ${nextDay}`
    : overAsideMax ? (rebuilding ? 'not put aside' : 'above the max')
    : aside ? `for ${namesShort}`
    : bufferShown !== undefined && bufferFor ? `for ${fmtShort(bufferFor.period.start)}`
    : gasHeld > 0 ? 'after envelopes'
    : 'after bills';
  // What the put-aside money is for, in full, when the tile couldn't say it all.
  const asideNote = aside && (namesShort !== names || maxAside !== undefined) && !overAsideMax
    ? <p className="small muted">Put aside for {names}{maxAside !== undefined ? `, up to ${cash(maxAside)}` : ''}.</p>
    : null;
  const color = tone(account.color);
  // The bar: Paid (already out), then what's in the account now (the big balance) split by what it's for, each
  // part tappable, with a key underneath. A debt payment held here (Gem Visa) is its own part, so it reads as part
  // of the balance, not on top of it. When short, the needs run past the balance and the red part is what's missing.
  const asideParts = aside && !short ? asideSplit(budget, account.id, asideHeld, today) : [];
  const greenAmt = short || morningShort !== undefined ? 0 : aside ? (overAsideMax ? spareAmt - maxAside! : 0) : bufferShort !== undefined ? spareAmt : leftAmount;
  const heldNames = [...new Set(toCome.filter((r) => r.debtId).map((r) => r.name))];
  const debtColor = sameColor(account.color, PALETTE[0]) ? 'var(--pal-sky)' : 'var(--pal-teal)';
  // Every bill is its own part (tap one to see it); the key adds them up by kind.
  const bar: Part[] = [
    ...toCome.flatMap((r) => r.debtId
      ? [{ label: r.name, value: r.amount, color: debtColor, key: r.name.split(' ')[0], note: r.late ? 'not sent yet' : fmtShort(r.date) }]
      : withPaidBack(r, { label: r.name, value: r.amount, color, key: 'Bills', note: r.late ? `${fmtShort(r.date)}, not seen yet` : fmtShort(r.date) }, t.paidBack, today)),
    { label: 'To move across', value: moveOut, color: 'var(--pal-stone)', key: 'To move' },
    { label: `Reserved for ${envNames}`, value: gasHeld, color: 'var(--pal-ochre)', key: 'Envelopes' },
    ...asideParts.map((x, i) => ({
      label: `${x.item.name} put aside`, value: x.amount, color: asideColor(i), key: x.item.name,
      note: x.item.maxSaved ? (x.amount >= x.item.maxSaved ? 'full' : `max ${cash(x.item.maxSaved)}`) : undefined,
    })),
    ...earlyRows.map((r) => ({ label: r.name, value: r.amount, color, key: 'Bills', note: `${fmtShort(r.date)}, before pay is in` })),
    ...aheadParts(keep.dues, keep.kept),
    { label: overAsideMax ? (rebuilding ? 'Spare' : 'Spare above the max') : bufferShort !== undefined ? 'Buffer' : leftLabel, value: greenAmt, color: 'var(--good)', key: leftLabel, noKey: true },
  ];
  if (short || morningShort !== undefined) trimEnd(bar, leftAmount);
  bar.unshift(...paid.map((r) => ({ label: r.name, value: r.amount, color: 'var(--line)', key: 'Paid', noKey: true, note: `paid ${fmtShort(r.date)}` })));
  bar.push({ label: 'Short', value: short || bufferShort !== undefined || morningShort !== undefined ? leftAmount : 0, color: 'var(--bad)',
    note: bufferShort !== undefined && bufferFor ? (bufferFor.morning ? `for ${fmtShort(bufferFor.period.start)}, before pay is in` : `for the ${fmtShort(bufferFor.period.start)} pay`)
      : morningShort !== undefined ? `for ${nextDay}, before pay is in` : `${cash(Math.max(0, t.balance))} in the account` });
  // Gem Visa held in this account until statement day — note the amount from Latitude's allocation.
  const gemHolds = (budget.debts ?? []).filter((d) => d.holdAccountId === account.id && d.rules === 'gem' && !d.payroll);
  const gemNotes = gemHolds.map((d) => {
    const adv = debtAdvice(budget, d, t.period);
    const due = t.rows.filter((r) => r.name === d.name && r.status !== 'paid');
    const held = due.reduce((s, r) => s + r.amount, 0);
    // Nothing still held this pay (paid already, or the statement falls in the next pay): nothing to say.
    if (held <= 0) return null;
    const dayLabel = d.statementDay ? `the ${ordinal(d.statementDay)}` : 'statement day';
    return {
      id: d.id,
      text: <>{d.name} {cash(held)} held for {dayLabel} — Gem’s allocation (instalments first, then interest-free by expiry; min {cash(adv.minimum ?? 0)}).</>,
    };
  }).filter(Boolean) as { id: string; text: ReactNode }[];

  return (
    <>
      <EnvelopeSummary budget={budget} account={account} envelopes={envelopes} today={today} />

      {!t.balanceKnown && (
        <div className="tip small stack gap-4">
          <b>Enter this account's balance to check {t.toCome ? fmtShort(toCome[0].date) : 'it'}</b>
          <span>
            This pay was split before your budget started, so the app can't tell what's in here.
            {t.toCome ? ` ${cash(t.toCome)} still comes out before payday — if the balance in the account is at least that, you're covered.` : ''}
          </span>
        </div>
      )}

      {/* Money put aside (a car fund): nothing comes out on a date, so what matters is what's built up and what it's paid for. */}
      {aside && !paysBills && <AsideSummary budget={budget} account={account} t={t} maxAside={maxAside} today={today} />}

      {t.balanceKnown && !(aside && !paysBills) && envOnly && (short || leftAmount > 0) && (
        <div className="env-line">
          <span className="small muted">{leftLabel} {leftNote}</span>
          <b className={`num ${leftLabel === 'Short' ? 'neg' : ''}`}>{cash(leftAmount)}</b>
        </div>
      )}

      {t.balanceKnown && !(aside && !paysBills) && !envOnly && (
        <div className="stack gap-8">
          {(total > 0 || gasHeld > 0 || moveOut > 0) && (
            <PartsBar parts={bar} keyed label={`${account.name} this pay: tap a part to see it`} />
          )}
          <Tiles>
            <Tile label="Paid" value={cash(t.paid)} note={<>{paid.length} bill{paid.length === 1 ? '' : 's'}</>} />
            <Tile label="To come" value={cash(t.toCome + early)} note={heldNames.length === 1 ? `incl. ${heldNames[0].split(' ')[0]}`
                : (toCome[0] ?? earlyRows[0]) ? `next ${fmtShort((toCome[0] ?? earlyRows[0]).date)}` : `before ${fmtShort(t.period.nextPayday)}`} />
            <Tile label={leftLabel} value={cash(leftAmount)} note={tileNote} valueClass={leftLabel === 'Short' ? 'neg' : ''} />
          </Tiles>
          {short && gasHeld > 0 && (
            <p className="small muted">
              Needs {cash(t.toCome)} for bills and {cash(gasHeld)} still budgeted for {envNames}
              ({cash(t.toCome + gasHeld)} total) against {cash(t.balance)} in the account.
            </p>
          )}
        </div>
      )}
      {t.balanceKnown && <ToMoveNotes budget={budget} t={t} />}
      <SharedBillCards budget={budget} t={t} today={today} color={color} />
      {t.balanceKnown && leftLabel === 'Short' && <OverNotes t={t} account={account} short />}

      {toggle}
      <Collapse open={open} stacked><FlatDetails.Provider value>
        <div className="stack gap-12">
          {t.balanceKnown && !(aside && !paysBills) && <>
            {!short && gasHeld > 0 && spareAmt > 0 && !bufferFor && (
              <p className="small muted">{cash(gasHeld)} still budgeted for {envNames} (assumed spent). Anything left when each one resets is yours.</p>
            )}
            {asideNote}
            {overAsideMax && <p className="small muted">Put aside {cash(asideHeld)} for {names} (max {cash(caps!.full)}{rebuilding ? ', building back up since it was spent' : ''}); the rest after bills is spare.</p>}
            {staysNote && <p className="small muted">{staysNote}</p>}
            {leftLabel !== 'Short' && <OverNotes t={t} account={account} short={false} />}
            {!short && <MovesSummary t={t} />}
            {gemNotes.map((n) => <p className="small muted" key={n.id}>{n.text}</p>)}
          </>}
          {t.balanceKnown && bufferFor && (
            <p className="small muted">
              {bufferLine(pot!)}.
              {gasHeld > 0 ? <> After {cash(gasHeld)} reserved for {envNames}.</> : null}
            </p>
          )}

          <EnvelopeDetails budget={budget} account={account} envelopes={envelopes} />

          {/* The lists, one at a time (ui/DetailParts.tsx): this pay, the next, and the card's `more`. */}
          <DetailTabs name={account.name} tabs={[
            { id: 'pay', label: 'This pay', content: (toCome.length > 0 || earlyRows.length > 0 || paid.length > 0 || t.moves.length > 0 || (aside && !paysBills)) && <>
              {(toCome.length > 0 || earlyRows.length > 0) && (
                <Disclosure title={`To come before ${fmtShort(t.period.nextPayday)}${earlyRows.length ? '’s pay is in' : ''}`} meta={cash(t.toCome + early)}>
                  <div>
                    {toCome.map((r, i) => (
                      <DateRow key={`${r.name}-${r.date}-${i}`} date={fmtShort(r.date)} dateNote={when(r.days)} title={r.name}
                        note={r.late ? 'not out of any account yet' : undefined} amount={cash(r.amount)}
                        mark={t.balanceKnown
                          ? <span className={r.covered ? 'pos' : 'neg'} aria-label={r.covered ? 'covered' : 'not covered'} style={{ display: 'grid' }}><Icon name={r.covered ? 'check' : 'alert'} size={16} /></span>
                          : <span className="xs muted">check</span>} />
                    ))}
                    {earlyRows.map((r, i) => (
                      <DateRow key={`early-${r.name}-${i}`} date={fmtShort(r.date)} dateNote="before pay is in" title={r.name} amount={cash(r.amount)}
                        mark={<span className={morningShort === undefined ? 'pos' : 'neg'} aria-label={morningShort === undefined ? 'covered' : 'not covered'} style={{ display: 'grid' }}><Icon name={morningShort === undefined ? 'check' : 'alert'} size={16} /></span>} />
                    ))}
                  </div>
                </Disclosure>
              )}
              {paid.length > 0 && (
                <Disclosure title="Paid this pay" meta={cash(t.paid)}>
                  <ShortList>
                    {paid.map((r, i) => (
                      <DateRow key={`${r.name}-${r.date}-${i}`} muted date={fmtShort(r.date)} title={r.name} note={paidHow(budget, r) || undefined}
                        amount={cash(r.amount)} mark={<Icon name="check" size={14} />} />
                    ))}
                  </ShortList>
                </Disclosure>
              )}
              {aside && (!paysBills || asideSpends(budget, account.id).length > 0) && <AsideSpendsDetail budget={budget} account={account} today={today} />}
              {/* Money out you said the put-aside money paid for is listed above it, not here. */}
              <OtherMoves t={{ ...t, moves: t.moves.filter((m) => !budget.asideSpends?.[transferKey(account.id, m.txn)]) }} account={account} />
            </> },
            { id: 'next', label: 'Next pay', content: (t.next.rows.length > 0 || more?.next) && <>
              {t.next.rows.length > 0 && (
                <Disclosure title={`Next pay, ${fmtShort(t.next.period.start)}`}
                  meta={`+${cash(t.next.deposit)} in · ${cash(t.next.rows.reduce((s, r) => s + r.amount, 0))} out`}>
                  <ShortList>
                    {t.next.rows.map((r, i) => <DateRow key={`${r.name}-${r.date}-${i}`} date={fmtShort(r.date)} title={r.name} amount={cash(r.amount)} />)}
                  </ShortList>
                </Disclosure>
              )}
              {more?.next}
            </> },
            { id: 'history', label: 'History', content: more?.history },
            { id: 'bank', label: 'Transactions', content: more?.bank },
          ]} />
          {t.balanceSource === 'estimated' && t.balanceKnown && (
            <p className="small muted">Estimated: this pay's {cash(t.deposit)} less what's come out.</p>
          )}
        </div>
      </FlatDetails.Provider></Collapse>
    </>
  );
}
