import { addDays, type ISODate } from '../core/dates';
import type { Budget, GoalCost, Item, KiwiReading, SplitLine, Txn } from '../core/types';
import { budget } from './fixtures';

// ---------------------------------------------------------------------------------------------
// A made-up budget about the size of a real one, with one of everything the app can hold, as saved on
// Sat 19 Dec 2026 (payday was Fri 18 Dec). For whole-app checks: `npm run compare`, `npm run speed` and
// the test that counts the work one change does. A test of one rule is easier to read with a small budget
// from fixtures.ts.
// ---------------------------------------------------------------------------------------------

const SAVED = '2026-12-19';
const number = (suffix: string) => `12-3456-0654321-${suffix}`;

/** The same transactions every time: `shops` in turn, one every `every` days back from the day it was saved. */
function spending(shops: [string, number][], days: number, every: number): Txn[] {
  const out: Txn[] = [];
  for (let back = days; back >= 0; back -= every) {
    const [description, amount] = shops[(back / every) % shops.length];
    out.push({ date: addDays(SAVED, -back), description, amount: -(amount + (back % 7) * 110) });
  }
  return out;
}
const monthly = (description: string, amount: number, dates: ISODate[]): Txn[] => dates.map((date) => ({ date, description, amount }));
const byDate = (...lists: Txn[][]): Txn[] => lists.flat().sort((a, b) => a.date.localeCompare(b.date));

const item = (id: string, name: string, accountId: string, amount: number, frequency: Item['frequency'], start: ISODate, more: Partial<Item> = {}): Item =>
  ({ id, name, accountId, amount, frequency, start, ...more });
const cost = (id: string, name: string, category: string, amount: number, more: Partial<GoalCost> = {}): GoalCost => ({ id, name, category, amount, ...more });

