import { addDays, diffDays, todayISO, type ISODate } from '../core/dates';
import { debtPaymentsIn } from '../features/debts/logic/funding';
import type { Budget, Cents, EnvelopeSpan, Item } from '../core/types';
import { asideBought } from './asideBought';
import { convert } from './frequency';
import { type PayRules, periodContaining } from './periods';
import { itemDates } from './occurrences';

// ---------- Money put aside ----------

/** A cost that's put aside each pay and kept in its account until needed (a WOF, tyres), not paid out on a date. */
export const isSetAside = (item: Pick<Item, 'setAside'>): boolean => item.setAside === true;

/** A put-aside cost's name for sentences and labels, without a "set-aside" on the end ("WOF / rego set-aside" → "WOF / rego"). */
export const asideLabel = (name: string): string => name.replace(/[\s-]*set[\s-]?aside$/i, '') || name;

/** Envelope (Gas $200/month, Food $200/week): funded on payday, spent from synced purchases, resets each span. */
export const isEnvelope = (item: Pick<Item, 'envelope'>): boolean => item.envelope !== undefined;

/** Held in the account (put-aside or envelope): not paid out on a scheduled date. */
export const isHeldInAccount = (item: Pick<Item, 'setAside' | 'envelope'>): boolean =>
  isSetAside(item) || isEnvelope(item);

/** What a set-aside puts aside each pay: its average per month (pay is monthly), or the whole amount once. */
export function setAsidePerPay(item: Pick<Item, 'amount' | 'frequency'>): Cents {
  return item.frequency === 'once' ? item.amount : convert(item.amount, item.frequency, 'month');
}

/** The first payday on or after `date`. */
function paydayFrom(date: ISODate, s: PayRules): ISODate {
  const p = periodContaining(date, s);
  return p.start === date ? date : p.nextPayday;
}

/**
 * Spare in an account for put-aside money, without calling depositFor (avoids recursion).
 * Entered balance, less bills still to come this pay. Undefined when no balance is entered.
 */
export function asideSpareNow(b: Budget, accountId: string, today: ISODate = todayISO()): Cents | undefined {
  const entry = b.balances?.[accountId];
  if (!entry || entry.asOf > today) return undefined;
  let bal = entry.amount;
  if (entry.asOf < today) {
    // Roll forward by bills only (deposits would recurse through set-asides).
    bal -= b.items
      .filter((i) => i.accountId === accountId && !isHeldInAccount(i))
      .reduce((t, i) => t + i.amount * itemDates(i, addDays(entry.asOf, 1), addDays(today, -1), b.settings).length, 0);
    bal -= debtPaymentsIn(b, accountId, addDays(entry.asOf, 1), addDays(today, -1)).reduce((t, x) => t + x.amount, 0);
  }
  const period = periodContaining(today, b.settings);
  const toCome = b.items
    .filter((i) => i.accountId === accountId && !isHeldInAccount(i))
    .reduce((t, i) => t + i.amount * itemDates(i, today, period.end, b.settings).filter((d) => d >= today).length, 0)
    + debtPaymentsIn(b, accountId, today, period.end).reduce((t, x) => t + x.amount, 0);
  return Math.max(0, bal - toCome);
}

/** What a payday puts aside in an account: each set-aside from the first payday on or after its start, up to its end. */
export function setAsidesOn(
  b: Budget,
  accountId: string,
  payday: ISODate,
  opts?: { spare?: Cents; today?: ISODate },
): { item: Item; amount: Cents }[] {
  const list = b.items
    .filter((i) => i.accountId === accountId && isSetAside(i) && i.start <= payday && (!i.end || payday <= i.end)
      && (i.frequency !== 'once' || paydayFrom(i.start, b.settings) === payday))
    .map((item) => ({ item, amount: setAsidePerPay(item) }));
  if (!list.some((x) => x.item.maxSaved && x.item.maxSaved > 0)) return list;

  // Cap each maxSaved item so payday stops topping up once spare is at the cap.
  let spare = opts?.spare;
  if (spare === undefined) spare = asideSpareNow(b, accountId, opts?.today ?? todayISO());
  if (spare === undefined) return list; // no balance entered: keep putting aside

  const capped = list.filter((x) => x.item.maxSaved && x.item.maxSaved > 0);
  const uncapped = list.filter((x) => !(x.item.maxSaved && x.item.maxSaved > 0));
  // Attribute current spare to capped items in name order, each up to its max.
  let left = spare;
  const built = new Map<string, Cents>();
  for (const x of [...capped].sort((a, b) => a.item.name.localeCompare(b.item.name))) {
    const take = Math.min(left, asideCap(b, x.item, addDays(payday, -1)));
    built.set(x.item.id, take);
    left -= take;
  }
  return [
    ...capped.map((x) => {
      const have = built.get(x.item.id) ?? 0;
      const room = Math.max(0, x.item.maxSaved! - have);
      return { item: x.item, amount: Math.min(x.amount, room) };
    }),
    ...uncapped,
  ];
}

