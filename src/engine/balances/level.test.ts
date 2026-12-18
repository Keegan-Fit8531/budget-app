import { describe, expect, it } from 'vitest';
import { levelAt, levelSteps } from './level';
import { depositNeeds } from './runs';
import { depositFor } from './deposits';
import { balanceOn, forecastBalances } from './estimate';
import { bills, exactNeed } from './outflows';
import { periodContaining, shiftPeriod } from '../periods';
import { budget, foodGasBudget } from '../../testing/fixtures';
import { envelopeHeld } from '../envelope';

const TODAY = '2026-11-25';

/** Rent $400 every Friday, paid on the 19th, Level amount in $10 steps; $1,200 in it today = the three Fridays left this pay. */
function rentBudget() {
  const b = budget();
  b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs', round: 1000 });
  b.split.push({ accountId: 'rent', amount: 0, mode: 'smooth' });
  b.items.push({ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-20', accountId: 'rent' });
  b.balances = { rent: { amount: 120000, asOf: TODAY } };
  return b;
}

describe('levelAt: one payday', () => {
  it('the least that, sent every payday, covers every pay ahead: here the 5-Friday pay after two 4-Friday ones', () => {
    expect(levelAt([160000, 160000, 200000], [], 0, 1000)).toBe(174000); // $5,200 ÷ 3 = $1,733.33, up to $10
    expect(levelAt([160000, 160000, 200000], [], 0, 0)).toBe(173334); // to the cent
  });
  it('counts what’s in the account', () => {
    expect(levelAt([200000, 160000, 160000], [], 27000, 1000)).toBe(173000); // the 5-Friday pay first: $2,000 − $270
  });
  it('spreads a big bill over the pays before it, and follows costs down as they end', () => {
    expect(levelAt([50000, 50000, 50000, 170000], [], 0, 1000)).toBe(80000); // $3,200 ÷ 4
    expect(levelAt([120000, 110000, 100000, 90000], [], 0, 1000)).toBe(120000); // this pay's own; the next ones need less
  });
  it('counts an amount set for a later pay as it is', () => {
    expect(levelAt([100000, 100000], [undefined, 150000], 0, 0)).toBe(100000);
    expect(levelAt([100000, 100000], [undefined, 50000], 0, 0)).toBe(150000); // sends less then, so more now
  });
  it('keeps the pay before’s amount when this one is at most a step below it', () => {
    expect(levelAt([160000, 160000, 200000], [], 0, 1000, 175000)).toBe(175000);
    expect(levelAt([160000, 160000, 200000], [], 0, 1000, 176000)).toBe(174000);
    expect(levelAt([160000, 160000, 200000], [], 0, 1000, 173000)).toBe(174000); // never less than it needs
  });
  it('never below $0', () => {
    expect(levelAt([50000], [], 600000, 1000)).toBe(0);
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

describe('Level amount pay by pay', () => {
  it('covers the 5-Friday pays it can’t spread yet, then a level amount, and leaves a Friday payday’s rent in the account the day before', () => {
    const b = rentBudget();
    let p = periodContaining(TODAY, b.settings);
    const rows: [string, number, number][] = [];
    for (let i = 0; i < 6; i++) {
      p = shiftPeriod(p, 1, b.settings);
      rows.push([p.start, depositFor(b, 'rent', p, TODAY), balanceOn(b, 'rent', p.end, TODAY)!]);
      // Rent comes out early on payday, before the pay is in: the pay before keeps it.
      expect(rows[i][2]).toBeGreaterThanOrEqual(bills(b, 'rent', p.nextPayday, p.nextPayday).reduce((t, o) => t + o.amount, 0));
    }
    expect(rows).toEqual([
      ['2026-12-18', 200000, 0], // this pay leaves $0, so 18 Dec’s own rent + 25 Dec – 15 Jan
      ['2027-01-19', 200000, 40000], // 22 Jan – 12 Feb + 19 Feb, a payday morning: nothing to spread it with yet
      ['2027-02-19', 174000, 54000], // from here, a year of Fridays ÷ 12, up to $10
      ['2027-03-19', 174000, 28000],
      ['2027-04-19', 174000, 42000],
      ['2027-05-19', 174000, 56000],
    ]);
    expect(levelSteps(b, 'rent', TODAY, 6)).toEqual([{ start: '2026-12-18', amount: 200000 }, { start: '2027-02-19', amount: 174000 }]);
  });
});

describe('envelope money already in the account is spoken for', () => {
  // Food and gas ($1,250 on 22 Nov, nothing spent yet): this pay's food weeks and gas will be spent before
  // the next payday, so the next pay can't count that money as already there.
  for (const mode of ['exact', 'smooth'] as const) {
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
