import { describe, expect, it } from 'vitest';
import { periodContaining } from '../../../engine/periods';
import { exportFileName, exportablePeriods, monthSheets, periodLabel } from './export';
import { seedBudget } from '../../../core/seed';
import type { Budget } from '../../../core/types';
import { heldGemBudget } from '../../../testing/fixtures';

function budget(): Budget {
  const b = structuredClone(seedBudget);
  b.settings.paydayDay = 19;
  b.settings.expectedPay = 500000;
  b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
  b.split.push({ accountId: 'bills', amount: 120000, mode: 'fixed' });
  b.items.push({ id: 'rent', name: 'Rent', amount: 25000, frequency: 'weekly', start: '2026-11-20', accountId: 'bills' });
  return b;
}

type AnyCell = { value?: unknown } | null | undefined;
const values = (rows: unknown[][]) => rows.map((r) => r.map((c) => (c as AnyCell)?.value ?? null));

describe('month export', () => {
  const today = '2026-11-12';

  it('offers recorded past pays through the next 12 to come', () => {
    const b = budget();
    b.payActuals['2026-08-19'] = 480000;
    const list = exportablePeriods(b, today);
    expect(list[0].start).toBe('2026-08-19');
    expect(list[list.length - 1].start).toBe('2027-10-19');
    expect(new Set(list.map((p) => p.start)).size).toBe(list.length);
    expect(exportablePeriods(budget(), today)[0].start).toBe('2026-10-19');
  });

  it('writes the pay, the split and every payment as numbers that add up', () => {
    const b = budget();
    const p = periodContaining('2026-11-19', b.settings);
    const [summary, accounts, payments] = monthSheets(b, p, today);
    expect(periodLabel(p)).toBe('November 2026 pay');
    expect(exportFileName(p)).toBe('budget-2026-11-november-pay.xlsx');
    const s = values(summary.data);
    expect(s.find((r) => r[0] === 'Pay')![1]).toBe(5000);
    expect(s.find((r) => r[0] === 'Total sent to accounts')![1]).toBe(1200);
    expect(s.find((r) => r[0] === 'Left in pay account')![1]).toBe(3800);
    const a = values(accounts.data);
    expect(a.find((r) => r[0] === 'Bills')!.slice(3)).toEqual([1200, 1000, 200]);
    expect(a[a.length - 1].slice(3, 5)).toEqual([5000, 1000]);
    const pay = values(payments.data);
    // Rent on 20, 27 Nov and 4, 11 Dec (the next payday is Fri 18 Dec).
    expect(pay.slice(1, -1).map((r) => (r[0] as Date).toISOString().slice(0, 10))).toEqual(['2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11']);
    expect(pay[pay.length - 1][4]).toBe(1000);
  });

  it('lists the payslip, saying your employer’s KiwiSaver is after its tax', () => {
    const b = budget(), p = periodContaining('2026-11-19', b.settings);
    b.payslips = { [p.start]: { payDay: p.start, net: 733000, kiwisaver: 36680, employerKiwisaver: 24602 } };
    const summary = values(monthSheets(b, p, today)[0].data);
    expect(summary.slice(summary.findIndex((r) => r[0] === 'Payslip') + 2).slice(0, 3)).toEqual([['KiwiSaver', 366.8], ['Employer KiwiSaver after tax', 246.02], ['Net pay', 7330]]);
  });

  it('a debt held in another account (Gem in Misc bills) is counted once: the groups add up to the pay, and the accounts to their total', () => {
    const b = heldGemBudget();
    b.split.find((l) => l.accountId === 'bills')!.mode = 'fixed';
    b.split.find((l) => l.accountId === 'bills')!.amount = 20000; // $100 of bills and Gem's $100
    const p = periodContaining('2026-12-18', b.settings);
    const [summary, accounts, payments] = monthSheets(b, p, '2026-11-23').map((x) => values(x.data));
    const groups = summary.slice(summary.findIndex((r) => r[0] === 'Group') + 1);
    expect(groups.map((r) => [r[0], r[1]])).toEqual([['Essentials', 100], ['Lifestyle', 4800], ['Debt', 100]]);
    expect(groups.reduce((t, r) => t + (r[3] as number), 0)).toBeCloseTo(1);
    // Misc bills is sent all of it (the transfer payday makes); Gem's row says where its money is, with no amount to add up twice.
    const row = (name: string) => accounts.find((r) => r[0] === name)!.slice(2);
    expect(row('Misc bills')).toEqual(['Bank account', 200, 200, expect.any(Number)]);
    expect(row('Gem Visa')).toEqual(['Held in Misc bills ($100)', null, null, null]);
    const sum = (col: number) => accounts.slice(1, -1).reduce((t, r) => t + ((r[col] as number) ?? 0), 0);
    expect([sum(3), sum(4)]).toEqual([5000, payments[payments.length - 1][4]]);
    expect(row('Total').slice(1, 3)).toEqual([sum(3), sum(4)]);
  });
});
