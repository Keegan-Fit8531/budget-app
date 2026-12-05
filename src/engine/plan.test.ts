import { describe, expect, it, vi } from 'vitest';
import { budget, heldGemBudget } from '../testing/fixtures';
import { periodContaining } from './periods';
import { averageNeed, planFor, sendsTotal, splitShown } from './plan';

const today = '2026-11-10';

describe('a debt held in another account (Gem in Misc bills)', () => {
  it('is counted once: shown as its own amount and taken out of the account holding it', () => {
    const b = heldGemBudget();
    const plan = planFor(b, periodContaining('2026-11-20', b.settings), today);
    const funded = (id: string) => plan.accounts.find((a) => a.account.id === id)!.funded;
    expect(funded('gem')).toBeGreaterThan(0);
    expect(funded('bills')).toBeGreaterThanOrEqual(funded('gem') + 10000); // the bill and the held payment

    const shown = splitShown(b, plan.accounts, (a) => a.funded);
    expect(shown.get('gem')).toBe(funded('gem'));
    expect(shown.get('bills')).toBe(funded('bills') - funded('gem'));
    expect(shown.has(b.settings.payAccountId)).toBe(false);

    // Adding up the shown parts or the sends gives the pay's total, never Gem twice.
    expect(sendsTotal(b, plan.accounts, (a) => a.funded)).toBe(plan.totalSplit);
    expect([...shown.values()].reduce((t, x) => t + x, 0)).toBe(plan.totalSplit);
    // The pay's list of payments has each Gem payment once, from Misc bills.
    const gemDues = plan.dues.filter((d) => d.item.id.includes('@'));
    expect(gemDues.length).toBeGreaterThan(0);
    expect(gemDues.every((d) => d.item.accountId === 'bills')).toBe(true);
  });
});

describe('a cost with breaks (school holidays)', () => {
  it('counts only the weeks it really happens in the steady per-pay amount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    try {
      const b = budget();
      b.accounts.push({ id: 'kids', name: 'Kids', kind: 'bank', color: '#000', groupId: 'needs' });
      const fee = { id: 'k', name: 'Kindy', amount: 1000, frequency: 'weekly' as const, start: '2026-11-02', accountId: 'kids' };
      b.items.push(fee);
      const every = averageNeed(b, 'kids');
      // A made-up summer holiday of six Mondays (21 Dec to 25 Jan) inside the next 12 pays.
      b.items[b.items.length - 1] = { ...fee, breaks: [{ from: '2026-12-19', to: '2027-01-31' }] };
      const withBreak = averageNeed(b, 'kids');
      // Six weeks fewer over 12 pays is about $5 a pay less (give or take a week at the ends).
      expect(every - withBreak).toBeGreaterThanOrEqual(400);
      expect(every - withBreak).toBeLessThanOrEqual(600);
    } finally {
      vi.useRealTimers();
    }
  });
});