export function fullBudget(): Budget {
  const b = budget();
  b.updatedAt = `${SAVED}T20:00:00.000Z`;
  b.settings.autoBalance = true;
  b.settings.budgetStart = '2026-09-18';
  b.settings.payAccountId = 'day';
  b.settings.rule = { name: 'Custom', needs: 55, wants: 20, savings: 25 };
  b.accounts = [
    { id: 'day', name: 'Everyday', kind: 'bank', color: '#6366F1', groupId: 'lifestyle', number: number('00'), note: 'Pay lands here' },
    { id: 'rent', name: 'Rent', kind: 'bank', color: '#14A38B', groupId: 'needs', number: number('50') },
    { id: 'food', name: 'Food and gas', kind: 'bank', color: '#F59E0B', groupId: 'needs', number: number('55'), round: 1000 },
    { id: 'bills', name: 'Misc bills', kind: 'bank', color: '#0EA5E9', groupId: 'needs', number: number('54') },
    { id: 'car', name: 'Car maintenance', kind: 'bank', color: '#8B5CF6', groupId: 'needs', number: number('56') },
    { id: 'fun', name: 'Weekly allowance', kind: 'bank', color: '#E0527F', groupId: 'lifestyle', number: number('57') },
    { id: 'wedding', name: 'Wedding fund', kind: 'bank', color: '#DB2777', groupId: 'savings', number: number('58'), round: 5000 },
    { id: 'rainy', name: 'Rainy day', kind: 'bank', color: '#0D9488', groupId: 'savings' },
    { id: 'kiwi', name: 'KiwiSaver', kind: 'bank', color: '#65A30D', groupId: 'savings' },
    { id: 'gem', name: 'Gem Visa', kind: 'external', color: '#7C3AED', groupId: 'debt' },
    { id: 'qcard', name: 'Q Mastercard', kind: 'external', color: '#DC2626', groupId: 'debt' },
    { id: 'afterpay', name: 'Afterpay', kind: 'external', color: '#059669', groupId: 'debt' },
    { id: 'jo', name: 'Jo', kind: 'external', color: '#CA8A04', groupId: 'debt' },
    { id: 'old', name: 'Old account', kind: 'bank', color: '#64748B', groupId: 'lifestyle', archived: true },
  ];
  b.items = [
    item('rent', 'Rent', 'rent', 31000, 'weekly', '2026-01-08'),
    item('shop', 'Food shop', 'food', 20000, 'weekly', '2026-01-08', { envelope: 'week' }),
    item('gas', 'Car gas', 'food', 25000, 'monthly', '2026-11-01', { envelope: 'month' }),
    item('scoot', 'Scooter gas', 'food', 5000, 'monthly', '2026-11-01', { envelope: 'month', envelopeUnder: 4000 }),
    item('phone', 'Phone plan', 'bills', 9000, 'monthly', '2026-01-22', { paidBack: [{ who: 'Alex', amount: 3000 }] }),
    item('net', 'Internet', 'bills', 8500, 'monthly', '2026-01-28', { note: 'Fibre' }),
    item('power', 'Power', 'bills', 16000, 'monthly', '2026-01-05'),
    item('tv', 'Streaming', 'bills', 2000, 'monthly', '2026-01-31'),
    item('gym', 'Gym', 'bills', 4000, 'fortnightly', '2026-11-20'),
    item('kindy', 'Kindergarten', 'bills', 6000, 'weekly', '2026-02-02', { breaks: [{ from: '2026-12-21', to: '2027-01-31' }] }),
    item('cover', 'Contents insurance', 'bills', 61000, 'yearly', '2024-02-29'),
    item('dentist', 'Dentist', 'bills', 24000, 'once', '2027-01-12'),
    item('apps', 'Apple', 'bills', 1949, 'once', '2026-12-28', { onOrder: true, note: 'Order MADEUP123' }),
    item('gone', 'Old subscription', 'bills', 1500, 'monthly', '2026-02-10', { end: '2026-10-31' }),
    item('wof', 'WOF', 'car', 9000, 'yearly', '2026-10-19', { setAside: true }),
    item('tyres', 'Tyres', 'car', 48000, 'yearly', '2026-09-19', { setAside: true, maxSaved: 60000 }),
    item('hair', 'Haircut', 'car', 3000, 'monthly', '2026-09-19', { setAside: true, maxSaved: 6000 }),
    item('pocket', 'Weekly allowance', 'fun', 10000, 'weekly', '2026-01-07', { showInWeeks: true, skipIfWithin: 1 }),
    item('club', 'Club fees', 'old', 2500, 'monthly', '2026-03-14', { end: '2026-08-31' }),
  ];
  const line = (accountId: string, mode: SplitLine['mode'], amount = 0): SplitLine => ({ accountId, mode, amount });
  b.split = [
    line('rent', 'fixed', 140000), line('food', 'smooth'), line('bills', 'exact'), line('car', 'smooth'), line('fun', 'exact'),
    line('wedding', 'fixed', 60000), line('rainy', 'fixed', 10000), line('gem', 'exact'), line('qcard', 'exact'), line('afterpay', 'exact'), line('jo', 'exact'),
  ];
  b.payActuals = { '2026-10-19': 500000, '2026-11-19': 512000, '2026-12-18': 500000 };
  b.payslips = { '2026-11-19': { payDay: '2026-11-19', net: 512000, taxableGross: 720000, paye: 160000, studentLoan: 30000, kiwisaver: 21600, employerKiwisaver: 21600 } };

  const months = (day: string) => ['2026-10', '2026-11', '2026-12'].map((m) => `${m}-${day}`).filter((d) => d <= SAVED);
  b.debts = [
    { id: 'loan', name: 'Student loan', kind: 'loan', accountId: 'loan', color: '#475569', plans: [], payroll: { perPay: 30000, applied: ['2026-11-19'] }, balance: { amount: 1970000, asOf: '2026-11-19' } },
    {
      id: 'gem', name: 'Gem Visa', kind: 'card', rules: 'gem', accountId: 'gem', holdAccountId: 'bills', statementDay: 21, limit: 800000, rate: 29.49,
      balance: { amount: 325000, asOf: SAVED }, checkedOn: SAVED,
      plans: [
        { id: 'g1', name: 'Purchases Sep – Oct 2026', type: 'interest-free', original: 150000, remaining: 110000, asOf: SAVED, purchaseDate: '2026-09-25', ends: '2027-04-20' },
        { id: 'g2', name: 'Fridge', type: 'equal', original: 180000, remaining: 165000, asOf: SAVED, purchaseDate: '2026-10-10', months: 12 },
        { id: 'g3', name: 'Purchases Nov – Dec 2026', type: 'interest-free', original: 50000, remaining: 50000, asOf: SAVED, purchaseDate: '2026-12-02', ends: '2027-06-20' },
      ],
      history: [{ amount: 360000, asOf: '2026-10-21' }, { amount: 345000, asOf: '2026-11-21' }, { amount: 325000, asOf: SAVED }],
      transactions: byDate(spending([['Noel Leeming Queen St', 26000], ['Kmart Newtown', 4500], ['Bunnings Petone', 8800]], 90, 6), monthly('Payment Received - Thank You', 30000, months('16'))),
      pending: [{ date: SAVED, description: 'Mitre 10 Petone', amount: -6200 }],
      statementDue: { date: '2026-11-21', minimum: 4000, avoidInterest: 30000, by: '2026-12-16' },
    },
    {
      id: 'qcard', name: 'Q Mastercard', kind: 'card', rules: 'mastercard', accountId: 'qcard', limit: 400000, balance: { amount: 82000, asOf: SAVED },
      plans: [{ id: 'q1', name: 'Flights', type: 'interest-free', original: 60000, remaining: 40000, asOf: SAVED, purchaseDate: '2026-11-04', months: 6 }],
      transactions: byDate(spending([['Countdown Lower Hutt', 5200], ['McDonalds 123 Queen St', 1850], ['Bp Connect Petone', 3600], ['Uber Eats', 3200], ['Mylotto.co.nz', 700]], 180, 1), monthly('Payment Received - Thank You', 45000, months('19'))),
    },
    {
      id: 'afterpay', name: 'Afterpay', kind: 'bnpl', rules: 'afterpay', accountId: 'afterpay',
      plans: [
        { id: 'a1', name: 'Spotlight NZ', type: 'afterpay', original: 8000, remaining: 4000, asOf: SAVED, purchaseDate: '2026-11-25', instalments: [{ date: '2026-12-23', amount: 2000, label: '3 of 4' }, { date: '2027-01-06', amount: 2000, label: '4 of 4' }] },
        { id: 'a2', name: 'The Warehouse', type: 'afterpay', original: 12000, remaining: 9000, asOf: SAVED, purchaseDate: '2026-12-09', instalments: [{ date: '2026-12-23', amount: 3000, label: '2 of 4' }, { date: '2027-01-06', amount: 3000, label: '3 of 4' }, { date: '2027-01-20', amount: 3000, label: '4 of 4' }] },
      ],
    },
    { id: 'jo', name: 'Jo · trailer', kind: 'person', accountId: 'jo', plans: [{ id: 'j1', name: 'Trailer', type: 'balance', original: 80000, remaining: 60000, asOf: SAVED, purchaseDate: '2026-08-01', payment: 10000 }] },
  ];

  const readings: KiwiReading[] = [
    { date: '2026-03-31', balance: 2400000, funds: { Growth: 1600000, Balanced: 800000 } },
    { date: '2026-06-30', balance: 2510000, funds: { Growth: 1690000, Balanced: 820000 } },
    { date: '2026-09-30', balance: 2690000, funds: { Growth: 1850000, Balanced: 840000 }, statement: { since: '2026-04-01', employee: 130000, employer: 107000, government: 26000, earnings: 34000, tax: 7000 } },
    { date: SAVED, balance: 2740000, funds: { Growth: 1880000, Balanced: 860000 } },
  ];
  b.costCategories = ['Venue', 'Food and drink', 'Attire', 'Other'];
  b.savings = [
    {
      id: 'wedding', name: 'Wedding', accountId: 'wedding', balance: 1240000, asOf: SAVED, target: 3000000, targetDate: '2027-11-20', otherPerPay: 40000, note: 'Garden, 60 guests',
      people: ['Me', 'Sam'], personBase: { Me: 400000, Sam: 200000 },
      gifts: [
        { id: 'w1', amount: 150000, date: '2026-10-03', note: 'From Mum and Dad', person: 'Sam', received: true },
        { id: 'w2', amount: 40000, date: '2026-11-19', person: 'Sam', received: true },
        { id: 'w3', amount: 20000, date: '2026-12-01', note: 'Car repair', person: 'Me', received: true, out: true },
        { id: 'w4', amount: 100000, date: '2027-03-01', note: 'Nana', received: false },
      ],
      costs: [
        cost('c1', 'Garden hire', 'Venue', 600000, { due: '2027-02-15', spends: [{ id: 's1', amount: 150000, date: '2026-10-12', note: 'Deposit' }] }),
        cost('c2', 'Marquee', 'Venue', 320000, { due: '2027-08-01' }),
        cost('c3', 'Caterer', 'Food and drink', 780000, { due: '2027-10-20', spends: [{ id: 's2', amount: 100000, date: '2026-11-02' }] }),
        cost('c4', 'Cake', 'Food and drink', 45000),
        cost('c5', 'Dress', 'Attire', 240000, { paid: true, paidOutside: true, paidOn: '2026-11-14', paidSplit: [{ person: 'Sam', amount: 140000 }, { person: 'Me', amount: 100000 }] }),
        cost('c6', 'Suits', 'Attire', 90000, { spends: [{ id: 's3', amount: 95000, date: '2026-12-05', note: 'Two suits' }], paid: true }),
        cost('c7', 'Rings', 'Other', 200000, { due: '2027-06-01' }),
        cost('c8', 'Celebrant', 'Other', 50000, { paid: true, paidOutside: true, paidBy: 'Sam', paidOn: '2026-12-10' }),
      ],
    },
    { id: 'rainy', name: 'Rainy day', accountId: 'rainy', balance: 180000, asOf: SAVED, target: 500000, bankBalance: { amount: 150000, asOf: SAVED }, wallet: { amount: 30000, asOf: SAVED, from: 'acc_wallet' } },
    { id: 'kiwi', name: 'KiwiSaver', accountId: 'kiwi', kiwisaver: true, balance: 2740000, asOf: SAVED, readings, funds: [{ name: 'Growth', color: '#65A30D' }, { name: 'Balanced', color: '#0EA5E9' }] },
  ];

  const asOf = SAVED;
  b.balances = {
    rent: { amount: 142000, asOf }, food: { amount: 96000, asOf }, bills: { amount: 118000, asOf }, car: { amount: 24000, asOf },
    fun: { amount: 41000, asOf }, wedding: { amount: 1240000, asOf }, rainy: { amount: 180000, asOf },
  };
  b.accountHistory = {
    bills: [{ id: 'h1', date: '2026-11-19', kind: 'balance', amount: 126000 }, { id: 'h2', date: asOf, kind: 'balance', amount: 118000 }],
    car: [{ id: 'h3', date: '2026-12-08', kind: 'cost', amount: 5000, note: 'Puncture' }, { id: 'h4', date: asOf, kind: 'balance', amount: 24000 }],
  };
  const paydays = ['2026-10-19', '2026-11-19', '2026-12-18'];
  const sent = (suffix: string, amount: number) => monthly(`To: ${number(suffix)} Debit Transfer 1234`, -amount, paydays);
  const got = (amount: number) => monthly(`From: ${number('00')} Credit Transfer 1234`, amount, paydays);
  b.accountTransactions = {
    day: byDate(monthly('Acme Ltd Salary', 500000, paydays), sent('50', 140000), sent('55', 116000), sent('54', 72000), sent('58', 60000),
      spending([['Countdown Lower Hutt', 14800], ['Bp Connect Petone', 8200], ['Four Square Eastbourne', 2300]], 88, 4)),
    rent: byDate(got(140000), monthly('Harbour Property Mgmt', -31000, [...Array(12)].map((_, i) => addDays('2026-10-01', i * 7)).filter((d) => d <= SAVED))),
    food: byDate(got(116000), spending([['Pak N Save Petone', 17200], ['Z Petone', 7600], ['New World Railway', 9100], ['Mobil Naenae', 2800]], 84, 4)),
    bills: byDate(got(72000), monthly('Spark NZ', -9000, months('22')), monthly('Contact Energy', -16000, months('05')), monthly('Netflix.com', -2000, months('30')), monthly('Alex phone', 3000, months('24'))),
    fun: byDate(got(40000), spending([['Cafe Ruby', 1450], ['Event Cinemas', 3900], ['Kebab House', 1800]], 80, 5)),
  };
  b.pendingTransactions = { day: [{ date: SAVED, description: 'Countdown Lower Hutt', amount: -4300 }] };
  b.bankLinks = { b0: 'account:day', b1: 'account:rent', b2: 'account:food', b3: 'account:bills', b4: 'account:fun', b5: 'debt:qcard', b6: 'debt:gem' };
  b.bankSeen = Object.fromEntries(Object.values(b.bankLinks).map((k) => [k, `${SAVED}T19:30:00.000Z`]));
  b.shopCategories = { 'event cinemas': 'games' };
  b.overrides = { '2027-02-19': { rainy: 25000 } };
  b.reviews = {
    '2026-11-19': {
      from: '2026-11-19', to: '2026-12-17', made: '2026-12-18T20:10:00.000Z', pay: 512000, spent: 184000, count: 61,
      categories: [{ label: 'Groceries', total: 92000, count: 24 }, { label: 'Transport and car', total: 38000, count: 9 }], sources: ['Q Mastercard', 'Everyday'],
      headline: 'Groceries held steady', summary: 'A quiet pay.', good: ['Takeaways were down.'], bad: ['Three fuel fills in a week.'], tips: ['Move the gym to payday.'],
    },
  };
  return b;
}
