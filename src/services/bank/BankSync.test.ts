import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Budget } from '../../core/types';
import { debt, debtBudget } from '../../testing/fixtures';

const said: string[] = [];
vi.mock('../../ui/toast', () => ({ showToast: (t: string) => { said.push(t); } }));
// The store looks at the address as it loads (a connect link).
vi.stubGlobal('location', { hash: '' });
const { syncBank } = await import('./BankSync');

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

  it('says which provider has stopped sending, not just “nothing new”', async () => {
    const fund = { id: 'k1', name: 'Fund', number: null, type: 'INVESTMENT', institution: 'Kernel', balance: 100, transactions: false, updated: '2026-11-05T00:00:00Z' };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ accounts: [{ ...card, updated: '2026-11-12T00:00:00Z' }, fund], transactions: [], refreshed: true })));
    b.savings = [{ id: 'trip', name: 'Trip', accountId: 'trip', balance: 10000, asOf: '2026-11-05' }];
    b.bankLinks = { acc_9: 'debt:gem', k1: 'saving:trip' };
    // Back after a week: the card has answered and the fund hasn't yet, but it was as new as the card last time.
    b.bankSeen = { 'debt:gem': '2026-11-05T00:00:10Z', 'saving:trip': '2026-11-04T00:00:00Z' };
    await syncBank(update, true);
    expect(said[0]).toMatch(/^Bank sync: /);
    // Asked again, and it still hasn't.
    await syncBank(update, true);
    expect(said[1]).toMatch(/^Kernel hasn’t sent anything since 5 Nov: check its connection at my\.akahu\.nz\. Bank sync: /);
  });

  it('says what it added, not “nothing new”', async () => {
    b.bankLinks = { acc_9: 'debt:gem' };
    await syncBank(update, true);
    expect(said[0]).toMatch(/^Bank sync: Added 1 new transaction \(Gem Visa 1\)/);
  });
});
