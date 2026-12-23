import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { columnPath, Crosshair, GridLines, niceMax, TipRow, useWidth } from '../../ui/chart';
import { Disclosure } from '../../ui/components';
import { useKept } from '../../ui/kept';
import { tone } from '../../core/colors';
import { monthName, todayISO } from '../../core/dates';
import { debtPay, historyOwed, owed, paidIn, projectedOwed } from './logic/amounts';
import { debtSchedules } from './logic/schedule';
import { periodContaining, shiftPeriod, type Period } from '../../engine/periods';
import { cash } from '../../core/money';
import type { Budget, Debt } from '../../core/types';

interface Point {
  period: Period;
  label: string;
  /** Recorded balance (past and today). */
  actual?: number;
  /** Forecast from payment plans (today onwards). */
  forecast?: number;
  payment: number;
  isNow: boolean;
}

const RANGES = [{ n: 6, label: '6 months' }, { n: 12, label: '1 year' }, { n: 24, label: '2 years' }, { n: 36, label: '3 years' }];
const PAST = 6;

export function DebtChart({ budget }: { budget: Budget }) {
  const debts = budget.debts ?? [];
  const s = budget.settings;
  const today = todayISO();
  const [ahead, setAhead] = useKept('ahead', 12);
  const [picked, setSel] = useKept('of', 'all');
  const sel = debts.some((d) => d.id === picked) ? picked : 'all'; // it may have been deleted
  const [hovered, setHover] = useState<number | null>(null);
  const [wrapRef, width] = useWidth<HTMLDivElement>();

  const chosen: Debt[] = sel === 'all' ? debts : debts.filter((d) => d.id === sel);
  const color = sel === 'all' ? 'var(--brand-2)' : tone(budget.accounts.find((a) => a.id === chosen[0]?.accountId)?.color ?? chosen[0]?.color);

  const points = useMemo<Point[]>(() => {
    const cur = periodContaining(today, s);
    // Show up to 6 past pays, but only back to the earliest recorded history.
    const earliest = chosen.flatMap((d) => d.history ?? []).map((h) => h.asOf).sort()[0];
    let back = 0;
    if (earliest) { let p = cur; while (back < PAST && p.start > earliest) { p = shiftPeriod(p, -1, s); back++; } }
    const pays = chosen.flatMap((d) => debtSchedules(d, s, debtPay(budget, d)).flatMap((x) => x.payments));
    // Payments this pay that have already gone out still count towards what it pays.
    const paidThisPay = chosen.reduce((t, d) => t + paidIn(d, cur.start, cur.end).reduce((u, x) => u + x.amount, 0), 0);
    const out: Point[] = [];
    let p = shiftPeriod(cur, -back, s);
    for (let i = 0; i <= back + ahead; i++) {
      const isNow = p.start === cur.start;
      const isPast = p.start < cur.start;
      const at = isNow ? today : p.end;
      const hist = chosen.map((d) => (isNow ? owed(d) : historyOwed(d, at)));
      const actual = isPast || isNow ? (hist.some((h) => h !== undefined) ? hist.reduce<number>((t, h) => t + (h ?? 0), 0) : undefined) : undefined;
      const forecast = isPast ? undefined : isNow ? chosen.reduce((t, d) => t + owed(d), 0) : chosen.reduce((t, d) => t + projectedOwed(d, s, p.end, debtPay(budget, d)), 0);
      out.push({
        period: p, isNow, actual, forecast,
        label: `${monthName(p.start).slice(0, 3)}${p.start.slice(5, 7) === '01' || i === 0 ? ` ${p.start.slice(2, 4)}` : ''}`,
        payment: isPast ? 0 : (isNow ? paidThisPay : 0) + pays.filter((x) => x.date >= p.start && x.date <= p.end).reduce((t, x) => t + x.amount, 0),
      });
      p = shiftPeriod(p, 1, s);
    }
    return out;
  }, [budget, chosen, ahead, s, today]);

  // Layout
  const padL = 52, padR = 12, topH = 190, barH = 80, gap = 72, axisH = 22;
  const innerW = Math.max(120, width - padL - padR);
  const step = innerW / Math.max(1, points.length - 1);
  const x = (i: number) => padL + (points.length === 1 ? innerW / 2 : i * step);
  const maxOwed = niceMax(Math.max(0, ...points.map((p) => Math.max(p.actual ?? 0, p.forecast ?? 0))));
  const yO = (v: number) => 12 + (1 - v / maxOwed) * (topH - 12);
  const maxPay = niceMax(Math.max(0, ...points.map((p) => p.payment)));
  const barTop = topH + gap;
  const yP = (v: number) => barTop + (1 - v / maxPay) * barH;
  const H = barTop + barH + axisH;
  const nowI = points.findIndex((p) => p.isNow);
  const barW = Math.min(24, Math.max(4, step * 0.55));
  const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor(innerW / 46)));

  const pathOf = (key: 'actual' | 'forecast') => {
    let d = '';
    points.forEach((p, i) => { const v = p[key]; if (v === undefined) return; d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${yO(v).toFixed(1)}`; });
    return d;
  };
  const actualPath = pathOf('actual');
  const forecastPath = pathOf('forecast');
  const areaOf = (key: 'actual' | 'forecast') => {
    const idx = points.map((p, i) => (p[key] !== undefined ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) return '';
    return `${pathOf(key)}L${x(idx[idx.length - 1]).toFixed(1)},${yO(0)}L${x(idx[0]).toFixed(1)},${yO(0)}Z`;
  };

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round((e.clientX - r.left - padL) / step);
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }
  function onKey(e: KeyboardEvent<SVGSVGElement>) {
    if (e.key === 'ArrowRight') { setHover((h) => Math.min(points.length - 1, (h ?? nowI) + 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { setHover((h) => Math.max(0, (h ?? nowI) - 1)); e.preventDefault(); }
  }

  // The point under the pointer, if it still exists (a shorter range can leave the last one past the end).
  const hover = hovered !== null && hovered < points.length ? hovered : null;
  const h = hover !== null ? points[hover] : null;
  const paidOff = points.find((p, i) => i > nowI && p.forecast === 0 && (points[i - 1]?.forecast ?? 1) > 0);
  const summary = `${chosen.length === 1 ? chosen[0].name : 'All debts'}: ${cash(points[nowI]?.forecast ?? 0)} owed now` +
    (paidOff ? `, paid off by ${monthName(paidOff.period.start)} ${paidOff.period.start.slice(0, 4)}` : '') + '.';

  return (
    <section className="card stack gap-12">
      <div className="card-head">
        <h2 className="h2">Balance over time</h2>
        <span className="small muted">{summary}</span>
      </div>
      <div className="row wrap gap-8">
        {/* Names of any length and number: a dropdown, so the time range stays in view beside it. */}
        <select className="plain" aria-label="Which debt" value={sel} onChange={(e) => setSel(e.target.value)}>
          <option value="all">All debts</option>
          {debts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="How far ahead">
          {RANGES.map((r) => <button key={r.n} aria-pressed={ahead === r.n} onClick={() => setAhead(r.n)}>{r.label}</button>)}
        </div>
      </div>

      <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
        <svg width={width} height={H} role="img" aria-label={`${summary} Use the left and right arrow keys to read each month.`}
          tabIndex={0} onPointerMove={onMove} onPointerLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setHover(null)}
          style={{ display: 'block', touchAction: 'pan-y', outline: 'none' }}>
          <GridLines at={[0, 0.25, 0.5, 0.75, 1]} max={maxOwed} y={yO} left={padL} width={innerW} />
          <GridLines at={[0, 0.5, 1]} max={maxPay} y={yP} left={padL} width={innerW} />
          {/* The two charts kept apart: a rule, then the second one's own heading. */}
          <line x1={0} x2={width} y1={topH + 14} y2={topH + 14} stroke="var(--line)" strokeWidth="1" />
          <text x={0} y={barTop - 14} fontSize="13" fontWeight="600" fill="var(--ink)">Payments each pay</text>

          {/* Today marker */}
          {nowI >= 0 && (
            <g>
              <line x1={x(nowI)} x2={x(nowI)} y1={6} y2={topH} stroke="var(--muted)" strokeWidth="1" opacity="0.6" />
              <text x={x(nowI) + 5} y={14} fontSize="11" fill="var(--muted)">Today</text>
            </g>
          )}

          {/* Balance areas + lines */}
          {areaOf('actual') && <path d={areaOf('actual')} fill={color} opacity="0.1" />}
          {areaOf('forecast') && <path d={areaOf('forecast')} fill={color} opacity="0.06" />}
          {actualPath && <path d={actualPath} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
          {forecastPath && <path d={forecastPath} fill="none" stroke={color} strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />}
          {points.map((p, i) => p.actual !== undefined && (i === nowI || hover === i) ? (
            <circle key={`a${i}`} cx={x(i)} cy={yO(p.actual)} r="4.5" fill={color} stroke="var(--card)" strokeWidth="2" />
          ) : null)}
          {hover !== null && hover !== nowI && points[hover].forecast !== undefined && (
            <circle cx={x(hover)} cy={yO(points[hover].forecast!)} r="4.5" fill="var(--card)" stroke={color} strokeWidth="2" />
          )}

          {/* Payment columns */}
          {points.map((p, i) => p.payment > 0 && (
            <path key={`b${i}`} opacity={hover === null || hover === i ? 0.7 : 0.35} fill={color} d={columnPath(x(i), barW, yP(p.payment), barTop + barH)} />
          ))}

          {/* X labels */}
          {points.map((p, i) => (i === nowI || (i % labelEvery === 0 && (nowI < 0 || Math.abs(i - nowI) * step >= 40))) ? (
            <text key={`x${i}`} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill={i === nowI ? 'var(--ink)' : 'var(--muted)'}>{p.label}</text>
          ) : null)}

          {hover !== null && <Crosshair x={x(hover)} parts={[[6, topH], [barTop, barTop + barH]]} />}
        </svg>

        {h && (
          <div role="status" className="pop-card" style={{ position: 'absolute', top: 8, left: Math.min(Math.max(0, x(hover!) + 12), width - 190), width: 178 }}>
            <span className="muted">{monthName(h.period.start)} {h.period.start.slice(0, 4)} pay{h.isNow ? ' · now' : ''}</span>
            {h.actual !== undefined && <TipRow color={color} dashed={false} value={h.actual} label={h.isNow ? 'owed now' : 'owed (recorded)'} />}
            {h.forecast !== undefined && !h.isNow && <TipRow color={color} dashed value={h.forecast} label="owed (forecast)" />}
            {h.actual === undefined && h.forecast === undefined && <span className="muted">No balance recorded</span>}
            {h.period.start >= (points[nowI]?.period.start ?? '') && <TipRow color={color} bar value={h.payment} label="paid this pay" />}
          </div>
        )}
      </div>

      <Disclosure title="Show as a table">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Pay</th>
                <th>Owed</th>
                <th>Payments</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.period.start}>
                  <td>{monthName(p.period.start)} {p.period.start.slice(0, 4)}{p.isNow ? ' (now)' : ''}</td>
                  <td>{p.actual !== undefined ? cash(p.actual) : p.forecast !== undefined ? `${cash(p.forecast)} forecast` : '—'}</td>
                  <td>{p.payment ? cash(p.payment) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </section>
  );
}
