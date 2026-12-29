import { addDays, dateInMonth, diffDays, fmtShort, ordinal, todayISO, WEEKDAY_NAMES, weekday, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import { itemDates } from '../../../engine/occurrences';
import { monthIndex, periodContaining } from '../../../engine/periods';
import { billTracker } from '../../../engine/balances/billTracker';
import { bankFed, businessDay, checkKey, leftToSend, matchBills, outflowId, sameAmount, timesOver, type BillMatch } from '../../../engine/billMatch';
import type { BillRow } from '../../../engine/balances/billTracker';
import type { Budget, Cents, Item, Txn } from '../../../core/types';
import { setHeld } from '../../debts/logic/held/held';
import { realStart } from './newBill';

// The bill check: after a bank sync, what the bank shows about your bills that the plan should know.
// Bills that come out on a different day (Skinny on the 19th, not the 17th) or for a different amount (or
// several times it: a shared bill), bills paid on another account's card whose money hasn't been moved back yet,
// bills not seen at all, and a debt payment held here (Gem Visa in Misc bills) that the bank shows paid from
// another account: was that it?

export type CheckKind = 'day' | 'amount' | 'move' | 'late' | 'held';

export interface BillCheck {
  /** Kept in `budget.billChecks` when you say no (or that it's fine). */
  key: string;
  kind: CheckKind;
  accountId: string;
  itemId: string;
  title: string;
  detail: string;
  /** What the bank showed, most recent last. */
  seen: { date: ISODate; amount: Cents; where: string }[];
  /** The change, made on a copy of the budget inside `update()`, and what its button says. */
  apply?: { label: string; run: (b: Budget) => void };
  /** What "no" says (none: there's no plain no, only `apply` or an `asks`). Answering keeps `key` in `budget.billChecks`. */
  skip?: string;
  /** Another answer that changes something, but isn't the likely one: "No, it was an extra payment". */
  also?: { label: string; run: (b: Budget) => void };
  /** Answers that need an amount (what was or will be sent), each with its starting figure. */
  asks?: Ask[];
  /**
   * Opens the cost's editor instead of answering here: "Change its date" for a bill not seen (`checkDate`), or
   * "Yes, it's shared" (`shared`: the whole bill as its amount, and a line for each other part). `main`: the likely answer, first.
   */
  edit?: { label: string; main?: boolean; checkDate?: boolean; shared?: WholeBill };
}

export interface Ask { label: string; prompt: string; initial: Cents; run: (b: Budget, amount: Cents) => void }

/** What a bill has come out at, a whole number of times its plan. */
export interface WholeBill { amount: Cents; times: number }


/** How far back to look for a bill's usual day and amount. */
const LOOK_BACK = 130;

const paidMatches = (ms: BillMatch[]) => ms.filter((m) => (m.how === 'direct' || m.how === 'card') && m.txn);

/** A bill's usual day, when the bank shows it on another day (at least twice, and all but once). */
export function usualShift(ms: BillMatch[]): { days: number; agree: number } | undefined {
  // Not dates paid together in one payment (Kindergarten's $60 for two weeks): that day isn't the bill's.
  const done = paidMatches(ms).filter((m) => !m.dates).slice(-4);
  if (done.length < 2) return undefined;
  const agrees = (m: BillMatch, k: number) => {
    const want = addDays(m.outflow.date, k);
    return m.txn!.date === want || m.txn!.date === businessDay(want);
  };
  const count = (k: number) => done.filter((m) => agrees(m, k)).length;
  let best: { days: number; agree: number } | undefined;
  for (const k of new Set(done.map((m) => diffDays(m.outflow.date, m.txn!.date)))) {
    if (k === 0) continue;
    const c = count(k);
    if (!best || c > best.agree || (c === best.agree && Math.abs(k) < Math.abs(best.days))) best = { days: k, agree: c };
  }
  if (!best || best.agree < 2 || best.agree < done.length - 1 || best.agree <= count(0)) return undefined;
  return best;
}

/** A bill's amount now, when its last two payments were the same and not what the plan says. */
export function usualAmount(item: Pick<Item, 'amount'>, ms: BillMatch[]): Cents | undefined {
  const last = paidMatches(ms).filter((m) => !m.shared).slice(-2).map((m) => -m.txn!.amount);
  if (last.length < 2 || !sameAmount(last[0], last[1]) || Math.abs(last[1] - item.amount) < 100) return undefined;
  return Math.min(last[1], item.amount) / Math.max(last[1], item.amount) >= 0.75 ? last[1] : undefined;
}

/**
 * A bill whose last two payments, each for one date, were the same whole number of times its plan (a $45 streaming
 * bill each month, planned at your $15 share): you pay the whole of a shared bill and others pay you back, or it's
 * gone up. Not several dates paid at once (Kindergarten's $60 for two $30 weeks): per date, that's the plan.
 */
export function wholeBill(item: Pick<Item, 'amount' | 'paidBack'>, ms: BillMatch[]): WholeBill | undefined {
  if (item.paidBack?.length) return undefined;
  // Each payment once, as what it paid per date. Not one paid with other bills (Tower: car + contents).
  const per = new Map<Txn, Cents>();
  for (const m of paidMatches(ms)) if (!m.shared || m.dates) per.set(m.txn!, Math.round(-m.txn!.amount / (m.dates ?? 1)));
  const last = [...per].sort(([x], [y]) => x.date.localeCompare(y.date)).slice(-2).map(([, c]) => c);
  if (last.length < 2 || !sameAmount(last[0], last[1])) return undefined;
  const times = timesOver(last[1], item.amount);
  return times >= 2 ? { amount: last[1], times } : undefined;
}

/**
 * A cost's start moved to the day the bank shows: `days` after its `last` date. A monthly bill goes by the day of the
 * month: 28 Nov + 7 is the 5th, but its start on 28 Jan + 7 is the 4th, so "Change to the 5th" would set the 4th.
 */
function movedStart(item: Item, last: ISODate, days: number): ISODate {
  const to = addDays(item.start, days);
  if (item.frequency !== 'monthly') return to;
  const [y, m] = monthIndex(to), day = Number(addDays(last, days).slice(8, 10));
  const off = (d: ISODate) => Math.abs(diffDays(d, to));
  return [m - 1, m, m + 1].map((k) => dateInMonth(y, k, day)).reduce((best, d) => (off(d) < off(best) ? d : best));
}

/**
 * A suggested change to a cost, for the answer kept as `key`. What it was is kept beside the answer
 * (`was|<key>|<before>|<after>`), so Undo (`putBack`) can put it back.
 */
const changeCost = (key: string, id: string, change: Partial<Pick<Item, 'start' | 'amount'>>, today: ISODate) => (b: Budget): void => {
  const item = b.items.find((i) => i.id === id);
  if (!item) return;
  const [field, to] = Object.entries(change)[0] as ['start' | 'amount', string | number];
  const others = Object.entries(b.billChecks ?? {}).filter(([k]) => !k.startsWith(`was|${key}|`));
  b.billChecks = { ...Object.fromEntries(others), [`was|${key}|${item[field]}|${to}`]: today };
  Object.assign(item, change);
};

/** Takes back the answer kept as `key` and the change it made, unless the cost has been changed again since. */
const putBack = (key: string, id: string, field: 'start' | 'amount') => (b: Budget): void => {
  const was = Object.keys(b.billChecks ?? {}).find((k) => k.startsWith(`was|${key}|`));
  const item = b.items.find((i) => i.id === id);
  const [before, after] = was?.slice(`was|${key}|`.length).split('|') ?? [];
  if (item && was && String(item[field]) === after) Object.assign(item, { [field]: field === 'amount' ? Number(before) : before });
  b.billChecks = Object.fromEntries(Object.entries(b.billChecks ?? {}).filter(([k]) => k !== key && k !== was));
};

const dayWord = (item: Item, date: ISODate) => (item.frequency === 'monthly' ? `the ${ordinal(Number(date.slice(8, 10)))}` : `${WEEKDAY_NAMES[weekday(date)]}s`);

/** Everything the bill check would ask about now, across bank-connected accounts. Answered ones are left out. */
export function billChecks(b: Budget, today: ISODate = todayISO()): BillCheck[] {
  const out: BillCheck[] = [];
  const name = (id?: string) => b.accounts.find((a) => a.id === id)?.name ?? 'another account';
  const answered = (key: string) => !!b.billChecks?.[key];
  for (const acc of b.accounts) {
    if (acc.kind !== 'bank' || acc.archived || !bankFed(b, acc.id) || !b.balances?.[acc.id]) continue;
    const items = b.items.filter((i) => i.accountId === acc.id && !i.setAside && !i.envelope && (!i.end || i.end >= today));
    const history = matchBills(b, acc.id, addDays(today, -LOOK_BACK), today, today);
    const where = (m: BillMatch) => (m.how === 'card' ? `${name(m.from)} card` : acc.name);

    for (const item of items) {
      if (!['weekly', 'fortnightly', 'monthly'].includes(item.frequency)) continue;
      const ms = history.filter((m) => m.outflow.itemId === item.id);
      const seen = paidMatches(ms).slice(-4).map((m) => ({ date: m.txn!.date, amount: -m.txn!.amount, where: where(m) }));

      const early = realStart(b, item, today);
      if (early) {
        const key = checkKey('day', item.id, early.start), then = dayWord(item, early.start);
        const p = periodContaining(item.start, b.settings), q = periodContaining(early.start, b.settings);
        const pays = p.start === q.start ? '' : q.start > p.start ? ', so the next pay covers it' : `, so the pay from ${fmtShort(q.start)} covers it`;
        if (!answered(key)) out.push({
          key, kind: 'day', accountId: acc.id, itemId: item.id,
          seen: early.seen.map(({ txn, accountId }) => ({ date: txn.date, amount: -txn.amount, where: accountId === acc.id ? acc.name : `${name(accountId)} card` })),
          title: `${item.name} comes out on ${then}`,
          detail: `It's set to start on ${fmtShort(item.start)}, but the bank already showed it on ${fmtShort(early.seen[early.seen.length - 1].txn.date)}. The next one would be ${fmtShort(early.start)}${pays}.`,
          apply: { label: `Change to ${then}`, run: changeCost(key, item.id, { start: early.start }, today) },
          skip: `Keep ${fmtShort(item.start)}`,
        });
      }

      const shift = usualShift(ms);
      if (shift) {
        const last = paidMatches(ms).slice(-1)[0];
        const now = dayWord(item, last.outflow.date), then = dayWord(item, addDays(last.outflow.date, shift.days));
        const start = movedStart(item, last.outflow.date, shift.days);
        const key = checkKey('day', item.id, start);
        const next = itemDates(item, today, addDays(today, 62), b.settings)[0];
        let detail = `It's set for ${now}, but the bank showed it ${shift.days > 0 ? 'later' : 'earlier'}, on ${then}, ${shift.agree} of the last ${Math.min(4, seen.length)} times.`;
        if (next) {
          const moved = addDays(next, shift.days);
          const p = periodContaining(next, b.settings), q = periodContaining(moved, b.settings);
          if (p.start !== q.start) {
            detail += ` The next one would move from ${fmtShort(next)} to ${fmtShort(moved)}, ${q.start > p.start ? `after payday on ${fmtShort(q.start)}, so the next pay covers it` : `before payday on ${fmtShort(p.start)}, so this pay covers it`}.`;
          }
        }
        if (!answered(key)) out.push({
          key, kind: 'day', accountId: acc.id, itemId: item.id, seen,
          title: `${item.name} comes out on ${then}`, detail,
          apply: { label: `Change to ${then}`, run: changeCost(key, item.id, { start }, today) },
          skip: `Keep ${now}`,
        });
      }

      const amount = usualAmount(item, ms);
      if (amount !== undefined) {
        const key = checkKey('amount', item.id, amount);
        if (!answered(key)) out.push({
          key, kind: 'amount', accountId: acc.id, itemId: item.id, seen,
          title: `${item.name} is now ${cash(amount)}`,
          detail: `It's planned at ${cash(item.amount)}, but the last two payments were ${cash(amount)}.`,
          apply: { label: `Change to ${cash(amount)}`, run: changeCost(key, item.id, { amount }, today) },
          skip: `Keep ${cash(item.amount)}`,
        });
      }

      // Until it's answered, its payments read as several dates paid at once, so the next one shows paid ahead.
      const whole = wholeBill(item, ms);
      if (whole) {
        const key = checkKey('shared', item.id, whole.amount);
        if (!answered(key)) out.push({
          key, kind: 'amount', accountId: acc.id, itemId: item.id, seen,
          title: `Is ${item.name} shared?`,
          detail: `It's planned at ${cash(item.amount)}, but the last two came out at ${cash(whole.amount)}, ${whole.times} times as much. If you pay the whole bill and others pay you back their part, say who: their money then counts as coming in for it.`,
          edit: { label: 'Yes, it’s shared', main: true, shared: whole },
          apply: { label: `No, it’s now ${cash(whole.amount)}`, run: changeCost(key, item.id, { amount: whole.amount }, today) },
          skip: `Keep ${cash(item.amount)}`,
        });
      }
    }

    // This pay: debt payments held here that the bank shows paid from another account, bills paid on
    // another card whose money is still here, and bills the bank hasn't shown.
    const t = billTracker(b, acc.id, today);
    const byKey = (rows: BillRow[], key: (r: BillRow) => string) => {
      const m = new Map<string, BillRow[]>();
      for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
      return m;
    };
    for (const r of t.rows) {
      if (!r.debtId || r.match?.how !== 'card' || !r.match.txn || !r.match.from) continue;
      const { debtId, date, name: debt } = r, key = checkKey('held', debtId, date);
      if (answered(key)) continue;
      const { txn, from, outflow } = r.match;
      const total = outflow.amount, there = name(from), part = leftToSend(b, r.match) > 0;
      // Not it: the payment from the other account isn't matched to this one again ('unpaid'), so what's held here
      // stays to come, unless this account's own payment is seen (or you say it's 'paid').
      const notIt = (d: Budget, amount: Cents, why?: 'paid' | 'extra') => {
        d.billChecks = { ...(d.billChecks ?? {}), [checkKey('unpaid', debtId, date)]: today, ...(why ? { [checkKey(why, debtId, date)]: today } : {}) };
        if (amount !== total) setHeld(d, debtId, date, amount);
      };
      out.push({
        key, kind: 'held', accountId: acc.id, itemId: debtId,
        seen: [{ date: txn.date, amount: -txn.amount, where: there }],
        title: `Was ${debt}'s ${cash(total)} paid from ${there}?`,
        detail: `${acc.name} keeps ${cash(total)} for ${debt}'s ${fmtShort(date)} payment. The bank shows ${cash(-txn.amount)} paid to ${debt} from ${there} on ${fmtShort(txn.date)}, so for now ${part ? 'only that much of it is counted as paid' : "that's counted as paying it"}.`,
        also: { label: 'No, it was an extra payment', run: (d) => notIt(d, total, 'extra') },
        asks: [
          { label: `No, ${acc.name} paid it`, prompt: `How much did ${acc.name} pay ${debt}?`, initial: total, run: (d, amount) => notIt(d, amount, 'paid') },
          { label: `No, ${acc.name} will pay it`, prompt: `How much will ${acc.name} pay ${debt}?`, initial: total, run: (d, amount) => notIt(d, amount) },
        ],
        skip: 'Yes, that paid it',
      });
    }
    // Paid part of a held debt's payment from here ($150 of Gem's $315): is the rest still to send?
    for (const r of t.rows) {
      if (!r.rest || !r.debtId) continue;
      const key = checkKey('rest', r.debtId, r.date);
      if (answered(key)) continue;
      const { of, sent, txn } = r.rest;
      const debtId = r.debtId, date = r.date;
      out.push({
        key, kind: 'held', accountId: acc.id, itemId: debtId,
        seen: [{ date: txn.date, amount: -txn.amount, where: acc.name }],
        title: `Is the rest of ${r.name}'s payment still to send?`,
        detail: `${acc.name} kept ${cash(of)} for ${r.name}'s ${fmtShort(date)} payment and paid ${cash(sent)} on ${fmtShort(txn.date)}. The other ${cash(r.amount)} is counted as still to come.`,
        apply: { label: `No, ${cash(sent)} was all`, run: (d) => setHeld(d, debtId, date, sent) },
        asks: [{ label: 'Yes, more to send', prompt: `How much more will ${acc.name} send ${r.name}?`, initial: r.amount, run: (d, amount) => setHeld(d, debtId, date, sent + amount) }],
      });
    }
    for (const [key, ms] of byKey(t.toMove.map((m) => m.row), (r) => checkKey('move', outflowId(r), r.date))) {
      const moves = t.toMove.filter((m) => ms.includes(m.row));
      const { row, to } = moves[0];
      const txn = row.match!.txn!;
      const amount = moves.reduce((n, m) => n + m.amount, 0);
      out.push({
        key, kind: 'move', accountId: acc.id, itemId: outflowId(row),
        seen: [{ date: txn.date, amount: -txn.amount, where: row.debtId ? name(to) : `${name(to)} card` }],
        title: `Move ${cash(amount)} to ${name(to)}`,
        detail: `${row.name} ${row.debtId ? `was paid from ${name(to)}` : `came out on the ${name(to)} card`} on ${fmtShort(txn.date)}, so its money is still in ${acc.name}. Once the transfer shows in the bank, this clears itself.`,
        skip: `Keep it in ${acc.name}`,
      });
    }
    for (const r of t.rows) {
      const id = r.itemId;
      if (!r.late || !id || r.days > -3) continue;
      out.push({
        key: checkKey('paid', id, r.date), kind: 'late', accountId: acc.id, itemId: id, seen: [],
        title: `${r.name} hasn't come out`,
        detail: `${cash(r.amount)} was due ${fmtShort(r.date)}, but no account shows it yet, so it's still counted as to come out of ${acc.name}. If it's been paid some other way, say so; if it isn't due yet, change its date.`,
        skip: 'It’s been paid',
        // It may be set on the wrong day (or year), not unpaid.
        ...(b.items.some((i) => i.id === id) ? { edit: { label: 'Change its date', checkDate: true } } : {}),
      });
    }
  }
  return out;
}

/** A bill check you've answered, and how to take the answer back (so the question can be asked again). */
export interface Answered { key: string; accountId?: string; title: string; undo: (b: Budget) => void }

/** How far back answers are listed for Undo (a little over one pay). */
const UNDO_DAYS = 40;

/** Your bill check answers from the last few weeks, newest first, each with its Undo. */
export function answeredChecks(b: Budget, today: ISODate = todayISO()): Answered[] {
  const since = addDays(today, -UNDO_DAYS);
  const acc = (id?: string) => b.accounts.find((a) => a.id === id);
  const named = (id: string) => b.items.find((i) => i.id === id)?.name ?? b.debts?.find((d) => d.id === id)?.name ?? id;
  const out: (Answered & { on: ISODate })[] = [];
  for (const [key, on] of Object.entries(b.billChecks ?? {})) {
    if (on < since) continue;
    const [kind, id, v] = key.split('|');
    const drop = (keys: string[]) => (d: Budget) => {
      d.billChecks = Object.fromEntries(Object.entries(d.billChecks ?? {}).filter(([k]) => !keys.includes(k)));
    };
    const item = b.items.find((i) => i.id === id);
    if (kind === 'held' || kind === 'rest') {
      const debt = b.debts?.find((d) => d.id === id);
      const unpaid = checkKey('unpaid', id, v), paid = checkKey('paid', id, v), extra = checkKey('extra', id, v);
      const set = debt?.heldPay?.[v];
      const hold = acc(debt?.holdAccountId)?.name ?? 'its account';
      const amt = set !== undefined ? ` (${cash(set)})` : '';
      out.push({
        key, on, accountId: debt?.holdAccountId,
        title: kind === 'rest' ? `${named(id)} ${fmtShort(v)}: ${set !== undefined ? `${cash(set)} in all from ${hold}` : 'what was paid'}`
          : b.billChecks?.[paid] ? `${named(id)} ${fmtShort(v)}: paid from ${hold}${amt}`
          : b.billChecks?.[extra] ? `${named(id)} ${fmtShort(v)}: an extra payment from another account`
          : b.billChecks?.[unpaid] ? `${named(id)} ${fmtShort(v)}: still to send from ${hold}${amt}`
          : `${named(id)} ${fmtShort(v)}: paid from another account`,
        // 'extra' never set `heldPay`: one there now is another answer's.
        undo: (d) => { if (kind === 'rest' || !d.billChecks?.[extra]) setHeld(d, id, v); drop(kind === 'rest' ? [key] : [key, unpaid, paid, extra])(d); },
      });
    } else if (kind === 'paid' && b.billChecks?.[checkKey('held', id, v)]) {
      continue; // part of the held answer above ("No, Misc bills paid it"), undone with it
    } else if (kind === 'paid' || kind === 'move') {
      const where = acc(item?.accountId ?? b.debts?.find((d) => d.id === id)?.holdAccountId);
      out.push({
        key, on, accountId: where?.id,
        title: kind === 'paid' ? `${named(id)} ${fmtShort(v)}: you said it's been paid` : `${named(id)} ${fmtShort(v)}: kept in ${where?.name ?? 'its account'}`,
        undo: drop([key]),
      });
    } else if (kind === 'back') {
      // Someone's part of a shared bill you said was sent (`engine/paidBack.ts` → `sentKey`: back|item|date|who).
      const who = key.split('|').slice(3).join('|');
      out.push({ key, on, accountId: item?.accountId, title: `${named(id)} ${fmtShort(v)}: you said ${who} sent their part`, undo: drop([key]) });
    } else if (kind === 'day' || kind === 'amount' || kind === 'shared') {
      const what = kind === 'day' ? 'which day it comes out' : kind === 'amount' ? 'its amount' : "whether it's shared";
      out.push({ key, on, accountId: item?.accountId, title: `${named(id)}: ${what}`, undo: putBack(key, id, kind === 'day' ? 'start' : 'amount') });
    }
  }
  // Newest first; this pay's money (held, paid, moved) before a bill's day or amount.
  const late = (k: string) => (/^(day|amount|shared)\|/.test(k) ? 1 : 0);
  return out.sort((x, y) => y.on.localeCompare(x.on) || late(x.key) - late(y.key)).map((a) => ({ key: a.key, accountId: a.accountId, title: a.title, undo: a.undo }));
}
