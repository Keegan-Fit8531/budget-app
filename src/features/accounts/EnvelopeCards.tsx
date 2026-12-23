import { useState } from 'react';
import { fmtShort } from '../../core/dates';
import { cash, money } from '../../core/money';
import { dayMark } from '../../core/order';
import { PartsBar } from '../../ui/PartsBar';
import type { Account, Budget, Txn } from '../../core/types';
import { guessTransfer, isTransferOut, spanWord, transferKey, unsortedTransfers, type EnvelopeStatus } from '../../engine/envelope';
import { ownTransfer } from '../../engine/transfers';
import { txnName } from '../../shared/txnList';
import { useBudget } from '../../state/store';
import { ListGroup, ListLine } from '../../ui/List';

/**
 * An account's envelopes at a glance (Gas this pay, Food this week): one line each with what's left
 * and a thin bar. A transfer out the app can't place is asked about here, since it needs an answer.
 * The explanation and what counted are in `EnvelopeDetails`, behind the card's Details.
 */
export function EnvelopeSummary({ budget, account, envelopes, today }: {
  budget: Budget; account: Account; envelopes: EnvelopeStatus[]; today: string;
}) {
  const unsorted = unsortedTransfers(budget, account.id, today);
  if (!envelopes.length) return null;
  return (
    <div className="stack gap-12">
      {unsorted.map((t) => <TransferQuestion key={transferKey(account.id, t)} budget={budget} account={account} t={t} envelopes={envelopes} />)}
      {envelopes.map((e) => <EnvelopeRow key={e.item.id} e={e} />)}
    </div>
  );
}

/**
 * "Food shop · this week        $150 of $200 left", over a thin spent / left bar. Spent is grey, as paid bills are
 * on the tracker: an account's colour (purple for Food and gas) read as "paid back" beside a shared bill's purple.
 */
function EnvelopeRow({ e }: { e: EnvelopeStatus }) {
  const span = spanWord(e.span);
  return (
    <div className="env-row">
      <div className="env-line">
        <span className="clip min0"><span className="strong">{e.item.name}</span><span className="muted small"> · this {span}</span></span>
        <span className="num small">
          <b className={e.over ? 'neg' : e.left > 0 ? 'pos' : ''}>{cash(Math.abs(e.left))}</b>
          <span className="muted"> {e.over ? `over ${cash(e.budget)}` : `of ${cash(e.budget)} left`}</span>
        </span>
      </div>
      {(e.budget > 0 || e.spent > 0) && (
        <PartsBar thin label={`${e.item.name} this ${span}`} parts={[
          { label: `Spent this ${span}`, value: Math.min(e.spent, e.budget || e.spent), color: e.over ? 'var(--bad)' : 'var(--line)' },
          { label: `Left of ${cash(e.budget)}`, value: Math.max(0, e.left), color: 'var(--good)' },
          { label: `Over ${cash(e.budget)}`, value: e.over && e.budget > 0 ? -e.left : 0, color: 'var(--bad)' },
        ]} />
      )}
    </div>
  );
}

/**
 * Each envelope's details, for inside the card's Details: how it works, what counted against it, and
 * each transfer out it counted (with Change).
 */
export function EnvelopeDetails({ budget, account, envelopes }: { budget: Budget; account: Account; envelopes: EnvelopeStatus[] }) {
  return (
    <>
      {envelopes.map((e) => <EnvelopeDetail key={e.item.id} budget={budget} account={account} e={e} envelopes={envelopes} />)}
    </>
  );
}

function EnvelopeDetail({ budget, account, e, envelopes }: {
  budget: Budget; account: Account; e: EnvelopeStatus; envelopes: EnvelopeStatus[];
}) {
  const transfers = e.txns.filter((t) => isTransferOut(t));
  const bought = e.txns.filter((t) => !isTransferOut(t));
  const kind = shopsFor(e.item.name);
  // Shared shops (Car gas / Scooter gas): say which fills come here.
  const limited = envelopes.find((x) => x.item.id !== e.item.id && x.item.envelopeUnder && kind && shopsFor(x.item.name) === kind);
  const split = e.item.envelopeUnder ? `under ${cash(e.item.envelopeUnder)}` : limited ? `${cash(limited.item.envelopeUnder!)} and over` : '';
  // One short line, not a paragraph under every envelope: when it resets and what it counts.
  const counts = `${kind ?? 'purchases'}${split ? ` (${split})` : ''}`;
  return (
    <ListGroup title={`${e.item.name} · ${e.label}`} total={`${cash(e.spent)} of ${cash(e.budget)} spent`}>
      <p className="small muted">
        {e.over
          ? <>Over by {cash(-e.left)} this {spanWord(e.span)}. Next {spanWord(e.span)}’s {cash(e.budget)} starts fresh.</>
          : <>Resets {fmtShort(e.to)} (what’s left isn’t carried over).</>}
        {' '}Counts {counts} and money moved out for them.
        {e.laterCount > 0 && <> Keeps {cash(e.later)} for the {e.laterCount} more {e.span}{e.laterCount === 1 ? '' : 's'} before payday.</>}
      </p>
      {bought.map((t, i) => <ListLine key={`${t.date}-${t.amount}-${i}`} day={dayMark(bought, i)} name={txnName(t)} amount={money(-t.amount)} />)}
      {transfers.map((t) => <CountedTransfer key={transferKey(account.id, t)} budget={budget} account={account} t={t} envelopes={envelopes} />)}
    </ListGroup>
  );
}

