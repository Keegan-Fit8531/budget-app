import { accountMode, keepsBuffer } from './balances/outflows';
import { levelAmount } from './balances/steady';
import { paySplitLocked } from './balances/freeze';
import { topsUp } from './balances/topUps';
import { spareInfo } from './balances/projection';
import { fmtShort } from '../core/dates';
import { debtAdvice } from '../features/debts/logic/advice';
import { fundingAccountId } from '../features/debts/logic/funding';
import { todayISO } from '../core/dates';
import {
  asideLabel, asideMaxSaved, asideSpareNow, envelopeOn, hasEnvelopes, hasSetAsides, isEnvelope, isHeldInAccount, isSetAside, setAsideOn,
} from './setAside';
import { periodContaining, shiftPeriod, upcomingPayPeriod, type Period } from './periods';
import { planFor } from './plan';
import { envelopeHeld } from './envelope';
import type { ISODate } from '../core/dates';
import type { Budget, Cents } from '../core/types';

export interface BalanceChange {
  accountId: string;
  name: string;
  from: Cents;
  to: Cents;
  reason: string;
  /** true when this pay sends more to the account (it was short), false when it's a trim. */
  topUp?: boolean;
}

export interface BalanceResult {
  changes: BalanceChange[];
  /**
   * Accounts whose payday amount is changed as part of balancing: weekly costs on a fixed amount →
   * Level (no ups and downs between 4- and 5-week pays); other fixed bills → This pay's costs.
   */
  toSteady: { accountId: string; name: string; was: 'fixed' | 'exact'; to: 'smooth' | 'exact' }[];
  /** Left after the plan, before and after balancing. */
  before: Cents;
  after: Cents;
  /** Still short after every safe cut (0 when balanced). */
  stillShort: Cents;
  /** Accounts checked for spare money that had none to give, and why. */
  notSpare: { accountId: string; name: string; reason: string }[];
  /** Accounts that can't cover their costs this pay, and by how much. */
  shortAccounts: { accountId: string; name: string; short: Cents }[];
  /** Debt repayments as a share of this pay, before and after. */
  debtRatio: { before: number; after: number };
}

/** Guideline: keep consumer-debt repayments (excluding rent/mortgage) under 20% of take-home pay. */
export const DEBT_RATIO_GUIDE = 0.2;

const dollarsUp = (c: Cents) => Math.ceil(c / 100) * 100;

/**
 * Work out one-pay changes that bring a short pay back to $0 or better, in best-practice order:
 *  0. Top up any account that would run short.
 *  1. Spare money already sitting in an account (balance entered, keeps a payment in reserve), unless its send already counts it.
 *  2. Debt paid above what's needed on 0% / interest-free plans (no interest is saved by paying early).
 *  3. Savings contributions (largest first), even an amount set for this pay — they can catch up next pay.
 *  4. Money put aside for later costs with no date to meet (a WOF, tyres), then envelopes (Food and gas): this pay only.
 * Never cut: rent, bills, weekly transfers, or any debt's required payment.
 */
