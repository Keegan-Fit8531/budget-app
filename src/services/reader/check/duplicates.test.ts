import { describe, expect, it } from 'vitest';
import { newTransactions, withoutCopies } from './duplicates';
import type { Txn } from '../../../core/types';

// The same payments as the bank connection and as an export or statement word them (all made up).
const t = (date: string, amount: number, description: string, merchant?: string): Txn => ({ date, amount, description, ...(merchant ? { merchant } : {}) });
const bank = [
  t('2026-01-22', -5130, 'Spark Pay Mo Card number: 4111 **** **** 1234', 'Spark'),
  t('2026-01-22', -6240, 'Gem Visa J Smith 000000123456 000011112222'),
  t('2026-11-25', -8400, 'To: 12-3456-0654321-00 Debit Transfer 101530'),
  t('2026-03-12', 27500, 'Kernel Consols Withdrawal Piano'),
  t('2026-02-10', -2300, 'Bp Connect Lincoln Rd Card number: 4111 **** **** 1234', 'BP'),
];
const exported = [
  t('2026-01-22', -5130, 'VT SPARK PAY MO'),
  t('2026-01-22', -6240, 'BP Gem Visa J Smith 000000123456 0000111'),
  t('2026-11-25', -8400, '12-3456-0654321-00 · Transfer'),
  t('2026-03-12', 27500, 'DC Kernel Consols Withdrawal Piano'),
  t('2026-02-10', -2300, 'VT BP CONNECT LINCOLN'),
];

describe('one payment from the bank connection and from an export is kept once', () => {
  it('an export over what the bank already sent adds nothing', () => {
    expect(newTransactions(bank, exported, 'account')).toEqual([]);
  });
  it('the bank sending what an export already added adds nothing', () => {
    expect(newTransactions(exported, bank, 'account')).toEqual([]);
  });
  it('repeats on one day still count separately (4 car washes, 2 already saved)', () => {
    const wash = t('2026-05-01', -1500, 'Sparkle Wash Card number: 4111 **** **** 1234');
    expect(newTransactions([wash, wash], [wash, wash, wash, wash], 'account')).toHaveLength(2);
  });
  it('a different payee on the same day for the same amount is new', () => {
    expect(newTransactions(bank, [t('2026-01-22', -5130, 'VT COUNTDOWN')], 'account')).toHaveLength(1);
  });
  it('a type code is only taken off the start, so "BP" in a shop name still matches the shop', () => {
    expect(newTransactions([bank[4]], [exported[4]], 'account')).toEqual([]);
  });
  it('a shop with a name of 3 letters matches, whatever its card number looks like', () => {
    const [a, x] = [t('2026-03-18', -1840, 'Zap Card number: 4111 **** **** 1234'), t('2026-03-18', -1840, 'VT ZAP 411111******1234 Orig date 17/03/2026')];
    expect(newTransactions([a], [x], 'account')).toEqual([]);
    expect(withoutCopies([a, x], 'account')).toEqual([a]);
  });
});

