import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Budget } from '../../core/types';
import { debt, debtBudget } from '../../testing/fixtures';

const said: string[] = [];
vi.mock('../../ui/toast', () => ({ showToast: (t: string) => { said.push(t); } }));
// The store looks at the address as it loads (a connect link).
vi.stubGlobal('location', { hash: '' });
const { syncBank } = await import('./BankCard');

describe('syncBank, when React runs the change a moment after it’s asked for', () => {
  const card = { id: 'acc_9', name: 'Gem Visa', number: null, type: 'CREDITCARD', institution: 'Latitude', balance: -500, transactions: true };
  const txn = (id: string, date: string) => ({ account: 'acc_9', id, date, description: `Shop ${id}`, amount: -20, balance: null, merchant: null });
  let asked: string[], b: Budget;
  /** Like the store's `update`: it returns before the change has run. */
  const update = (fn: (x: Budget) => Budget) => { setTimeout(() => { b = fn(structuredClone(b)); }, 5); };

  beforeEach(() => {
    said.length = 0; asked = [];
    const kept = new Map([['paydays.bank', JSON.stringify({ url: 'https://bank.example/sync', key: 'k', lastSync: '2026-11-10T00:00:00Z' })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.replace(/^[^?]*/, '').replace(/since=[\d-]+/, 'since'));
      const all = [txn('old', '2026-02-01'), txn('new', '2026-11-12')];
      return new Response(JSON.stringify({ accounts: [card], transactions: url.includes('since=') ? all.slice(1) : all }));
    });
    b = debtBudget();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a card new at the bank links itself, says so, and gets its older history too', async () => {
    await syncBank(update);
    await vi.waitFor(() => expect(debt(b, 'gem').transactions?.map((t) => t.description)).toEqual(['Shop old', 'Shop new']));
    expect(b.bankLinks).toEqual({ acc_9: 'debt:gem' });
    expect(asked).toEqual(['?since&refresh=1', '']);
    expect(said).toEqual(['Gem Visa now syncs from the bank.']);
  });

  it('says what it added, not “nothing new”', async () => {
    b.bankLinks = { acc_9: 'debt:gem' };
    await syncBank(update, true);
    expect(said[0]).toMatch(/^Bank sync: Added 1 new transaction \(Gem Visa 1\)/);
  });
});
