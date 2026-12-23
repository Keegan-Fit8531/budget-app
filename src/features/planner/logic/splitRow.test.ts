import { describe, expect, it } from 'vitest';
import type { Budget, Item } from '../../../core/types';
import { periodContaining } from '../../../engine/periods';
import { planFor, dueShare } from '../../../engine/plan';
import { billsBudget, foodGasBudget, heldGemBudget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { dueDays } from './dueList';
import { plannerFigures, type PlannerMode } from './plannerFigures';
import { costRows, dueItem, splitRow, type PlannerView } from './splitRow';

const today = '2026-11-10';
const payOf = (b: Budget, day = '2026-11-20') => periodContaining(day, b.settings);
/** A row as the Planner draws it (PlannerPage.tsx). */
function rowOf(b: Budget, id: string, mode: PlannerMode = 'period', on = today, day?: string) {
  const period = payOf(b, day), fig = plannerFigures(b, period, mode, on, null);
  const view: PlannerView = { avg: fig.avg, split: mode === 'week' || mode === 'fortnight' ? mode : undefined, longRun: fig.longRun, known: fig.known, v: fig.v, leftover: fig.leftover, planned: fig.planned, period, today: on };
  return splitRow(b, fig.plan.accounts.find((a) => a.account.id === id)!, view);
}
const sum = (list: readonly { amount: number }[]) => list.reduce((t, x) => t + x.amount, 0);

describe('an account’s costs this pay', () => {
  it('are each there once and add up to what it needs, in every account and pay', () => {
    for (const [b, on] of [[fullBudget(), '2026-12-19'], [foodGasBudget(), today], [heldGemBudget(), today]] as const) {
      for (const day of ['2026-12-20', '2027-01-20', '2027-02-20']) {
        for (const a of planFor(b, payOf(b, day), on).accounts) {
          const rows = costRows(b, a);
          expect(sum(rows), `${a.account.name}, ${day}`).toBe(a.need);
          expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
          expect(rows.map((r) => r.name).sort()).toEqual([...new Set(a.dues.map((d) => d.item.name))].sort());
        }
      }
    }
  });

  const notesOf = (items: Partial<Item>[], edit?: (b: Budget) => void) => {
    const b = billsBudget(items, {});
    edit?.(b);
    return Object.fromEntries(costRows(b, planFor(b, payOf(b), today).accounts.find((a) => a.account.id === 'bills')!).map((r) => [r.name, r.note]));
  };
  it('say the day, or how many times it’s paid: “n × $x” only when every payment is the same', () => {
    expect(notesOf([{ name: 'Power', start: '2026-01-25' }, { name: 'Swimming', amount: 2000, frequency: 'weekly', start: '2026-01-07' }])).toEqual({ Power: '25 Nov', Swimming: '4 × $20' });
  });

  it('of a card’s plans are one row, which says only what’s true of all of them', () => {
    const gem = (more: { id: string; name: string; original?: number; remaining?: number }[]) => {
      const b = heldGemBudget(), gem = b.debts![0];
      gem.plans = [{ id: 'p1', name: 'TV' }, ...more].map((p) => ({ ...gem.plans[0], type: 'equal' as const, ...p }));
      return costRows(b, planFor(b, payOf(b, '2026-12-20'), today).accounts.find((a) => a.account.id === 'bills')!).filter((r) => r.name === 'Gem Visa').map((r) => r.note);
    };
    const sofa = { id: 'p2', name: 'Sofa' }, fridge = { id: 'p3', name: 'Fridge', original: 240000, remaining: 240000 };
    expect(gem([])).toEqual([expect.stringMatching(/^21 Dec · .*TV$/)]);
    expect(gem([sofa])).toEqual([expect.stringMatching(/^2 × \$\d+(\.\d\d)? · Stored until the 21st · set on Gem Visa$/)]);
    expect(gem([sofa, fridge])).toEqual([expect.stringMatching(/^3 payments · Stored until the 21st · set on Gem Visa$/)]);
  });

  it('say when it’s your share of a bill, and what’s put aside', () => {
    expect(notesOf([{ name: 'Phone', amount: 9000, start: '2026-01-25', paidBack: [{ who: 'Alex', amount: 3000 }] }, { name: 'Tyres', amount: 48000, frequency: 'yearly', setAside: true, maxSaved: 60000 }]))
      .toEqual({ Phone: '25 Nov · your share of $90', Tyres: 'put aside, up to $600' });
  });
});

describe('an account’s row', () => {
  it('shows what payday sends it, as the plan has it', () => {
    const b = fullBudget(), plan = planFor(b, payOf(b, '2027-01-20'), '2026-12-19');
    for (const a of plan.accounts) if (a.account.id !== 'day') expect(rowOf(b, a.account.id, 'period', '2026-12-19', '2027-01-20').funded, a.account.name).toBe(a.funded);
  });

  it('is red with how much when it’s short, and says what it ends with when it isn’t', () => {
    const b = billsBudget([{ amount: 30000, start: '2026-01-25' }], {}, 0, today);
    delete b.bankLinks; // else a bill the bank hasn't shown is still to come
    b.split.find((l) => l.accountId === 'bills')!.amount = 10000;
    expect(rowOf(b, 'bills').says).toMatchObject({ text: '$200 short', short: true });
    b.split.find((l) => l.accountId === 'bills')!.amount = 34000;
    expect(rowOf(b, 'bills').says).toMatchObject({ text: 'ends with $40' });
    expect(rowOf(b, 'bills').says.short).toBeFalsy();
  });

  it('per week, its costs are per week too, with this pay’s amount beside them', () => {
    const b = billsBudget([{ name: 'Power', amount: 30000, start: '2026-01-25' }], {}), days = payOf(b).days;
    expect(rowOf(b, 'bills', 'week').costs).toMatchObject([{ name: 'Power', amount: Math.round((30000 * 7) / days), note: '25 Nov · $300 this pay' }]);
    expect(rowOf(b, 'bills', 'month').costs).toEqual([]);
  });
});

describe('the payments due', () => {
  const b = fullBudget(), { upcoming } = plannerFigures(b, payOf(b, '2027-01-20'), 'period', '2026-12-19', null);

  it('by day hold every payment once, and add up to the same total', () => {
    const days = dueDays(upcoming), all = days.flatMap(([, dues]) => dues);
    expect(all).toEqual(upcoming);
    expect(days.every(([date, dues]) => dues.every((d) => d.date === date))).toBe(true);
    expect(all.reduce((t, d) => t + dueShare(d), 0)).toBe(upcoming.reduce((t, d) => t + dueShare(d), 0));
  });

  it('show the first few as whole days, so a day’s total is always all of it', () => {
    const all = dueDays(upcoming), few = dueDays(upcoming, 8);
    expect(few.length).toBeLessThan(all.length);
    expect(few).toEqual(all.slice(0, few.length));
    expect(few.flatMap(([, dues]) => dues).length).toBeGreaterThanOrEqual(8);
    expect(few.slice(0, -1).flatMap(([, dues]) => dues).length).toBeLessThan(8);
  });

  it('open the cost they’re for; a debt’s or a goal’s has none', () => {
    for (const d of upcoming) {
      const cost = dueItem(b, d);
      if (cost) expect(d.item.name).toBe(cost.name);
      else if (!d.item.id.startsWith('save-')) expect(b.debts!.some((x) => x.accountId === d.item.accountId || x.holdAccountId === d.item.accountId), d.item.name).toBe(true);
    }
    expect(new Set(upcoming.map((d) => !!dueItem(b, d))).size).toBe(2);
  });
});
