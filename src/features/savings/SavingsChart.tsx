import { useMemo } from 'react';
import { axisMoney, axisSteps, axisY, ChartTip, columnPath, Crosshair, GridLines, labelled, stretches, TipRow, useReading, useWidth } from '../../ui/chart';
import { Disclosure } from '../../ui/components';
import { useKept } from '../../ui/kept';
import { tone } from '../../core/colors';
import { fmtWhen, monthName, todayISO } from '../../core/dates';
import { cash } from '../../core/money';
import type { Budget, SavingsGoal } from '../../core/types';
import { projection, type ProjectedPay } from './logic/projection';

const RANGES = [{ n: 12, label: '1 year' }, { n: 24, label: '2 years' }, { n: 36, label: '3 years' }, { n: 60, label: '5 years' }];
const payOf = ({ period }: ProjectedPay) => (period ? `${monthName(period.start)} ${period.start.slice(0, 4)}` : 'Now');

/**
 * What goals hold between them now and at the end of each pay to come, over what goes in and out each pay.
 * `goals`: the ones to chart (not KiwiSaver). `budget` is the store's own, so the engine's caches for it are used.
 */
export function SavingsChart({ budget, goals }: { budget: Budget; goals: SavingsGoal[] }) {
  const today = todayISO();
  const [picked, setPicked] = useKept('of', 'all');
  const sel = goals.some((g) => g.id === picked) ? picked : 'all'; // it may have been deleted
  const [pays, setPays] = useKept('pays', 24);

  const chosen = useMemo(() => (sel === 'all' ? goals : goals.filter((g) => g.id === sel)), [goals, sel]);
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const target = one ? one.target : chosen.every((g) => g.target) ? chosen.reduce((t, g) => t + g.target!, 0) : undefined;
  const all = useMemo(() => projection(budget, chosen, today), [budget, chosen, today]);
  // Only the ranges with something new in them.
  const ranges = RANGES.filter((_, i) => !i || RANGES[i - 1].n < all.length - 1);
  const range = ranges.find((r) => r.n >= pays) ?? ranges[ranges.length - 1], points = all.slice(0, range.n + 1);
  const costs = points.some((p) => p.paidOut);

  if (!goals.length) return null;
  return (
    <section className="card stack gap-12">
      <h2 className="h2">Savings projection</h2>
      {(goals.length > 1 || ranges.length > 1) && (
        <div className="row wrap gap-8">
          {/* Names of any length and number: a dropdown, so the time range stays in view beside it. */}
          {goals.length > 1 && (
            <select className="plain" aria-label="Which goal" value={sel} onChange={(e) => setPicked(e.target.value)}>
              <option value="all">All goals</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          {ranges.length > 1 && (
            <div className="seg" role="group" aria-label="How far ahead">
              {ranges.map((r) => <button key={r.n} aria-pressed={range === r} onClick={() => setPays(r.n)}>{r.label}</button>)}
            </div>
          )}
        </div>
      )}

      <Projection points={points} target={target} color={one ? tone(budget.accounts.find((a) => a.id === one.accountId)?.color) : 'var(--brand-2)'} name={one && goals.length > 1 ? one.name : 'Savings'} />

      <Disclosure title="Show as a table">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Pay</th>
                <th>Added</th>
                {costs && <th>Paid out</th>}
                <th>Saved</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <td>{payOf(p)}</td>
                  <td>{p.period && cash(p.added)}</td>
                  {costs && <td>{p.period && cash(p.paidOut)}</td>}
                  <td>{cash(p.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </section>
  );
}

/** The two charts: what's saved (in red where it's short), over what goes in each pay, and out when there are costs. */
function Projection({ points, target, color, name }: { points: ProjectedPay[]; target?: number; color: string; name: string }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const padL = 56, padR = 56, topH = 190, barTop = topH + 56, bottom = barTop + 96, H = bottom + 26;
  const innerW = Math.max(120, width - padL - padR), step = innerW / (points.length - 1);
  const x = (i: number) => padL + i * step;
  const [on, reading] = useReading(points.map((_, i) => x(i)));

  const most = (of: (p: ProjectedPay) => number) => Math.max(0, ...points.map(of));
  const saved = axisSteps(-most((p) => -p.balance), Math.max(target ?? 0, most((p) => p.balance))), y = axisY(saved, 12, topH);
  // Scaled to the biggest of each, so the columns fill their space.
  const into = most((p) => p.added), out = most((p) => p.paidOut), yFlow = axisY([-out, into || (out ? 0 : 1)], barTop, bottom);
  const barW = Math.max(2, Math.min(24, step * 0.55));
  const last = points[points.length - 1], reached = target === undefined ? -1 : points.findIndex((p) => p.balance >= target);
  const costs = points.reduce((t, p) => t + p.paidOut, 0), whole = { whole: true };
  const summary = `${name}: ${cash(points[0].balance, whole)} now, ${cash(last.balance, whole)} by ${fmtWhen(last.period!.end, todayISO())}${costs ? `, after ${cash(costs, whole)} of costs` : ''}.`
    + (target === undefined ? '' : reached < 0 ? ` Short of the ${cash(target, whole)} target.` : reached ? ` Reaches ${cash(target, whole)} in ${payOf(points[reached])}.` : ` Over the ${cash(target, whole)} target.`);
  const p = on === null ? undefined : points[on];

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <svg {...reading} width={width} height={H} aria-label={`${summary} Use the left and right arrow keys to read each pay.`}>
        <GridLines at={saved} y={y} left={padL} width={innerW} />
        {target !== undefined && (
          <g>
            <line x1={padL} x2={padL + innerW} y1={y(target)} y2={y(target)} stroke="var(--ink)" strokeWidth="1" opacity="0.5" />
            <text x={padL + 4} y={y(target) - 5} className="xs muted">Target {cash(target, whole)}</text>
          </g>
        )}
        {stretches(points.map((q, i) => ({ x: x(i), v: q.balance })), y).map(({ under, line, area }) => (
          <g key={line}>
            <path d={area} fill={under ? 'var(--bad)' : color} opacity="0.1" />
            <path d={line} fill="none" stroke={under ? 'var(--bad)' : color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}
        {reached > 0 && <circle cx={x(reached)} cy={y(points[reached].balance)} r="5" fill={color} stroke="var(--card)" strokeWidth="2" />}
        <text x={x(points.length - 1) + 8} y={y(last.balance) + 4} className="small strong">{axisMoney(last.balance)}</text>

        <text x={0} y={barTop - 14} className="small strong">{costs ? 'In and out each pay' : 'Added each pay'}</text>
        <GridLines at={[-out, 0, into].filter((v) => !v || Math.abs(yFlow(v) - yFlow(0)) > 14).filter((v, i, all) => all.indexOf(v) === i)} y={yFlow} left={padL} width={innerW} />
        {points.map((q, i) => (
          <g key={i} opacity={on === null || on === i ? 0.7 : 0.35}>
            {q.added > 0 && <path fill={color} d={columnPath(x(i), barW, yFlow(q.added), yFlow(0))} />}
            {q.paidOut > 0 && <path fill="var(--muted)" d={columnPath(x(i), barW, yFlow(-q.paidOut), yFlow(0))} />}
          </g>
        ))}

        {labelled(points.length, step, 46).map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="xs muted">{payOf(points[i]).replace(/^(\w{3})\w* \d\d/, '$1 ')}</text>
        ))}
        {p && (
          <g>
            <Crosshair x={x(on!)} parts={[[6, topH], [barTop, bottom]]} />
            <circle cx={x(on!)} cy={y(p.balance)} r="4.5" fill="var(--card)" stroke={p.balance < 0 ? 'var(--bad)' : color} strokeWidth="2" />
          </g>
        )}
      </svg>

      {p && (
        <ChartTip x={x(on!)} width={width}>
          <span className="muted">{payOf(p)}{p.period && ' pay'}</span>
          <TipRow color={p.balance < 0 ? 'var(--bad)' : color} value={p.balance} label={p.balance < 0 ? 'short' : 'saved'} />
          {p.added > 0 && <TipRow color={color} bar value={p.added} label="added" />}
          {p.paidOut > 0 && <TipRow color="var(--muted)" bar value={p.paidOut} label="paid out" />}
          {target !== undefined && <span className="muted">{p.balance >= target ? 'Target reached' : `${cash(target - p.balance)} to go`}</span>}
        </ChartTip>
      )}
    </div>
  );
}