/** `keep`: accounts with an amount you set yourself this pay; never trimmed or changed (except a top-up if it's short, and savings). */
export function balancePay(input: Budget, period: Period, today: ISODate = todayISO(), keep: Set<string> = new Set()): BalanceResult {
  // Even out first: weekly costs on a fixed amount go up and down between 4- and 5-week pays, so
  // balancing moves those to Level amount (and works everything else out from there).
  // The account's bills: what really comes out of it (money put aside stays in it).
  const items = (id: string) => input.items.filter((i) => i.accountId === id && !isHeldInAccount(i));
  const allWeekly = (id: string) => items(id).length > 0 && items(id).every((i) => i.frequency === 'weekly');
  const usable = (a: Budget['accounts'][number]) => !a.archived && a.kind === 'bank' && a.id !== input.settings.payAccountId
    && input.overrides?.[period.start]?.[a.id] === undefined && !(input.savings ?? []).some((g) => g.accountId === a.id)
    && !(input.debts ?? []).some((d) => d.accountId === a.id);
  const toSteady: BalanceResult['toSteady'] = [
    // Weekly costs on a fixed amount go short in 5-week pays: move them to Level amount.
    // Leave "This pay's costs" alone if you chose it in account settings.
    ...input.accounts.filter((a) => usable(a) && accountMode(input, a.id) === 'fixed' && allWeekly(a.id))
      .map((a) => ({ accountId: a.id, name: a.name, was: 'fixed' as const, to: 'smooth' as const })),
    // Accounts with bills on set dates (even with a weekly cost among them, e.g. a bills account), or
    // money put aside / envelopes, go to Exact: payday follows them rather than a fixed amount.
    ...input.accounts.filter((a) => usable(a) && accountMode(input, a.id) === 'fixed'
      && (items(a.id).length > 0 || hasSetAsides(input, a.id) || hasEnvelopes(input, a.id)) && !allWeekly(a.id))
      .map((a) => ({ accountId: a.id, name: a.name, was: 'fixed' as const, to: 'exact' as const })),
  ];
  const b = toSteady.length ? structuredClone(input) : input;
  for (const t of toSteady) {
    const l = b.split.find((x) => x.accountId === t.accountId);
    if (l) { l.mode = t.to; delete l.auto; } else b.split.push({ accountId: t.accountId, amount: 0, mode: t.to });
  }
  const plan = planFor(b, period, today);
  const debts = b.debts ?? [];
  const debtIds = new Set(debts.map((d) => d.accountId));
  const funded = (id: string) => plan.accounts.find((a) => a.account.id === id)?.funded ?? 0;
  const debtPaid = (changes: BalanceChange[]) => [...debtIds].reduce((t, id) => t + (changes.find((c) => c.accountId === id)?.to ?? funded(id)), 0);
  const ratio = (paid: Cents) => (plan.pay > 0 ? paid / plan.pay : 0);

  // A pay payday has split: a top-up set since (above what payday sent) is a transfer you make, so a balance
  // entered after payday doesn't show it until you do. It counts here, or each Re-balance added the same short again.
  const locked = paySplitLocked(b, period, today);
  const unseen = (id: string) => {
    const sent = b.splitSent?.[period.start]?.[id];
    const asOf = b.balances?.[id]?.asOf;
    return locked && sent !== undefined && asOf !== undefined && asOf >= period.start ? Math.max(0, funded(id) - sent) : 0;
  };
  // Accounts that would run short this pay (not debts: their "due" is handled by recommendations).
  const shortAccounts = plan.accounts
    .filter((a) => a.account.id !== b.settings.payAccountId && !debtIds.has(a.account.id) && a.diff !== null && -a.diff > unseen(a.account.id))
    .map((a) => ({ accountId: a.account.id, name: a.account.name, short: -(a.diff ?? 0) - unseen(a.account.id) }));

  const changes: BalanceChange[] = [];
  const notSpare: BalanceResult['notSpare'] = [];
  // An account's rounding (e.g. $50 for the wedding fund), so its amounts are easy to track.
  const step = (id: string) => b.accounts.find((a) => a.id === id)?.round || 0;
  // 0. Top up short accounts first — their costs are real (e.g. a Wednesday transfer before payday).
  let topUps = 0;
  for (const s of shortAccounts) {
    const from = funded(s.accountId);
    const st = step(s.accountId);
    const to = st ? Math.ceil((from + s.short) / st) * st : from + s.short;
    const onlyAside = !b.items.some((i) => i.accountId === s.accountId && !isHeldInAccount(i));
    changes.push({ accountId: s.accountId, name: s.name, from, to, topUp: true,
      reason: onlyAside ? `Needs ${fmt(s.short)} more to put aside what's planned for ${asideNames(b, s.accountId)}.` : `Needs ${fmt(s.short)} more to cover its costs before next payday.` });
    topUps += to - from;
  }
  let short = topUps - plan.leftover;
  const protectedIds = new Set(shortAccounts.map((s) => s.accountId));
  /** `evenIfSet`: savings, which give way even when you set their amount for this pay. */
  const cut = (accountId: string, name: string, amount: Cents, reason: string, evenIfSet = false) => {
    if (short <= 0 || amount <= 0 || protectedIds.has(accountId) || (keep.has(accountId) && !evenIfSet)) return;
    const from = funded(accountId);
    let take = Math.min(amount, dollarsUp(short), from);
    // Rounded account: what's still sent rounds down, so a little more may be trimmed than needed.
    const st = step(accountId);
    if (st) take = Math.min(amount, from, from - Math.floor((from - short) / st) * st);
    if (take <= 0) return;
    changes.push({ accountId, name, from, to: from - take, reason });
    short -= take;
  };

  if (short > 0) {
    // 1. Spare money already in an account (balance entered): send less to it this pay.
    const savingGroupIds = new Set(b.groups.filter((g) => g.bucket === 'savings').map((g) => g.id));
    for (const a of plan.accounts) {
      const id = a.account.id;
      if (id === b.settings.payAccountId || debtIds.has(id) || a.account.kind !== 'bank' || savingGroupIds.has(a.account.groupId)) continue;
      if (!b.items.some((i) => i.accountId === id)) continue;
      const name = a.account.name;
      // What's built up in a car fund (a WOF, tyres) is waiting for those costs — unless every
      // set-aside has a max (Haircut $60) and the account is already over it: the excess is spare,
      // and this pay's send can be trimmed when there's still a send to trim.
      if (hasSetAsides(b, id)) {
        const maxAside = asideMaxSaved(b, id, today);
        if (maxAside === undefined) {
          notSpare.push({ accountId: id, name, reason: `Its balance is money put aside for ${asideNames(b, id)}, so none of it is spare.` });
          continue;
        }
        // Exact (tops up), Steady and Build up already send less by what's in it: trimmed again, it ends short.
        if (topsUp(b, id) || keepsBuffer(b, id)) {
          notSpare.push({ accountId: id, name, reason: 'What’s left in it already lowers what payday sends it.' });
          continue;
        }
        const spareNow = asideSpareNow(b, id, today);
        if (spareNow === undefined) {
          notSpare.push({ accountId: id, name, reason: 'No balance entered in Accounts, so the app can\u2019t tell if it has spare money.' });
          continue;
        }
        const excess = Math.max(0, spareNow - maxAside);
        if (excess <= 0) {
          notSpare.push({ accountId: id, name, reason: `Put aside for ${asideNames(b, id)} is at its max (${fmt(maxAside)}), so none of it is spare.` });
          continue;
        }
        if (funded(id) > 0) {
          cut(id, name, excess,
            `${asideNames(b, id)} is at its max (${fmt(maxAside)}); the rest after bills is spare.`);
        }
        continue;
      }
      const info = spareInfo(b, id, period, 12, today);
      if (!info) { notSpare.push({ accountId: id, name, reason: 'No balance entered in Accounts, so the app can\u2019t tell if it has spare money.' }); continue; }
      if (protectedIds.has(id)) { notSpare.push({ accountId: id, name, reason: 'It\u2019s short this pay, so it was topped up instead.' }); continue; }
      // Envelope money (unspent now, and what each later payday funds) is spoken for: spareInfo takes it off.
      const heldEnv = envelopeHeld(b, id, today);
      const spare = info.spare;
      if (spare <= 0) {
        if (heldEnv > 0) {
          notSpare.push({ accountId: id, name, reason: `What's left covers what's still budgeted in its envelopes (e.g. Gas this pay) — leftover when each resets is yours.` });
          continue;
        }
        // Steady accounts (e.g. rent) build a buffer for pays with an extra week: that money is spoken for.
        if (keepsBuffer(b, id)) { notSpare.push({ accountId: id, name, reason: `Its balance is the buffer for pays with an extra week (e.g. 5 rent Mondays). Over the next 12 pays it drops to ${fmt(info.low)} (${fmtShort(info.lowAt)}), so none of it is spare.` }); continue; }
        notSpare.push({ accountId: id, name, reason: `Its lowest point over the next 12 pays is ${fmt(info.low)} (${fmtShort(info.lowAt)}), which isn't more than the ${fmt(info.reserve)} it keeps in reserve.` });
        continue;
      }
      if (spare > 0) {
        cut(id, a.account.name, spare,
          `Already has more in it than it needs: even sending less this pay, it keeps at least one payment spare over the next 12 pays.`);
      }
    }
    // 2. Debt overpayments with no interest benefit.
    for (const d of debts) {
      if (d.payroll) continue; // taken from salary, nothing to trim
      const adv = debtAdvice(b, d, period);
      const interestFree = d.rules === 'gem' || d.kind === 'bnpl' || !d.rate;
      // What this pay sends the debt is on its own card. A debt held in another account (Gem in Misc bills)
      // has its money in that account's send, which also pays that account's own bills: never compare that.
      const extra = funded(d.accountId) - adv.recommended;
      // Trim the account that actually holds the money (Misc bills when Gem stores payment there).
      const fundId = fundingAccountId(d);
      if (interestFree && extra > 0) {
        cut(fundId, d.name, extra,
          `Paying more than ${fmt(adv.recommended)} saves no interest: ${d.rules === 'gem' ? 'every Gem plan still clears before it expires' : 'it’s interest-free'}.`);
      }
    }
    // 3. Savings contributions, largest first (not debts).
    const savingGroups = new Set(b.groups.filter((g) => g.bucket === 'savings').map((g) => g.id));
    const savers = plan.accounts
      .filter((a) => a.account.id !== b.settings.payAccountId && !debtIds.has(a.account.id) && savingGroups.has(a.account.groupId) && a.funded > 0)
      .sort((x, y) => y.funded - x.funded);
    // Before Food and gas or bills are trimmed, even an amount set for this pay (Put it to work's extra): the
    // owner wants savings to give way when the pay is short. What was set comes back once the pay covers it.
    for (const a of savers) {
      const set = keep.has(a.account.id);
      cut(a.account.id, a.account.name, a.funded, set ? `Less than the ${fmt(a.funded)} set for this pay: savings give way first when a pay is short.`
        : 'Saved a bit less this pay only. It can catch up next pay.', true);
    }
    // 4. Money put aside for later costs (a WOF, tyres): there's no date to meet, so it can wait a pay.
    //    Only what's put aside is paused; bills paid from the same account still get their money.
    for (const a of plan.accounts) {
      if (a.account.id === b.settings.payAccountId) continue; // pay lands there: nothing is sent to it to trim
      const aside = Math.min(a.funded, setAsideOn(b, a.account.id, period.start) + envelopeOn(b, a.account.id, period.start));
      const label = hasSetAsides(b, a.account.id) ? asideNames(b, a.account.id)
        : b.items.filter((i) => i.accountId === a.account.id && isEnvelope(i)).map((i) => i.name).join(' and ') || 'envelopes';
      cut(a.account.id, a.account.name, aside, `Puts aside less for ${label} this pay only (there's no date to meet). Back to the usual amount next pay.`);
    }
  }

  // 5. With money left over: put a little aside in Steady accounts for the next 5-week pay, so later pays
  //    all stay at the usual amount (instead of that pay going up). Never trims anything else for this.
  let spare = plan.leftover + changes.reduce((t, c) => t + (c.from - c.to), 0);
  for (const a of plan.accounts) {
    if (spare <= 0) break;
    const id = a.account.id;
    if (id === b.settings.payAccountId || accountMode(b, id) !== 'smooth' || changes.some((c) => c.accountId === id) || keep.has(id)) continue;
    if (!allWeekly(id)) continue;
    const level = levelAmount(b, id, period, today);
    if (level === undefined || level <= a.funded) continue;
    const add = Math.min(level - a.funded, Math.floor(spare / 100) * 100);
    if (add <= 0) continue;
    changes.push({ accountId: id, name: a.account.name, from: a.funded, to: a.funded + add, topUp: true,
      reason: `Puts ${fmt(add)} aside for the next 5-week pay, so every pay after this stays at the usual amount.` });
    spare -= add;
  }

  const net = changes.reduce((t, c) => t + (c.from - c.to), 0); // trims minus top-ups
  return {
    changes,
    toSteady,
    before: plan.leftover,
    after: plan.leftover + net,
    stillShort: Math.max(0, -(plan.leftover + net)),
    shortAccounts,
    notSpare,
    debtRatio: { before: ratio(debtPaid([])), after: ratio(debtPaid(changes)) },
  };
}

