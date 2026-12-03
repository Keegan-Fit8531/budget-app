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

it('every New Zealand fuel brand is fuel, even as a pending line of just the brand and the town', () => {
  for (const d of ['Z Lincoln Rd', 'VT Z LINCOLN', 'Z ENERGY LINCOLN', 'Caltex Lincoln', 'U-Go Lincoln', 'BP Connect Lincoln', 'Mobil Lincoln',
    'Gull Lincoln', 'NPD Lincoln', 'Astra Energy Lincoln', 'Waitomo Lincoln', 'Allied Lincoln', 'GAS Lincoln', 'Gasoline Alley Lincoln',
    'Challenge Lincoln', 'Tasman Lincoln', 'TASMAN FUEL LINCOLN Card number: 4111 **** **** 1234', 'Fern Energy Lincoln', 'McFall Fuel Lincoln',
    'McKeown Lincoln', 'RD Petroleum Lincoln', "Pak N Save Fuel Lincoln"]) {
    expect(categorize(d), d).toMatchObject({ category: 'transport', shop: 'Fuel' });
  }
});

it('shops that only look like a fuel brand aren’t fuel', () => {
  for (const d of ['Allied Pickfords Lincoln', 'Zara Lincoln', 'Gasworks Cafe', 'Spark Mobile', 'Zest Lincoln', 'Fernz Garden Centre']) {
    expect(categorize(d).shop, d).not.toBe('Fuel');
  }
});
