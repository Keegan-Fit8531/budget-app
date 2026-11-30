import { describe, expect, it } from 'vitest';
import { paymentError } from './payments';

describe('paymentError (recording a payment)', () => {
  it('asks for an amount, and refuses more than is owed beyond $1 of rounding', () => {
    expect(paymentError(null, 20000, '$200')).toBe('Enter how much you paid.');
    expect(paymentError(0, 20000, '$200')).toBe('Enter how much you paid.');
    expect(paymentError(20100, 20000, '$200')).toBe('');
    expect(paymentError(20101, 20000, '$200')).toBe("That's more than the $200 owed.");
  });
});
