import { toDate, todayISO, toISO } from './dates';
import { isSavedPasscode } from './passcode';
import type { Budget, Txn } from './types';

// ---------------------------------------------------------------------------------------------
// A saved budget that passes `looksLikeBudget` (its overall shape) can still have one piece no page can
// use: a cost with no start date, a balance dated "yesterday", a goal's balance that isn't a number.
// Without this, one such piece blanks the whole budget on opening or puts an error screen or "$NaN" on
// a page (a hand-edited budget.json, or a bug elsewhere, can leave one). Each is fixed where that's safe,
// or set aside, and said in a note the app shows (`app/Notices.tsx`). Runs in `state/upgrade.ts` → `tidy`.
// ---------------------------------------------------------------------------------------------

const FREQUENCIES = ['weekly', 'fortnightly', 'monthly', 'yearly', 'once'];
const SPANS = ['week', 'fortnight', 'month'];
/** A real `YYYY-MM-DD` day (not "2026-13-45"). */
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(toDate(s)) === s;
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const named = (x: { name?: unknown }) => (typeof x.name === 'string' && x.name.trim() ? ` (${x.name})` : '');
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Fix or set aside what can't be used; each change described for the owner. Changes `b` in place. */
export function repairBudget(b: Budget): string[] {
  const notes: string[] = [];
  const r = b.settings.rule as Partial<Budget['settings']['rule']> | undefined;
  if (![r?.needs, r?.wants, r?.savings].every((x) => isNum(x) && x >= 0 && x <= 100)) {
    b.settings.rule = { name: '50/30/20', needs: 50, wants: 30, savings: 20 };
    notes.push('the budgeting rule (it’s 50/30/20 again).');
  }
  if (!isNum(b.settings.expectedPay) || b.settings.expectedPay < 0) b.settings.expectedPay = 0;
  // One the lock screen can't check would lock the owner out of every browser that hasn't been remembered.
  if (b.settings.passcode !== undefined && !isSavedPasscode(b.settings.passcode)) {
    delete b.settings.passcode;
    notes.push('the passcode (it’s off: set it again in Settings → Passcode).');
  }

  for (const a of b.accounts) if (typeof a.name !== 'string' || !a.name.trim()) { a.name = 'Unnamed account'; notes.push('an account with no name (now “Unnamed account”).'); }

  const kept = b.items.filter((i) => {
    const why = !isNum(i.amount) ? 'no amount' : !FREQUENCIES.includes(i.frequency) ? 'no “how often”' : !isDay(i.start) ? 'no start date' : '';
    if (why) notes.push(`a cost with ${why}${named(i)}: add it again.`);
    return !why;
  });
  b.items = kept;
  for (const i of b.items) {
    if (typeof i.name !== 'string' || !i.name.trim()) { i.name = 'Unnamed cost'; notes.push('a cost with no name (now “Unnamed cost”).'); }
    if (i.end !== undefined && !isDay(i.end)) { delete i.end; notes.push(`a cost’s end date${named(i)}.`); }
    if (i.envelope !== undefined && !SPANS.includes(i.envelope)) { delete i.envelope; notes.push(`a cost’s envelope setting${named(i)}.`); }
    if (i.breaks !== undefined) {
      const ok = Array.isArray(i.breaks) ? i.breaks.filter((r) => isDay(r?.from) && isDay(r?.to) && r.from <= r.to) : [];
      if (ok.length < (Array.isArray(i.breaks) ? i.breaks.length : 1)) notes.push(`a cost’s breaks${named(i)}: check them.`);
      if (ok.length) i.breaks = ok; else delete i.breaks;
    }
    if (i.paidBack !== undefined) {
      const ok = Array.isArray(i.paidBack) ? i.paidBack.filter((p) => typeof p?.who === 'string' && isNum(p?.amount) && p.amount > 0) : [];
      if (ok.length < (Array.isArray(i.paidBack) ? i.paidBack.length : 1)) notes.push(`who pays back part of a cost${named(i)}: check it.`);
      if (ok.length) i.paidBack = ok; else delete i.paidBack;
    }
  }

  for (const [id, e] of Object.entries(b.balances ?? {})) {
    if (isNum(e?.amount) && isDay(e?.asOf)) continue;
    delete b.balances![id];
    notes.push(`a balance that wasn’t a dated amount${named(b.accounts.find((a) => a.id === id) ?? {})}: enter it again.`);
  }

  const fixTxns = (list: Txn[] | undefined, where: string): Txn[] | undefined => {
    if (!Array.isArray(list)) return list;
    const ok = list.filter((t) => t && isDay(t.date) && isNum(t.amount));
    if (ok.length < list.length) notes.push(`${plural(list.length - ok.length, 'transaction')} with no date or amount in ${where}.`);
    for (const t of ok) if (typeof t.description !== 'string') t.description = 'Transaction';
    return ok;
  };
  for (const [id, list] of Object.entries(b.accountTransactions ?? {})) {
    b.accountTransactions![id] = fixTxns(list, b.accounts.find((a) => a.id === id)?.name ?? 'an account') ?? [];
  }
  for (const [id, list] of Object.entries(b.pendingTransactions ?? {})) b.pendingTransactions![id] = fixTxns(list, 'pending') ?? [];
  for (const d of b.debts ?? []) { d.transactions = fixTxns(d.transactions, d.name); d.pending = fixTxns(d.pending, d.name); }

  for (const g of b.savings ?? []) {
    if (!isNum(g.balance)) { g.balance = 0; notes.push(`the ${g.name} goal’s balance (now $0: enter it again).`); }
    if (!isDay(g.asOf)) g.asOf = todayISO();
    if (g.targetDate !== undefined && !isDay(g.targetDate)) { delete g.targetDate; notes.push(`the ${g.name} goal’s target date.`); }
  }
  return notes;
}
