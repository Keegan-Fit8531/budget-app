import { nextColor } from '../core/colors';
import type { Budget } from '../core/types';

/**
 * Adds an account of its own for a new debt or savings goal: in the next colour not used yet, and in the Debts or
 * Savings group (or whichever group counts as savings, else the first). What payday sends it is the caller's to add.
 */
export function addAccountFor(b: Budget, what: 'debt' | 'savings', id: string, name: string): void {
  const group = b.groups.find((g) => g.id === what) ?? b.groups.find((g) => g.bucket === 'savings') ?? b.groups[0];
  b.accounts.push({ id, name, kind: what === 'debt' ? 'external' : 'bank', color: nextColor(b.accounts.map((x) => x.color)), groupId: group?.id ?? '' });
}
