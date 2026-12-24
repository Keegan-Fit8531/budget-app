import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { badFiles, LEAK_TERMS } from './leaks';
import { allTerms, commitsText, problems, readText, REAL, repoFiles, repoPaths } from './privacyScan';
import { findPrivate, privateTerms } from './realData';

// ---------------------------------------------------------------------------------------------
// The app is published from a public repo, so nothing of the owner's may be in it: not in tests, fixtures, notes,
// comments, commit messages or the prompts sent to Gemini (which ship in the app). Use made-up numbers, names
// and shops (testing/fixtures.ts does). Checked here, over every file git would commit and every commit on
// this branch:
// - everywhere (GitHub too): made-up account and card numbers only; no keys, tokens, email addresses or phone
//   numbers; no bank exports, documents, photos, screenshots or saved budgets (`leaks.ts`);
// - where the owner's budget is on this machine (../budget-data, as `npm run inspect` reads it): nothing from it
//   (`realData.ts`), nor a word in ../budget-data/private-words.txt.
// git (.githooks/) and Claude Code (.claude/settings.json) run the same checks before a commit, a push, and a
// command that sends text to GitHub (scripts/privacy-scan.ts), so nothing gets out before this test runs.
// ---------------------------------------------------------------------------------------------

/** The account part (7 digits) of the made-up NZ account numbers in use: 12-3456-0654321-00 and friends. */
const MADE_UP_ACCOUNTS = new Set(['0000001', '0123456', '0654321']);
const MADE_UP_CARDS = new Set(['4111 **** **** 1234']);

const text = repoFiles();
const real = existsSync(REAL);
const MAKE_IT_UP = 'from the owner’s real budget or private: make it up (testing/fixtures.ts), and never paste `npm run inspect` or screenshot output';

