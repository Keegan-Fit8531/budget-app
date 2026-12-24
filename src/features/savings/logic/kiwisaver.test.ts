import { describe, expect, it } from 'vitest';
import { contributedBetween, employerIn, esctRate, isKiwiSaver, kiwiHistory, kiwiPerPay, recordReading, slipContribution } from './kiwisaver';
import { addDays } from '../../../core/dates';
import { applyProposal, preview } from '../../../services/reader/apply';
import { NEW_GOAL } from '../../../services/reader/check/draft';
import { review } from '../../../services/reader/check/review';
import { toDraft } from '../../../services/reader/check/toDraft';
import { mergeReads, parseReply } from '../../../services/reader/gemini';
import { seedBudget } from '../../../core/seed';
import type { Budget, SavingsGoal } from '../../../core/types';
import type { Extraction } from '../../../services/reader/types';

const budget = (): Budget => structuredClone(seedBudget);
const fig = (amount: string, label?: string) => ({ amount, ...(label ? { label } : {}) });
let n = 0;
const ids = () => `id${++n}`;

// A Kernel "Full breakdown" and the funds screen (13 Nov 2026), made up: opening + went in + earnings − tax = closing,
// and the funds add up to it.
const kernel: Extraction = {
  kind: 'kiwisaver',
  kiwisaver: {
    provider: 'Kernel KiwiSaver Plan', date: '2026-11-13', since: '2023-10-10',
    balance: fig('29000.45', 'Closing value'), opening: fig('6000.00', 'Opening value'),
    employee: fig('8000.25'), voluntary: fig('0.00'), employer: fig('5500.00'), government: fig('1500.00'), withdrawals: fig('0.00'),
    earnings: fig('8200.30', 'Investment Earnings or Losses (before tax)'), tax: fig('-200.10', 'PIE Tax'),
    funds: [{ name: 'Global 100', amount: fig('1210.50') }, { name: 'High Growth', amount: fig('26579.70') }, { name: 'S&P 500 (Unhedged)', amount: fig('1210.25') }],
  },
};

