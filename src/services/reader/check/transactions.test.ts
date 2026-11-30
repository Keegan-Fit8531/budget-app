import { describe, expect, it } from 'vitest';
import { dropExportTwins, newTransactions } from './transactions';
import type { Txn } from '../../../core/types';

// The same payments as the bank connection and as an export or statement word them (all made up).
const t = (date: string, amount: number, description: string, merchant?: string): Txn => ({ date, amount, description, ...(merchant ? { merchant } : {}) });
const bank = [
  t('2026-01-15', -4620, 'Spark Pay Mo Card number: 4111 **** **** 1234', 'Spark'),
  t('2026-01-15', -4791, 'Gem Visa J Smith 000000123456 000011112222'),
  t('2026-11-22', -8000, 'To: 12-3456-0654321-00 Debit Transfer 160723'),
  t('2026-03-02', 30000, 'Kernel Consols Withdrawal Dentist'),
  t('2026-02-10', -2300, 'Bp Connect Lincoln Rd Card number: 4111 **** **** 1234', 'BP'),
];
const exported = [
  t('2026-01-15', -4620, 'VT SPARK PAY MO'),
  t('2026-01-15', -4791, 'BP Gem Visa J Smith 000000123456 0000111'),
  t('2026-11-22', -8000, '12-3456-0654321-00 · Transfer'),
  t('2026-03-02', 30000, 'DC Kernel Consols Withdrawal Dentist'),
  t('2026-02-10', -2300, 'VT BP CONNECT LINCOLN'),
];

describe('one payment from the bank connection and from an export is kept once', () => {
  it('an export over what the bank already sent adds nothing', () => {
    expect(newTransactions(bank, exported)).toEqual([]);
  });
  it('the bank sending what an export already added adds nothing', () => {
    expect(newTransactions(exported, bank)).toEqual([]);
  });
  it('repeats on one day still count separately (4 car washes, 2 already saved)', () => {
    const wash = t('2026-05-01', -1500, 'Sparkle Wash Card number: 4111 **** **** 1234');
    expect(newTransactions([wash, wash], [wash, wash, wash, wash])).toHaveLength(2);
  });
  it('a different payee on the same day for the same amount is new', () => {
    expect(newTransactions(bank, [t('2026-01-15', -4620, 'VT COUNTDOWN')])).toHaveLength(1);
  });
  it('a type code is only taken off the start, so "BP" in a shop name still matches the shop', () => {
    expect(newTransactions([bank[4]], [exported[4]])).toEqual([]);
  });
});

describe('dropExportTwins: twins saved before are taken out, the bank’s row kept', () => {
  it('drops each export row with a bank twin, and nothing else', () => {
    const extra = t('2026-04-01', -999, 'VT ONLY IN THE EXPORT');
    const { kept, removed } = dropExportTwins([...bank, ...exported, extra]);
    expect(removed).toEqual(exported);
    expect(kept).toEqual([...bank, extra]);
  });
  it('two export rows and one bank row: only one export row goes', () => {
    const { kept } = dropExportTwins([bank[0], exported[0], exported[0]]);
    expect(kept).toEqual([bank[0], exported[0]]);
  });
  it('the same text twice (a real repeat) is left alone', () => {
    const a = t('2026-04-01', -500, 'VT COFFEE CART');
    expect(dropExportTwins([a, a]).kept).toHaveLength(2);
  });
});
