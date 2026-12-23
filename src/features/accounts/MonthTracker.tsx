import { Fragment, type ReactNode } from 'react';
import { fmtShort, ordinal, todayISO } from '../../core/dates';
import { debtAdvice } from '../debts/logic/advice';
import { accountEnvelopes, transferKey } from '../../engine/envelope';
import { EnvelopeDetails, EnvelopeSummary } from './EnvelopeCards';
import { MovesSummary, OtherMoves, OverNotes, ToMoveNotes, paidHow } from './BankSeen';
import { SharedBillCards, aheadParts, withPaidBack } from './PaidBackCards';
import { accountStanding } from './logic/standing';
import { asideSplit, isHeldInAccount } from '../../engine/setAside';
import { AsideSpendsDetail, AsideSummary, asideColor } from './AsideCards';
import { asideSpends } from './logic/asideSpends';
import { PALETTE, sameColor, tone } from '../../core/colors';
import { cash, money } from '../../core/money';
import { dayMark } from '../../core/order';
import type { Account, Budget } from '../../core/types';
import { PartsBar, type Part } from '../../ui/PartsBar';
import { Collapse } from '../../ui/components';
import { DetailTabs } from '../../ui/DetailParts';
import { ListGroup, ListLine, ListRest } from '../../ui/List';
import { Tile, Tiles } from '../../ui/Card';

