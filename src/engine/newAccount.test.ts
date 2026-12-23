import { describe, expect, it } from 'vitest';
import type { Group } from '../core/types';
import { budget } from '../testing/fixtures';
import { addAccountFor } from './newAccount';

const group = (id: string, bucket: Group['bucket']): Group => ({ id, name: id, bucket, color: 'var(--pal-teal)' });
/** The account made for a new debt or goal in a budget with these groups. */
const made = (groups: Group[], what: 'debt' | 'savings') => {
  const b = { ...budget(), groups };
  addAccountFor(b, what, 'new1', 'New one');
  return b.accounts[b.accounts.length - 1];
};

describe('the account a new debt or savings goal gets', () => {
  it('a debt’s is one you pay, a goal’s one you hold, each in its own group', () => {
    const groups = [group('bills', 'needs'), group('savings', 'savings'), group('debt', 'savings')];
    expect(made(groups, 'debt')).toMatchObject({ id: 'new1', name: 'New one', kind: 'external', groupId: 'debt' });
    expect(made(groups, 'savings')).toMatchObject({ id: 'new1', name: 'New one', kind: 'bank', groupId: 'savings' });
  });

  it('with that group gone: another that counts as savings, else the first, else none', () => {
    expect(made([group('bills', 'needs'), group('later', 'savings')], 'debt').groupId).toBe('later');
    expect(made([group('bills', 'needs'), group('fun', 'wants')], 'savings').groupId).toBe('bills');
    expect(made([], 'debt').groupId).toBe('');
  });

  it('its colour isn’t one already used', () => {
    const b = budget();
    for (let i = 0; i < 4; i++) addAccountFor(b, 'savings', `n${i}`, `Goal ${i}`);
    const colors = b.accounts.map((a) => a.color);
    expect(new Set(colors.slice(-4)).size).toBe(4);
    expect(colors.slice(0, -4)).not.toContain(colors[colors.length - 1]);
  });
});
