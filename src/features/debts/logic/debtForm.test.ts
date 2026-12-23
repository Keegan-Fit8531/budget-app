import { describe, expect, it } from 'vitest';
import type { Debt } from '../../../core/types';
import { budget } from '../../../testing/fixtures';
import { addDebt, readDebtForm, type DebtForm } from './debtForm';

const card: Debt = { id: 'gem', name: 'Card', kind: 'card', rules: 'gem', accountId: 'gem', holdAccountId: 'bills', limit: 800000, rate: 25, statementDay: 21, plans: [] };
/** The form as it opens on `card`, with changes. */
const form = (x: Partial<DebtForm> = {}): DebtForm => ({ name: 'Card', kind: 'card', rules: 'gem', limit: '8000.00', rate: '25', stmt: '21', hold: 'bills', ...x });

describe('the debt form (Add a debt, Details)', () => {
  it('saves what’s typed', () => {
    expect(readDebtForm(form({ name: ' Card ', limit: '9,000', rate: '' }), card))
      .toEqual({ name: 'Card', kind: 'card', rules: 'gem', limit: 900000, rate: undefined, statementDay: 21, holdAccountId: 'bills' });
  });

  it('a card with a holding account can become a loan, person or buy now pay later: what only a card has is cleared', () => {
    for (const kind of ['loan', 'person', 'bnpl'] as const) {
      const got = readDebtForm(form({ kind }), card);
      expect(got, kind).toMatchObject({ kind, statementDay: undefined, holdAccountId: undefined });
    }
    // Boxes that type doesn't show keep what was saved.
    expect(readDebtForm(form({ kind: 'person', limit: 'abc' }), card)).toMatchObject({ limit: 800000 });
    expect(readDebtForm(form({ kind: 'bnpl', rate: 'abc' }), card)).toMatchObject({ rate: 25 });
  });

  it('says what’s wrong', () => {
    expect(readDebtForm(form({ name: ' ' }))).toMatch(/^Enter a name/);
    for (const limit of ['abc', '-50']) expect(readDebtForm(form({ limit })), limit).toMatch(/^Check the credit limit/);
    for (const stmt of ['0', '29', '1.5', 'x']) expect(readDebtForm(form({ stmt })), stmt).toMatch(/^Statement day/);
    for (const rate of ['-1', '101', 'x']) expect(readDebtForm(form({ rate })), rate).toMatch(/^Interest rate/);
    expect(readDebtForm(form({ stmt: '' }))).toMatch(/^Set a statement day/);
  });

  it('a new debt gets an account of its own, sent what its plans need', () => {
    const b = budget();
    delete b.debts;
    addDebt(b, 'd1', { name: 'Car loan', kind: 'loan', rate: 12 });
    expect(b.debts).toEqual([{ id: 'd1', name: 'Car loan', kind: 'loan', rate: 12, accountId: 'd1', plans: [] }]);
    expect(b.accounts[b.accounts.length - 1]).toMatchObject({ id: 'd1', name: 'Car loan', kind: 'external' });
    expect(b.split[b.split.length - 1]).toEqual({ accountId: 'd1', amount: 0, mode: 'exact' });
  });
});
