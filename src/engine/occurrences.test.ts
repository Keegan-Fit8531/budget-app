import { describe, expect, it } from 'vitest';
import { itemDates, occurrences, skippedDates } from './occurrences';
import type { Settings } from '../core/types';

const s: Settings = { paydayDay: 19, saturday: 'friday', sunday: 'monday', expectedPay: 0, payAccountId: 'x', rule: { name: '50/30/20', needs: 50, wants: 30, savings: 20 } };

describe('occurrences: when a cost falls', () => {
  it('a monthly cost on the 31st falls on the last day of shorter months, and back on the 31st after', () => {
    expect(occurrences({ frequency: 'monthly', start: '2026-12-31' }, '2027-01-01', '2027-05-31'))
      .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  });
  it('a yearly cost on 29 February falls on the 28th in other years', () => {
    expect(occurrences({ frequency: 'yearly', start: '2028-02-29' }, '2028-01-01', '2030-12-31')).toEqual(['2028-02-29', '2029-02-28', '2030-02-28']);
  });
  it('weekly and fortnightly keep their own step from the start, inside the range, up to the end date', () => {
    expect(occurrences({ frequency: 'fortnightly', start: '2026-11-02' }, '2026-11-10', '2026-12-10')).toEqual(['2026-11-16', '2026-11-30']);
    expect(occurrences({ frequency: 'weekly', start: '2026-11-02', end: '2026-11-16' }, '2026-11-01', '2026-12-31')).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
    expect(occurrences({ frequency: 'once', start: '2026-11-02' }, '2026-11-03', '2026-12-31')).toEqual([]);
  });
});

describe('skip it when it lands close to payday', () => {
  // Paydays: Thu 19 Nov and Fri 18 Dec 2026 (the 19th is a Saturday).
  // Wednesdays: 18 Nov is 1 day before payday, 16 Dec is 2 days before, 9 Dec is 9 days before.
  const item = { frequency: 'weekly' as const, start: '2026-11-04', skipIfWithin: 2 };
  it('skips a date up to and including 2 days before payday, and keeps the rest', () => {
    expect(skippedDates(item, '2026-11-01', '2026-12-31', s)).toEqual(['2026-11-18', '2026-12-16']);
    expect(itemDates(item, '2026-11-01', '2026-12-31', s)).toContain('2026-12-09');
    expect(itemDates(item, '2026-11-01', '2026-12-31', s)).not.toContain('2026-12-16');
    expect(itemDates({ ...item, skipIfWithin: 1 }, '2026-11-01', '2026-12-31', s)).toContain('2026-12-16');
  });
});