/** Apply a result: one-pay adjustments, and any accounts moved to Steady. Returns the previous adjustments. */
export function applyBalance(b: Budget, period: Period, r: BalanceResult): Record<string, Cents> | undefined {
  const previous = b.overrides?.[period.start] ? { ...b.overrides[period.start] } : undefined;
  b.overrides = b.overrides ?? {};
  const o = { ...(b.overrides[period.start] ?? {}) };
  for (const c of r.changes) o[c.accountId] = c.to;
  b.overrides[period.start] = o;
  for (const t of r.toSteady ?? []) {
    const l = b.split.find((x) => x.accountId === t.accountId);
    if (l) { l.mode = t.to ?? 'smooth'; delete l.auto; } else b.split.push({ accountId: t.accountId, amount: 0, mode: t.to ?? 'smooth' });
  }
  return previous;
}

const fmt = (c: Cents) => `$${(c / 100).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** How many upcoming pays automatic balancing looks after. */
export const AUTO_PAYS = 12;

/**
 * The payday amount balancing always gives an account, whatever you pick: Steady when every bill is a
 * weekly transfer, and never a fixed amount for an account with bills on set dates or money put aside
 * ('not-fixed'). Undefined when the choice is yours (no costs, sent elsewhere, debts and savings goals).
 */
export function balancedMode(b: Budget, accountId: string): 'smooth' | 'not-fixed' | undefined {
  const a = b.accounts.find((x) => x.id === accountId);
  const items = b.items.filter((i) => i.accountId === accountId);
  if (!a || a.archived || a.kind !== 'bank' || a.id === b.settings.payAccountId || !items.length) return undefined;
  if ((b.savings ?? []).some((g) => g.accountId === a.id) || (b.debts ?? []).some((d) => d.accountId === a.id)) return undefined;
  // Weekly bills (money put aside alongside them or not) → Steady. Bills on set dates, or only money put
  // aside (a car fund), are never a fixed amount: payday follows them, so it can't quietly send too little.
  const bills = items.filter((i) => !isHeldInAccount(i));
  return bills.length && bills.every((i) => i.frequency === 'weekly') ? 'smooth' : 'not-fixed';
}

/** "Motor maintenance and WOF": what an account puts aside, for messages. */
export function asideNames(b: Budget, accountId: string): string {
  const names = [...new Set(b.items.filter((i) => i.accountId === accountId && isSetAside(i)).map((i) => asideLabel(i.name)))];
  return names.length <= 1 ? names[0] ?? 'later costs' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The pays automatic balancing covers: the next open pay, then the ones after.
 * From the day after payday that pay is left as it is (already split). Once this payday’s payslip
 * (or pay amount) is in, that pay is locked too — balancing only moves future pays.
 */
export function autoPays(b: Budget, today: ISODate = todayISO()): Period[] {
  const out: Period[] = [];
  let p = upcomingPayPeriod(b, today);
  if (paySplitLocked(b, p, today)) p = shiftPeriod(p, 1, b.settings);
  for (let i = 0; i < AUTO_PAYS; i++) { out.push(p); p = shiftPeriod(p, 1, b.settings); }
  return out;
}

/** Undo what automatic balancing set for a pay (anything you've changed since is kept). */
export function clearAuto(b: Budget, start: ISODate): void {
  const mine = b.autoBalanced?.[start];
  if (!mine) return;
  const o = { ...(b.overrides?.[start] ?? {}) };
  for (const [id, x] of Object.entries(mine)) {
    if (o[id] !== x.to) continue; // you changed it since: yours now
    if (x.prev === null) delete o[id]; else o[id] = x.prev;
  }
  b.overrides = b.overrides ?? {};
  if (Object.keys(o).length) b.overrides[start] = o; else delete b.overrides[start];
  delete b.autoBalanced![start];
}

/**
 * Undo what automatic balancing set for upcoming pays that no longer exist. When the payday day or a
 * weekend rule changes, pays start on other dates, and what was worked out for the old dates would
 * otherwise sit there unused (and come back, out of date, if the payday were ever set back). Amounts
 * you set yourself, and anything kept for a pay that has already started, are left as they are.
 */
export function clearOrphanAuto(b: Budget, today: ISODate = todayISO()): void {
  for (const start of Object.keys(b.autoBalanced ?? {})) {
    if (start > today && periodContaining(start, b.settings).start !== start) clearAuto(b, start);
  }
}

/**
 * Balance every upcoming pay, in order, from scratch: what it set last time is undone first, so a pay
 * that no longer needs a trim gets its normal amount back. Changes you made yourself are built on.
 * Same inputs give the same result, so it's safe to run after every change.
 */
export function autoBalance(b: Budget, today: ISODate = todayISO()): Budget {
  b.autoBalanced = b.autoBalanced ?? {};
  clearOrphanAuto(b, today);
  for (const p of autoPays(b, today)) {
    clearAuto(b, p.start);
    // Whatever is still adjusted now is yours: balancing builds around it.
    const r = balancePay(b, p, today, new Set(Object.keys(b.overrides?.[p.start] ?? {})));
    if (!r.changes.length && !r.toSteady.length) continue;
    const before = b.overrides?.[p.start] ?? {};
    const mine: NonNullable<Budget['autoBalanced']>[string] = {};
    for (const c of r.changes) mine[c.accountId] = { prev: before[c.accountId] ?? null, to: c.to, reason: c.reason };
    applyBalance(b, p, r);
    if (Object.keys(mine).length) b.autoBalanced[p.start] = mine;
  }
  return b;
}
