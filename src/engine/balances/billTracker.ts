import { addDays, diffDays, todayISO, type ISODate } from '../../core/dates';
import { periodContaining, shiftPeriod, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { type Outflow, beforeDeposit, bills, paidAfter } from './outflows';
import { balanceBefore, depositFor, depositPending, depositSansBalance } from './deposits';
import { topsUp } from './topUps';
import { balanceToday, billKey, outByBalance, unseenOneOffs } from './estimate';
import { bankFed, checkKey, matchBills, otherMoves, outflowId, sameAmount, type BillMatch } from '../billMatch';
import type { Account, Txn } from '../../core/types';
import { asideBought, autoTracked } from '../asideBought';
import { transferKey, txnsIn } from '../envelopeMatch';
import { asideLabel } from '../setAside';
import { ownTransfer } from '../transfers';
import { AFTER_BILL, BEFORE_BILL, arrivedHere, paidBackDues, type PaidBackDue } from '../paidBack';

// ---------------------------------------------------------------------------------------------
// Live bill tracking for an account across the current pay period.
// ---------------------------------------------------------------------------------------------

export interface BillRow extends Outflow {
  status: 'paid' | 'today' | 'due';
  /** Days from today (0 = today, negative = days ago). */
  days: number;
  /** For bills still to come: whether the money in the account covers it (in date order). */
  covered?: boolean;
  /** What the bank shows for it (bank-connected accounts): how and when it was paid. */
  match?: BillMatch;
  /** Its date has passed but the bank doesn't show it yet (so its money is still in the account). */
  late?: boolean;
  /**
   * A held debt (Gem) that this account paid only part of: this row is the rest, still to come.
   * `of` is what was kept for it, `sent` what the bank shows paid from here (`txn`).
   */
  rest?: { of: Cents; sent: Cents; txn: Txn };
}

/**
 * A held debt's payment (Gem, two plans) that this account paid less of than it kept: what the bank
 * shows paid is paid, and the rest is a row still to come (`rest`), so $150 doesn't pay a $258 plan.
 * Rows paid from another account are left as they are.
 */
function splitPartPaid(rows: BillRow[]): BillRow[] {
  const out: BillRow[] = [];
  const done = new Set<string>();
  for (const r of rows) {
    if (!r.debtId || r.match?.how === 'card') { out.push(r); continue; }
    const key = `${r.debtId}|${r.date}`;
    if (done.has(key)) continue;
    const group = rows.filter((x) => x.debtId === r.debtId && x.date === r.date && x.match?.how !== 'card');
    const txns = [...new Set(group.filter((x) => x.match?.how === 'direct' && x.match.txn).map((x) => x.match!.txn!))];
    const sent = txns.reduce((t, x) => t - x.amount, 0);
    const of = group.reduce((t, x) => t + x.amount, 0);
    if (!txns.length || sent >= of || sameAmount(sent, of)) { out.push(r); continue; }
    done.add(key);
    const paid = group.find((x) => x.match?.how === 'direct')!;
    out.push({ ...paid, amount: sent, name: r.name });
    out.push({ ...r, amount: of - sent, match: undefined, status: r.days === 0 ? 'today' : 'due', late: r.days < 0, rest: { of, sent, txn: txns[txns.length - 1] } });
  }
  return out;
}

/** A bill paid on another account's card, with no transfer from this account to make up for it yet. */
export interface ToMove { row: BillRow; to: string; amount: Cents }

/** How many days either side of a purchase a transfer can have made up for it (moved first, or after). */
const COVER_DAYS = 7;

/**
 * Capped put-aside purchases on another account's card this pay (Haircut on the Weekly allowance card),
 * with no transfer from here to make up for it: the money is still here to move across. A transfer to that
 * account of about the same amount within a week, or one you said was for it (`budget.asideSpends`), makes
 * up for it. "Keep it here" on the bill check (`move|item|date`) stops asking.
 */
function asideToMove(b: Budget, accountId: string, period: Period, today: ISODate): ToMove[] {
  const items = b.items.filter((i) => i.accountId === accountId && autoTracked(i));
  if (!items.length) return [];
  const outs = txnsIn(b, accountId, addDays(period.start, -COVER_DAYS), addDays(today, COVER_DAYS))
    .filter((t) => t.amount < 0 && ownTransfer(b, t)?.dir === 'to').reverse();
  const used = new Set<Txn>();
  const out: ToMove[] = [];
  for (const item of items) {
    for (const x of asideBought(b, item)) {
      const date = x.txn.date;
      if (x.accountId === accountId || date < period.start || date > today || b.billChecks?.[checkKey('move', item.id, date)]) continue;
      const cover = outs.find((t) => !used.has(t) && Math.abs(diffDays(date, t.date)) <= COVER_DAYS
        && (b.asideSpends?.[transferKey(accountId, t)] === item.id
          || (ownTransfer(b, t)?.account.id === x.accountId && sameAmount(-t.amount, -x.txn.amount))));
      if (cover) { used.add(cover); continue; }
      const amount = Math.min(-x.txn.amount, item.maxSaved ?? -x.txn.amount);
      const outflow = { date, amount, name: asideLabel(item.name), itemId: item.id };
      out.push({ row: { ...outflow, status: 'paid', days: diffDays(today, date), match: { outflow, how: 'card', txn: x.txn, from: x.accountId } }, to: x.accountId, amount });
    }
  }
  return out;
}

export interface BillTracker {
  period: Period;
  /** Day number within the pay period (1 = payday). */
  day: number;
  rows: BillRow[];
  paid: Cents;
  toCome: Cents;
  /** What payday put in this period. */
  deposit: Cents;
  /** Money in the account now: from your entered balance, or estimated. */
  balance: Cents;
  balanceSource: 'entered' | 'estimated';
  /** False when the balance isn't entered and this pay was split before the budget started — so it can't be estimated. */
  balanceKnown: boolean;
  /** Bills (and capped put-asides: a haircut) paid on another account's card this pay, whose money is still here to move across. */
  toMove: ToMove[];
  /** Money you moved in or out yourself this pay (not payday, not a bill): why it has more or less than planned. */
  moves: { txn: Txn; other?: Account }[];
  /**
   * Others' part of this pay's shared bills (a flatmate's plan on a shared phone bill), each with where the bank shows it.
   * `waiting`: what isn't in this account yet, counted as coming in (spare includes it), so their money is
   * never spare and a bill they help pay isn't short before it arrives.
   */
  paidBack: PaidBackDue[];
  waiting: Cents;
  /**
   * This pay's deposit when today is payday and the balance, dated today, is from before it landed (`depositPending`:
   * the bank synced that morning). Counted as coming in like `waiting` (spare includes it); `balance` stays what the bank shows.
   */
  pending: Cents;
  /**
   * A later pay's shared bills that someone's money is in this account for already (next month's phone bill, paid back
   * early): each person's part, seen or not. What's here is in `spare`, but it's theirs for that bill, so the page keeps
   * it apart (`features/accounts/logic/sharedBills.ts` → `keptAhead`).
   */
  ahead: PaidBackDue[];
  /**
   * Bills the bank shows paid from this account at more than planned this pay (a phone bill's direct debit with
   * extra texts): each with what came out. Not one paid on another account's card: what's made up for it is moved by hand. `catchUp`: the account tops up (exact), so the next payday sends the difference.
   */
  over: { row: BillRow; paid: Cents }[];
  catchUp: boolean;
  /** Balance less what's still to come out and what's to move across, plus money still to come in: others' (`waiting`; `ahead`'s is in it) and payday's (`pending`). */
  spare: Cents;
  /**
   * The next payday's deposit and the bills it's for (the following period). `early`: those on the payday itself,
   * out before its pay is in, so they're paid from what this pay leaves (`beforeDeposit`).
   */
  next: { period: Period; deposit: Cents; rows: Outflow[]; early: Outflow[] };
}

/**
 * How much has already left the account today (bank sync / stored transactions). Used so a Thursday
 * transfer that already hit the balance isn't still counted as "to come".
 */
function debitedToday(b: Budget, accountId: string, today: ISODate): Cents {
  const seen = [...(b.accountTransactions?.[accountId] ?? []), ...(b.pendingTransactions?.[accountId] ?? [])];
  return seen.filter((t) => t.date === today && t.amount < 0).reduce((s, t) => s - t.amount, 0);
}

/**
 * True when today's entered/synced balance already has today's bills out (e.g. $1,000 in, $200
 * transferred, balance now $800). Without this, those bills stay "to come" and the account looks short.
 */
function todaysBillsAlreadyOut(b: Budget, accountId: string, today: ISODate, todayOut: Cents, fed = false): boolean {
  if (todayOut <= 0) return false;
  // With the bank connected, today's lines are already matched to their bills: only the balance can tell.
  if (!fed && debitedToday(b, accountId, today) >= todayOut) return true;
  // Other days, a bank-connected account's balance is compared with the one before it (`outByBalance`).
  return sentThenOut(b, accountId, today, todayOut);
}

/**
 * Payday, with a balance entered today: balance + today's bills ≈ what payday sent (you deposited, then the Thursday
 * transfer left). So the deposit is in, though `depositPending` (which can't see the bills) reads $800 of $1,000 as not yet.
 */
function sentThenOut(b: Budget, accountId: string, today: ISODate, todayOut: Cents): boolean {
  const entry = b.balances?.[accountId];
  const period = periodContaining(today, b.settings);
  if (todayOut <= 0 || entry?.asOf !== today || today !== period.start) return false;
  const sent = b.splitSent?.[period.start]?.[accountId]
    ?? b.overrides?.[period.start]?.[accountId]
    ?? depositSansBalance(b, accountId, period, today);
  return Math.abs(entry.amount + todayOut - sent) <= 100;
}

export function billTracker(b: Budget, accountId: string, today: ISODate = todayISO()): BillTracker {
  const s = b.settings;
  const period = periodContaining(today, s);
  let rows: BillRow[] = bills(b, accountId, period.start, period.end).map((o) => {
    const days = Math.round((Date.parse(o.date) - Date.parse(today)) / 86400000);
    return { ...o, days, status: (days < 0 ? 'paid' : days === 0 ? 'today' : 'due') as BillRow['status'] };
  });
  const entry = b.balances?.[accountId];
  const fed = bankFed(b, accountId) && !!entry;
  if (fed) {
    // The bank says what's been paid, up to when it was last seen: a bill it shows is paid (even early, or
    // on another account's card); one it doesn't is still to come, as its money is still in the account.
    const matches = matchBills(b, accountId, period.start, period.end, today);
    const out = outByBalance(b, accountId, today);
    rows.forEach((r, i) => {
      const m = matches[i];
      if (m?.how) { r.match = m; r.status = 'paid'; return; }
      if (r.date > entry.asOf) return;
      if (b.billChecks?.[checkKey('paid', outflowId(r), r.date)] || out.has(billKey(r))) { r.status = 'paid'; return; }
      r.status = r.days === 0 ? 'today' : 'due';
      r.late = r.days < 0;
    });
    // One-off costs from earlier pays the bank hasn't shown yet (an Apple charge days later): still to come, first.
    const carried = unseenOneOffs(b, accountId, period.start, today).map((o): BillRow => ({ ...o, days: diffDays(today, o.date), status: 'due', late: true }));
    rows = [...carried, ...splitPartPaid(rows)];
  }
  // Bank already shows today's bill(s) out: treat them as paid so $800 after a $200 transfer isn't
  // "short $200" against five weeks still listed as to come. (With the bank connected, only for bills
  // dated today that no transaction line shows yet: the balance can arrive before the line does.)
  const todayOut = rows.filter((r) => r.status === 'today').reduce((t, r) => t + r.amount, 0);
  let cover = todaysBillsAlreadyOut(b, accountId, today, todayOut, fed) ? todayOut : fed ? 0 : debitedToday(b, accountId, today);
  for (const r of rows) {
    if (r.status !== 'today' || cover < r.amount) continue;
    r.status = 'paid';
    r.late = false;
    cover -= r.amount;
  }
  const paid = rows.filter((r) => r.status === 'paid').reduce((t, r) => t + r.amount, 0);
  const toCome = rows.filter((r) => r.status !== 'paid').reduce((t, r) => t + r.amount, 0);
  const deposit = depositFor(b, accountId, period, today);
  // Balance before today's bills, from the balance you entered (the same figure as the card's headline).
  const entered = balanceToday(b, accountId, today);
  // Without an entered balance: assume this pay's deposit minus what's been paid so far.
  const balance = entered ?? deposit - paid;
  // Synced on payday before the split landed: the balance stays the bank's, and the deposit counts as coming in
  // (as `estimateBalance` adds it). Left out, the card read short by about the whole deposit until the transfer landed.
  // Only when an earlier balance shows it hasn't risen: a first balance typed in on payday ($1,175 of a $1,177 send)
  // is just below the deposit, and counting it again would show spare that isn't there.
  const pending = entry?.asOf === today && today === period.start && !sentThenOut(b, accountId, today, todayOut)
    && !!balanceBefore(b, accountId, today) && depositPending(b, accountId, entry, today) ? deposit : 0;
  // Paid on another account's card (Netflix on the Weekly allowance card): its money is still here until you move it.
  // A debt payment only once you've said that payment from another account was it (the bill check's 'held').
  const toMove: ToMove[] = rows
    .filter((r) => r.match?.how === 'card' && !r.match.cover && r.match.from
      && (r.match.outflow.itemId || (r.debtId && b.billChecks?.[checkKey('held', r.debtId, r.date)]))
      && !b.billChecks?.[checkKey('move', outflowId(r), r.date)])
    .map((r) => ({ row: r, to: r.match!.from!, amount: Math.min(r.amount, -r.match!.txn!.amount) }))
    .concat(entry ? asideToMove(b, accountId, period, today) : []);
  const owed = toMove.reduce((t, m) => t + m.amount, 0);
  const back = paidBackDues(b, accountId, period.start, period.end, today);
  const waiting = back.filter((d) => !arrivedHere(d)).reduce((t, d) => t + d.amount, 0);
  // Their money moved in here isn't money you moved yourself (it doesn't explain a big spare).
  const backTxns = new Set(paidBackDues(b, accountId, addDays(period.start, -AFTER_BILL), addDays(period.end, BEFORE_BILL), today)
    .map(arrivedHere).filter(Boolean));
  let left = balance - owed + waiting;
  let landed = !pending;
  for (const r of rows) {
    if (r.status === 'paid') continue;
    // Payday's money lands after its morning bills (`paidAfter`), so it covers from the first bill after them.
    if (!landed && paidAfter(period.start, r)) { left += pending; landed = true; }
    r.covered = left >= r.amount;
    left -= r.amount;
  }
  const nextPeriod = shiftPeriod(period, 1, s);
  // Later bills whose money can have come by now (`BEFORE_BILL`), with someone's money here.
  const later = paidBackDues(b, accountId, nextPeriod.start, addDays(today, BEFORE_BILL), today);
  const ahead = later.filter((d) => later.some((x) => x.item === d.item && x.date === d.date && arrivedHere(x)));
  return {
    period, day: Math.round((Date.parse(today) - Date.parse(period.start)) / 86400000) + 1,
    rows, paid, toCome, deposit, balance, balanceSource: entered === undefined ? 'estimated' : 'entered',
    balanceKnown: entered !== undefined || !s.budgetStart || period.start >= s.budgetStart,
    toMove,
    moves: fed ? otherMoves(b, accountId, period.start, period.end, period.start, deposit, today).filter((m) => !backTxns.has(m.txn)) : [],
    paidBack: back, waiting, pending, ahead,
    over: rows.filter((r) => r.status === 'paid' && r.match?.txn && !r.match.shared && r.match.how === 'direct'
      && -r.match.txn.amount > r.amount && !sameAmount(-r.match.txn.amount, r.amount)).map((row) => ({ row, paid: -row.match!.txn!.amount })),
    catchUp: topsUp(b, accountId),
    spare: balance - toCome - owed + waiting + pending,
    next: { period: nextPeriod, deposit: depositFor(b, accountId, nextPeriod, today), rows: bills(b, accountId, nextPeriod.start, nextPeriod.end), early: bills(b, accountId, nextPeriod.start, nextPeriod.start).filter((o) => beforeDeposit(o, nextPeriod.start)) },
  };
}
