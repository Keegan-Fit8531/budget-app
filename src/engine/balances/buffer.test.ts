import { describe, expect, it } from 'vitest';
import { bufferLine, potBuffer, runningLow, usualBuffer } from './buffer';
import { usualSteady } from './steady';
import { billTracker } from './billTracker';
import { periodContaining } from '../periods';
import { budget } from '../../testing/fixtures';
import type { Item } from '../../core/types';

const TODAY = '2026-11-25';

/** Rent paid from a monthly pay (the 19th): $400 every Friday, $1,739.25 sent each payday, $1,550.25 in it today. */
function rentBudget(items: Item[] = [{ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-20', accountId: 'rent' }]) {
  const b = budget();
  b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
  b.split.push({ accountId: 'rent', amount: 173925, mode: 'fixed' });
  b.items.push(...items);
  b.balances = { rent: { amount: 155025, asOf: TODAY } };
  return b;
}
const thisPay = (b: ReturnType<typeof budget>) => periodContaining(TODAY, b.settings);

describe('runningLow: the lowest the running balance falls below zero', () => {
  it('needs about nothing for a 5-payment pay after two 4-payment pays', () => {
    expect(runningLow([13925, 13925, -26075])).toEqual({ buffer: 0, at: -1 });
  });
  it('needs more for two 5-payment pays close together', () => {
    expect(runningLow([-26075, -26075, 13925]).buffer).toBe(52150);
    expect(runningLow([-26075, 13925, -26075]).buffer).toBe(38225);
    expect(runningLow([-26075, 13925, -26075]).at).toBe(2);
  });
  it('is 0 with nothing due', () => {
    expect(runningLow([]).buffer).toBe(0);
    expect(runningLow([0, 0]).buffer).toBe(0);
  });
});

describe('potBuffer', () => {
  it('rent on a Friday payday comes out before that pay is in: $350.25 left before 18 Dec is $49.75 short that morning', () => {
    const b = rentBudget();
    const t = billTracker(b, 'rent', TODAY);
    expect(t.rows.filter((r) => r.status !== 'paid').map((r) => r.date)).toEqual(['2026-11-27', '2026-12-04', '2026-12-11']);
    expect(t.spare).toBe(35025);
    // The 18 Dec pay has 5 Fridays, the two after it 4; 18 Dec and 19 Feb are Fridays, so their rent goes first.
    const x = potBuffer(b, 'rent', thisPay(b), t.spare, 3, TODAY);
    expect(x.run.map((r) => [r.period.start, r.need, r.early])).toEqual([['2026-12-18', 200000, 40000], ['2027-01-19', 160000, 0], ['2027-02-19', 160000, 40000]]);
    const one = potBuffer(b, 'rent', thisPay(b), t.spare, 1, TODAY);
    expect(one).toMatchObject({ left: 35025, buffer: 40000, free: -4975 });
    expect(one.lowest).toMatchObject({ pays: 1, need: 40000, deposit: 0, morning: true });
    expect(bufferLine(one)).toBe('$350.25 left after bills before 18 Dec · $400 needed for the 18 Dec payday morning ($400 comes out before pay is in) · $49.75 short');
  });

  it('holds what the pays need to the end of one, when that is lowest', () => {
    // Rent on Saturdays, so never on a payday: the 18 Dec pay has 5 of them.
    const b = rentBudget([{ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-21', accountId: 'rent' }]);
    const x = potBuffer(b, 'rent', thisPay(b), 35025, 1, TODAY);
    expect(x).toMatchObject({ buffer: 26075, free: 8950 });
    expect(x.lowest).toMatchObject({ pays: 1, need: 200000, deposit: 173925, morning: false });
    expect(bufferLine(x)).toBe('$350.25 left after bills before 18 Dec · $260.75 held for the 18 Dec pay (needs $2,000, gets $1,739.25) · $89.50 free');
    expect(bufferLine(potBuffer(b, 'rent', thisPay(b), 10000, 1, TODAY))).toBe('$100 left after bills before 18 Dec · $260.75 needed for the 18 Dec pay (needs $2,000, gets $1,739.25) · $160.75 short');
  });

  it('over the next 12 pays (a year), names a later pay when the running balance is lowest there', () => {
    const b = rentBudget();
    const x = potBuffer(b, 'rent', thisPay(b), 60000, 12, TODAY);
    expect(x.lowest!.pays).toBeGreaterThan(1);
    expect(x.buffer).toBe(x.lowest!.need - x.lowest!.deposit);
    expect(bufferLine(x)).toContain(`held for the ${x.lowest!.period.start.slice(8, 10).replace(/^0/, '')} `);
    expect(bufferLine(x)).toContain(`the ${x.lowest!.pays} pays to then need`);
  });

  it('never shows money as free when the pot can’t cover its bills', () => {
    const b = rentBudget();
    const x = potBuffer(b, 'rent', thisPay(b), 10000, 3, TODAY);
    // 18 Dec's 5 rents and 19 Jan's 4 from two $1,739.25 pays, then 19 Feb's rent before its pay is in.
    expect(x.free).toBe(10000 - 52150);
    expect(bufferLine(x)).toBe('$100 left after bills before 18 Dec · $521.50 needed for the 19 Feb payday morning (the 3 pays to then need $4,000, get $3,478.50) · $421.50 short');
    expect(bufferLine(x)).not.toContain('free');
  });

  it('uses what each pay will send: a bigger 19 Jan pay covers 19 Feb’s morning rent, so only 18 Dec’s is held', () => {
    const b = rentBudget();
    expect(potBuffer(b, 'rent', thisPay(b), 40000, 3, TODAY).buffer).toBe(52150);
    b.overrides = { '2027-01-19': { rent: 200000 } };
    expect(potBuffer(b, 'rent', thisPay(b), 40000, 3, TODAY).buffer).toBe(40000);
  });

  it('is 0 for a pot with no recurring bills', () => {
    const b = rentBudget([]);
    const x = potBuffer(b, 'rent', thisPay(b), 50000, 12, TODAY);
    expect(x).toMatchObject({ buffer: 0, free: 50000 });
    expect(x.lowest).toBeUndefined();
  });

  it('counts fortnightly, monthly and one-off bills in the pay they fall in', () => {
    const b = rentBudget([
      { id: 'f', name: 'Fortnightly', amount: 10000, frequency: 'fortnightly', start: '2026-11-20', accountId: 'rent' },
      { id: 'm', name: 'Monthly', amount: 50000, frequency: 'monthly', start: '2026-12-01', accountId: 'rent' },
      { id: 'o', name: 'One-off', amount: 300000, frequency: 'once', start: '2027-01-25', accountId: 'rent' },
    ]);
    const x = potBuffer(b, 'rent', thisPay(b), 0, 3, TODAY);
    // 18 Dec pay: fortnightly 18 Dec, 1 Jan, 15 Jan + monthly 1 Jan. 19 Jan pay: 29 Jan, 12 Feb + 1 Feb + the one-off.
    expect(x.run.map((r) => r.need)).toEqual([80000, 370000, 70000]);
    expect(x.buffer).toBe(80000 + 370000 - 2 * 173925);
  });

  it('puts a bill on payday in the new pay, and one the day before in the old pay', () => {
    const b = rentBudget([
      { id: 'a', name: 'On payday', amount: 100000, frequency: 'once', start: '2027-01-19', accountId: 'rent' },
      { id: 'c', name: 'Day before', amount: 300000, frequency: 'once', start: '2027-01-18', accountId: 'rent' },
    ]);
    const x = potBuffer(b, 'rent', thisPay(b), 0, 2, TODAY);
    expect(x.run.map((r) => [r.period.start, r.need])).toEqual([['2026-12-18', 300000], ['2027-01-19', 100000]]);
  });
});

describe('usualBuffer: what a Steady or Build up account needs to hold at its usual payday amount', () => {
  // Rent on Saturdays ($400), Build up: some pays have 5 of them. $350.25 left after this pay's bills.
  const build = () => {
    const b = rentBudget([{ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-21', accountId: 'rent' }]);
    b.split = b.split.map((l) => (l.accountId === 'rent' ? { ...l, mode: 'build' } : l));
    return b;
  };

  it('by what payday really sends, all of it is needed (it sends less by it); at the usual amount, only what the 5-Saturday pays need', () => {
    const b = build();
    const left = billTracker(b, 'rent', TODAY).spare;
    expect(left).toBe(35025);
    expect(potBuffer(b, 'rent', thisPay(b), left, 12, TODAY).buffer).toBe(left);
    const usual = usualSteady(b, 'rent');
    const x = usualBuffer(b, 'rent', thisPay(b), left, TODAY);
    expect(x.run.every((r) => r.deposit === usual)).toBe(true);
    expect(x).toMatchObject({ buffer: 34639, free: 386 });
    expect(bufferLine(x, usual)).toBe('$350.25 left after bills before 18 Dec · $346.39 held for the 19 Aug pay at the usual $1,739.29 a payday'
      + ' (the 9 pays to then need $16,000, get $15,653.61) · $3.86 extra');
  });

  it('less than it needs isn’t short: Build up’s paydays send more than usual to make it up', () => {
    const b = build();
    const line = bufferLine(usualBuffer(b, 'rent', thisPay(b), 10000, TODAY), usualSteady(b, 'rent'));
    expect(line).toContain('$246.39 less: paydays send more than usual to make it up');
    expect(line).not.toContain('short');
  });

  it('a one-pay amount you set counts as that payday’s', () => {
    const b = build();
    b.overrides = { '2026-12-18': { rent: 200000 } };
    expect(usualBuffer(b, 'rent', thisPay(b), 50000, TODAY).run[0].deposit).toBe(200000);
  });
});
