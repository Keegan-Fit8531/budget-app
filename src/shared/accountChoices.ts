import type { Account, Budget } from '../core/types';

/**
 * The accounts a form's list offers: the open ones that fit, and always the one it's set to (`current`). Without
 * that one, a list set to an archived account shows its first choice instead, though saving keeps the archived one.
 */
export const accountChoices = (b: Budget, current: string | undefined, fits: (a: Account) => boolean): Account[] =>
  b.accounts.filter((a) => a.id === current || (!a.archived && fits(a)));