/** Takes `amount` off the last parts (what's not covered when the account is short), so the bar ends at the balance. */
function trimEnd(parts: Part[], amount: number) {
  for (let i = parts.length - 1; i >= 0 && amount > 0; i--) {
    const cut = Math.min(parts[i].value, amount);
    parts[i] = { ...parts[i], value: parts[i].value - cut };
    amount -= cut;
  }
}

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
  // Where it stands (paid, to come, Spare / Short / Buffer / Put aside): `logic/standing.ts`, which the Planner adds up too.
  const st = accountStanding(budget, account.id, today);
  const { t, gasHeld, moveOut, aside, steady, names, maxAside, caps, rebuilding, earlyRows, early, keep, spareAmt,
    overAsideMax, asideHeld, short, bufferLeft, bufferFor, bufferShort, bufferShown, extra, bufferText, morningShort, spareNext, tileNote } = st;
  const leftAmount = st.amount, leftLabel = st.label;
  const toCome = t.rows.filter((r) => r.status !== 'paid');
  const paid = t.rows.filter((r) => r.status === 'paid');
  // Everything still to come out, in date order; the last ones go on payday morning, before that pay is in.
  const coming = [...toCome.map((r) => ({ ...r, covered: !t.balanceKnown || !!r.covered, note: r.late ? 'not out yet' : r.days === 0 ? 'today' : r.days === 1 ? 'tomorrow' : '' })),
    ...earlyRows.map((r) => ({ ...r, covered: morningShort === undefined, note: 'before pay is in' }))];
  const total = t.paid + t.toCome;
  const envelopes = accountEnvelopes(budget, account.id, today);
  const paysBills = budget.items.some((i) => i.accountId === account.id && !isHeldInAccount(i));
  const nextDay = fmtShort(t.next.period.start);
  const envNames = envelopes.map((e) => e.item.name).join(' and ');
  // Only envelopes here (no bills, nothing to move): their lines say it all, so no bar or figures.
  const envOnly = envelopes.length > 0 && total === 0 && moveOut === 0;
  // Accounts = this pay with what's in the account now. Planner's "Buffer" is often the *next* pay's end.
  const leftNote = short
    ? (gasHeld > 0 ? `after bills and ${envNames || 'envelopes'}` : 'this pay after bills')
    : bufferShort !== undefined && bufferFor ? `for ${fmtShort(bufferFor.period.start)}`
    : morningShort !== undefined ? `for ${cash(early)} out on ${nextDay}, before pay is in`
    : bufferShown !== undefined ? tileNote
    : overAsideMax ? (rebuilding ? `after ${cash(maxAside!)} put aside for ${names} since it was spent` : `above ${names} max ${cash(maxAside!)}`)
    : aside && maxAside !== undefined ? `for ${names} · max ${cash(maxAside)}`
    : aside ? `for ${names}`
    : gasHeld > 0 ? `after bills and ${envNames}`
    : steady ? 'this pay after bills'
    : 'this pay after bills';
  // Behind Details: what stays for the next pay (spare, others' money kept for a later bill) and what payday sends on top.
  const kept = keep.kept ? `${cash(keep.kept)} paid back for ${[...new Set(keep.dues.map((d) => d.item.name))].join(' and ')}` : '';
  const stays = [spareNext && 'Spare', t.catchUp && kept && `${spareNext ? 'the' : 'The'} ${kept}`].filter(Boolean);
  const staysNote = stays.length ? `${stays.join(' and ')} ${stays.length > 1 ? 'stay' : 'stays'} here for the next pay: payday on ${nextDay}`
    + ` sends ${cash(t.next.deposit)} on top of ${stays.length > 1 ? 'them' : 'it'}.` : undefined;
  // What the put-aside money is for, in full, when the tile couldn't say it all.
  const asideNote = aside && (names.length > 18 || maxAside !== undefined) && (!overAsideMax || steady)
    ? <p className="small muted">Put aside for {names}{maxAside !== undefined ? `, up to ${cash(maxAside)}` : ''}.</p>
    : null;
  const color = tone(account.color);
  // The bar: Paid (already out), then what's in the account now (the big balance) split by what it's for, each
  // part tappable, with a key underneath. A debt payment held here (Gem Visa) is its own part, so it reads as part
  // of the balance, not on top of it. When short, the needs run past the balance and the red part is what's missing.
  const asideParts = aside && !short ? asideSplit(budget, account.id, asideHeld, today) : [];
  // A Level amount account: its Buffer (what later pays need of it) apart from the Extra beyond it, which is green.
  const greenAmt = short || morningShort !== undefined ? 0 : bufferShort !== undefined ? bufferLeft : extra !== undefined ? Math.max(0, extra)
    : aside ? (overAsideMax ? spareAmt - maxAside! : 0) : leftAmount;
  const heldNames = [...new Set(toCome.filter((r) => r.debtId).map((r) => r.name))];
  const debtColor = sameColor(account.color, PALETTE[0]) ? 'var(--pal-sky)' : 'var(--pal-teal)';
  // Every bill is its own part (tap one to see it); the key adds them up by kind.
  const bar: Part[] = [
    ...toCome.flatMap((r) => r.debtId
      ? [{ label: r.name, value: r.amount, color: debtColor, key: r.name.split(' ')[0], note: r.late ? 'not sent yet' : fmtShort(r.date) }]
      : withPaidBack(r, { label: r.name, value: r.amount, color, key: 'Bills', note: r.late ? `${fmtShort(r.date)}, not seen yet` : fmtShort(r.date) }, t.paidBack, today, st.ownLeft)),
    { label: 'To move across', value: moveOut, color: 'var(--pal-stone)', key: 'To move' },
    { label: `Reserved for ${envNames}`, value: gasHeld, color: 'var(--pal-ochre)', key: 'Envelopes' },
    ...asideParts.map((x, i) => ({
      label: `${x.item.name} put aside`, value: x.amount, color: asideColor(i), key: x.item.name,
      note: x.item.maxSaved ? (x.amount >= x.item.maxSaved ? 'full' : `max ${cash(x.item.maxSaved)}`) : undefined,
    })),
    ...earlyRows.map((r) => ({ label: r.name, value: r.amount, color, key: 'Bills', note: `${fmtShort(r.date)}, before pay is in` })),
    ...aheadParts(keep.dues, keep.kept),
    { label: 'Buffer', value: bufferShort === undefined ? bufferShown ?? 0 : 0, color: 'var(--pal-slate)', noKey: true, note: tileNote },
    { label: bufferShort !== undefined ? 'Buffer' : extra !== undefined ? 'Extra' : overAsideMax ? (rebuilding ? 'Spare' : 'Spare above the max') : leftLabel,
      value: greenAmt, color: 'var(--good)', key: leftLabel, noKey: true },
  ];
  if (short || morningShort !== undefined) trimEnd(bar, leftAmount);
  bar.unshift(...paid.map((r) => ({ label: r.name, value: r.amount, color: 'var(--line)', key: 'Paid', noKey: true, note: `paid ${fmtShort(r.date)}` })));
  bar.push({ label: 'Short', value: short || bufferShort !== undefined || morningShort !== undefined ? leftAmount : 0, color: 'var(--bad)',
    note: bufferShort !== undefined && bufferFor ? (bufferFor.morning ? `for ${fmtShort(bufferFor.period.start)}, before pay is in` : `for the ${fmtShort(bufferFor.period.start)} pay`)
      : morningShort !== undefined ? `for ${nextDay}, before pay is in`
      : `${cash(Math.max(0, t.balance))} in the account${t.pending ? `, payday’s ${cash(t.pending)} not in yet` : ''}` });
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
      {t.balanceKnown && envOnly && extra !== undefined && extra > 0 && (
        <div className="env-line"><span className="small muted">Extra beyond the buffer</span><b className="num">{cash(extra)}</b></div>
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
            {extra !== undefined && extra >= 0 && <Tile label="Extra" value={cash(extra)} note="beyond buffer" />}
          </Tiles>
          {short && gasHeld > 0 && (
            <p className="small muted">
              Needs {cash(t.toCome)} for bills and {cash(gasHeld)} still budgeted for {envNames}
              ({cash(t.toCome + gasHeld)} total) against {cash(t.balance)} in the account{t.pending > 0 && ` and payday’s ${cash(t.pending)}`}.
            </p>
          )}
        </div>
      )}
      {/* Synced on payday before the split landed: the figures count it as coming in (`t.pending`); the headline stays the bank's. */}
      {t.balanceKnown && t.pending > 0 && !(aside && !paysBills) && (
        <p className="small muted">Payday’s {cash(t.pending)} not in yet: counted as coming in.</p>
      )}
      {t.balanceKnown && <ToMoveNotes budget={budget} t={t} />}
      <SharedBillCards budget={budget} t={t} today={today} color={color} own={st.ownLeft} />
      {t.balanceKnown && leftLabel === 'Short' && <OverNotes t={t} account={account} short />}

      {toggle}
      <Collapse open={open} stacked>
        <div className="stack gap-12">
          {t.balanceKnown && !(aside && !paysBills) && <>
            {!short && gasHeld > 0 && spareAmt > 0 && !bufferFor && (
              <p className="small muted">{cash(gasHeld)} still budgeted for {envNames} (assumed spent). Anything left when each one resets is yours.</p>
            )}
            {asideNote}
            {overAsideMax && !steady && <p className="small muted">Put aside {cash(asideHeld)} for {names} (max {cash(caps!.full)}{rebuilding ? ', building back up since it was spent' : ''}); the rest after bills is spare.</p>}
            {staysNote && <p className="small muted">{staysNote}</p>}
            {leftLabel !== 'Short' && <OverNotes t={t} account={account} short={false} />}
            {!short && <MovesSummary t={t} />}
            {gemNotes.map((n) => <p className="small muted" key={n.id}>{n.text}</p>)}
          </>}
          {t.balanceKnown && bufferText && (
            <p className="small muted">
              {bufferText}.
              {gasHeld > 0 ? <> After {cash(gasHeld)} reserved for {envNames}.</> : null}
            </p>
          )}

          <EnvelopeDetails budget={budget} account={account} envelopes={envelopes} />

          {/* The lists, one at a time (ui/DetailParts.tsx): this pay, the next, and the card's `more`. */}
          <DetailTabs name={account.name} tabs={[
            { id: 'pay', label: 'This pay', content: (coming.length > 0 || paid.length > 0 || t.moves.length > 0 || (aside && !paysBills)) && <div className="list">
              {coming.length > 0 && (
                <ListGroup title={`To come by ${fmtShort(t.period.nextPayday)}`} total={money(t.toCome + early)}>
                  {coming.map((r, i) => (
                    <ListLine key={`${r.name}-${r.date}-${i}`} day={dayMark(coming, i)} name={r.name}
                      note={[r.covered ? '' : <span key="short" className="neg">not covered</span>, r.note].filter(Boolean).map((x, n) => (n ? <Fragment key="and"> · {x}</Fragment> : x))}
                      amount={<span className={r.covered ? undefined : 'neg'}>{money(r.amount)}</span>} />
                  ))}
                </ListGroup>
              )}
              {/* Money out you said the put-aside money paid for is listed under it, not here. */}
              <OtherMoves t={{ ...t, moves: t.moves.filter((m) => !budget.asideSpends?.[transferKey(account.id, m.txn)]) }} />
              {aside && (!paysBills || asideSpends(budget, account.id).length > 0) && <AsideSpendsDetail budget={budget} account={account} today={today} />}
              {paid.length > 0 && (
                <ListRest title="Paid" total={money(t.paid)}>
                  {paid.map((r, i) => <ListLine key={`${r.name}-${r.date}-${i}`} day={dayMark(paid, i)} name={r.name} note={paidHow(budget, r)} amount={money(r.amount)} />)}
                </ListRest>
              )}
            </div> },
            { id: 'next', label: 'Next pay', content: (t.next.rows.length > 0 || more?.next) && <div className="list">
              {t.next.rows.length > 0 && (
                <ListGroup title={fmtShort(t.next.period.start)} total={`+${cash(t.next.deposit)} in · ${cash(t.next.rows.reduce((s, r) => s + r.amount, 0))} out`}>
                  {t.next.rows.map((r, i) => <ListLine key={`${r.name}-${r.date}-${i}`} day={dayMark(t.next.rows, i)} name={r.name} amount={money(r.amount)} />)}
                </ListGroup>
              )}
              {more?.next}
            </div> },
            { id: 'history', label: 'History', content: more?.history },
            { id: 'bank', label: 'Transactions', content: more?.bank },
          ]} />
          {t.balanceSource === 'estimated' && t.balanceKnown && (
            <p className="small muted">Estimated: this pay's {cash(t.deposit)} less what's come out.</p>
          )}
        </div>
      </Collapse>
    </>
  );
}
