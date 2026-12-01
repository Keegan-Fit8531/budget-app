import { describe, expect, it } from 'vitest';
import { breakLabel, withDraft } from './BreaksField';

describe('breaks typed in the cost pop-up', () => {
  const summer = { from: '2026-12-19', to: '2027-01-19' };
  it('a break typed but not added is still saved, in date order', () => {
    expect(withDraft([summer], { from: '2026-10-03', to: '2026-10-18' })).toEqual([{ from: '2026-10-03', to: '2026-10-18' }, summer]);
    expect(withDraft([summer], { from: '', to: '' })).toEqual([summer]);
  });
  it('half a break, or one ending before it starts, says why', () => {
    expect(withDraft([], { from: '2027-04-03', to: '' })).toMatch(/first and last day/);
    expect(withDraft([], { from: '2027-04-19', to: '2027-04-03' })).toMatch(/before its first day/);
  });
  it('shows the year once, or both across a new year', () => {
    expect(breakLabel({ from: '2027-04-03', to: '2027-04-19' })).toBe('3 Apr to 19 Apr 2027');
    expect(breakLabel(summer)).toBe('19 Dec 2026 to 19 Jan 2027');
  });
});
