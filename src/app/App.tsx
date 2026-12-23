import { useEffect } from 'react';
import { Icon } from '../ui/Icon';
import { AddMenu } from './AddMenu';
import { PlannerPage } from '../features/planner/PlannerPage';
import { PeriodProvider } from '../state/period';
import { LogoMark } from '../ui/LogoMark';
import { Place } from '../ui/kept';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { onDemand } from './onDemand';
import { useRoute } from './route';
import { BankAutoSync } from '../services/bank/BankSync';
import { WeddingAutoSync } from '../services/wedding/WeddingSync';
import { ReviewAutoRun, ShopSortAutoRun } from '../features/insights/MonthlyInsights';
import { Notices } from './Notices';
import { ConfirmHost } from '../ui/confirm';

// The first download has the Planner, the page the app opens on. The others come after it.
const AccountsPage = onDemand(() => import('../features/accounts/AccountsPage').then((m) => m.AccountsPage));
const DebtsPage = onDemand(() => import('../features/debts/DebtsPage').then((m) => m.DebtsPage));
const SavingsPage = onDemand(() => import('../features/savings/SavingsPage').then((m) => m.SavingsPage));
const InsightsPage = onDemand(() => import('../features/insights/InsightsPage').then((m) => m.InsightsPage));
const SettingsPage = onDemand(() => import('../features/settings/SettingsPage').then((m) => m.SettingsPage));
const LATER = new Map<string, { load: () => Promise<void> }>([
  ['accounts', AccountsPage], ['debts', DebtsPage], ['savings', SavingsPage], ['insights', InsightsPage], ['settings', SettingsPage],
]);
const fetchPage = (id: string) => LATER.get(id)?.load().catch(() => { /* asked for again when it's shown, which says what's wrong */ });

// A tab reopened on one of them: it's asked for now, while the budget is being read.
void fetchPage(window.location.hash.split('/')[1]);

/**
 * Fetches the rest quietly once something is drawn, one at a time, so each opens at once when it's tapped, and still opens
 * in a tab left open while a new version goes live. Draws nothing: `main.tsx` puts it beside the lock screen, not behind it.
 */
export function OtherPages() {
  useEffect(() => {
    const t = setTimeout(async () => { for (const id of LATER.keys()) await fetchPage(id); }, 300);
    return () => clearTimeout(t);
  }, []);
  return null;
}

// The same two groups on a computer and a phone: the pages you use day to day (the sidebar's first group,
// the phone's bottom bar), then the ones for setting things up (after the line, the phone's top bar).
const MAIN = [
  { id: 'planner', label: 'Planner', icon: 'home' },
  { id: 'accounts', label: 'Accounts', icon: 'wallet' },
  { id: 'debts', label: 'Debts', icon: 'card' },
  { id: 'savings', label: 'Savings', icon: 'piggy' },
];
const SETUP = [
  { id: 'insights', label: 'Insights', icon: 'pie' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

/** The links to some of the pages: `side` for the sidebar, else for the phone's bars. The page you're on goes back to its top. */
function NavLinks({ to, page, side }: { to: typeof MAIN; page: string; side?: boolean }) {
  return to.map((n) => {
    const here = page === n.id;
    return (
      <a key={n.id} href={`#/${n.id}`} className={`${side ? 'nav-link ' : ''}${here ? 'active' : ''}`} aria-current={here ? 'page' : undefined}
        onClick={here ? () => window.scrollTo({ top: 0, behavior: 'smooth' }) : undefined}>
        <Icon name={n.icon} size={side ? 18 : 22} />{n.label}
      </a>
    );
  });
}

export default function App() {
  const [page, rest] = useRoute();
  const deposits = rest[0] === 'deposits' ? (rest[1] ?? '') : undefined;

  const content =
    page === 'accounts' ? <AccountsPage deposits={deposits} /> :
    page === 'insights' ? <InsightsPage /> :
    page === 'settings' ? <SettingsPage /> :
    page === 'debts' ? <DebtsPage /> :
    page === 'savings' ? <SavingsPage /> :
    <PlannerPage />;

  return (
    <div className="app">
      <BankAutoSync />
      <WeddingAutoSync />
      <ReviewAutoRun />
      <ShopSortAutoRun />
      <nav className="sidebar" aria-label="Main">
        <div className="logo"><LogoMark size={36} />Paydays</div>
        <NavLinks to={MAIN} page={page} side />
        <div className="nav-sep" />
        <NavLinks to={SETUP} page={page} side />
        <AddMenu render={(open) => <button className="btn side-add" onClick={open}><Icon name="plus" /> Add</button>} />
      </nav>

      <PeriodProvider>
      <main className="main">
        <div className="mobile-top">
          <LogoMark size={28} />
          <span style={{ flex: 1, fontWeight: 700 }}>Paydays</span>
          <NavLinks to={SETUP} page={page} />
        </div>
        <Notices />
        {/* Keyed by page: going to another page clears a page that couldn't be shown. */}
        <ErrorBoundary key={page}><Place name={page}>{content}</Place></ErrorBoundary>
      </main>
      </PeriodProvider>

      <nav className="bottom-nav" aria-label="Main">
        <NavLinks to={MAIN.slice(0, 2)} page={page} />
        <AddMenu render={(open) => <button className="fab" aria-label="Add" onClick={open}><Icon name="plus" size={26} stroke={2.4} /></button>} />
        <NavLinks to={MAIN.slice(2)} page={page} />
      </nav>
      <ConfirmHost />
    </div>
  );
}