describe('KiwiSaver', () => {
  it('is a goal marked as one, or called KiwiSaver', () => {
    expect(isKiwiSaver({ name: 'KiwiSaver' })).toBe(true);
    expect(isKiwiSaver({ name: 'Kiwi Saver (Kernel)' })).toBe(true);
    expect(isKiwiSaver({ name: 'Retirement', kiwisaver: true })).toBe(true);
    expect(isKiwiSaver({ name: 'KiwiSaver', kiwisaver: false })).toBe(false);
    expect(isKiwiSaver({ name: 'Wedding' })).toBe(false);
  });

  // $10,480 taxable a month and 3.5% each, made up: your employer's $366.80, less 33% of its whole dollars ($120.78), is $246.02.
  const slip = (employerKiwisaver?: number, kiwisaver = 36680) => ({ payDay: '2026-11-19', net: 640000, taxableGross: 1048000, kiwisaver, employerKiwisaver });

  it('your employer’s part is what’s left after its tax, whichever figure was read from the payslip', () => {
    // The most a year at each rate, and a cent over.
    expect([18_720, 64_200, 93_720, 216_000].map((d) => [esctRate(d * 100), esctRate(d * 100 + 1)])).toEqual([[0.105, 0.175], [0.175, 0.3], [0.3, 0.33], [0.33, 0.39]]);
    // Before tax, after it, and the tax itself.
    for (const read of [36680, 24602, 12078]) {
      expect(employerIn(slip(read))).toBe(24602);
      // You put in more than they do (6%): theirs is told from the least an employer can pay.
      expect(employerIn(slip(read, 62880))).toBe(24602);
    }
    // They match your 6%: what's left after tax is more than the least before it.
    for (const read of [62880, 42156, 20724]) expect(employerIn(slip(read, 62880))).toBe(42156);
    // The rate goes by last year's pay, so it can be a step behind: 30% is $109.80.
    for (const read of [25700, 10980]) expect(employerIn(slip(read))).toBe(25700);
    // An employer who pays 5%, before tax; a figure that fits nothing and is too small to be before tax; none.
    expect(employerIn(slip(52400))).toBe(52400 - 17292);
    expect(employerIn(slip(27248))).toBe(27248);
    expect(employerIn(slip())).toBe(0);
    // 3% of pay is also 30% of the 10% you put in: it's what they pay, not the tax on more.
    expect(employerIn({ net: 460000, taxableGross: 650000, kiwisaver: 65000, employerKiwisaver: 19500 })).toBe(19500 - 5850);
    // The tax is cut to the cent, not rounded: 17.5% of $143 is $25.025. A contribution can be too: 3% of this pay is $314.457.
    expect(employerIn({ net: 330000, taxableGross: 410000, kiwisaver: 14350, employerKiwisaver: 14350 })).toBe(14350 - 2502);
    expect(employerIn({ net: 640000, taxableGross: 1048190, kiwisaver: 104819, employerKiwisaver: 31445 })).toBe(31445 - 10362);
  });

  it('a payslip’s tax read as the employer’s part: what’s saved, and shown first, is what reaches the fund', () => {
    const b = budget();
    const read: Extraction = { kind: 'payslip', payslip: { payDay: '2026-11-19', net: fig('6400.00'), taxableGross: fig('10480.00'), kiwisaver: fig('366.80'), employerKiwisaver: fig('120.78', 'ESCT') } };
    const { proposal } = review(toDraft(read, b, 'gemini', ids, '2026-11-16'), b, '2026-11-16');
    expect(preview(b, proposal!, '2026-11-16').lines).toContain('Payslip details saved: KiwiSaver $366.80 · employer KiwiSaver after tax $246.02.');
    upload(b, read);
    expect(slipContribution(b.payslips!['2026-11-19'])).toEqual({ you: 36680, employer: 24602, total: 61282 });
    expect(kiwiPerPay(b)?.total).toBe(61282);
  });

  it('a payday’s contributions count from the next working day: a balance on payday doesn’t have them yet', () => {
    const b = budget();
    b.settings = { ...b.settings, paydayDay: 19, saturday: 'friday', sunday: 'monday' };
    b.payslips = { '2026-11-19': slip(24602) };
    const goal: SavingsGoal = { id: 'k', name: 'KiwiSaver', accountId: 'k', balance: 1000000, asOf: '2026-11-01' };
    const went = (from: string, to: string) => contributedBetween(b, goal, from, to).amount;
    // Paid Thu 19 Nov: Friday. Paid Fri 18 Dec (the 19th is a Saturday): Monday.
    expect(['2026-11-18', '2026-11-19', '2026-11-20'].map((d) => went('2026-11-01', d))).toEqual([0, 0, 61282]);
    expect(['2026-12-18', '2026-12-20', '2026-12-21'].map((d) => went('2026-12-01', d))).toEqual([0, 0, 61282]);
    // So returns don't drop by them on payday.
    recordReading(goal, { date: '2026-11-19', balance: 1000500 });
    recordReading(goal, { date: '2026-11-20', balance: 1000500 + 61282 });
    expect(kiwiHistory(b, goal).map((p) => p.returns)).toEqual([0, 500, 500]);
    // Cut at any day, the two parts come to the whole: none is missed, or counted twice.
    const [a, z] = ['2026-11-01', '2027-02-28'], whole = went(a, z);
    expect(whole).toBe(4 * 61282);
    for (let d = a; d <= z; d = addDays(d, 1)) expect(went(a, d) + went(d, z)).toBe(whole);
    // Paid on a Saturday or a Sunday: Monday too.
    for (const day of ['2026-12-19', '2026-12-20']) {
      b.settings.paydayMoves = { '2026-12': day };
      expect(['2026-12-20', '2026-12-21'].map((d) => went('2026-12-01', d))).toEqual([0, 61282]);
    }
  });

  it('a Kernel breakdown read by Gemini: a new KiwiSaver goal with its opening and closing values, funds and returns', () => {
    const b = budget();
    const d = toDraft(kernel, b, 'gemini', ids, '2026-11-16');
    expect(d.kiwisaver.goalId).toBe(NEW_GOAL);
    const r = review(d, b, '2026-11-16');
    expect(r.issues.filter((i) => i.level === 'block')).toEqual([]);
    // Opening + contributions + earnings − tax is the closing value, so there's nothing to check.
    expect(r.issues).toEqual([]);
    const pv = preview(b, r.proposal!, '2026-11-16');
    expect(pv.lines).toContain('Funds: Global 100 $1,210.50 · High Growth $26,579.70 · S&P 500 (Unhedged) $1,210.25');
    expect(pv.lines).toContain('10 Oct 2023 to 13 Nov 2026: $15,000.25 went in, earned $8,000.20 after PIE tax.');
    applyProposal(b, r.proposal!, '2026-11-16');
    const g = b.savings!.find(isKiwiSaver)!;
    expect(g).toMatchObject({ name: 'KiwiSaver', balance: 2900045, asOf: '2026-11-13', kiwisaver: true, note: 'Kernel KiwiSaver Plan' });
    expect(b.split.some((l) => l.accountId === g.accountId)).toBe(false);
    expect(g.funds!.map((f) => f.name)).toEqual(['Global 100', 'High Growth', 'S&P 500 (Unhedged)']);
    const h = kiwiHistory(b, g);
    expect(h.map((p) => [p.date, p.balance])).toEqual([['2023-10-10', 600000], ['2026-11-13', 2900045]]);
    expect(h[1]).toMatchObject({ returns: 800020, putIn: 2100025, gain: 800020, stated: true });
    expect(h[1].funds.map((f) => f.value)).toEqual([121050, 2657970, 121025]);
  });

  it('a later statement goes to the same goal, and a bank balance in between is worked out from the statement’s contributions', () => {
    const b = budget();
    upload(b, kernel);
    const g = () => b.savings!.find(isKiwiSaver)!;
    // The bank connection brings in a balance a month later.
    recordReading(g(), { date: '2026-12-13', balance: 2988626 });
    expect(g()).toMatchObject({ balance: 2988626, asOf: '2026-12-13' });
    const h = kiwiHistory(b, g());
    // No statement covers it and there are no payslips: what went in isn't known, so it all counts as returns.
    expect(h[2]).toMatchObject({ gain: 88581, stated: false, inKnown: false });
    // Funds are shared out from the last split.
    expect(h[2].fundsEstimated).toBe(true);
    expect(h[2].funds.reduce((t, f) => t + f.value, 0)).toBeCloseTo(2988626, -1);
    // With a payslip, a payday's contributions come off.
    b.payslips = { '2026-11-19': slip(24602) };
    expect(kiwiHistory(b, g())[2]).toMatchObject({ gain: 88581 - 61282, inKnown: true });
    // An older balance (a statement from last year) slots in, the goal's balance stays.
    recordReading(g(), { date: '2025-11-13', balance: 2000000 });
    expect(g().balance).toBe(2988626);
    // Between two statement dates, the statement's average contribution per day is used.
    const mid = kiwiHistory(b, g()).find((p) => p.date === '2025-11-13')!;
    expect(mid.inKnown).toBe(true);
    // $15,000.25 went in over 1,130 days; 765 of them are before this balance.
    expect(mid.putIn).toBe(600000 + Math.round((1500025 * 765) / 1130));
  });

  it('an older statement for a KiwiSaver the bank connection set up keeps the bank’s newer balance', () => {
    const b = budget();
    b.savings = [{ id: 'ks', name: 'KiwiSaver', accountId: 'ks', balance: 2910000, asOf: '2026-11-17', note: 'Balance from Kernel Wealth through the bank connection.' }];
    const d = toDraft(kernel, b, 'gemini', ids, '2026-11-17');
    expect(d.kiwisaver.goalId).toBe('ks');
    const r = review(d, b, '2026-11-17');
    expect(r.issues.map((i) => i.text)).toContain('This is from 13 Nov, before the balance you have (17 Nov), so it’s added to the history and the balance stays.');
    applyProposal(b, r.proposal!, '2026-11-17');
    expect(b.savings[0]).toMatchObject({ balance: 2910000, asOf: '2026-11-17' });
    expect(b.savings[0].readings!.map((x) => x.date)).toEqual(['2023-10-10', '2026-11-13', '2026-11-17']);
    expect(kiwiHistory(b, b.savings[0]).map((p) => p.returns)).toEqual([0, 800020, 800020 + 2910000 - 2900045]);
  });

  it('a later balance the same day keeps the fund values it doesn’t give', () => {
    const goal: SavingsGoal = { id: 'k', name: 'KiwiSaver', accountId: 'k', balance: 0, asOf: '2026-01-01' };
    recordReading(goal, { date: '2026-11-13', balance: 2900045, funds: { 'High Growth': 2657970, 'Global 100': 242075 } });
    recordReading(goal, { date: '2026-11-13', balance: 2900100 });
    expect(goal.readings).toEqual([{ date: '2026-11-13', balance: 2900100, funds: { 'High Growth': 2657970, 'Global 100': 242075 } }]);
    expect(goal.funds!.map((f) => f.name)).toEqual(['High Growth', 'Global 100']);
    expect(goal.funds![0].color).not.toBe(goal.funds![1].color);
  });

  it('flags a breakdown that doesn’t add up, and blocks one with no date', () => {
    const b = budget();
    const bad = structuredClone(kernel);
    bad.kiwisaver!.balance = fig('35000.00');
    expect(review(toDraft(bad, b, 'gemini', ids, '2026-11-16'), b, '2026-11-16').issues.map((i) => i.text).join(' ')).toMatch(/come to \$29,000\.45, not the \$35,000 balance/);
    const undated = structuredClone(kernel);
    delete undated.kiwisaver!.date;
    expect(review(toDraft(undated, b, 'gemini', ids, '2026-11-16'), b, '2026-11-16').proposal).toBeNull();
  });

  it('Gemini’s reply: a KiwiSaver form, and a long PDF’s parts as one with each fund once', () => {
    const reply = { candidates: [{ content: { parts: [{ text: JSON.stringify({ kind: 'kiwisaver', payslip: null, statement: null, account: null, afterpay: null, kiwisaver: { ...kernel.kiwisaver, returns: null }, notes: null }) }] } }] };
    expect(parseReply(reply as never).kiwisaver?.balance?.amount).toBe('29000.45');
    const a: Extraction = { kind: 'kiwisaver', kiwisaver: { date: '2026-11-13', balance: fig('29000.45'), funds: [{ name: 'High Growth', amount: fig('26579.70') }] } };
    const c: Extraction = { kind: 'kiwisaver', kiwisaver: { since: '2023-10-10', funds: [{ name: 'high growth', amount: fig('26579.70') }, { name: 'Global 100', amount: fig('1210.50') }] } };
    expect(mergeReads([a, c]).kiwisaver).toEqual({ date: '2026-11-13', balance: fig('29000.45'), since: '2023-10-10', funds: [{ name: 'High Growth', amount: fig('26579.70') }, { name: 'Global 100', amount: fig('1210.50') }] });
  });
});

