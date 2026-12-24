import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { FundRows, type FundDraft } from './FundRows';

const draw = (funds: FundDraft[], known: string[]) => renderToString(createElement(FundRows, { funds, known, onChange: () => {} }));

it('writes out a fund you have, and gives only a new one a box for its name', () => {
  const html = draw([{ name: 'Harbour Global Shares (Unhedged) Fund', value: '' }, { name: 'Harbour Cash Fund', value: '1200.00' }, { name: '', value: '' }], ['Harbour Global Shares (Unhedged) Fund']);
  const names = [...html.matchAll(/<label[^>]*>([^<]*)<\/label>/g)].map((m) => m[1]);
  const boxes = [...html.matchAll(/<input aria-label="Fund"[^>]*value="([^"]*)"/g)].map((m) => m[1]);
  expect(names).toEqual(['Harbour Global Shares (Unhedged) Fund']);
  expect(boxes).toEqual(['Harbour Cash Fund', '']);
});

it('has a box for every amount, and a tap on a name goes to its own', () => {
  const html = draw([{ name: 'Growth', value: '10.00' }, { name: 'Balanced', value: '20.00' }], ['Growth', 'Balanced']);
  const amounts = Object.fromEntries([...html.matchAll(/<input ([^>]*class="amt"[^>]*)>/g)].map(([, a]) => [a.match(/ ?id="([^"]*)"/)![1], a.match(/value="([^"]*)"/)![1]]));
  const names = [...html.matchAll(/<label[^>]*for="([^"]*)"[^>]*>([^<]*)</g)].map((m) => `${m[2]} ${amounts[m[1]]}`);
  expect(names).toEqual(['Growth 10.00', 'Balanced 20.00']);
});
