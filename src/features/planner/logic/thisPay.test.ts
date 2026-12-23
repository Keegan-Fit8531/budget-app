import { describe, expect, it } from 'vitest';
import { depositFor } from '../../../engine/balances/deposits';
import { morningFlag } from '../../../engine/balances/freeze';
import { periodContaining, recordPayday } from '../../../engine/periods';
import { planFor } from '../../../engine/plan';
import { budget } from '../../../testing/fixtures';
import { autoBalance } from '../../../engine/rebalance';
import { recordPay, removePay, resetPay, setForThisPay, setThisPay } from './thisPay';

// Spare (fixed $100 a pay) is set to $250 for the 19 Nov pay only.
function spareBudget() {
  const b = budget();
  b.accounts.push({ id: 'spare', name: 'Spare', kind: 'bank', color: '#000', groupId: 'savings' });
  b.split.push({ accountId: 'spare', amount: 10000, mode: 'fixed' });
  return b;
}
const pay = (b: ReturnType<typeof budget>) => periodContaining('2026-11-20', b.settings);

describe('amounts for one pay only', () => {
  for (const [when, today] of [['before payday', '2026-11-12'], ['after payday, split frozen', '2026-11-25']]) {
    it(`Reset to defaults puts the usual amount back (${when})`, () => {
      const b = spareBudget();
      const p = pay(b);
      planFor(b, p, today); // after payday this freezes the split
      setThisPay(b, p.start, 'spare', 25000);
      expect(depositFor(b, 'spare', p, today)).toBe(25000);
      resetPay(b, p.start, {});
      expect(depositFor(b, 'spare', p, today)).toBe(10000);
      expect(b.overrides?.[p.start]).toBeUndefined();
    });
  }

  it('an amount set before payday and frozen in with the split comes off it too', () => {
    const b = spareBudget();
    const p = pay(b);
    setThisPay(b, p.start, 'spare', 25000);
    planFor(b, p, '2026-11-25'); // payday has passed: the split is frozen with the $250 in it
    expect(b.splitSent?.[p.start]?.spare).toBe(25000);
    resetPay(b, p.start, {});
    expect(depositFor(b, 'spare', p, '2026-11-25')).toBe(10000);
    // A change by hand: the morning's saved copy of the split isn't put back over it (state/store.tsx).
    expect(b.flags).toContain(morningFlag(p.start));
  });

  it('puts back the payday amounts balancing changed', () => {
    const b = spareBudget();
    b.split.find((l) => l.accountId === 'spare')!.mode = 'smooth';
    resetPay(b, pay(b).start, { spare: 'fixed' });
    expect(b.split.find((l) => l.accountId === 'spare')!.mode).toBe('fixed');
  });
});

describe('the pay received (the Pay pop-up)', () => {
  it('records it for the pay, and clearing it goes back to the expected pay', () => {
    const b = budget();
    const p = periodContaining('2026-12-20', b.settings);
    recordPay(b, p, 480000, '2026-12-01');
    expect(b.payActuals[p.start]).toBe(480000);
    expect(planFor(b, p).pay).toBe(480000);
    recordPay(b, p, null, '2026-12-01');
    expect(b.payActuals[p.start]).toBeUndefined();
    expect(planFor(b, p).pay).toBe(b.settings.expectedPay);
  });

  it('the wrong payslip, removed in Settings before payday, leaves nothing of its split behind', () => {
    const today = '2026-11-12';
    const sends = (wrongFirst: boolean) => {
      const b = spareBudget();
      const p = pay(b);
      if (wrongFirst) { recordPay(b, p, 300000, today); removePay(b, p.start, today); }
      b.split.find((l) => l.accountId === 'spare')!.amount = 40000; // changed before payday
      recordPay(b, p, 500000, today); // the right one
      return depositFor(b, 'spare', p, '2026-11-25');
    };
    expect(sends(true)).toBe(sends(false));
    expect(sends(true)).toBe(40000);
  });

  it('a past pay removed in Settings keeps what payday sent, and a payday its payslip moved goes back', () => {
    const b = spareBudget();
    recordPayday(b, '2026-11-18'); // usually the 19th
    const p = periodContaining('2026-11-20', b.settings);
    recordPay(b, p, 300000, '2026-11-18');
    b.payslips = { [p.start]: { payDay: p.start, net: 300000 } };
    b.split.find((l) => l.accountId === 'spare')!.amount = 40000;
    removePay(b, '2026-11-18', '2026-11-25');
    expect([b.payActuals, b.payslips]).toEqual([{}, {}]);
    expect(depositFor(b, 'spare', pay(b), '2026-11-25')).toBe(10000);
    expect(pay(b).start).toBe('2026-11-19');
  });

  it('Back to auto is offered for an amount you set, even after balancing lowered it, and takes it out', () => {
    // A $5,000 pay: Spare's $100 set to $5,200 for this pay can't all be sent, so balancing gives way on it.
    const b = spareBudget();
    const p = pay(b);
    const today = '2026-11-12';
    autoBalance(b, today);
    expect(setForThisPay(b, p.start, 'spare')).toBe(false); // nothing set
    setThisPay(b, p.start, 'spare', 520000);
    autoBalance(b, today);
    expect(b.autoBalanced?.[p.start]?.spare).toMatchObject({ prev: 520000 });
    expect(setForThisPay(b, p.start, 'spare')).toBe(true);
    setThisPay(b, p.start, 'spare', null);
    autoBalance(b, today);
    expect(b.overrides?.[p.start]).toBeUndefined();
    expect(setForThisPay(b, p.start, 'spare')).toBe(false);
  });
});