function upload(b: Budget, ex: Extraction) {
  const r = review(toDraft(ex, b, 'gemini', ids, '2026-11-16'), b, '2026-11-16');
  if (!r.proposal) throw new Error(r.issues.map((i) => i.text).join(' / '));
  applyProposal(b, r.proposal, '2026-11-16');
}

describe('KiwiSaver month by month', () => {
  it('fills the months between two balances from the account’s contributions, landing on each real balance', async () => {
    const { kiwiMonths } = await import('./kiwisaver');
    const goal = {
      id: 'k', name: 'KiwiSaver', accountId: 'ks', balance: 160000, asOf: '2026-04-30', kiwisaver: true,
      readings: [
        { date: '2026-01-15', balance: 100000 },
        { date: '2026-04-30', balance: 160000, statement: { since: '2026-01-15', employee: 30000, employer: 20000 } },
      ],
    };
    const b = {
      settings: { paydayDay: 19, saturday: 'friday', sunday: 'monday' }, payslips: {},
      accountTransactions: { ks: [
        { date: '2026-02-10', description: 'IRDRemittedContribution', amount: 20000 },
        { date: '2026-03-10', description: 'IRDRemittedContribution', amount: 20000 },
        { date: '2026-04-10', description: 'IRDRemittedContribution', amount: 10000 },
      ] },
    } as never;
    const m = kiwiMonths(b, goal as never);
    expect(m[0]).toMatchObject({ date: '2026-01-15', balance: 100000, actual: true });
    expect(m[m.length - 1]).toMatchObject({ date: '2026-04-30', balance: 160000, actual: true, putIn: 150000 });
    expect(m.map((x) => x.date)).toEqual(['2026-01-15', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    // What went in steps with each contribution.
    expect(m.map((x) => x.added)).toEqual([0, 0, 20000, 20000, 10000]);
    // Between balances it's estimated, and goes up rather than jumping at the end.
    expect(m[2].actual).toBe(false);
    expect(m[2].balance).toBeGreaterThan(100000);
    expect(m[2].balance).toBeLessThan(160000);

    // The bank gives a balance a day: still one a month, the last in it, with all that went in since the one before.
    const daily = { ...goal, asOf: '2026-05-20', balance: 170000, readings: [...goal.readings, ...['01', '02', '19', '20'].map((d, i) => ({ date: `2026-05-${d}`, balance: 161000 + i * 3000 }))] };
    const more = kiwiMonths({ ...b as object, accountTransactions: { ks: [{ date: '2026-05-10', description: 'IRDRemittedContribution', amount: 9000 }] } } as never, daily as never);
    expect(more.map((x) => x.date)).toEqual([...m.map((x) => x.date), '2026-05-20']);
    expect(more[5]).toMatchObject({ balance: 170000, actual: true });
    expect(more.reduce((t, x) => t + x.added, 0)).toBe(more[5].putIn - more[0].putIn);
  });
});
