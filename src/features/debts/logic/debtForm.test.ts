import { describe, expect, it } from 'vitest';
import type { Debt } from '../../../core/types';
import { readDebtForm, type DebtForm } from './debtForm';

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
});
