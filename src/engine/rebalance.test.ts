import { describe, expect, it } from 'vitest';
import { periodContaining, shiftPeriod, upcomingPayPeriod } from './periods';
import { applyBalance, autoBalance, autoPays, balancedMode, balancePay } from './rebalance';
import { freezePaySplit } from './balances/freeze';
import { depositFor } from './balances/deposits';
import { estimateBalance } from './balances/estimate';
import { bills } from './balances/outflows';
import { planFor } from './plan';
import type { Budget } from '../core/types';
import { billsBudget, budget, foodGasBudget, heldGemBudget } from '../testing/fixtures';

describe('automatic balancing', () => {
  it('a short pay saves less before it trims Food and gas: envelope money each payday funds is spent, not spare', () => {
    const b = foodGasBudget();
    b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
    b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 450000, mode: 'fixed' });
    const today = '2026-11-23';
    const r = balancePay(b, shiftPeriod(periodContaining(today, b.settings), 1, b.settings), today);
    expect(r.changes.map((c) => c.accountId)).toEqual(['sv']);
  });

  it('a short pay doesn’t trim a Level account for money already in it: its own amount already counts that', () => {
    // On payday with the balance from two days before; and with well over what its envelopes need.
    for (const [amount, asOf, today] of [[40000, '2026-12-16', '2026-12-18'], [200000, '2026-11-22', '2026-11-23']] as const) {
      const b = foodGasBudget();
      b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
      b.balances = { food: { amount, asOf } };
      b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
      b.split.push({ accountId: 'sv', amount: 450000, mode: 'fixed' });
      const r = balancePay(b, upcomingPayPeriod(b, today), today);
      expect(r.changes.map((c) => c.accountId)).toEqual(['sv']);
      expect(r.notSpare.find((n) => n.accountId === 'food')?.reason).toMatch(/already lowers/);
    }
  });

  it('a short pay takes savings back before Food and gas, even an amount set for that pay (the extra first)', () => {
    const b = foodGasBudget();
    b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
    b.accounts.push({ id: 'sv', name: 'Wedding', kind: 'external', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 300000, mode: 'fixed' });
    const today = '2026-11-23';
    const p = shiftPeriod(periodContaining(today, b.settings), 1, b.settings);
    // Put to work earlier: $1,500 extra to the wedding this pay. The pay can't cover it now.
    b.overrides = { [p.start]: { sv: 450000 } };
    autoBalance(b, today);
    expect(Object.keys(b.autoBalanced?.[p.start] ?? {})).toEqual(['sv']);
    expect(b.autoBalanced?.[p.start]?.sv).toMatchObject({ prev: 450000 });
    expect(b.autoBalanced?.[p.start]?.sv.reason).toMatch(/\$4,500\.00 set for this pay/);
    // What you set comes back by itself once the pay can cover it.
    b.settings.expectedPay = 900000;
    autoBalance(b, today);
    expect(b.overrides?.[p.start]).toEqual({ sv: 450000 });
  });

  it('a bills account payday tops up isn’t trimmed for what’s left in it: its next send already counts that', () => {
    // Misc bills (exact) with a capped Haircut put aside, $200 left after this pay's bills; savings make the pay short.
    const b = billsBudget([{ amount: 30000, start: '2026-01-25' }, { name: 'Haircut', amount: 3000, setAside: true, maxSaved: 6000 }], {}, 50000);
    b.split.find((l) => l.accountId === 'bills')!.mode = 'exact';
    b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 495000, mode: 'fixed' });
    const today = '2026-11-23';
    const p = shiftPeriod(periodContaining(today, b.settings), 1, b.settings);
    const r = balancePay(b, p, today);
    expect(r.changes.map((c) => c.accountId)).toEqual(['sv']);
    expect(r.notSpare.find((n) => n.accountId === 'bills')?.reason).toMatch(/already/);
  });

  describe('settles in one go, so the plan doesn’t move by itself each time the app opens', () => {
    const today = '2026-11-23';
    /** Food and gas on a Level amount, with rent taking most of each pay. `later`: what every pay after the next one brings in. */
    const tight = (rent: number, later?: number) => {
      const b = foodGasBudget();
      b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
      b.accounts.push({ id: 'rent', name: 'Rent', kind: 'external', color: '#000', groupId: 'needs' });
      b.split.push({ accountId: 'rent', amount: rent, mode: 'fixed' });
      if (later) b.payActuals = { [autoPays(b, today)[1].start]: later };
      return b;
    };
    const left = (b: Budget) => autoPays(b, today).map((p) => planFor(b, p, today).leftover);

    it('balanced again, nothing changes: a trim left on a later pay doesn’t raise the Level amount before it', () => {
      for (const rent of [390000, 400000, 420000]) {
        const once = autoBalance(tight(rent), today);
        const twice = autoBalance(structuredClone(once), today);
        expect(left(once).filter((l) => l < 0)).toEqual([]);
        expect(left(twice)).toEqual(left(once));
        expect([twice.overrides, twice.autoBalanced]).toEqual([once.overrides, once.autoBalanced]);
      }
    });

    it('a pay that came out fine is balanced again when a later pay’s trim leaves it short', () => {
      // This pay covers everything; the ones after it are $180 or so short, so Food and gas is trimmed on each.
      const once = autoBalance(tight(300000, 400000), today);
      expect(left(once).filter((l) => l < 0)).toEqual([]);
      expect(left(autoBalance(structuredClone(once), today))).toEqual(left(once));
    });
  });

  it('always runs, and says which payday amount it gives an account', () => {
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' }, { id: 'food', name: 'Food', kind: 'bank', color: '#000', groupId: 'needs' }, { id: 'spare', name: 'Spare', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'bills', amount: 30000, mode: 'fixed' }, { accountId: 'food', amount: 90000, mode: 'fixed' }, { accountId: 'spare', amount: 5000, mode: 'fixed' });
    b.items.push({ id: 'i1', name: 'Power', amount: 20000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' });
    b.items.push({ id: 'i2', name: 'Food', amount: 20000, frequency: 'weekly', start: '2026-01-05', accountId: 'food' });
    expect([balancedMode(b, 'bills'), balancedMode(b, 'food'), balancedMode(b, 'spare')]).toEqual(['not-fixed', 'smooth', undefined]);
    autoBalance(b, '2026-11-12'); // settings.autoBalance is false in this budget: it's ignored now
    expect(b.split.map((l) => l.mode)).toEqual(['exact', 'smooth', 'fixed']);
  });

  it('when the payday changes, what it set for pays that no longer exist is undone', () => {
    // $5,100 a pay goes to savings out of a $5,000 pay, so balancing saves $100 less each pay.
    const b = budget();
    b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 510000, mode: 'fixed' });
    const today = '2026-11-14';
    autoBalance(b, today);
    expect(b.overrides?.['2026-11-19']?.sv).toBe(500000);

    // Paid on the 20th: the trim moves to the pay starting Fri 20 Nov, and 19 Nov's (no longer a pay) goes.
    b.settings.paydayDay = 20;
    autoBalance(b, today);
    expect(b.overrides?.['2026-11-19']).toBeUndefined();
    expect(b.autoBalanced?.['2026-11-20']?.sv).toMatchObject({ prev: null, to: 500000 });
    // An amount set by hand for that pay, and a past pay's record, to check they're left alone.
    b.overrides!['2026-11-20'].food = 12300;
    b.autoBalanced!['2026-10-20'] = { sv: { prev: null, to: 25000, reason: 'An earlier pay' } };
    b.overrides!['2026-10-20'] = { sv: 25000 };

    // Back to the 19th: no pay starts on 20 Nov any more, so its trim goes rather than lingering…
    b.settings.paydayDay = 19;
    autoBalance(b, today);
    expect(b.autoBalanced?.['2026-11-20']).toBeUndefined();
    expect(b.overrides?.['2026-11-20']).toEqual({ food: 12300 }); // …but what you set yourself stays
    expect(b.overrides?.['2026-11-19']?.sv).toBe(500000);
    // A pay that had already started keeps its record (it's history, and comes back if the payday does).
    expect(b.autoBalanced?.['2026-10-20']).toBeDefined();
    expect(b.overrides?.['2026-10-20']).toEqual({ sv: 25000 });
  });
  it('an account set to round to $50 is trimmed to a round $50, the few dollars over left over', () => {
    // $5,000 pay: $1,030 to Fun and $4,263.40 to the wedding fund is $293.40 short.
    const b = budget();
    b.accounts.push({ id: 'wed', name: 'Wedding', kind: 'bank', color: '#000', groupId: 'savings', round: 5000 }, { id: 'fun', name: 'Fun', kind: 'bank', color: '#000', groupId: 'lifestyle' });
    b.split.push({ accountId: 'wed', amount: 426340, mode: 'fixed' }, { accountId: 'fun', amount: 103000, mode: 'fixed' });
    const p = periodContaining('2026-11-20', b.settings);
    const r = balancePay(b, p, '2026-11-14');
    const wed = r.changes.find((c) => c.accountId === 'wed')!;
    expect(wed.to).toBe(395000); // not $3,970.00
    expect(r.after).toBe(2000);
    expect(wed.to % 5000).toBe(0);
    expect(r.after).toBeGreaterThanOrEqual(0);
    expect(r.after).toBeLessThan(5000);
    // Rounding off: trimmed by exactly what's short.
    b.accounts.find((a) => a.id === 'wed')!.round = 0;
    expect(balancePay(b, p, '2026-11-14').changes.find((c) => c.accountId === 'wed')!.to).toBe(396940);
  });

  it("never 'trims' the account pay lands in: nothing is sent to it", () => {
    const b = budget();
    b.settings.expectedPay = 30000;
    b.accounts[0].groupId = 'savings'; // the pay account, counted as savings
    b.accounts.push({ id: 'x', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'x', amount: 0, mode: 'exact' });
    b.items.push({ id: 'i', name: 'Power', amount: 60000, frequency: 'monthly', start: '2026-11-25', accountId: 'x' });
    const p = periodContaining('2026-11-19', b.settings);
    b.overrides = { [p.start]: { x: 10000 } }; // sent $100 by hand, so it's $500 short
    const r = balancePay(b, p, '2026-11-12');
    expect(r.shortAccounts.map((a) => a.accountId)).toEqual(['x']);
    expect(r.changes.map((c) => c.accountId)).toEqual(['x']);
  });

  it('a short account set to round tops up to the next round amount', () => {
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs', round: 5000 });
    b.split.push({ accountId: 'bills', amount: 10000, mode: 'fixed' });
    b.items.push({ id: 'p', name: 'Power', amount: 13210, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' });
    const p = periodContaining('2026-11-20', b.settings);
    b.overrides = { [p.start]: { bills: 10000 } }; // $100 set for this pay: $32.10 short
    const c = balancePay(b, p, '2026-11-14').changes.find((x) => x.accountId === 'bills')!;
    expect(c.to).toBe(15000); // needs $132.10: $150, not $132.10
  });

  it("a short pay doesn't trim Misc bills for Gem held there unless Gem itself is sent more than recommended", () => {
    // Misc bills sends its $100 bill plus Gem's $100; Fun's $4,900 leaves the $5,000 pay $100 short.
    const b = heldGemBudget();
    delete b.balances;
    b.accounts.push({ id: 'fun', name: 'Fun', kind: 'bank', color: '#000', groupId: 'lifestyle' });
    b.split.push({ accountId: 'fun', amount: 490000, mode: 'fixed' });
    const p = periodContaining('2026-12-20', b.settings);
    expect(balancePay(b, p, '2026-11-25').changes.find((c) => c.accountId === 'bills')).toBeUndefined();
    // Gem set to $300 a pay ($200 over what's recommended), so $300 short: that $200 comes off Misc bills' send.
    b.split.find((l) => l.accountId === 'gem')!.mode = 'fixed';
    b.split.find((l) => l.accountId === 'gem')!.amount = 30000;
    const c = balancePay(b, p, '2026-11-25').changes.find((x) => x.accountId === 'bills')!;
    expect(c.from - c.to).toBe(20000);
    expect(c.reason).toMatch(/saves no interest/);
  });
});

