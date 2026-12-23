import { addDays, fmtShort, ordinal, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Budget, Cents, Debt, Item } from '../../../core/types';
import { itemDates } from '../../../engine/occurrences';
import { paidBackTotal, yourShare } from '../../../engine/paidBack';
import { envelopeBudget, envelopeSpan, isEnvelope, isSetAside, setAsidePerPay } from '../../../engine/setAside';
import { debtPerPay } from '../../debts/logic/amounts';

// ---------------------------------------------------------------------------------------------
// The costs paid from an account, in the order you'd look for them (CostList.tsx): what comes out next, by month; then
// what's put aside each payday; then what's finished. Every cost is there once.
// ---------------------------------------------------------------------------------------------

export interface CostLine {
  id: string;
  name: string;
  /** The day it next comes out. */
  date?: ISODate;
  /** Only what makes it different from a plain monthly bill. */
  note: string;
  /** Unset for a debt with nothing planned. */
  amount?: Cents;
  item?: Item;
  /** A debt's payment kept here until statement day: set on its own page. */
  debt?: Debt;
}
/** `key` is a month (`2026-10`), `aside` or `finished`. */
export interface CostGroup { key: string; lines: CostLine[] }

const HOW_OFTEN: Record<Item['frequency'], string> = { once: 'one-off', weekly: 'weekly', fortnightly: 'fortnightly', monthly: '', yearly: 'yearly' };
const words = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');

/** When a cost next comes out. A year ahead finds nearly all of them; only one that starts later is looked for further on. */
const nextDate = (b: Budget, i: Item, today: ISODate): ISODate | undefined =>
  itemDates(i, today, addDays(today, 400), b.settings)[0] ?? itemDates(i, today, '2100-01-01', b.settings)[0];

export function costList(b: Budget, accountId: string, today: ISODate): CostGroup[] {
  const groups = new Map<string, CostLine[]>();
  const add = (key: string, line: CostLine) => groups.set(key, [...(groups.get(key) ?? []), line]);
  for (const i of b.items) {
    if (i.accountId !== accountId) continue;
    const base = { id: i.id, name: i.name, item: i, amount: i.amount };
    if (isSetAside(i) || isEnvelope(i)) {
      const span = isEnvelope(i) ? envelopeSpan(i) : 'month', per = isEnvelope(i) ? envelopeBudget(i) : setAsidePerPay(i);
      add(i.end && i.end < today ? 'finished' : 'aside', { ...base, note: words(HOW_OFTEN[i.frequency], per !== i.amount && `${cash(per)} a ${span === 'month' ? 'pay' : span}`,
        !!i.maxSaved && `up to ${cash(i.maxSaved)}`, i.start > today && `from ${fmtShort(i.start)}`, i.note) });
      continue;
    }
    const date = nextDate(b, i, today);
    const breaks = i.breaks?.length ?? 0;
    add(date?.slice(0, 7) ?? 'finished', { ...base, date, note: words(HOW_OFTEN[i.frequency], paidBackTotal(i) > 0 && `your share ${cash(yourShare(i))}`, breaks > 0 && `not in ${breaks} break${breaks === 1 ? '' : 's'}`, i.note) });
  }
  for (const d of b.debts ?? []) {
    if (d.holdAccountId !== accountId || d.payroll) continue;
    add('aside', { id: d.id, name: d.name, debt: d, amount: debtPerPay(b, d), note: `until ${d.statementDay ? `the ${ordinal(d.statementDay)}` : 'statement day'}, set in Debts` });
  }
  const place = (key: string) => (key === 'aside' ? 1 : key === 'finished' ? 2 : 0);
  return [...groups].sort(([a], [c]) => place(a) - place(c) || a.localeCompare(c))
    .map(([key, lines]) => ({ key, lines: lines.sort((x, y) => (x.date ?? '').localeCompare(y.date ?? '') || x.name.localeCompare(y.name)) }));
}