/** The total a payday puts aside in an account. */
export function setAsideOn(b: Budget, accountId: string, payday: ISODate, opts?: { spare?: Cents; today?: ISODate }): Cents {
  return setAsidesOn(b, accountId, payday, opts).reduce((t, x) => t + x.amount, 0);
}

export function hasSetAsides(b: Pick<Budget, 'items'>, accountId: string): boolean {
  return b.items.some((i) => i.accountId === accountId && isSetAside(i));
}

export function hasEnvelopes(b: Pick<Budget, 'items'>, accountId: string): boolean {
  return b.items.some((i) => i.accountId === accountId && isEnvelope(i));
}

/**
 * Account-level cap for money put aside: the sum of each set-aside's maxSaved, only when every
 * set-aside on the account has a max (e.g. Haircut $60). Undefined when any set-aside is uncapped —
 * those can keep building without a ceiling.
 */
export function asideMaxSaved(b: SpendSource,
  accountId: string, date: ISODate = todayISO()): Cents | undefined {
  const asides = b.items.filter((i) => i.accountId === accountId && isSetAside(i));
  if (!asides.length || !asides.every((i) => i.maxSaved && i.maxSaved > 0)) return undefined;
  return asides.reduce((t, i) => t + asideCap(b, i, date), 0);
}

/** A capped account's put-aside max now (`asideMaxSaved`) and when full (Haircut: $0 the day it's spent, of $60). */
export function asideMaxes(b: Budget, accountId: string, date: ISODate): { now: Cents; full: Cents } | undefined {
  const now = asideMaxSaved(b, accountId, date);
  if (now === undefined) return undefined;
  return { now, full: b.items.reduce((t, i) => t + (i.accountId === accountId && isSetAside(i) ? i.maxSaved ?? 0 : 0), 0) };
}

type SpendSource = Pick<Budget, 'items' | 'accounts' | 'asideSpends' | 'accountTransactions' | 'pendingTransactions' | 'settings'>;
const spendCache = new WeakMap<object, Map<string, ISODate[]>>();

/**
 * The days money was spent on a put-aside cost: its purchases found by shop (`asideBought.ts`: Haircut ←
 * "Smz*Hair" on any card), and money out you said was for it (`budget.asideSpends`, keyed by
 * `envelopeMatch.ts` → `transferKey`: account|amount|description).
 */
function asideSpendDays(b: SpendSource, item: Item): ISODate[] {
  return [...notedSpendDays(b, item.id), ...asideBought(b, item).map((x) => x.txn.date)];
}

function notedSpendDays(b: SpendSource, itemId: string): ISODate[] {
  const said = b.asideSpends;
  if (!said) return [];
  let by = spendCache.get(said);
  if (!by) {
    by = new Map();
    const accounts = new Set(Object.keys(said).map((k) => k.split('|')[0]));
    for (const acc of accounts) {
      for (const t of [...(b.accountTransactions?.[acc] ?? []), ...(b.pendingTransactions?.[acc] ?? [])]) {
        const id = said[`${acc}|${t.amount}|${t.description}`];
        if (id) by.set(id, [...(by.get(id) ?? []), t.date]);
      }
    }
    spendCache.set(said, by);
  }
  return by.get(itemId) ?? [];
}

/**
 * How much of a capped put-aside cost (Haircut, up to $60) can be in its account on `date`: its max, or, after
 * money was spent on it, only what paydays have put aside since ($30 a pay: $0 the day it's spent, $60 two pays
 * later). Without this, the account's spare would count as the Haircut money again the day it was spent.
 */
export function asideCap(b: SpendSource, item: Item, date: ISODate): Cents {
  const max = item.maxSaved ?? 0;
  const last = asideSpendDays(b, item).filter((d) => d <= date).sort().pop();
  if (!last || max <= 0) return max;
  const per = setAsidePerPay(item);
  let built = 0;
  for (let p = periodContaining(last, b.settings).nextPayday; p <= date && built < max; p = periodContaining(p, b.settings).nextPayday) {
    if (p >= item.start && (!item.end || p <= item.end)) built += per;
  }
  return Math.min(max, built);
}

