import { describe, expect, it } from 'vitest';
import { budget } from '../testing/fixtures';
import { isDay, repairBudget } from './repair';
import type { Budget } from './types';

// Damage that passes looksLikeBudget but used to blank the budget, show an error screen or "$NaN" (all made up).
const damaged = (fn: (b: Budget) => void) => { const b = budget(); fn(b); return { b, notes: repairBudget(b) }; };

describe('repairBudget: what no page can use is fixed or set aside, and said', () => {
  it('a cost with no start date, amount or “how often” is set aside; one with no name is named', () => {
    const { b, notes } = damaged((x) => {
      x.items.push(
        { id: '1', name: 'Gym', amount: 4000, frequency: 'monthly', start: null as unknown as string, accountId: 'x' },
        { id: '2', name: 'Power', amount: 'lots' as unknown as number, frequency: 'monthly', start: '2026-11-01', accountId: 'x' },
        { id: '3', name: 'Water', amount: 3000, frequency: 'quarterly' as never, start: '2026-11-01', accountId: 'x' },
        { id: '4', amount: 1000, frequency: 'weekly', start: '2026-11-02', accountId: 'x', envelope: 'yes' as never, end: 'soon' } as never,
      );
    });
    expect(b.items.map((i) => i.id)).not.toContain('1');
    expect(b.items.map((i) => i.id)).not.toContain('2');
    expect(b.items.map((i) => i.id)).not.toContain('3');
    expect(b.items.find((i) => i.id === '4')).toMatchObject({ name: 'Unnamed cost' });
    expect(b.items.find((i) => i.id === '4')).not.toHaveProperty('envelope');
    expect(b.items.find((i) => i.id === '4')).not.toHaveProperty('end');
    expect(notes.join(' ')).toMatch(/no start date \(Gym\).*no amount \(Power\).*no “how often” \(Water\)/);
  });
  it('a break that isn’t two dates in order goes (said); good ones stay', () => {
    const good = { from: '2026-12-19', to: '2027-01-19' };
    const { b, notes } = damaged((x) => {
      x.items.push(
        { id: 'k', name: 'Kindy', amount: 2500, frequency: 'weekly', start: '2026-11-02', accountId: 'x', breaks: [good, { from: '2027-04-20', to: '2027-04-03' }, null as never] },
        { id: 'm', name: 'Music', amount: 2000, frequency: 'weekly', start: '2026-11-02', accountId: 'x', breaks: 'holidays' as never },
      );
    });
    expect(b.items.find((i) => i.id === 'k')!.breaks).toEqual([good]);
    expect(b.items.find((i) => i.id === 'm')).not.toHaveProperty('breaks');
    expect(notes.join(' ')).toMatch(/breaks \(Kindy\).*breaks \(Music\)/);
  });
  it('a balance with a bad date goes; a bank row with no date goes, one with no description is named', () => {
    const { b, notes } = damaged((x) => {
      x.balances = { x: { amount: 100, asOf: 'yesterday' } };
      x.accountTransactions = { x: [{ date: 'bad', amount: -5, description: 'A' }, { date: '2026-11-02', amount: -5, description: null as unknown as string }] };
    });
    expect(b.balances).toEqual({});
    expect(b.accountTransactions!.x).toEqual([{ date: '2026-11-02', amount: -5, description: 'Transaction' }]);
    expect(notes).toHaveLength(2);
  });
  it('a goal’s balance that isn’t a number is $0 (said), and a target date that isn’t a date goes', () => {
    const { b, notes } = damaged((x) => { x.savings = [{ id: 'g', name: 'Trip', accountId: 'x', balance: 'abc' as unknown as number, asOf: '2026-11-01', targetDate: 'soon' }]; });
    expect(b.savings![0]).toMatchObject({ balance: 0 });
    expect(b.savings![0]).not.toHaveProperty('targetDate');
    expect(notes.join(' ')).toMatch(/Trip goal’s balance.*Trip goal’s target date/);
  });
  it('a rule without its percentages is 50/30/20 again; an account with no name is named', () => {
    const { b } = damaged((x) => { x.settings.rule = { name: 'x' } as never; delete (x.accounts[0] as Partial<Budget['accounts'][0]>).name; });
    expect(b.settings.rule).toEqual({ name: '50/30/20', needs: 50, wants: 30, savings: 20 });
    expect(b.accounts[0].name).toBe('Unnamed account');
  });
  it('a sound budget is left exactly as it was, with nothing to say', () => {
    const b = budget();
    const before = structuredClone(b);
    expect(repairBudget(b)).toEqual([]);
    expect(b).toEqual(before);
  });
  it('isDay is a real day only', () => {
    expect(['2026-02-28', '2028-02-29'].every(isDay)).toBe(true);
    expect(['2026-02-29', '2026-13-01', 'soon', null, 20261101].some(isDay)).toBe(false);
  });
});
