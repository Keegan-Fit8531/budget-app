import { fmtShort, todayISO, type ISODate } from '../../../core/dates';
import type { Budget, Cents } from '../../../core/types';
import { billTracker, type BillTracker } from '../../../engine/balances/billTracker';
import { BUFFER_PAYS, potBuffer } from '../../../engine/balances/buffer';
import { keepsBuffer } from '../../../engine/balances/outflows';
import { envelopeHeld } from '../../../engine/envelope';
import { asideNames } from '../../../engine/rebalance';
import { asideMaxes, hasSetAsides } from '../../../engine/setAside';
import { keptAhead } from './sharedBills';

/** What an account's third tile says it has left this pay (Accounts), and the Planner adds up while a pay is under way. */
export type StandingLabel = 'Short' | 'Spare' | 'Put aside' | 'Buffer' | 'Ends';

/**
 * Where an account stands in the pay you're in: the live tracker (`billTracker`) with what it holds back for envelopes,
 * money put aside, a Steady account's Buffer, the next payday's morning bills and others' money for a later bill.
 * `label` and `amount` are its third tile on Accounts (Spare $40, Short $95, Buffer $300); the Planner's
 * "So far this pay" adds up the same figures (`features/planner/logic/soFar.ts`), so the two pages agree. An account that
 * tops up: Spare is the next pay's "already there" (`features/planner/logic/plannerFigures.ts` → `alreadyThere`).
 */
export interface Standing {
  t: BillTracker;
  /** Unspent envelope money (Gas left this pay, Food left this week), assumed spent: held back until it resets. */
  gasHeld: Cents;
  /** After bills and envelopes: below $0 is short. */
  afterReserved: Cents;
  /** Bills paid on another account's card whose money is still here to move across. */
  moveOut: Cents;
  /** Money is put aside here (a car fund); `names` says for what. */
  aside: boolean;
  names: string;
  /** A Steady or Build up account (Rent): what's left is its Buffer, not spare. */
  steady: boolean;
  /** Every set-aside has a max (Haircut $60): the most put aside now, and whether it's building back up after a spend. */
  maxAside?: Cents;
  caps?: { now: Cents; full: Cents };
  rebuilding: boolean;
  /** The next payday's morning bills, paid from this pay's money (not a Steady account's: its Buffer counts them). */
  earlyRows: BillTracker['next']['early'];
  early: Cents;
  /** Others' money here for a later pay's shared bill (`keptAhead`). */
  keep: ReturnType<typeof keptAhead>;
  /**
   * What's left after this pay's bills from the account's own money, without others' money still to come for a shared bill
   * (`t.waiting`); payday's deposit not in yet is your own (`t.pending`), so it counts. $0 or more: it pays every bill until
   * theirs comes, so their part isn't flagged short (`sharedBills.ts`).
   */
  ownLeft: Cents;
  spareAmt: Cents;
  overAsideMax: boolean;
  asideHeld: Cents;
  short: boolean;
  pot?: ReturnType<typeof potBuffer>;
  bufferFor?: NonNullable<ReturnType<typeof potBuffer>>['lowest'];
  bufferShort?: Cents;
  bufferShown?: Cents;
  morningShort?: Cents;
  label: StandingLabel;
  amount: Cents;
  /** The tile's short note: "after envelopes", "for 18 Dec", "toward 18 Dec". */
  tileNote: string;
  /** Spare that stays for the next pay (an account that tops up: its next payday sends that much less). */
  spareNext: boolean;
}

export function accountStanding(budget: Budget, accountId: string, today: ISODate = todayISO()): Standing {
  const t = billTracker(budget, accountId, today);
  const gasHeld = envelopeHeld(budget, accountId, today);
  const afterReserved = t.spare - gasHeld;
  const moveOut = t.toMove.reduce((s, m) => s + m.amount, 0);
  // A steady account (e.g. rent) builds a buffer for pays with an extra week; what's left isn't spare.
  // Money put aside here (a car fund: WOF, tyres) builds up until it's needed; it isn't spare either —
  // unless every set-aside has a max (Haircut $60) and the account is already over it.
  const aside = hasSetAsides(budget, accountId);
  const steady = !aside && keepsBuffer(budget, accountId);
  const names = aside ? asideNames(budget, accountId) : '';
  // Below its max after money was spent on it (Haircut $0 the day it's paid): building back up, a pay at a time.
  const caps = aside ? asideMaxes(budget, accountId, today) : undefined;
  const maxAside = caps?.now, rebuilding = !!caps && caps.now < caps.full;
  // The next payday's bills come out that morning, before its pay is in, so what's left pays them first, like this
  // pay's (a Steady account's Buffer counts them itself). Counted as spare, a payday's internet bill read as money to move out.
  const earlyRows = steady ? [] : t.next.early;
  const early = earlyRows.reduce((s, r) => s + r.amount, 0);
  // Others' money here for a later pay's shared bill is theirs for it, not spare (a Steady account's Buffer counts it itself).
  const keep = keptAhead(steady ? [] : t.ahead, afterReserved - early);
  const spareAmt = Math.max(0, afterReserved - early - keep.kept);
  const ownLeft = afterReserved - early - keep.kept - t.waiting;
  const overAsideMax = maxAside !== undefined && spareAmt > maxAside;
  const asideHeld = maxAside !== undefined ? Math.min(spareAmt, maxAside) : spareAmt;
  const short = afterReserved < 0;
  // Steady: "Buffer" is what later pays need of what's left after this pay's bills (and gas), as a running
  // balance (`engine/balances/buffer.ts`). More than is left: short by that much, for a later pay.
  const pot = steady && !short ? potBuffer(budget, accountId, t.period, spareAmt, BUFFER_PAYS, today) : undefined;
  const bufferFor = pot && pot.buffer > 0 ? pot.lowest : undefined;
  const bufferShort = pot && pot.free < 0 ? -pot.free : undefined;
  const bufferShown = bufferFor && bufferShort === undefined ? pot!.buffer : undefined;
  const morningShort = !short && afterReserved < early ? early - afterReserved : undefined;
  const amount = short ? Math.abs(afterReserved)
    : bufferShort !== undefined ? bufferShort
    : morningShort !== undefined ? morningShort
    : overAsideMax ? spareAmt - maxAside!
    : aside && maxAside !== undefined ? asideHeld
    : bufferShown !== undefined ? bufferShown
    : spareAmt;
  const label: StandingLabel = short || bufferShort !== undefined || morningShort !== undefined ? 'Short'
    : overAsideMax ? 'Spare'
    : aside ? 'Put aside'
    : bufferShown !== undefined ? 'Buffer'
    : steady ? 'Ends'
    : 'Spare';
  // An exact account that tops up (Misc bills): what's spare stays for the next pay, whose payday sends that much less.
  // Said on the tile, or a bill moved to the next pay (its money sent already) reads as money to spend.
  const spareNext = label === 'Spare' && t.catchUp && amount > 0;
  const nextDay = fmtShort(t.next.period.start);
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
  return {
    t, gasHeld, afterReserved, moveOut, aside, names, steady, maxAside, caps, rebuilding, earlyRows, early, keep, ownLeft, spareAmt,
    overAsideMax, asideHeld, short, pot, bufferFor, bufferShort, bufferShown, morningShort, label, amount, tileNote, spareNext,
  };
}

