import { describe, expect, it } from 'vitest';
import { budget } from '../testing/fixtures';
import { accountChoices } from './accountChoices';

describe('accountChoices', () => {
  const b = budget();
  b.accounts.push(
    { id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' },
    { id: 'old', name: 'Old account', kind: 'bank', color: '#000', groupId: 'needs', archived: true },
    { id: 'card', name: 'Card', kind: 'external', color: '#000', groupId: 'debt' },
  );
  const ids = (current?: string) => accountChoices(b, current, (a) => a.kind === 'bank').map((a) => a.id);

  it('offers the open accounts that fit', () => {
    expect(ids()).toEqual(['everyday', 'bills']);
  });
  it('always has the one it’s set to, even archived, or the list would show the first one instead', () => {
    expect(ids('old')).toEqual(['everyday', 'bills', 'old']);
    expect(ids('card')).toEqual(['everyday', 'bills', 'card']);
  });
});
