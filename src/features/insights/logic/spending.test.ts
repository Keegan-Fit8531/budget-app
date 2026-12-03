import { expect, it } from 'vitest';
import { categorize } from './spending';

it('short capitals in a shop name stay capitals', () => {
  expect(categorize('SPARK NZ TRADING Auckland').shop).toBe('Spark NZ');
});

it('an export’s type code isn’t part of the shop: "BP" (bill payment) isn’t BP fuel, but "VT BP CONNECT" is', () => {
  expect(categorize('BP Q Mastercard J Smith ID1234567890')).toMatchObject({ category: 'transfers' });
  expect(categorize('BP Kernel - Adminis Cus J Smith').category).toBe('transfers');
  expect(categorize('BP Sam Brown BILL PAYMENT').shop).not.toBe('Fuel');
  expect(categorize('VT BP CONNECT LINCOLN')).toMatchObject({ category: 'transport', shop: 'Fuel' });
  expect(categorize('Bp Connect Lincoln Rd Card number: 4111 **** **** 1234')).toMatchObject({ category: 'transport', shop: 'Fuel' });
  // One shop, however the row was worded.
  expect(categorize('VT ACME GAMES').shop).toBe(categorize('Acme Games').shop);
});

it('Tasman stations are fuel, named by their town and nothing else ("Tasman Lincoln")', () => {
  expect(categorize('Tasman Lincoln')).toMatchObject({ category: 'transport', shop: 'Fuel' });
  expect(categorize('TASMAN FUEL LINCOLN Card number: 4111 **** **** 1234').shop).toBe('Fuel');
});
