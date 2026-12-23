import { describe, expect, it } from 'vitest';
import { itemDates } from '../../../engine/occurrences';
import { billsBudget, foodGasBudget, heldGemBudget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { costList } from './costList';

const today = '2026-11-22';

describe('the costs paid from an account', () => {
  it('has every cost once, whatever kind it is, and changes none of their amounts', () => {
    for (const b of [fullBudget(), foodGasBudget(), heldGemBudget()]) {
      for (const a of b.accounts) {
        const lines = costList(b, a.id, '2026-12-19').flatMap((g) => g.lines), costs = b.items.filter((i) => i.accountId === a.id);
        expect(lines.filter((l) => l.item).map((l) => [l.id, l.name, l.amount]).sort(), a.name).toEqual(costs.map((i) => [i.id, i.name, i.amount]).sort());
        expect(lines.filter((l) => l.debt).map((l) => l.id)).toEqual((b.debts ?? []).filter((d) => d.holdAccountId === a.id && !d.payroll).map((d) => d.id));
      }
    }
  });

  it('is in the order they come out, by month, then what’s put aside, then what’s finished', () => {
    const b = billsBudget([
      { name: 'Water', start: '2026-01-05' }, { name: 'Contents insurance', frequency: 'yearly', start: '2026-02-14' }, { name: 'Phone', start: '2026-01-28' }, { name: 'Bins', start: '2026-01-05' }, { name: 'Alarm', start: '2026-01-09' },
      { name: 'WOF', frequency: 'yearly', start: '2026-10-19', setAside: true }, { name: 'Dentist', frequency: 'once', start: '2026-10-12' }, { name: 'Old gym', start: '2026-01-10', end: '2026-09-30' },
    ], {});
    expect(costList(b, 'bills', today).map((g) => [g.key, g.lines.map((l) => [l.date, l.name])])).toEqual([
      ['2026-11', [['2026-11-28', 'Phone']]],
      ['2026-12', [['2026-12-05', 'Bins'], ['2026-12-05', 'Water'], ['2026-12-09', 'Alarm']]],
      ['2027-02', [['2027-02-14', 'Contents insurance']]],
      ['aside', [[undefined, 'WOF']]],
      ['finished', [[undefined, 'Dentist'], [undefined, 'Old gym']]],
    ]);
  });

  it('gives the day a cost next comes out, however far away that is', () => {
    const b = billsBudget([{ name: 'Passport', frequency: 'once', start: '2028-06-01' }, { name: 'Swimming', frequency: 'weekly', start: '2026-01-07' }], {});
    for (const l of costList(b, 'bills', today).flatMap((g) => g.lines)) expect(l.date).toBe(itemDates(l.item!, today, '2030-01-01', b.settings)[0]);
  });

  it('says only what makes a cost different from a plain monthly bill', () => {
    const b = billsBudget([
      { name: 'Power' }, { name: 'Swimming', frequency: 'weekly', start: '2026-01-07', breaks: [{ from: '2026-12-21', to: '2027-01-31' }] },
      { name: 'Phone', amount: 9000, paidBack: [{ who: 'Alex', amount: 3000 }] }, { name: 'Tyres', amount: 48000, frequency: 'yearly', setAside: true, maxSaved: 60000 },
    ], {});
    const notes = Object.fromEntries(costList(b, 'bills', today).flatMap((g) => g.lines).map((l) => [l.name, l.note]));
    expect(notes).toEqual({ Power: '', Swimming: 'weekly · not in 1 break', Phone: 'your share $60', Tyres: 'yearly · $40 a pay · up to $600' });
    expect(costList(foodGasBudget(), 'food', today).flatMap((g) => g.lines).map((l) => [l.name, l.note])).toEqual([['Car gas', ''], ['Food shop', 'weekly'], ['Scooter gas', '']]);
  });

  it('lists a debt’s payment kept here until its statement day with what’s put aside', () => {
    expect(costList(heldGemBudget(), 'bills', today).find((g) => g.key === 'aside')?.lines).toMatchObject([{ name: 'Gem Visa', note: 'until the 21st, set in Debts' }]);
  });
});
