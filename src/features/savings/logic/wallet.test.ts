import { describe, expect, it } from 'vitest';
import type { SavingsGoal } from '../../../core/types';
import { settleWithWallet, typeWallet, walletLine, walletParts } from './wallet';

const TODAY = '2026-11-20';
/** $6,000 in the fund, as the bank had it on the 15th. */
const goal = (extra: Partial<SavingsGoal> = {}): SavingsGoal => ({ id: 'g', name: 'Trip', accountId: 'fund', balance: 600000, asOf: '2026-11-15', bankBalance: { amount: 600000, asOf: '2026-11-15' }, ...extra });
const move = (date: string, amount: number) => ({ date, amount, from: 'everyday', counted: 0 });
/** The bank's newer figure for the fund, as a sync sets it. */
const sync = (g: SavingsGoal, amount: number, asOf: string) => { g.bankBalance = { amount, asOf }; settleWithWallet(g, asOf); };

describe('a wallet beside a goal’s fund', () => {
  it('from the bank: the balance is the two together, and the card says what each holds', () => {
    const g = goal({ wallet: { amount: 70000, asOf: '2026-11-15', from: 'w1' } });
    settleWithWallet(g, TODAY);
    expect(g).toMatchObject({ balance: 670000, asOf: '2026-11-15' });
    expect(walletParts(g)).toEqual({ fund: 600000, wallet: 70000 });
    expect(walletLine(g)).toBe('Fund $6,000 · Wallet $700');
    // Paid in after both figures: it's in the wallet, whichever the bank updates next.
    g.bankMoves = [move('2026-11-14', 5000), move('2026-11-18', 20000)];
    settleWithWallet(g, TODAY);
    expect(g).toMatchObject({ balance: 690000, asOf: '2026-11-18' });
    expect(g.bankMoves.map((m) => m.counted)).toEqual([0, 20000]);
  });

  it('typed in: money paid in before that day is already in it', () => {
    const g = goal({ balance: 670000, bankMoves: [move('2026-11-18', 70000)] });
    expect(walletParts(g)).toEqual({ fund: 600000, wallet: 70000 });
    typeWallet(g, 600000, 70000, TODAY);
    expect(g).toMatchObject({ balance: 670000, asOf: TODAY });
  });

  it('typed in: moving it into the fund doesn’t count it twice, and a bank sync doesn’t drop it', () => {
    const g = goal();
    typeWallet(g, 600000, 70000, TODAY);
    expect(g.balance).toBe(670000);
    sync(g, 600000, '2026-11-21');
    expect(g.balance).toBe(670000);
    sync(g, 650000, '2026-11-22');
    expect([g.balance, walletParts(g)]).toEqual([670000, { fund: 650000, wallet: 20000 }]);
    // All of it, and the fund's interest.
    sync(g, 670300, '2026-11-23');
    expect([g.balance, walletLine(g)]).toEqual([670300, undefined]);
  });

  it('typed in: money paid in or taken out since is added once, before and after the fund has it', () => {
    const g = goal();
    typeWallet(g, 600000, 70000, TODAY);
    g.bankMoves = [move('2026-11-21', 10000)];
    sync(g, 600000, '2026-11-22');
    expect(walletParts(g)).toEqual({ fund: 600000, wallet: 80000 });
    sync(g, 680000, '2026-11-24');
    expect(walletParts(g)).toEqual({ fund: 680000, wallet: 0 });
    // $3,000 taken out, before the bank's figure for the fund has it, then after.
    g.bankMoves.push(move('2026-11-25', -300000));
    settleWithWallet(g, '2026-11-25');
    expect(g.balance).toBe(380000);
    sync(g, 380000, '2026-11-26');
    expect(g.balance).toBe(380000);
  });
});
