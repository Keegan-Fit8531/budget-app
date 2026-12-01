import type { Cents, Txn } from '../../core/types';

const key = (t: Txn) => `${t.amount}|${t.description}`;

/**
 * What a linked card owes: the bank's balance (`bankOwed`, positive) plus purchases still pending, as the
 * card's balance leaves them out. But a purchase can reach the balance while the bank still lists it as
 * pending (Gem: the balance rose by a big purchase before its line came, and it stayed pending);
 * counted twice, the card owes that much more and the whole amount looks due at the next statement.
 * So when what's owed rose since the last sync (`before`) by exactly some pending items, with no new
 * transactions (`added`) or newly pending ones to explain it, those are already in the balance (and stay
 * counted once on later syncs, as `before` is then the corrected figure).
 */
export function cardOwed(bankOwed: Cents, pending: Txn[], added: Txn[], before?: { owed: Cents; pending: Txn[] }): Cents {
  const all = bankOwed - pending.reduce((t, x) => t + x.amount, 0);
  if (!before || !pending.length) return Math.max(0, all);
  // Newly pending since last time (by amount and description: a pending item can change date).
  const left = before.pending.map(key);
  const fresh = pending.filter((t) => { const i = left.indexOf(key(t)); if (i < 0) return true; left.splice(i, 1); return false; });
  // A purchase's line arriving while it's still listed as pending (Gem names it differently) adds nothing new.
  const stillPending = pending.filter((t) => !fresh.includes(t)).map((t) => t.amount);
  const posted = added.filter((t) => { const i = stillPending.indexOf(t.amount); if (i < 0) return true; stillPending.splice(i, 1); return false; });
  const expected = before.owed - posted.reduce((t, x) => t + x.amount, 0) - fresh.reduce((t, x) => t + x.amount, 0);
  const extra = all - expected;
  if (extra === 0) return Math.max(0, all);
  // Pending items already listed whose amounts add up to exactly the extra (a handful at most).
  const old = pending.filter((t) => !fresh.includes(t)).slice(0, 10);
  for (let mask = 1; mask < 1 << old.length; mask++) {
    const sum = old.reduce((t, x, i) => (mask & (1 << i) ? t - x.amount : t), 0);
    if (sum === extra) return Math.max(0, all - extra);
  }
  return Math.max(0, all);
}
