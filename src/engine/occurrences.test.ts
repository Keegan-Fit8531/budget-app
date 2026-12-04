import { describe, expect, it } from 'vitest';
import { goneThisPay, itemDates, occurrences, skippedDates } from './occurrences';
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

describe('breaks (school holidays)', () => {
  // Made-up kindergarten fee, every Monday; a holiday from Sat 3 Apr to Sun 19 Apr 2026.
  const kindy = { frequency: 'weekly' as const, start: '2026-03-02', breaks: [{ from: '2026-04-03', to: '2026-04-19' }] };
  it('leaves out every date inside a break, both ends included, and keeps the rest', () => {
    expect(occurrences(kindy, '2026-03-23', '2026-04-27')).toEqual(['2026-03-23', '2026-03-30', '2026-04-20', '2026-04-27']);
    expect(occurrences({ ...kindy, breaks: [{ from: '2026-04-06', to: '2026-04-13' }] }, '2026-04-01', '2026-04-20')).toEqual(['2026-04-20']);
  });
  it('a break counts in itemDates too, and isn’t a "skipped near payday" date', () => {
    expect(itemDates({ ...kindy, skipIfWithin: 2 }, '2026-04-01', '2026-04-30', s)).toEqual(['2026-04-20', '2026-04-27']);
    expect(skippedDates({ ...kindy, skipIfWithin: 2 }, '2026-04-01', '2026-04-30', s)).toEqual([]);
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

describe('goneThisPay: a first date that puts a payment in the past', () => {
  // This pay runs Thu 19 Nov to Thu 17 Dec 2026.
  it('a monthly bill on the 20th typed with last year\'s year was due 20 Nov; its next is 20 Dec', () => {
    expect(goneThisPay({ frequency: 'monthly', start: '2025-12-20' }, '2026-12-05', s)).toEqual({ gone: ['2026-11-20'], next: '2026-12-20' });
  });
  it('one starting next month has nothing gone', () => {
    expect(goneThisPay({ frequency: 'monthly', start: '2026-12-20' }, '2026-12-05', s)).toEqual({ gone: [], next: '2026-12-20' });
  });
  it('nothing is gone on payday itself', () => {
    expect(goneThisPay({ frequency: 'weekly', start: '2026-11-05' }, '2026-11-19', s).gone).toEqual([]);
  });
});
