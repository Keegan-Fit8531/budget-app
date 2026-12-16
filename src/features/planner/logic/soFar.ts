import { diffDays, todayISO, type ISODate } from '../../../core/dates';
import type { Account, Budget, Cents } from '../../../core/types';
import { periodContaining, type Period } from '../../../engine/periods';
import { accountStanding, type Standing } from '../../accounts/logic/standing';

// The Planner's top card for the pay you're in, once payday has split it: where you stand now, across your accounts.
// Payday's figures (what's left after the plan) can't change any more, so this says what still can.

export interface StandingOf { account: Account; standing: Standing }

/** Money to move into a short account, from one with spare. */
export interface Move { from: Account; amount: Cents }

/** A short account, and the moves that cover it from what's spare elsewhere. */
export interface ShortFix {
  account: Account;
  short: Cents;
  /** "after envelopes", "for 18 Dec": the Accounts tile's note. */
  note: string;
  moves: Move[];
  /** What no account has spare to cover. */
  unmet: Cents;
}

export interface PaySoFar {
  period: Period;
  /** Days until the next payday (payday itself is 0). */
  daysLeft: number;
  /** Each account planned around (its card on Accounts) with a balance to go by. */
  accounts: StandingOf[];
  /** Planned accounts with no balance yet: left out of what's spare. */
  unknown: Account[];
  /** Spare across them, less what's short: Accounts' Spare and Short tiles added up (a Buffer or money put aside isn't spare). */
  spare: Cents;
  /** Bills this pay, every planned account: paid, and still to come before payday (with payday morning's, as Accounts' To come). */
  paid: Cents;
  toCome: Cents;
  /** Each planned account's bills still to come, for the bar. */
  bills: { account: Account; paid: Cents; toCome: Cents }[];
  fixes: ShortFix[];
}

/** Accounts' balance cards: bank accounts planned around (not the pay account, not a savings goal's). */
export function plannedAccounts(b: Budget): Account[] {
  const goals = new Set((b.savings ?? []).map((g) => g.accountId));
  return b.accounts.filter((a) => !a.archived && a.kind === 'bank' && !goals.has(a.id) && a.id !== b.settings.payAccountId);
}

/**
 * Covers each short account (biggest first) from the accounts with Spare (most first), each spare used once.
 * Only Spare: a Buffer is a later pay's money (taken, that pay is short), and money put aside is for its cost.
 */
export function coverShorts(accounts: StandingOf[]): ShortFix[] {
  const left = new Map(accounts.filter((x) => x.standing.label === 'Spare' && x.standing.amount > 0).map((x) => [x.account.id, x.standing.amount]));
  const sources = accounts.filter((x) => left.has(x.account.id)).sort((x, y) => y.standing.amount - x.standing.amount);
  return accounts
    .filter((x) => x.standing.label === 'Short' && x.standing.amount > 0)
    .sort((x, y) => y.standing.amount - x.standing.amount)
    .map(({ account, standing }) => {
      let need = standing.amount;
      const moves: Move[] = [];
      for (const s of sources) {
        const has = left.get(s.account.id) ?? 0;
        if (need <= 0 || has <= 0) continue;
        const amount = Math.min(has, need);
        moves.push({ from: s.account, amount });
        left.set(s.account.id, has - amount);
        need -= amount;
      }
      return { account, short: standing.amount, note: standing.tileNote, moves, unmet: need };
    });
}

export function paySoFar(b: Budget, today: ISODate = todayISO()): PaySoFar {
  const period = periodContaining(today, b.settings);
  const all = plannedAccounts(b).map((account) => ({ account, standing: accountStanding(b, account.id, today) }));
  const accounts = all.filter((x) => x.standing.t.balanceKnown);
  const tile = (x: StandingOf, label: string) => (x.standing.label === label ? x.standing.amount : 0);
  const bills = all.map(({ account, standing: s }) => ({ account, paid: s.t.paid, toCome: s.t.toCome + s.early }));
  return {
    period,
    daysLeft: Math.max(0, diffDays(today, period.nextPayday)),
    accounts,
    unknown: all.filter((x) => !x.standing.t.balanceKnown).map((x) => x.account),
    spare: accounts.reduce((t, x) => t + tile(x, 'Spare') - tile(x, 'Short'), 0),
    paid: bills.reduce((t, x) => t + x.paid, 0),
    toCome: bills.reduce((t, x) => t + x.toCome, 0),
    bills,
    fixes: coverShorts(accounts),
  };
}
