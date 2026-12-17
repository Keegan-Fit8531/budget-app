import { describe, expect, it } from 'vitest';
import type { Account } from '../../../core/types';
import { billsBudget, billTxns, budget } from '../../../testing/fixtures';
import { setBalance } from '../../accounts/logic/history';
import { accountStanding, type Standing } from '../../accounts/logic/standing';
import { coverShorts, paySoFar, type StandingOf } from './soFar';

/**
 * Misc bills ($500 on 22 Nov, Internet $30 paid on the 20th, Phone $100 on the 25th) and Food and gas
 * ($50 in it, Food shop $200 every Thursday): one with spare, one short, pay landing in Weekly allowance.
 */
function twoAccounts() {
  const b = billsBudget([{ amount: 10000, start: '2026-01-25', name: 'Phone' }, { amount: 3000, start: '2026-01-20', name: 'Internet' }],
    { bills: [billTxns.out('2026-11-20', 3000, 'Internet NZ')] }, 50000, '2026-11-22');
  b.settings.payAccountId = 'weekly';
  b.accounts = b.accounts.filter((a) => a.id !== 'everyday');
  b.accounts.push({ id: 'food', name: 'Food and gas', kind: 'bank', color: '#000', groupId: 'needs' });
  b.split.push({ accountId: 'food', amount: 0, mode: 'smooth' });
  b.items.push({ id: 'shop', name: 'Food shop', amount: 20000, frequency: 'weekly', start: '2026-01-08', accountId: 'food', envelope: 'week' });
  b.balances!.food = { amount: 5000, asOf: '2026-11-22' };
  return b;
}

describe('paySoFar: where the pay you are in stands', () => {
  it('adds up Accounts’ Spare and Short tiles, and counts the days to payday', () => {
    const s = paySoFar(twoAccounts(), '2026-11-23');
    expect(s.daysLeft).toBe(25); // 23 Nov → payday 18 Dec
    expect(s.accounts.map((x) => [x.account.id, x.standing.label, x.standing.amount])).toEqual([
      ['bills', 'Spare', 40000], // $500 less the Phone bill to come
      ['food', 'Short', 95000], // $50 against five Food shops of $200 (this week's and four Thursdays)
    ]);
    expect(s.spare).toBe(40000 - 95000);
  });

  it('counts bills paid and still to come before payday', () => {
    const s = paySoFar(twoAccounts(), '2026-11-23');
    expect([s.paid, s.toCome]).toEqual([3000, 10000]);
  });

  it('covers a short account from one with spare, and says what nothing covers', () => {
    const [fix] = paySoFar(twoAccounts(), '2026-11-23').fixes;
    expect(fix.account.id).toBe('food');
    expect(fix.note).toBe('after envelopes');
    expect(fix.moves.map((m) => [m.from.id, m.amount])).toEqual([['bills', 40000]]);
    expect(fix.unmet).toBe(55000);
  });

  it('leaves out the pay account and a savings goal’s account, as Accounts does', () => {
    const b = twoAccounts();
    b.accounts.push({ id: 'goal', name: 'Holiday', kind: 'bank', color: '#000', groupId: 'savings' });
    b.balances!.goal = { amount: 900000, asOf: '2026-11-22' };
    b.balances!.weekly = { amount: 30000, asOf: '2026-11-22' };
    b.savings = [{ id: 'g', name: 'Holiday', accountId: 'goal', balance: 900000, asOf: '2026-11-22' }];
    const s = paySoFar(b, '2026-11-23');
    expect(s.accounts.map((x) => x.account.id)).toEqual(['bills', 'food']);
    expect(s.spare).toBe(40000 - 95000);
  });

  it('keeps an account with no balance out of what’s spare (this pay was split before the budget started)', () => {
    const b = twoAccounts();
    delete b.balances!.food;
    b.settings.budgetStart = '2026-12-01';
    const s = paySoFar(b, '2026-11-23');
    expect(s.unknown.map((a) => a.id)).toEqual(['food']);
    expect(s.accounts.map((x) => x.account.id)).toEqual(['bills']);
    expect(s.spare).toBe(40000);
  });

  it('on payday morning, before the split lands, adds up the same figures as Accounts (not short by the deposits)', () => {
    // Bills: $300 fixed, $60 in it, Power $250 on the 25th. Rent: Steady, $500 in it, $400 every Monday.
    // Both synced on payday (19 Nov) at the day before's amounts: the split isn't in yet.
    const b = budget();
    b.accounts.push(
      { id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' },
      { id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' },
    );
    b.split.push({ accountId: 'bills', amount: 30000, mode: 'fixed' }, { accountId: 'rent', amount: 0, mode: 'smooth' });
    b.items.push(
      { id: 'power', name: 'Power', amount: 25000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' },
      { id: 'r', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-01-05', accountId: 'rent' },
    );
    for (const [id, amount] of [['bills', 6000], ['rent', 50000]] as const) {
      setBalance(b, id, amount, '2026-11-18', `${id}1`);
      setBalance(b, id, amount, '2026-11-19', `${id}2`);
    }
    const s = paySoFar(b, '2026-11-19');
    expect(s.accounts.map((x) => [x.account.id, x.standing.t.pending > 0, x.standing.label])).toEqual([
      ['bills', true, 'Spare'],
      ['rent', true, 'Buffer'],
    ]);
    // Each account's tile is Accounts' own, and So far adds them up: Bills' $110 spare ($60 − $250 + payday's $300), nothing short.
    for (const x of s.accounts) expect(x.standing).toEqual(accountStanding(b, x.account.id, '2026-11-19'));
    expect(s.accounts[0].standing.amount).toBe(11000);
    expect(s.spare).toBe(11000);
    expect(s.fixes).toEqual([]);
  });
});

describe('coverShorts', () => {
  const acc = (id: string): Account => ({ id, name: id, kind: 'bank', color: '#000', groupId: 'needs' });
  const at = (id: string, label: Standing['label'], amount: number): StandingOf => ({ account: acc(id), standing: { label, amount, tileNote: '' } as Standing });

  it('takes from the most spare first, and uses each spare once across shorts (biggest short first)', () => {
    const fixes = coverShorts([at('a', 'Short', 3000), at('b', 'Spare', 2000), at('c', 'Short', 5000), at('d', 'Spare', 4000)]);
    expect(fixes.map((f) => [f.account.id, f.moves.map((m) => [m.from.id, m.amount]), f.unmet])).toEqual([
      ['c', [['d', 4000], ['b', 1000]], 0],
      ['a', [['b', 1000]], 2000],
    ]);
  });

  it('never takes a Buffer or money put aside: those are for later', () => {
    const [fix] = coverShorts([at('a', 'Short', 3000), at('rent', 'Buffer', 9000), at('car', 'Put aside', 9000), at('x', 'Ends', 9000)]);
    expect(fix.moves).toEqual([]);
    expect(fix.unmet).toBe(3000);
  });
});