describe('no real account or card numbers in the repo (it is public)', () => {
  it('reads every file git would commit, the hidden folders too', () => {
    expect(Object.keys(text).length).toBeGreaterThan(100);
    expect(Object.keys(text)).toEqual(expect.arrayContaining(['AGENTS.md', 'package.json', '.github/workflows/checks.yml', '.claude/settings.json', '.gitignore']));
  });
  it('every NZ bank account number is a made-up one', () => {
    const found = Object.entries(text).flatMap(([f, t]) => [...t.matchAll(/(?<!\d)\d{2}[- ]?\d{4}[- ]?(\d{7})[- ]?\d{2,3}(?!\d)/g)]
      .filter((m) => !MADE_UP_ACCOUNTS.has(m[1])).map((m) => `${f}: ${m[0]}`));
    expect(found, 'use a made-up number, like 12-3456-0654321-00 (testing/fixtures.ts)').toEqual([]);
  });
  it('every card number is a made-up one', () => {
    const found = Object.entries(text).flatMap(([f, t]) => [...t.matchAll(/\d{4} \*{4} \*{4} \d{4}|\d{6}\*{6}\d{4}|\d{4}-\*{4}-\*{4}-\d{4}|(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g)]
      .filter((m) => !MADE_UP_CARDS.has(m[0]) && !/^411111\*{6}1234$|^4111-\*{4}-\*{4}-1234$/.test(m[0])).map((m) => `${f}: ${m[0]}`));
    expect(found, 'use a made-up card, like 4111 **** **** 1234').toEqual([]);
  });
});

describe('no keys, contact details or data files in the repo', () => {
  it('finds each kind, and leaves made-up ones alone', () => {
    const kinds = (t: string) => findPrivate({ f: t }, LEAK_TERMS).map((x) => x.replace(/^f:\d+ /, ''));
    expect(kinds(`token github_pat_${'A1'.repeat(15)}`)).toEqual(['(a GitHub token)']);
    expect(kinds(`key AIza${'x9'.repeat(18)}`)).toEqual(['(a Google (Gemini) key)']);
    expect(kinds(`user_token_${'ab12'.repeat(5)}`)).toEqual(['(a bank connection (Akahu) token)']);
    expect(kinds(`eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`)).toEqual(['(a signed token (a Supabase key or a login))']);
    // Built here, so this file itself has none of them.
    expect(kinds(`-----BEGIN RSA ${'PRIVATE KEY'}-----`)).toEqual(['(a secret key)']);
    expect(kinds(`mail ${['sam.brown', 'gmail.com'].join('@')}`)).toEqual(['(an email address)']);
    expect(kinds(`call ${['021', '123', '4567'].join(' ')} or ${['+64', '9', '123', '4567'].join(' ')}`)).toEqual(['(a phone number)']);
    expect(kinds('github_pat_test, AIza-test-key, sam@example.com, noreply@anthropic.com, react@18.3.1, 2026-11-19, 100200300')).toEqual([]);
  });
  it('finds a file that is data, not code', () => {
    const budget = JSON.stringify({ version: 1, accountTransactions: {} });
    expect(badFiles(['statement.pdf', 'src/x/export.CSV', 'shot.png', 'src/testing/real.json', '.env', 'src/personal/migrate.ts', 'notes/b.ts', 'public/icon.svg', 'package.json', '.env.example'],
      (p) => (p === 'notes/b.ts' ? budget : '')).map((x) => x.split(':')[0]))
      .toEqual(['statement.pdf', 'src/x/export.CSV', 'shot.png', 'src/testing/real.json', '.env', 'src/personal/migrate.ts', 'notes/b.ts']);
  });
  it('there are none in any file', () => {
    expect(problems(text, repoPaths(), readText, LEAK_TERMS), 'a key, contact details or a data file: take it out (keys stay in the browser)').toEqual([]);
  });
});

describe('nothing from the owner’s real budget is in the repo', () => {
  it('finds each kind in a made-up budget, and leaves ordinary text alone', () => {
    const fake = {
      settings: { expectedPay: 512345 },
      accounts: [{ id: 'a', name: 'Spending', number: ['01', '0202', '0303030', '00'].join('-'), color: '#1AA89B' }],
      items: [{ id: 'r', name: 'Rent', amount: 39950 }, { id: 'p', name: 'Phone', amount: 4999 }, { id: 'g', name: 'Gym', amount: 20000 }],
      savings: [{ id: 's', name: 'Trip', people: ['Zed & Quill'], gifts: [{ person: 'Will' }] }],
      debts: [{ id: 'c', name: 'Fizz Card', kind: 'card' }, { id: 'm', name: 'Moana · bike', kind: 'person' }],
      accountTransactions: { a: [
        ...[1, 2, 3].map(() => ({ description: 'Fizz Card Quokkason Z 0011223344', amount: -5000 })),
        { description: 'Widgetworks Limited Salary October', amount: 512345 },
        { description: 'Shop ref Ab12Cd34', amount: -120000 },
        { date: '2026-03-14', description: 'Lantern Noodles Card number', amount: -1745 },
        { date: '2026-03-14', description: 'Lantern Noodles Card number', amount: -2000 },
      ] },
      shopGuesses: { 'tofu kingdom': 'eating-out', 'moe bloggs': 'transfers', 'the warehous': 'shopping', 'payment on': 'other' },
    };
    const terms = privateTerms(fake, ['Kowhai Street']);
    const kinds = (t: string) => findPrivate({ f: t }, terms).map((x) => x.replace(/^f:1 /, ''));
    expect(kinds('account 0303030, ref Ab12Cd34')).toEqual(['(a number or reference)']);
    expect(kinds(`acct ${['01', '0202', '0303030', '00'].join(' ')}`)).toEqual(['(a number or reference)']);
    expect(kinds(`acct ${['01', '0202', '0303030', '000'].join('')}`)).toEqual(['(a number written another way)']);
    expect(kinds('Zed, QUILL, Moana and Quokkason at Widgetworks')).toEqual(['(a name)']);
    expect(kinds('Tofu Kingdom Albany; paid Moe Bloggs')).toEqual(['(a shop or person)']);
    expect(kinds('rent 39950, $399.50 or 5,123.45')).toEqual(['(an amount)']);
    expect(kinds('lives on kowhai street')).toEqual(['(a private word)']);
    // A payment: its day, amount and payee on one line, as a test or an export writes them. Any two of them could be anyone's.
    for (const l of ["row('2026-03-14', -1745, 'LANTERN NOODLES')", '14/03/26,Lantern Noodles,-$17.45', '2026-03-14|Lantern|-17.45|251.80']) expect(kinds(l)).toEqual(['(a real payment)']);
    for (const l of ["row('2026-03-15', -1745, 'Lantern')", "row('2026-03-14', -1746, 'Lantern')", "row('2026-03-14', -1745, 'Cafe Card number')", "row('2026-03-14', -2000, 'Lantern')"]) expect(kinds(l)).toEqual([]);
    expect(findPrivate({ f: 'one\ntwo 39950' }, terms)).toEqual(['f:2 (an amount)']);
    // A scrambled passcode: its salt and hash are private; its format and rounds are in the app's code.
    const locked = privateTerms({ ...fake, settings: { passcode: 'pbkdf2$310000$c2FsdHlTYWx0$aGFzaDEyMzQ1Ng==' } });
    expect(findPrivate({ f: 'pbkdf2$310000 and 310000 cents' }, locked)).toEqual([]);
    expect(findPrivate({ f: 'hash aGFzaDEyMzQ1Ng' }, locked)).toEqual(['f:1 (a number or reference)']);
    // Ordinary words, round amounts, small ones, colours, dates, the shop's own spending and the app's address.
    expect(kinds('zed() will pay $200 (20000) or 4999 at The Warehouse, payment on 19 Nov, #1AA89B, 2026-11-19, 1200.00 · https://zed-q.github.io/app')).toEqual([]);
  });

  it.skipIf(!real)('checks every file against the real budget (../budget-data on this machine)', () => {
    expect(findPrivate(text, allTerms()), MAKE_IT_UP).toEqual([]);
  });
});

describe('nothing private in this branch’s commits', () => {
  // A line added in one commit and deleted in the next is still in git for good, and so is every commit message.
  const branch = commitsText('origin/main..HEAD');
  it.skipIf(!branch)('no commit adds anything private, or a data file, even if a later one takes it out', () => {
    expect(problems(branch!.texts, branch!.added, () => null), `${MAKE_IT_UP}. Already committed: rewrite this branch's commits before pushing (ask the owner)`).toEqual([]);
  });
});
