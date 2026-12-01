import type { Cents, Txn } from '../../core/types';

const key = (t: Txn) => `${t.amount}|${t.description}`;

/**
 * What a linked card owes: the bank's balance (`bankOwed`, positive) plus purchases still pending, as the
 * card's balance leaves them out. But a purchase can reach the balance while the bank still lists it as
 * pending (Gem: the balance rose by a big purchase before its line came, and it stayed pending);
 * counted twice, the card owes that much more and the whole amount looks due at the next statement.
 * So when what's owed rose since an earlier figure (`before`: the last sync, then the day before's, which
 * also repairs a figure an older version already doubled) by exactly some pending items, with no new
 * transactions (`added`) or newly pending ones to explain it, those are already in the balance (and stay
 * counted once on later syncs, as the last sync's is then the corrected figure).
 */
export function cardOwed(bankOwed: Cents, pending: Txn[], added: Txn[], ...before: { owed: Cents; pending: Txn[] }[]): Cents {
  const all = bankOwed - pending.reduce((t, x) => t + x.amount, 0);
  for (const b of pending.length ? before : []) {
    const extra = alreadyIn(all, pending, added, b);
    if (extra) return Math.max(0, all - extra);
  }
  return Math.max(0, all);
}

/** How much of `all` is pending items the balance already has, compared with `before` (0: none). */
function alreadyIn(all: Cents, pending: Txn[], added: Txn[], before: { owed: Cents; pending: Txn[] }): Cents {
  // Newly pending since then (by amount and description: a pending item can change date).
  const left = before.pending.map(key);
  const fresh = pending.filter((t) => { const i = left.indexOf(key(t)); if (i < 0) return true; left.splice(i, 1); return false; });
  // A purchase's line arriving while it's still listed as pending (Gem names it differently) adds nothing new.
  const stillPending = pending.filter((t) => !fresh.includes(t)).map((t) => t.amount);
  const posted = added.filter((t) => { const i = stillPending.indexOf(t.amount); if (i < 0) return true; stillPending.splice(i, 1); return false; });
  const expected = before.owed - posted.reduce((t, x) => t + x.amount, 0) - fresh.reduce((t, x) => t + x.amount, 0);
  const extra = all - expected;
  if (extra === 0) return 0;
  // Pending items already listed whose amounts add up to exactly the extra (a handful at most).
  const old = pending.filter((t) => !fresh.includes(t)).slice(0, 10);
  for (let mask = 1; mask < 1 << old.length; mask++) {
    const sum = old.reduce((t, x, i) => (mask & (1 << i) ? t - x.amount : t), 0);
    if (sum === extra) return extra;
  }
  return 0;
}
