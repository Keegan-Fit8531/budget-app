import { useState } from 'react';
import { Dot } from '../../ui/components';
import { tone } from '../../core/colors';
import { Icon } from '../../ui/Icon';
import { cash } from '../../core/money';
import { DEBT_RATIO_GUIDE } from '../../engine/rebalance';
import type { Budget } from '../../core/types';
import type { PaySplit } from './logic/split';

/**
 * Needs, wants and savings: each of the budgeting rule's buckets as a bar of its groups against the target,
 * what's in a group (tap a piece), and a line for each bucket that's well off its target. The one place
 * Insights shows groups: the Planner links here.
 */
export function RuleCard({ budget, split, unit }: { budget: Budget; split: PaySplit; unit: string }) {
  const { settings, groups } = budget;
  const { pay, byGroup, byBucket, tips } = split;
  // The piece of a rule bar being looked at (hovered, focused or tapped): its accounts show underneath.
  const [openPart, setOpenPart] = useState<string | null>(null);
  const pctOf = (c: number) => (pay ? Math.round((c / pay) * 100) : 0);
  const debtAccounts = new Set((budget.debts ?? []).map((d) => d.accountId));
  return (
    <section className="card stack gap-16">
      <div className="card-head nowrap top">
        <div className="grow min0">
          <h2 className="h2">Needs, wants and savings</h2>
          <span className="small muted">Of {cash(pay, { whole: true })} pay, against the {settings.rule.name} rule</span>
        </div>
        <a href="#/settings" className="btn small ghost">Change rule</a>
      </div>
      {byBucket.map((b) => {
        // What's inside the bar: one piece per group, each made of its accounts.
        const parts = byGroup.filter((g) => g.group.bucket === b.k && g.amount > 0);
        const open = parts.find((g) => g.group.id === openPart);
        return (
          <div key={b.k}>
            <div className="between">
              <b>{b.label}</b>
              <span><b>{Math.round(b.pct)}%</b><span className="muted"> · target {b.target}% · {cash(b.amount, { whole: true })}</span></span>
            </div>
            <div className="bar rule-bar">
              <div className="rule-fill">
                {parts.map((g) => (
                  <button key={g.group.id} className="rule-part" aria-expanded={openPart === g.group.id}
                    aria-label={`${g.group.name}: ${pctOf(g.amount)}% of pay, ${cash(g.amount, { whole: true })}. Show what's in it`}
                    style={{ width: `${Math.min(100, pay ? (g.amount / pay) * 100 : 0)}%`, background: tone(g.group.color), opacity: open && openPart !== g.group.id ? 0.45 : 1 }}
                    onMouseEnter={() => setOpenPart(g.group.id)} onMouseLeave={() => setOpenPart(null)}
                    onFocus={() => setOpenPart(g.group.id)} onBlur={() => setOpenPart(null)}
                    onClick={() => setOpenPart(openPart === g.group.id ? null : g.group.id)} />
                ))}
              </div>
              <span className="target" style={{ left: `${b.target}%` }} aria-hidden="true" />
            </div>
            {/* Each piece by name, so the bar reads without hovering (and on a phone, where you tap). */}
            <div className="row small wrap" style={{ gap: '4px 14px', marginTop: 8 }}>
              {parts.length === 0 && <span className="muted">{groups.filter((g) => g.bucket === b.k).map((g) => g.name).join(', ') || 'No groups'}: nothing {unit}</span>}
              {parts.map((g) => (
                <button key={g.group.id} className="rule-key" aria-expanded={openPart === g.group.id}
                  onMouseEnter={() => setOpenPart(g.group.id)} onMouseLeave={() => setOpenPart(null)}
                  onClick={() => setOpenPart(openPart === g.group.id ? null : g.group.id)}>
                  <Dot color={g.group.color} />
                  {g.group.name} <b>{pctOf(g.amount)}%</b> <span className="muted">{cash(g.amount, { whole: true })}</span>
                </button>
              ))}
            </div>
            {open && (
              <div className="rule-detail" role="status">
                <div className="between nowrap">
                  <b>{open.group.name}</b>
                  <span><b>{pctOf(open.amount)}%</b> <span className="muted">of pay · {cash(open.amount, { whole: true })}</span></span>
                </div>
                {[...open.members].sort((x, y) => y.amount - x.amount).map((m) => (
                  <div key={m.account.id} className="between small nowrap">
                    <span className="row gap-8 min0"><Dot color={m.account.color} />{m.account.name}</span>
                    <span className="num"><span className="muted">{cash(m.amount, { whole: true })}</span> <b className="right" style={{ display: 'inline-block', width: 40 }}>{pctOf(m.amount)}%</b></span>
                  </div>
                ))}
                {/* Debt has its own rule of thumb, separate from the savings-and-debt target above. */}
                {open.members.some((m) => debtAccounts.has(m.account.id)) && (() => {
                  const debt = open.members.filter((m) => debtAccounts.has(m.account.id)).reduce((t, m) => t + m.amount, 0);
                  const over = pay > 0 && debt / pay > DEBT_RATIO_GUIDE;
                  return <span className={`small ${over ? 'neg' : 'muted'}`}>Debt repayments are {pctOf(debt)}% of pay: {over ? 'above' : 'under'} the usual guideline of {Math.round(DEBT_RATIO_GUIDE * 100)}%.</span>;
                })()}
              </div>
            )}
          </div>
        );
      })}
      {tips.length > 0 && (
        <div>
          {tips.map((t) => <div className="list-row top" key={t}><span className="muted" style={{ display: 'grid', marginTop: 2 }}><Icon name="bulb" size={16} /></span><span className="small">{t}</span></div>)}
        </div>
      )}
    </section>
  );
}
