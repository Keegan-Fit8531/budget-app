import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { columnPath, Crosshair, GridLines, niceMax, TipRow, useWidth } from '../../ui/chart';
import { Disclosure, Section } from '../../ui/components';
import { useKept } from '../../ui/kept';
import { tone } from '../../core/colors';
import { fmtWhen, monthName, todayISO, type ISODate } from '../../core/dates';
import { budgetPeriod, shiftPeriod, type Period } from '../../engine/periods';
import { fundedIn } from '../../engine/plan';
import { cash } from '../../core/money';
import { firstPayToCome } from './logic/savings';
import { fundCostsDue } from './logic/goalcosts';
import type { Budget, SavingsGoal } from '../../core/types';

interface Point { period: Period; label: string; balance: number; added: number; paidOut: number }

const RANGES = [{ n: 12, label: '1 year' }, { n: 24, label: '2 years' }, { n: 36, label: '3 years' }, { n: 60, label: '5 years' }];

/**
 * Projected savings balance per pay (with what goes in each pay), against the goal's target and date.
 * `goals`: the ones to chart (not KiwiSaver). `budget` is the store's own, so the engine's caches for it are used.
 */
export function SavingsChart({ budget, goals }: { budget: Budget; goals: SavingsGoal[] }) {
  const today = todayISO();
  const [picked, setSel] = useKept('of', 'all');
  const sel = goals.some((g) => g.id === picked) ? picked : 'all'; // it may have been deleted
  const [pays, setPays] = useKept('pays', 24);

  const chosen = useMemo<SavingsGoal[]>(() => (sel === 'all' ? goals : goals.filter((g) => g.id === sel)), [goals, sel]);
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const color = one ? tone(budget.accounts.find((a) => a.id === one.accountId)?.color) : 'var(--brand-2)';
  const target = one?.target ?? (chosen.every((g) => g.target) && chosen.length ? chosen.reduce((t, g) => t + (g.target ?? 0), 0) : undefined);
  const targetDate = one?.targetDate;

  const points = useMemo<Point[]>(() => {
    const out: Point[] = [];
    let bal = chosen.reduce((t, g) => t + g.balance, 0);
    let p = budgetPeriod(budget, today);
    // What a pay adds to a goal: what payday sends, plus anything others add each pay.
    const sent = (g: SavingsGoal, pay: Period) => fundedIn(budget, g.accountId, pay) + (g.otherPerPay ?? 0);
    // A goal's balance already holds the pay it was last updated in, so that pay adds nothing more here
    // (it would be counted twice). Pays since then that came before the chart starts are added up front.
    const firstPay = new Map(chosen.map((g) => [g.id, firstPayToCome(budget, g, today)]));
    for (const g of chosen) {
      for (let q = firstPay.get(g.id)!, n = 0; q.start < p.start && n < 120; q = shiftPeriod(q, 1, budget.settings), n++) bal += sent(g, q);
    }
    // A single goal with a date (e.g. the wedding) only matters up to that date.
    const until = one?.targetDate;
    for (let i = 0; i < pays && (!until || p.start < until); i++) {
      const gifts = chosen.reduce((t, g) => t + (g.gifts ?? []).filter((x) => !x.received && x.date >= p.start && x.date <= p.end).reduce((s, x) => s + x.amount, 0), 0);
      const added = gifts + chosen.reduce((t, g) => t + (p.start >= firstPay.get(g.id)!.start ? sent(g, p) : 0), 0);
      // Costs the fund pays this pay (the wedding's) come off, so the line shows what's left, not all ever saved.
      const paidOut = chosen.reduce((t, g) => t + fundCostsDue(g, p.start, p.end, i === 0), 0);
      bal += added - paidOut;
      out.push({ period: p, added, paidOut, balance: bal, label: `${monthName(p.start).slice(0, 3)}${p.start.slice(5, 7) === '01' || i === 0 ? ` ${p.start.slice(2, 4)}` : ''}` });
      p = shiftPeriod(p, 1, budget.settings);
    }
    return out;
  }, [budget, chosen, pays, today, one?.targetDate]);

  const start = chosen.reduce((t, g) => t + g.balance, 0);
  const reachedI = target !== undefined ? points.findIndex((p) => p.balance >= target) : -1;
  const last = points[points.length - 1];

  const paidOut = points.reduce((t, x) => t + x.paidOut, 0);
  const by = targetDate && points.length < pays ? `by ${fmtWhen(targetDate, today)}` : `in ${RANGES.find((r) => r.n === pays)?.label}`;
  const summary = `${one && goals.length > 1 ? `${one.name}: about` : 'About'} ${cash(last?.balance ?? start, { whole: true })} ${by}` +
    (paidOut ? `, after ${cash(paidOut, { whole: true })} of costs` : '') +
    (target !== undefined ? (reachedI >= 0 ? `, reaching ${cash(target, { whole: true })} by ${monthName(points[reachedI].period.start)} ${points[reachedI].period.start.slice(0, 4)}` : `, short of the ${cash(target, { whole: true })} target`) : '') + '.';

  if (!goals.length) return null;
  return (
    <Section title="Savings projection" summary={summary}>
      <div className="row wrap gap-8">
        {/* Names of any length and number: a dropdown, so the time range stays in view beside it. */}
        <select className="plain" aria-label="Which goal" value={sel} onChange={(e) => setSel(e.target.value)}>
          <option value="all">All goals</option>
          {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="How far ahead">
          {RANGES.map((r) => <button key={r.n} aria-pressed={pays === r.n} onClick={() => setPays(r.n)}>{r.label}</button>)}
        </div>
      </div>
      <p className="small muted">{summary}</p>

      <Projection points={points} start={start} target={target} targetDate={targetDate} reachedI={reachedI} color={color} summary={summary} />

      <Disclosure title="Show as a table">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Pay</th>
                <th>Added</th>
                <th>Saved</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.period.start}>
                  <td>{monthName(p.period.start)} {p.period.start.slice(0, 4)}</td>
                  <td>{cash(p.added)}</td>
                  <td>{cash(p.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </Section>
  );
}

/** The two charts: what's saved, over what's added each pay. */
function Projection({ points, start, target, targetDate, reachedI, color, summary }: {
  points: Point[]; start: number; target?: number; targetDate?: ISODate; reachedI: number; color: string; summary: string;
}) {
  const [hovered, setHover] = useState<number | null>(null);
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const padL = 56, padR = 12, topH = 190, barH = 80, gap = 72, axisH = 22;
  const innerW = Math.max(120, width - padL - padR);
  const step = innerW / Math.max(1, points.length - 1);
  const x = (i: number) => padL + i * step;
  const maxBal = niceMax(Math.max(target ?? 0, ...points.map((p) => p.balance), start));
  const yB = (v: number) => 12 + (1 - v / maxBal) * (topH - 12);
  const maxAdd = niceMax(Math.max(0, ...points.map((p) => p.added)));
  const barTop = topH + gap;
  const yA = (v: number) => barTop + (1 - v / maxAdd) * barH;
  const H = barTop + barH + axisH;
  const barW = Math.min(24, Math.max(3, step * 0.55));
  const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor(innerW / 46)));
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yB(p.balance).toFixed(1)}`).join('');
  const area = points.length > 1 ? `${line}L${x(points.length - 1).toFixed(1)},${yB(0)}L${x(0).toFixed(1)},${yB(0)}Z` : '';
  const dateI = targetDate ? points.findIndex((p) => p.period.end >= targetDate) : -1;

  function onMove(e: PointerEvent<SVGSVGElement>) {
    if (!points.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(points.length - 1, Math.round((e.clientX - r.left - padL) / step))));
  }
  function onKey(e: KeyboardEvent<SVGSVGElement>) {
    if (!points.length) return;
    if (e.key === 'ArrowRight') { setHover((h) => Math.min(points.length - 1, (h ?? -1) + 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { setHover((h) => Math.max(0, (h ?? 1) - 1)); e.preventDefault(); }
  }
  // The point under the pointer, if it still exists: choosing a shorter range or another goal (or a goal
  // whose date has passed, with nothing to plot) can leave the last one pointing past the end.
  const hover = hovered !== null && hovered < points.length ? hovered : null;
  const h = hover !== null ? points[hover] : null;

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <svg width={width} height={H} role="img" aria-label={`${summary} Use the left and right arrow keys to read each pay.`}
        tabIndex={0} onPointerMove={onMove} onPointerLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setHover(null)}
        style={{ display: 'block', touchAction: 'pan-y', outline: 'none' }}>
        <GridLines at={[0, 0.25, 0.5, 0.75, 1]} max={maxBal} y={yB} left={padL} width={innerW} />
        <GridLines at={[0, 0.5, 1]} max={maxAdd} y={yA} left={padL} width={innerW} />
        <line x1={0} x2={width} y1={topH + 14} y2={topH + 14} stroke="var(--line)" strokeWidth="1" />
        <text x={0} y={barTop - 14} fontSize="13" fontWeight="600" fill="var(--ink)">Added each pay</text>

        {target !== undefined && (
          <g>
            <line x1={padL} x2={padL + innerW} y1={yB(target)} y2={yB(target)} stroke="var(--ink)" strokeWidth="1" opacity="0.5" />
            <text x={padL + innerW} y={yB(target) - 5} textAnchor="end" fontSize="11" fill="var(--ink)">Target {cash(target, { whole: true })}</text>
          </g>
        )}
        {dateI >= 0 && (
          <g>
            <line x1={x(dateI)} x2={x(dateI)} y1={6} y2={topH} stroke="var(--muted)" strokeWidth="1" opacity="0.6" />
            <text x={x(dateI) + 5} y={14} fontSize="11" fill="var(--muted)">Target date</text>
          </g>
        )}

        {area && <path d={area} fill={color} opacity="0.1" />}
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {reachedI >= 0 && <circle cx={x(reachedI)} cy={yB(points[reachedI].balance)} r="5" fill={color} stroke="var(--card)" strokeWidth="2" />}
        {hover !== null && <circle cx={x(hover)} cy={yB(points[hover].balance)} r="4.5" fill="var(--card)" stroke={color} strokeWidth="2" />}

        {points.map((p, i) => p.added > 0 && (
          <path key={`c${i}`} fill={color} opacity={hover === null || hover === i ? 0.7 : 0.35} d={columnPath(x(i), barW, yA(p.added), barTop + barH)} />
        ))}

        {points.map((p, i) => (i % labelEvery === 0 ? (
          <text key={`x${i}`} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{p.label}</text>
        ) : null))}
        {hover !== null && <Crosshair x={x(hover)} parts={[[6, topH], [barTop, barTop + barH]]} />}
      </svg>

      {h && (
        <div role="status" className="pop-card" style={{ position: 'absolute', top: 8, left: Math.min(Math.max(0, x(hover!) + 12), width - 200), width: 188 }}>
          <span className="muted">{monthName(h.period.start)} {h.period.start.slice(0, 4)} pay</span>
          <TipRow color={color} value={h.balance} label="saved" />
          <TipRow color={color} bar value={h.added} label="added this pay" />
          {target !== undefined && <span className="muted">{h.balance >= target ? 'Target reached' : `${cash(target - h.balance)} to go`}</span>}
        </div>
      )}
    </div>
  );
}