/** "$50 moved to Weekly allowance on 22 Nov", and the purchase that explains it when there is one. */
function describe(budget: Budget, account: Account, t: Txn) {
  const to = ownTransfer(budget, t)?.account;
  const guess = guessTransfer(budget, account.id, t);
  const p = guess?.seen[0];
  const where = p && p.accountId !== to?.id ? ` in ${budget.accounts.find((a) => a.id === p.accountId)?.name ?? 'another account'}` : '';
  return {
    guess,
    to: to?.name ?? 'another account',
    text: `${cash(-t.amount)} moved to ${to?.name ?? 'another account'} on ${fmtShort(t.date)}`,
    // The shop as the spending list names it, not the bank line with its card number.
    reason: p ? `${txnName(p.txn)} ${cash(-p.txn.amount)} on ${fmtShort(p.txn.date)}${where}` : '',
  };
}

/** A transfer already counted against an envelope (by you, or matched to a purchase), with a way to change it. */
function CountedTransfer({ budget, account, t, envelopes }: { budget: Budget; account: Account; t: Txn; envelopes: EnvelopeStatus[] }) {
  const [changing, setChanging] = useState(false);
  const { to, reason } = describe(budget, account, t);
  const mine = budget.envelopeTransfers?.[transferKey(account.id, t)] !== undefined;
  if (changing) return <TransferQuestion budget={budget} account={account} t={t} envelopes={envelopes} onDone={() => setChanging(false)} />;
  // A tap asks again what it was for.
  return <ListLine day={dayMark([t], 0)} name={`To ${to}`} note={!mine && reason ? `for ${reason}` : undefined} amount={money(-t.amount)} onClick={() => setChanging(true)} />;
}

/** Which envelope did this transfer pay for? Your answer is kept (`budget.envelopeTransfers`). */
function TransferQuestion({ budget, account, t, envelopes, onDone }: {
  budget: Budget; account: Account; t: Txn; envelopes: EnvelopeStatus[]; onDone?: () => void;
}) {
  const { update } = useBudget();
  const { text, reason, guess } = describe(budget, account, t);
  const key = transferKey(account.id, t);
  // Likely envelopes first (nearest purchase), then the rest.
  const order = [...envelopes].sort((x, y) => rank(guess?.itemIds, x.item.id) - rank(guess?.itemIds, y.item.id));
  const pick = (id: string) => {
    update((b) => { b.envelopeTransfers = { ...(b.envelopeTransfers ?? {}), [key]: id }; return b; });
    onDone?.();
  };
  return (
    <div className="stack gap-6">
      <p className="small">
        <b>{text}.</b> Was it to pay for something from an envelope?
        {reason ? <span className="muted"> {reason} looks like it.</span> : null}
      </p>
      <div className="row wrap gap-6">
        {order.map((e) => (
          <button key={e.item.id} className="btn small" onClick={() => pick(e.item.id)}>{e.item.name}</button>
        ))}
        <button className="btn small ghost" onClick={() => pick('')}>No, just moving money</button>
        {onDone && <button className="btn small ghost" onClick={onDone}>Cancel</button>}
      </div>
    </div>
  );
}

/** The shops an envelope counts, as `engine/envelopeMatch.ts` → `matchesEnvelope` decides them. */
const shopsFor = (name: string) => (/gas|fuel|petrol/i.test(name) ? 'fuel shops' : /food|grocer|supermarket/i.test(name) ? 'supermarkets' : '');

const rank = (ids: string[] | undefined, id: string) => {
  const i = ids?.indexOf(id) ?? -1;
  return i < 0 ? 99 : i;
};
