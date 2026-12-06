import { describe, expect, it } from 'vitest';
import { buildAt } from './build';
import { depositNeeds } from './steady';
import { depositFor } from './deposits';
import { balanceOn } from './estimate';
import { periodContaining, shiftPeriod } from '../periods';
import { budget, foodGasBudget } from '../../testing/fixtures';
import { envelopeHeld } from '../envelope';
import { exactNeed } from './outflows';
import { forecastBalances } from './estimate';

const TODAY = '2026-11-25';

/** Rent $400 every Friday, paid on the 19th, in Build up mode; $1,200 in it today = the three Fridays left this pay. */
function rentBudget() {
  const b = budget();
  b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
  b.split.push({ accountId: 'rent', amount: 0, mode: 'build' });
  b.items.push({ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-20', accountId: 'rent' });
  b.balances = { rent: { amount: 120000, asOf: TODAY } };
  return b;
}

describe('buildAt: one payday', () => {
  const avg = 173333; // $400 × 52 ÷ 12
  it('shares the stretch up to the bigger pay evenly, rounded', () => {
    expect(buildAt([160000, 160000, 200000], 0, avg, 1000)).toBe(173000); // $5,200 ÷ 3
    expect(buildAt([160000, 200000], 13000, avg, 1000)).toBe(174000); // ($3,600 − $130) ÷ 2 = $1,735
  });
  it('sends exactly what’s left on the bigger pay, so it ends at $0', () => {
    expect(buildAt([200000, 160000], 27000, avg, 1000)).toBe(173000);
  });
  it('sends more next payday when money was moved out', () => {
    expect(buildAt([200000], 27000 - 1387, avg, 1000)).toBe(174387);
  });
  it('never sends less than this pay’s own bills, or below $0', () => {
    expect(buildAt([160000, 160000, 200000], 600000, avg, 1000)).toBe(0); // more than the stretch needs is already there
    expect(buildAt([170000, 10000, 200000], 0, avg, 1000)).toBe(170000); // an even share would be $1,270
  });
  it('with no bigger pay ahead, just this pay’s bills less what’s there', () => {
    expect(buildAt([50000, 50000], 10000, 50000, 1000)).toBe(40000);
  });
});

describe('depositNeeds: what each payday’s money pays for', () => {
  const slots = [{ date: '2026-12-18' }, { date: '2027-01-19' }, { date: '2027-02-19' }];
  it('a bill on payday is paid by the pay before (it comes out before pay is in); payday’s own envelope money isn’t', () => {
    expect(depositNeeds(slots, [
      { date: '2026-12-18', amount: 400, name: 'Rent' },
      { date: '2026-12-18', amount: 200, name: 'Food', funded: true },
      { date: '2027-01-15', amount: 400, name: 'Rent' },
      { date: '2027-01-19', amount: 50, name: 'Bill' },
      { date: '2027-01-19', amount: 200, name: 'Food', funded: true },
      { date: '2027-02-19', amount: 400, name: 'Rent' },
    ])).toEqual({ early: 400, needs: [650, 600] });
  });
});

describe('Build up mode pay by pay', () => {
  it('builds up in the 4-Friday pays, and leaves a Friday payday’s rent in the account the day before', () => {
    const b = rentBudget();
    let p = periodContaining(TODAY, b.settings);
    const rows: [string, number, number][] = [];
    for (let i = 0; i < 4; i++) {
      p = shiftPeriod(p, 1, b.settings);
      rows.push([p.start, depositFor(b, 'rent', p, TODAY), balanceOn(b, 'rent', p.end, TODAY)!]);
    }
    // Rent comes out early on payday, before the pay is in: a pay pays its Fridays after payday and the next payday's.
    expect(rows).toEqual([
      ['2026-12-18', 200000, 0], // 18 Dec's rent found $0 (this pay left nothing for it): $400 + 25 Dec – 15 Jan
      ['2027-01-19', 200000, 40000], // 22 Jan – 19 Feb: 5 Fridays, and 19 Feb's $400 is there on 18 Feb
      ['2027-02-19', 170000, 50000], // 4 Fridays (26 Feb – 19 Mar), as the next 2; the 19 May pay's run to 18 Jun has 5: $6,800 ÷ 4
      ['2027-03-19', 170000, 20000], // ($5,200 − $100) ÷ 3
    ]);
  });
});

describe('envelope money already in the account is spoken for', () => {
  // Food and gas ($1,250 on 22 Nov, nothing spent yet): this pay's food weeks and gas will be spent before
  // the next payday, so the next pay can't count that money as already there.
  for (const mode of ['exact', 'smooth', 'build'] as const) {
    it(`${mode}: the next pay still funds its own envelopes`, () => {
      const b = foodGasBudget();
      b.split.find((l) => l.accountId === 'food')!.mode = mode;
      const today = '2026-11-22';
      const next = shiftPeriod(periodContaining(today, b.settings), 1, b.settings);
      const short = Math.max(0, envelopeHeld(b, 'food', today) - 125000);
      expect(depositFor(b, 'food', next, today)).toBeGreaterThanOrEqual(exactNeed(b, 'food', next) + short - 25000);
    });
  }
});

describe('a future pay’s balance with envelopes', () => {
  it('counts each payday’s envelope money as spent, so it doesn’t pile up', () => {
    const b = foodGasBudget();
    b.split.find((l) => l.accountId === 'food')!.mode = 'exact';
    const rows = forecastBalances(b, 'food', 6, '2026-11-22');
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].end).toBe(rows[i - 1].end! + rows[i].deposit - rows[i].out);
      expect(rows[i].end).toBe(Math.max(0, rows[0].end!)); // exact: each pay funds just its own envelopes
    }
  });
});
