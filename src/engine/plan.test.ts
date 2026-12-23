import { describe, expect, it, vi } from 'vitest';
import { budget, foodGasBudget, heldGemBudget } from '../testing/fixtures';
import { fullBudget } from '../testing/fullBudget';
import { periodContaining, shiftPeriod } from './periods';
import { averageNeed, fundedIn, planFor, sendsTotal, splitShown } from './plan';
import { balancePay } from './rebalance';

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

  it('is never shown as more than its account is sent: Misc bills can have the money already', () => {
    const b = heldGemBudget();
    const plan = planFor(b, periodContaining('2026-11-20', b.settings), today);
    for (const sentToBills of [0, 10000]) {
      const sentOf = (a: (typeof plan.accounts)[number]) => (a.account.id === 'bills' ? sentToBills : a.funded);
      const shown = splitShown(b, plan.accounts, sentOf);
      expect([...shown.values()].reduce((t, x) => t + x, 0)).toBe(sendsTotal(b, plan.accounts, sentOf));
      expect(shown.get('gem')).toBe(sentToBills);
    }
  });
});

describe('fundedIn: one account’s part of a pay', () => {
  it('is what the whole plan says it gets: every account (archived, held and pay ones too), past and future pays', () => {
    for (const make of [budget, foodGasBudget, heldGemBudget, fullBudget]) {
      const plans = make(), one = make(); // apart, so neither uses what the other worked out
      let p = shiftPeriod(periodContaining('2027-01-19', one.settings), -2, one.settings);
      for (let i = 0; i < 8; i++, p = shiftPeriod(p, 1, one.settings)) {
        const plan = planFor(plans, p, '2027-01-19');
        for (const a of one.accounts) {
          expect(fundedIn(one, a.id, p, '2027-01-19'), `${make.name} ${a.name} ${p.start}`).toBe(plan.accounts.find((x) => x.account.id === a.id)?.funded ?? 0);
        }
      }
    }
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

describe('a bill on the next payday comes out before that pay is in', () => {
  it('a pay that ends with less than it is short by the difference; balancing moves it to Exact, which keeps it', () => {
    // $75 sent each pay for Internet on the 19th; 19 Jan is a payday (Tuesday), so its bill comes out before the pay.
    const b = budget();
    b.accounts.push({ id: 'net', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'net', amount: 7500, mode: 'fixed' });
    b.items.push({ id: 'i', name: 'Internet', amount: 7500, frequency: 'monthly', start: '2026-01-19', accountId: 'net' });
    b.balances = { net: { amount: 0, asOf: '2026-11-25' } };
    const dec = periodContaining('2026-12-20', b.settings);
    // The 18 Dec pay's $75 pays 19 Dec's bill and ends at $0, so 19 Jan's $75 finds nothing: $75 short.
    const net = planFor(b, dec, '2026-11-25').accounts.find((a) => a.account.id === 'net')!;
    expect(net).toMatchObject({ endBalance: 0, early: 7500, diff: -7500 });
    const r = balancePay(b, dec, '2026-11-25');
    expect(r.toSteady).toEqual([{ accountId: 'net', name: 'Bills', was: 'fixed', to: 'exact' }]);
    expect(r.shortAccounts).toEqual([]);
    // Exact sends 19 Dec's and 19 Jan's, and ends with 19 Jan's still there.
    b.split.find((l) => l.accountId === 'net')!.mode = 'exact';
    expect(planFor(b, dec, '2026-11-25').accounts.find((a) => a.account.id === 'net')).toMatchObject({ funded: 15000, endBalance: 7500, diff: 0 });
  });
});
