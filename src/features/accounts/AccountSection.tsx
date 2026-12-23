import type { ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { DraftInput } from '../../ui/DraftInput';
import { Chevron, Collapse, Disclosure, Dot } from '../../ui/components';
import { ColorPicker } from '../../ui/ColorPicker';
import { fmtShort, todayISO } from '../../core/dates';
import { depositFor } from '../../engine/balances/deposits';
import { exactNeed, modeOf } from '../../engine/balances/outflows';
import { levelSteps } from '../../engine/balances/level';
import { topsUp } from '../../engine/balances/topUps';
import { averageNeed } from '../../engine/plan';
import { isEnvelope, isSetAside, setAsidePerPay } from '../../engine/setAside';
import { periodContaining, shiftPeriod } from '../../engine/periods';
import { amountError, cash, centsToInput, parseMoney } from '../../core/money';
import { RoundSetting } from '../../shared/PaydayControl';
import { useBudget } from '../../state/store';
import { asideNames, balancedMode } from '../../engine/rebalance';
import { PAYDAY_MODE_HINT, PAYDAY_MODE_LABEL } from './logic/paydayModes';
import { CostList } from './CostList';
import { ModeTable } from './ModeTable';
import type { Account, Item, PaydayMode } from '../../core/types';
import { askConfirm } from '../../ui/confirm';

/** Archiving takes an account's costs and payday send out of the plan (they come back with Restore), so it asks when there are any. */
async function confirmArchive(name: string, costs: number, sends: number): Promise<boolean> {
  if (!costs && !sends) return true;
  const parts = [costs ? `its ${costs} cost${costs === 1 ? '' : 's'} stop being planned` : '', sends ? `payday stops sending it ${cash(sends)}` : ''].filter(Boolean);
  const text = `${parts.join(' and ')}, so what's left after your plan goes up. Restore it any time from "Show archived accounts".`;
  return askConfirm({ title: `Archive ${name}?`, text: text[0].toUpperCase() + text.slice(1), yes: 'Archive' });
}

/** One account in Payday split: its name, colour, payday amount and costs (open in the list, or on its own as `bare`). */
export function AccountSection({ account: a, open, bare, nav, onToggle, periodNeed, periodSends, periodDays, onEditItem, onAddItem }: {
  account: Account; open: boolean; onToggle: () => void; periodNeed: number;
  /** Just what's inside, without its row (when it's the only account shown). `nav` then picks the pay its amount is for. */
  bare?: boolean; nav?: ReactNode;
  /** What the pay being viewed sends here: the same figure the Planner shows. */
  periodSends: number; periodDays: number;
  onEditItem: (i: Item) => void; onAddItem: () => void;
}) {
  const { budget, update } = useBudget();
  const isPay = a.id === budget.settings.payAccountId;
  const line = budget.split.find((l) => l.accountId === a.id);
  const split = line?.amount ?? 0;
  const mode = modeOf(line);
  // Balancing picks the payday amount for accounts with costs, so only the choices that stick are offered.
  const balanced = balancedMode(budget, a.id);
  // The Level amount's next payday and each pay it changes after (a year ahead).
  const steps = mode === 'smooth' ? levelSteps(budget, a.id) : [];
  const hasBalance = !!budget.balances?.[a.id];
  const items = budget.items.filter((i) => i.accountId === a.id);
  const avgNeed = averageNeed(budget, a.id);
  const today = todayISO();
  // Money put aside here (a WOF, tyres) stays in the account; the bills are what really comes out.
  const bills = items.filter((i) => !isSetAside(i) && !isEnvelope(i));
  const asides = items.filter(isSetAside);
  // The choices offered: Level amount for anything spent (bills or envelopes like Food shop, which has 4- and
  // 5-week pays too); Set amount only when balancing isn't choosing for you.
  const offer = { fixed: !balanced || mode === 'fixed', level: items.some((i) => !isSetAside(i)), exact: items.length > 0 };
  const modes = ([['fixed', offer.fixed], ['smooth', offer.level], ['exact', offer.exact]] as const)
    .filter(([, on]) => on).map(([m]) => m);
  const envelopes = items.filter(isEnvelope);
  const asidePerPay = asides.filter((i) => !i.end || i.end >= today).reduce((t, i) => t + setAsidePerPay(i), 0)
    + envelopes.filter((i) => !i.end || i.end >= today).reduce((t, i) => t + setAsidePerPay(i), 0);
  // Debts that store their payday payment here until statement day (e.g. Gem Visa → Misc bills).
  const heldDebts = (budget.debts ?? []).filter((d) => d.holdAccountId === a.id && !d.payroll);
  const costCount = items.length + heldDebts.length;

  function set<K extends keyof Account>(k: K, val: Account[K]) {
    update((b) => { const acc = b.accounts.find((x) => x.id === a.id); if (acc) acc[k] = val; return b; });
  }
  function setSplit(c: number) {
    update((b) => {
      const l = b.split.find((x) => x.accountId === a.id);
      if (l) l.amount = c; else b.split.push({ accountId: a.id, amount: c });
      return b;
    });
  }
  function setMode(m: PaydayMode) {
    update((b) => {
      const l = b.split.find((x) => x.accountId === a.id);
      if (l) { l.mode = m; delete l.auto; } else b.split.push({ accountId: a.id, amount: 0, mode: m });
      // One-pay adjustments were worked out for the old mode, so drop them for this pay on.
      const from = periodContaining(todayISO(), b.settings).start;
      for (const [start, o] of Object.entries(b.overrides ?? {})) if (start >= from && o && a.id in o) delete o[a.id];
      return b;
    });
  }

  return (
    <section id={bare ? undefined : `dep-${a.id}`} className={`acc-section${bare ? ' bare' : ''}`} style={{ opacity: a.archived ? 0.6 : 1, scrollMarginTop: 8 }}>
      <button className="acc-head" aria-expanded={open} onClick={onToggle}>
        <Dot color={a.color} />
        <span className="line-name">
          <span>{a.name}</span>
          <span className="small muted">{[isPay ? 'pay lands here' : a.kind === 'external' ? 'sent elsewhere' : '', a.archived && 'archived'].filter(Boolean).join(' · ')}</span>
        </span>
        {!isPay && <b className="num">{cash(periodSends)}</b>}
        <Chevron size={16} />
      </button>

      <Collapse open={open}>
        <div className="acc-body">
          {(a.kind === 'bank' || costCount > 0) && (
            <>
              <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={onAddItem}><Icon name="plus" size={16} /> Add cost</button>
              <CostList accountId={a.id} onEdit={onEditItem} />
            </>
          )}

          {!isPay && (
            <Disclosure title="How payday fills it" meta={PAYDAY_MODE_LABEL[mode]} defaultOpen={!costCount}>
              {nav}
              {(bills.length > 0 || items.length > 0 || heldDebts.length > 0) && (
                <div className="seg" role="group" aria-label="How payday fills this account" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
                  {/* Set amount: when balancing is not choosing for you, or you already use it. */}
                  {offer.fixed && (
                    <button aria-pressed={mode === 'fixed'} onClick={() => setMode('fixed')}>{PAYDAY_MODE_LABEL.fixed}</button>
                  )}
                  {offer.level && (
                    <button aria-pressed={mode === 'smooth'} onClick={() => setMode('smooth')}>
                      {PAYDAY_MODE_LABEL.smooth}{balanced === 'smooth' ? ' · recommended' : ''}
                    </button>
                  )}
                  {offer.exact && (
                    <button aria-pressed={mode === 'exact'} onClick={() => setMode('exact')}>
                      {PAYDAY_MODE_LABEL.exact}{balanced === 'not-fixed' ? ' · recommended' : ''}
                    </button>
                  )}
                </div>
              )}
              {modes.length > 1 && <ModeTable accountId={a.id} modes={modes} />}

              <RoundSetting accountId={a.id} />

              {mode === 'fixed' && (
                <>
                  <label className="field" style={{ maxWidth: 260 }}>Sent here each payday (NZD)
                    <DraftInput inputMode="decimal" value={centsToInput(split)} check={(t) => amountError(parseMoney(t), true)}
                      onCommit={(t) => { const c = parseMoney(t); if (c !== null && c >= 0) setSplit(c); }} />
                  </label>
                  {items.length > 0 && (
                    <div className="tip">
                      <Icon name="bulb" />
                      <span>
                        This pay ({periodDays} days) needs <b>{cash(periodNeed)}</b>. On average it needs <b>{cash(avgNeed)}</b> a month.
                        {!hasBalance && periodNeed > split && ` Sending ${cash(split)} leaves it ${cash(periodNeed - split)} short.`}
                      </span>
                    </div>
                  )}
                  {items.length > 0 && items.every((i) => i.frequency === 'weekly') && (
                    <div className="tip wrap" style={{ alignItems: 'center' }}>
                      <Icon name="bulb" />
                      <span style={{ flex: '1 1 220px' }}>
                        A set amount goes short in 5-week pays and builds up in 4-week ones. <b>{PAYDAY_MODE_LABEL.smooth}</b> evens it out: about <b>{cash(avgNeed)}</b> every pay, with 4-week pays leaving enough over for the 5th week.
                      </span>
                      <button className="btn small primary" onClick={() => setMode('smooth')}>Use level amount</button>
                    </div>
                  )}
                </>
              )}

              {(items.length > 0 || mode !== 'fixed') && (
                <Disclosure title="How each works">
                  {(bills.length > 0 || items.length > 0) && (
                    <ul className="stack gap-4 small muted" style={{ margin: 0, paddingLeft: 18 }}>
                      {offer.fixed && <li><b>{PAYDAY_MODE_LABEL.fixed}</b>{mode === 'fixed' ? ' (in use)' : ''}: {PAYDAY_MODE_HINT.fixed}</li>}
                      {offer.level && <li><b>{PAYDAY_MODE_LABEL.smooth}</b>{mode === 'smooth' ? ' (in use)' : ''}{balanced === 'smooth' && mode !== 'smooth' ? ' · recommended' : ''}: {PAYDAY_MODE_HINT.smooth}</li>}
                      {offer.exact && <li><b>{PAYDAY_MODE_LABEL.exact}</b>{mode === 'exact' ? ' (in use)' : ''}{balanced === 'not-fixed' && mode !== 'exact' ? ' · recommended' : ''}: {PAYDAY_MODE_HINT.exact}</li>}
                    </ul>
                  )}
                  {mode === 'smooth' && steps.length > 0 && (
                    <div className="tip">
                      <Icon name="bulb" />
                      <span>
                        {steps.length === 1
                          ? <>Sends <b>{cash(steps[0].amount)}</b> every payday for the next year.</>
                          : <>Sends <b>{cash(steps[0].amount)}</b> next payday, then <b>{cash(steps[1].amount)}</b> from {fmtShort(steps[1].start)}{steps.length > 2 ? ', and changes again as your costs do' : ''}.</>}
                        {' '}That's the least that, sent every payday, keeps the account above $0 on every payday for a year: 4-week pays leave a little over for the 5-week ones.
                        {hasBalance
                          ? ' Worked out from the balance in Accounts, so money moved in lowers the next paydays a little each, and money moved out raises them.'
                          : <> Add this account's balance in <a href="#/accounts">Accounts</a> for an exact figure.</>}
                      </span>
                    </div>
                  )}

                  {mode === 'exact' && (
                    <div className="tip">
                      <Icon name="bulb" />
                      <span>
                        {asides.length > 0 ? (() => {
                          const next = shiftPeriod(periodContaining(today, budget.settings), 1, budget.settings);
                          const each = asides.map((i) => `${i.name} ${cash(setAsidePerPay(i))}`).join(' + ');
                          return bills.length === 0
                            ? <>Puts <b>{cash(asidePerPay)}</b> aside each payday ({each}). It stays in the account until you need it, so the balance builds up, and what's built up never lowers what payday sends.</>
                            : <>Sends what each pay's bills need, plus <b>{cash(asidePerPay)}</b> put aside for {asideNames(budget, a.id)}. Next pay ({fmtShort(next.start)}) that's <b>{cash(depositFor(budget, a.id, next, today))}</b>. What's put aside stays in the account and is never counted towards the bills.</>;
                        })() : topsUp(budget, a.id) ? (() => {
                          const next = shiftPeriod(periodContaining(today, budget.settings), 1, budget.settings);
                          const sends = depositFor(budget, a.id, next, today);
                          const due = exactNeed(budget, a.id, next);
                          return <>Sends what each pay's bills need, <b>less whatever is already left in the account</b>. Next pay ({fmtShort(next.start)}): bills {cash(due)}{due > sends ? `, ${cash(due - sends)} already there` : ''}, so it sends <b>{cash(sends)}</b>.</>;
                        })() : <>Sends exactly what each pay needs. This pay ({periodDays} days) that's <b>{cash(periodNeed)}</b>, averaging <b>{cash(avgNeed)}</b> a month.</>}
                      </span>
                    </div>
                  )}
                </Disclosure>
              )}
            </Disclosure>
          )}

          <Disclosure title="Name, group and colour" defaultOpen={!costCount}>
            <div className="form-grid">
              <label className="field">Name
                <DraftInput value={a.name} onCommit={(v) => set('name', v.trim() || a.name)} />
              </label>
              <label className="field">Type
                <select value={a.kind} onChange={(e) => set('kind', e.target.value as Account['kind'])}>
                  <option value="bank">My bank account</option>
                  <option value="external">Sent elsewhere (card, person, fund)</option>
                </select>
              </label>
              <label className="field">Group
                <select value={a.groupId} onChange={(e) => set('groupId', e.target.value)}>
                  {budget.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
              <ColorPicker value={a.color} onChange={(c) => set('color', c)} />
            </div>
            {!isPay && (
              <div className="row">
                <button className="btn small ghost" onClick={async () => { if (a.archived || await confirmArchive(a.name, items.length, periodSends)) set('archived', !a.archived); }}>{a.archived ? 'Restore account' : 'Archive account'}</button>
              </div>
            )}
          </Disclosure>
        </div>
      </Collapse>
    </section>
  );
}
