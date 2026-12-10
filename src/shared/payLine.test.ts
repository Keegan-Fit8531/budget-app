import { describe, expect, it } from 'vitest';
import { payLine } from './payLine';

describe('the line under the Accounts and Debts titles', () => {
  const today = '2026-12-10';
  const thisPay = { start: '2026-11-20', end: '2026-12-19', nextPayday: '2026-12-20', days: 30 };
  const next = { start: '2026-12-20', end: '2027-01-19', nextPayday: '2027-01-20', days: 31 };

  it('this pay says how far into it today is, or the day picked', () => {
    expect(payLine({ offset: 0, view: thisPay, day: today, today, picked: false, dayIdx: 20 })).toBe('This pay · day 21 of 30');
    expect(payLine({ offset: 0, view: thisPay, day: '2026-12-03', today, picked: true, dayIdx: 13 })).toBe('This pay · 3 Dec');
  });

  it('another pay is named by its month, not by its last day (which read as the month after)', () => {
    expect(payLine({ offset: 1, view: next, day: '2027-01-19', today, picked: false, dayIdx: 30 })).toBe('December pay');
    expect(payLine({ offset: 1, view: next, day: '2027-01-03', today, picked: true, dayIdx: 14 })).toBe('December pay · 3 Jan');
  });
});
