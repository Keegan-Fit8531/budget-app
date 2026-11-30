import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findPrivate, privateTerms } from './realData';

// ---------------------------------------------------------------------------------------------
// The app is published from a public repo, so nothing of the owner's may be in it: not in tests, fixtures, notes,
// comments or the prompts sent to Gemini (which ship in the app). Use made-up numbers, names and shops
// (testing/fixtures.ts does). Two checks:
// - everywhere (GitHub too): every account and card number is one of the made-up ones below;
// - where the owner's budget is on this machine (../budget-data, as `npm run inspect` reads it): nothing matches
//   its numbers, references, people, card holder, employer, shops or plan figures (`realData.ts`), nor a word in
//   ../budget-data/private-words.txt (one per line: names, places, anything else the owner wants kept out).
// ---------------------------------------------------------------------------------------------

/** The account part (7 digits) of the made-up NZ account numbers in use: 12-3456-0654321-00 and friends. */
const MADE_UP_ACCOUNTS = new Set(['0000001', '0123456', '0654321']);
const MADE_UP_CARDS = new Set(['4111 **** **** 1234']);

const text = {
  ...import.meta.glob<string>(['/src/**/*.{ts,tsx,md,css}', '!/src/personal/**'], { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>(['/*.{md,json,ts,js,html}', '!/package-lock.json', '/scripts/**/*.{md,ts,mjs,sh}', '!/scripts/_try.ts', '/public/*.{js,webmanifest}'],
    { query: '?raw', import: 'default', eager: true }),
};
// The glob skips folders starting with a dot.
for (const f of ['/.claude/settings.json', ...readdirSync('.github/workflows').map((w) => `/.github/workflows/${w}`)]) text[f] = readFileSync(`.${f}`, 'utf8');

describe('no real account or card numbers in the repo (it is public)', () => {
  it('reads the files it checks', () => {
    expect(Object.keys(text).length).toBeGreaterThan(100);
    expect(Object.keys(text)).toEqual(expect.arrayContaining(['/AGENTS.md', '/package.json', '/.github/workflows/checks.yml']));
  });
  it('every NZ bank account number is a made-up one', () => {
    const found = Object.entries(text).flatMap(([f, t]) => [...t.matchAll(/(?<!\d)\d{2}[- ]\d{4}[- ](\d{7})[- ]\d{2,3}(?!\d)/g)]
      .filter((m) => !MADE_UP_ACCOUNTS.has(m[1])).map((m) => `${f}: ${m[0]}`));
    expect(found, 'use a made-up number, like 12-3456-0654321-00 (testing/fixtures.ts)').toEqual([]);
  });
  it('every card number is a made-up one', () => {
    const found = Object.entries(text).flatMap(([f, t]) => [...t.matchAll(/\d{4} \*{4} \*{4} \d{4}|\d{6}\*{6}\d{4}|\d{4}-\*{4}-\*{4}-\d{4}/g)]
      .filter((m) => !MADE_UP_CARDS.has(m[0]) && !/^411111\*{6}1234$|^4111-\*{4}-\*{4}-1234$/.test(m[0])).map((m) => `${f}: ${m[0]}`));
    expect(found, 'use a made-up card, like 4111 **** **** 1234').toEqual([]);
  });
});

const REAL = '../budget-data/budget.json';
const WORDS = '../budget-data/private-words.txt';
const real: unknown = existsSync(REAL) ? JSON.parse(readFileSync(REAL, 'utf8')) : undefined;
const words = existsSync(WORDS) ? readFileSync(WORDS, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];

describe('nothing from the owner’s real budget is in the repo', () => {
  it('finds each kind in a made-up budget, and leaves ordinary text alone', () => {
    const fake = {
      settings: { expectedPay: 512345 },
      accounts: [{ id: 'a', name: 'Spending', number: '01-0202-0303030-00', color: '#1AA89B' }],
      items: [{ id: 'r', name: 'Rent', amount: 39950 }, { id: 'p', name: 'Phone', amount: 4999 }, { id: 'g', name: 'Gym', amount: 20000 }],
      savings: [{ id: 's', name: 'Trip', people: ['Zed & Quill'], gifts: [{ person: 'Will' }] }],
      debts: [{ id: 'c', name: 'Fizz Card', kind: 'card' }, { id: 'm', name: 'Moana · bike', kind: 'person' }],
      accountTransactions: { a: [
        ...[1, 2, 3].map(() => ({ description: 'Fizz Card Quokkason Z 0011223344', amount: -5000 })),
        { description: 'Widgetworks Limited Salary October', amount: 512345 },
        { description: 'Shop ref Ab12Cd34', amount: -120000 },
      ] },
      shopGuesses: { 'tofu kingdom': 'eating-out', 'moe bloggs': 'transfers', 'the warehous': 'shopping', 'payment on': 'other' },
    };
    const terms = privateTerms(fake, ['Kowhai Street']);
    const kinds = (t: string) => findPrivate({ f: t }, terms).map((x) => x.replace(/^f:1 /, ''));
    expect(kinds('account 0303030, ref Ab12Cd34')).toEqual(['(a number or reference)']);
    expect(kinds('Zed, QUILL, Moana and Quokkason at Widgetworks')).toEqual(['(a name)']);
    expect(kinds('Tofu Kingdom Albany; paid Moe Bloggs')).toEqual(['(a shop or person)']);
    expect(kinds('rent 39950, $399.50 or 5,123.45')).toEqual(['(an amount)']);
    expect(kinds('lives on kowhai street')).toEqual(['(a private word)']);
    expect(findPrivate({ f: 'one\ntwo 39950' }, terms)).toEqual(['f:2 (an amount)']);
    // Ordinary words, round amounts, small ones, colours, dates, the shop's own spending and the app's address.
    expect(kinds('zed() will pay $200 (20000) or 4999 at The Warehouse, payment on 19 Nov, #1AA89B, 2026-11-19, 1200.00 · https://zed-q.github.io/app')).toEqual([]);
  });

  it.skipIf(!real)('checks every file against the real budget (../budget-data on this machine)', () => {
    expect(findPrivate(text, privateTerms(real, words)), 'this is from the owner’s real budget: make it up (testing/fixtures.ts), and never paste `npm run inspect` or screenshot output').toEqual([]);
  });
});