describe('an export dates a payment up to 5 days late (made in the evening, at a weekend or before a holiday)', () => {
  // Thursday evening before Easter, which an export has as Tuesday.
  const paid = t('2026-04-02', -5130, 'Spark Pay Mo Card number: 4111 **** **** 1234'), late = t('2026-04-07', -5130, 'VT SPARK PAY MO');
  it('it’s the same payment, whichever came first', () => {
    expect(newTransactions([paid], [late], 'account')).toEqual([]);
    expect(newTransactions([late], [paid], 'account')).toEqual([]);
    expect(withoutCopies([paid, late], 'account')).toEqual([paid]);
  });
  it('a day more, or dated before the bank’s, is another payment', () => {
    for (const other of [{ ...late, date: '2026-04-08' }, { ...late, date: '2026-04-01' }]) {
      expect(newTransactions([paid], [other], 'account')).toEqual([other]);
      expect(withoutCopies([paid, other], 'account')).toEqual([paid, other]);
    }
  });
  it('two rows from the bank are never one payment (the same lunch two days running)', () => {
    const next = { ...paid, date: '2026-04-03' };
    expect(newTransactions([paid], [paid, next], 'account')).toEqual([next]);
    expect(newTransactions([next], [paid], 'account')).toEqual([paid]);
    expect(withoutCopies([paid, next], 'account')).toEqual([paid, next]);
  });
  it('nor are two from exports (a newer export, with the next day’s bus fare)', () => {
    const next = { ...late, date: '2026-04-08' };
    expect(newTransactions([late], [late, next], 'account')).toEqual([next]);
    expect(newTransactions([late], [next], 'account')).toEqual([next]);
  });
  it('the same lunch three days running: each of the export’s is one of the bank’s, and a fourth is new', () => {
    const days = (list: string[], from: Txn) => list.map((date) => ({ ...from, date }));
    const saved = days(['2026-04-08', '2026-04-09', '2026-04-10'], paid), sent = days(['2026-04-08', '2026-04-10', '2026-04-13'], late);
    expect(newTransactions(saved, sent, 'account')).toEqual([]);
    expect(newTransactions(saved, [...sent, { ...late, date: '2026-04-14' }], 'account')).toHaveLength(1);
    expect(withoutCopies([...saved, ...sent], 'account')).toEqual(saved);
  });
  it('transfers of one amount made at different times are two', () => {
    const bankSays = t('2026-03-15', 6500, 'From: 12-3456-0654321-54 Credit Transfer 081512'), other = t('2026-03-16', 6500, 'DC 12-3456-0654321-54 CREDIT TRANSFER 173045');
    expect(newTransactions([bankSays], [other], 'account')).toEqual([other]);
    expect(withoutCopies([bankSays, other], 'account')).toEqual([bankSays, other]);
    const same = { ...other, description: 'DC 12-3456-0654321-54 CREDIT TRANSFER 081512' };
    expect(withoutCopies([bankSays, other, same], 'account')).toEqual([bankSays, other]);
    // On one day too, among those saved; a statement read again can misread a digit, so it adds nothing.
    const sameDay = { ...other, date: '2026-03-15' };
    expect(withoutCopies([bankSays, sameDay], 'account')).toEqual([bankSays, sameDay]);
    expect(newTransactions([bankSays], [sameDay], 'account')).toEqual([]);
  });
  it('a statement’s row has no type code, only capitals the bank connection never sends', () => {
    const [bankSays, printed] = [t('2026-03-07', -3350, 'Harbour Insurance'), t('2026-03-09', -3350, 'HARBOUR Insurance')];
    expect(newTransactions([bankSays], [printed], 'account')).toEqual([]);
    expect(withoutCopies([bankSays, printed], 'account')).toEqual([bankSays]);
    // Except on a cash machine's row, which is the bank's by its card number.
    const [cash, copy] = [t('2026-03-07', -7100, 'ANZ S3A1234 Bay Rd Card number: 4111 **** **** 1234'), t('2026-03-09', -7100, 'AT ANZ S3A1234 BAY RD 411111******1234')];
    expect(withoutCopies([cash, copy], 'account')).toEqual([cash]);
  });
  it('a card’s own list goes by its own dates, all in capitals: two days apart is two', () => {
    const list = [t('2026-04-08', -1200, 'Bay Ferry'), t('2026-04-09', -1200, 'BAY FERRY AUCKLAND')];
    expect(newTransactions([list[0]], [list[1]], 'debt')).toEqual([list[1]]);
    expect(withoutCopies(list, 'debt')).toEqual(list);
  });
});

describe('withoutCopies: copies saved before are taken out, the bank’s row kept', () => {
  it('drops each export row the bank has too, and nothing else', () => {
    const extra = t('2026-04-01', -999, 'VT ONLY IN THE EXPORT');
    expect(withoutCopies([...bank, ...exported, extra], 'account')).toEqual([...bank, extra]);
  });
  it('two export rows and one bank row: only one export row goes', () => {
    expect(withoutCopies([bank[0], exported[0], exported[0]], 'account')).toEqual([bank[0], exported[0]]);
  });
  it('the same text twice (a real repeat) is left alone', () => {
    const a = t('2026-04-01', -500, 'VT COFFEE CART');
    expect(withoutCopies([a, a], 'account')).toHaveLength(2);
  });
  it('one payment from two exports, worded their own way: the fuller one stays', () => {
    const [short, full] = [t('2026-06-03', -8250, '12-3456-0654321-00'), t('2026-06-03', -8250, 'DC 12-3456-0654321-00 DEBIT FUNDS TRANSFER')];
    expect(withoutCopies([short, full], 'account')).toEqual([full]);
  });
});