describe('a Level amount account with a buffer short of the next year', () => {
  // Rent $400 every Friday, Level amount, after the 20 Nov rent. 18 Dec and 19 Feb are Friday paydays: their rent
  // comes out before the pay is in, so the 19 Jan pay's money pays 5 rents (to 19 Feb's).
  const rentBudget = (balance: number, round = 0) => {
    const b = budget();
    b.settings.autoBalance = true;
    b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs', round });
    b.split.push({ accountId: 'rent', amount: 170000, mode: 'smooth' });
    b.items.push({ id: 'r', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-01-09', accountId: 'rent' });
    b.balances = { rent: { amount: balance, asOf: '2026-11-20' } };
    return autoBalance(b, '2026-11-22');
  };

  it('balancing adds nothing: the level amount already covers every pay in the next year', () => {
    for (const balance of [152500, 175000]) expect(rentBudget(balance).overrides?.['2026-12-18']?.rent).toBeUndefined();
  });

  it('sends more first, then never more than the pay before, and never leaves a payday’s rent short', () => {
    const b = rentBudget(152500, 1000);
    let p = periodContaining('2026-12-18', b.settings);
    let last = Infinity;
    for (let i = 0; i < 12; i++) {
      const sent = depositFor(b, 'rent', p, '2026-11-22');
      expect(sent).toBeLessThanOrEqual(last);
      const morning = bills(b, 'rent', p.nextPayday, p.nextPayday).reduce((t, o) => t + o.amount, 0);
      expect(estimateBalance(b, 'rent', p.end, '2026-11-22')).toBeGreaterThanOrEqual(morning);
      last = sent;
      p = shiftPeriod(p, 1, b.settings);
    }
  });

  it('an account set to whole dollars sends whole dollars every pay, and keeps the next payday morning’s rent', () => {
    for (const balance of [152500, 157500, 160000]) {
      const b = rentBudget(balance, 100);
      let p = periodContaining('2026-12-18', b.settings);
      for (let i = 0; i < 24; i++) {
        expect(depositFor(b, 'rent', p, '2026-11-22') % 100).toBe(0);
        const morning = bills(b, 'rent', p.nextPayday, p.nextPayday).reduce((t, o) => t + o.amount, 0);
        expect(estimateBalance(b, 'rent', p.end, '2026-11-22')).toBeGreaterThanOrEqual(morning);
        p = shiftPeriod(p, 1, b.settings);
      }
    }
  });
});

describe('a pay payday has already split', () => {
  it('tops up an account short by next payday’s 3am rent once, not again each time it’s balanced', () => {
    const b = budget();
    b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'rent', amount: 0, mode: 'smooth' });
    b.items.push({ id: 'r', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-01-09', accountId: 'rent' });
    b.balances = { rent: { amount: 76000, asOf: '2026-12-06' } };
    const today = '2026-12-07';
    const p = periodContaining(today, b.settings);
    freezePaySplit(b, p, today);
    const rent = (x: typeof b) => balancePay(x, p, today).shortAccounts.filter((s) => s.accountId === 'rent');
    // $760 − 11 Dec's $400 leaves $360 for 18 Dec's $400, which comes out before that pay is in.
    expect(rent(b)).toEqual([{ accountId: 'rent', name: 'Rent', short: 4000 }]);
    applyBalance(b, p, balancePay(b, p, today));
    // The $40 is a transfer you make: the balance doesn't show it yet, but it isn't asked for again.
    expect(rent(structuredClone(b))).toEqual([]);
  });
});