/**
 * Money put aside in an account, split across its set-asides (Haircut, Tyres) for showing each one:
 * each capped one up to its max (less after money was spent on it: `asideCap`), in order, then whatever's over shared by the ones without a max, by what each
 * puts aside a month (WOF $70 and maintenance $130 a month: 35% and 65%). What's left over when every one is full
 * isn't in the list (it's spare).
 */
export function asideSplit(b: SpendSource, accountId: string, amount: Cents,
  date: ISODate = todayISO()): { item: Item; amount: Cents }[] {
  const asides = b.items.filter((i) => i.accountId === accountId && isSetAside(i));
  const out = asides.map((item) => ({ item, amount: 0 }));
  let left = Math.max(0, amount);
  for (const x of out) {
    if (!x.item.maxSaved) continue;
    x.amount = Math.min(left, asideCap(b, x.item, date));
    left -= x.amount;
  }
  const open = out.filter((x) => !x.item.maxSaved);
  const per = (x: { item: Item }) => Math.max(1, setAsidePerPay(x.item));
  const weight = open.reduce((t, x) => t + per(x), 0);
  let given = 0;
  open.forEach((x, i) => {
    const share = i === open.length - 1 ? left - given : Math.round((left * per(x)) / weight);
    x.amount += share;
    given += share;
  });
  return out.filter((x) => x.amount > 0);
}

/**
 * How long an envelope lasts before it starts fresh. 'month' is a pay (payday to the day before the next):
 * pay comes monthly, and the gas a pay sends is spent across that pay, so on 1 Dec the 19 Nov pay's fills
 * still count. 'week' / 'fortnight' are counted from the item's start.
 */
export const envelopeSpan = (item: Pick<Item, 'envelope'>): EnvelopeSpan => item.envelope ?? 'month';

/** The span in words, for "this pay", "this week". */
export const spanWord = (span: EnvelopeSpan): string => (span === 'month' ? 'pay' : span);

const SPAN_DAYS = { week: 7, fortnight: 14 } as const;

/** An envelope's budget for one span (week, fortnight or month): its amount converted to that span. */
export function envelopeBudget(item: Pick<Item, 'amount' | 'frequency' | 'envelope'>): Cents {
  return item.frequency === 'once' ? item.amount : convert(item.amount, item.frequency, envelopeSpan(item));
}

/**
 * The span of an envelope that holds `date`: its pay period ('month'), or the week / fortnight counted
 * from the item's start (a weekly envelope starting on a Thursday runs Thursday to Wednesday).
 */
export function envelopeWindow(item: Pick<Item, 'start' | 'envelope'>, date: ISODate, s: PayRules): { from: ISODate; to: ISODate } {
  const span = envelopeSpan(item);
  if (span === 'month') { const p = periodContaining(date, s); return { from: p.start, to: p.end }; }
  const len = SPAN_DAYS[span];
  const from = addDays(item.start, Math.floor(diffDays(item.start, date) / len) * len);
  return { from, to: addDays(from, len - 1) };
}

/**
 * What a payday puts into an envelope. A month envelope: its budget, when it runs at some point in the
 * pay. A week or fortnight envelope: the budget of every week / fortnight that starts in this pay (from
 * the item's start, up to its end).
 */
export function envelopePerPay(item: Item, payday: ISODate, s: PayRules): Cents {
  if (!isEnvelope(item)) return 0;
  const p = periodContaining(payday, s);
  if (p.start !== payday) return 0;
  const span = envelopeSpan(item);
  if (span === 'month') return item.start > p.end || (item.end && item.end < p.start) ? 0 : envelopeBudget(item);
  const len = SPAN_DAYS[span];
  let from = envelopeWindow(item, payday, s).from;
  if (from < payday) from = addDays(from, len);
  let count = 0;
  for (; from <= p.end && (!item.end || from <= item.end); from = addDays(from, len)) if (from >= item.start) count++;
  return count * envelopeBudget(item);
}

/** Envelope amounts a payday funds in an account. */
export function envelopesOn(b: Budget, accountId: string, payday: ISODate): { item: Item; amount: Cents }[] {
  return b.items
    .filter((i) => i.accountId === accountId && isEnvelope(i))
    .map((item) => ({ item, amount: envelopePerPay(item, payday, b.settings) }))
    .filter((x) => x.amount > 0);
}

export function envelopeOn(b: Budget, accountId: string, payday: ISODate): Cents {
  return envelopesOn(b, accountId, payday).reduce((t, x) => t + x.amount, 0);
}
