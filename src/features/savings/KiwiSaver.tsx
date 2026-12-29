import { useMemo, useState } from 'react';
import { axisMoney, axisSteps, axisY, ChartTip, columnPath, Crosshair, GridLines, labelled, useReading, useWidth } from '../../ui/chart';
import { AccIcon, Dot, Modal, ModalFoot } from '../../ui/components';
import { Donut } from '../../ui/Donut';
import { useKept } from '../../ui/kept';
import { useChanged } from '../../ui/unsaved';
import { tone } from '../../core/colors';
import { dateError, fmtShort, fmtWhen, todayISO, addMonths, type ISODate } from '../../core/dates';
import { kiwiHistory, kiwiMonths, kiwiPerPay, recordReading, type KiwiMonth } from './logic/kiwisaver';
import { cash, centsToInput, parseMoney } from '../../core/money';
import { useBudget } from '../../state/store';
import type { SavingsGoal } from '../../core/types';
import { CardHead, EditButton, Tile, Tiles } from '../../ui/Card';
import { FundRows, type FundDraft } from '../../ui/FundRows';
import { ListLine } from '../../ui/List';
import { NumberInput } from '../../ui/NumberInput';

// ---------------------------------------------------------------------------------------------
// KiwiSaver on the Savings page. It isn't sent anything on payday and you can't add to it or take
// from it, so the card shows what it's worth, how it has done, what each fund holds, its value over
// time and what's gone in each month.
// ---------------------------------------------------------------------------------------------

const day = (d: ISODate) => `${fmtShort(d)} ${d.slice(0, 4)}`;
const signed = (c: number, o?: { whole?: boolean }) => `${c < 0 ? '−' : '+'}${cash(Math.abs(c), o)}`;

export function KiwiSaverCard({ goal, onEdit, extra }: { goal: SavingsGoal; onEdit: () => void; extra?: React.ReactNode }) {
  const { budget } = useBudget();
  const points = useMemo(() => kiwiHistory(budget, goal), [budget, goal]);
  const months = useMemo(() => kiwiMonths(budget, goal), [budget, goal]);
  const last = points[points.length - 1];
  const first = points[0];
  const perPay = kiwiPerPay(budget);
  const acc = budget.accounts.find((a) => a.id === goal.accountId);
  const funds = last.funds.map((f) => ({ label: f.name.replace(/^Kernel\s+/, ''), value: f.value, color: f.color }));
  const total = funds.reduce((t, f) => t + f.value, 0);
  const wentIn = last.putIn - first.balance;

  return (
    <section className="card acct" data-flip={goal.id}>
      <CardHead icon={<AccIcon color={acc?.color} name="piggy" />} title={goal.name}
        sub={`${goal.note && !/bank connection/i.test(goal.note) ? `${goal.note} · ` : ''}Locked in until 65`}
        side={<>{extra}<EditButton label={`Edit ${goal.name}: add a balance, details`} onClick={onEdit} /></>} />

      <div className="row nowrap gap-16">
        {funds.length > 1 && <Donut slices={funds} big={String(funds.length)} small="funds" />}
        <div className="acct-fig grow">
          <b className="fig">{cash(goal.balance)}</b>
          <span className="xs muted note-line">As at {fmtWhen(goal.asOf, todayISO())}</span>
        </div>
      </div>

      <Tiles>
        <Tile label="Returns" value={points.length > 1 ? signed(last.returns, { whole: true }) : '—'} note={points.length > 1 ? `since ${monthYear(first.date)}` : 'needs two balances'} valueClass={points.length > 1 ? (last.returns < 0 ? 'neg' : 'pos') : ''} />
        <Tile label="Went in" value={points.length > 1 ? cash(wentIn, { whole: true }) : '—'} note={points.length > 1 ? `since ${monthYear(first.date)}` : 'contributions'} />
        <Tile label="Each pay" value={perPay && perPay.total > 0 ? cash(perPay.total) : '—'} note={perPay && perPay.total > 0 ? 'you + employer' : 'from a payslip'} />
      </Tiles>

      {funds.length > 0 && (
        <div className="list">
          {funds.map((f) => (
            <ListLine key={f.label} mark={funds.length > 1 && <Dot color={f.color} />} name={f.label} note={total ? `${Math.round((f.value / total) * 100)}%` : undefined} amount={cash(f.value, { whole: true })} />
          ))}
          {last.fundsEstimated && <span className="xs muted">Shared out from the last balance that listed them.</span>}
        </div>
      )}

      {months.length > 1 ? <KiwiChart goal={goal} all={months} color={tone(acc?.color)} />
        : <p className="small muted">The chart shows once there are two balances. Upload a statement from your provider (Add → Upload a document), or add a balance with the edit button.</p>}
    </section>
  );
}

/** Type in a balance (today's, or one from an old statement), with each fund's value if you have them. */
export function KiwiBalanceModal({ goal, onClose, embedded }: { goal: SavingsGoal; onClose: () => void; embedded?: boolean }) {
  const { update } = useBudget();
  const latest = [...(goal.readings ?? [])].reverse().find((r) => r.funds);
  const [date, setDate] = useState(todayISO());
  const [funds, setFunds] = useState<FundDraft[]>(
    (goal.funds ?? []).map((f) => ({ name: f.name, value: '' })).filter((f) => !latest || latest.funds![f.name] !== undefined),
  );
  const [total, setTotal] = useState('');
  const [err, setErr] = useState('');
  const dirty = useChanged({ date, funds, total });
  const named = funds.filter((f) => f.name.trim() || f.value.trim());
  const parsed = named.map((f) => ({ name: f.name.trim(), cents: f.value.trim() ? parseMoney(f.value) : null }));
  const sum = parsed.reduce((t, f) => t + (f.cents ?? 0), 0);

  function save() {
    if (!date) return setErr('Enter the date.');
    if (dateError(date)) return setErr(dateError(date));
    if (date > todayISO()) return setErr('That date is in the future.');
    let balance: number | null;
    let values: Record<string, number> | undefined;
    if (named.length) {
      if (parsed.some((f) => !f.name)) return setErr('Give each fund a name.');
      if (parsed.some((f) => f.cents === null || f.cents < 0)) return setErr('Check each fund’s value.');
      values = Object.fromEntries(parsed.map((f) => [f.name, f.cents!]));
      balance = sum;
    } else balance = parseMoney(total);
    if (balance === null || balance <= 0) return setErr('Enter the balance.');
    update((b) => {
      const g = (b.savings ?? []).find((x) => x.id === goal.id);
      if (g) recordReading(g, { date, balance: balance!, ...(values ? { funds: values } : {}) });
      return b;
    });
    onClose();
  }

  return (
    <Modal title={<>Add a {goal.name} balance</>} onClose={onClose} inline={embedded} dirty={dirty}>
      <label className="field">As at
        <input type="date" value={date} max={todayISO()} onChange={(e) => { setDate(e.target.value); setErr(''); }} />
      </label>
      <div className="stack gap-8">
        <b className="small">Each fund’s value</b>
        <FundRows funds={funds} known={(goal.funds ?? []).map((f) => f.name)} onChange={(next) => { setFunds(next); setErr(''); }} />
        {named.length > 0 && <span className="small">Balance: <b>{cash(sum)}</b></span>}
      </div>
      {named.length === 0 && (
        <label className="field">Balance
          <NumberInput value={total} placeholder={centsToInput(goal.balance)} onChange={(e) => { setTotal(e.target.value); setErr(''); }} />
        </label>
      )}
      <p className="small muted">A statement or breakdown from your provider fills in what went in and what it earned too: upload it with Add → Upload a document.</p>
      <ModalFoot error={err}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>Add</button>
      </ModalFoot>
    </Modal>
  );
}

const RANGES = [{ months: 12, label: '1 year' }, { months: 36, label: '3 years' }, { months: 0, label: 'All' }];
const monthYear = (d: ISODate) => `${fmtShort(d).replace(/^\d+\s/, '')} ${d.slice(0, 4)}`;

/**
 * What it was worth at the end of each month, and what had gone in by then (dashed): the space between the two is the returns.
 * Below, what went in each month.
 */
function KiwiChart({ goal, all, color }: { goal: SavingsGoal; all: KiwiMonth[]; color: string }) {
  const [range, setRange] = useKept('range', 0);
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const since = range ? all.findIndex((m) => m.date >= addMonths(todayISO(), -range)) : 0;
  const months = all.slice(Math.max(0, since - 1)), first = months[0], last = months[months.length - 1];

  const padL = 56, padR = 56, topH = 200, barTop = topH + 56, bottom = barTop + 64, H = bottom + 26;
  const innerW = Math.max(120, width - padL - padR), step = innerW / (months.length - 1);
  const x = (i: number) => padL + i * step, end = x(months.length - 1);
  const [on, reading] = useReading(months.map((_, i) => x(i)));
  const steps = axisSteps(0, Math.max(...months.map((m) => Math.max(m.balance, m.putIn)))), y = axisY(steps, 12, topH);
  // Scaled to the biggest month, so the bars fill their space.
  const most = Math.max(100, ...months.slice(1).map((m) => m.added)), yBar = axisY([0, most], barTop, bottom);

  const path = (of: (m: KiwiMonth) => number) => `M${months.map((m, i) => `${x(i).toFixed(1)},${y(of(m)).toFixed(1)}`).join('L')}`;
  const line = path((m) => m.balance);
  const above = y(last.putIn) - y(last.balance), apart = Math.max(0, 15 - Math.abs(above)) / 2 * (above < 0 ? -1 : 1);
  const returns = last.balance - last.putIn - (first.balance - first.putIn), whole = { whole: true };
  const summary = `${goal.name} went from ${cash(first.balance, whole)} in ${monthYear(first.date)} to ${cash(last.balance, whole)}: ${cash(last.putIn - first.putIn, whole)} went in, and ${returns < 0 ? `${cash(-returns, whole)} was lost` : `${cash(returns, whole)} came from returns`}.`;
  const h = on === null ? undefined : months[on];

  return (
    <div className="stack gap-12">
      <div className="row wrap gap-8 between">
        <b className="h3">Value over time</b>
        <div className="seg" role="group" aria-label="How far back">
          {RANGES.map((r) => <button key={r.label} aria-pressed={range === r.months} onClick={() => setRange(r.months)}>{r.label}</button>)}
        </div>
      </div>

      <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
        <svg {...reading} width={width} height={H} aria-label={`${summary} Use the left and right arrow keys to read each month.`}>
          <GridLines at={steps} y={y} left={padL} width={innerW} />
          <path d={`${line}V${topH}H${padL}Z`} fill={color} opacity="0.1" />
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <path d={path((m) => m.putIn)} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.6" />
          {/* The two lines named where they end, instead of a key: pushed apart when they end together. */}
          <text x={end + 8} y={y(last.balance) - apart + 4} className="small strong">{axisMoney(last.balance)}</text>
          <text x={end + 8} y={y(last.putIn) + apart + 4} className="xs muted">put in</text>

          <text x={0} y={barTop - 14} className="small strong">Went in each month</text>
          <GridLines at={[0, most]} y={yBar} left={padL} width={innerW} />
          {months.map((m, i) => i > 0 && m.added > 0 && (
            <path key={m.date} fill={color} opacity={h && h !== m ? 0.35 : 0.7} d={columnPath(x(i), Math.max(2, Math.min(24, step * 0.55)), Math.min(bottom - 1, yBar(m.added)), bottom)} />
          ))}

          {labelled(months.length, step, 46).map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="xs muted">{monthYear(months[i].date).replace(' 20', ' ')}</text>
          ))}
          {h && (
            <g>
              <Crosshair x={x(on!)} parts={[[6, topH], [barTop, bottom]]} />
              <circle cx={x(on!)} cy={y(h.balance)} r="4.5" fill="var(--card)" stroke={color} strokeWidth="2" />
            </g>
          )}
        </svg>

        {h && (
          <ChartTip x={x(on!)} width={width}>
            <span className="muted">{h.actual ? day(h.date) : `End of ${monthYear(h.date)}`}</span>
            <span className="row gap-8"><b>{cash(h.balance, { whole: true })}</b><span className="muted">{h.actual ? 'balance' : 'about'}</span></span>
            <span className="row gap-8"><span className="grow muted">Went in that month</span><span>{cash(h.added, { whole: true })}</span></span>
            <span className="row gap-8"><span className="grow muted">Went in, all told</span><span>{cash(h.putIn, { whole: true })}</span></span>
            <span className="row gap-8"><span className="grow muted">Returns</span><span className={h.balance - h.putIn < 0 ? 'neg' : 'pos'}>{signed(h.balance - h.putIn, { whole: true })}</span></span>
          </ChartTip>
        )}
      </div>
    </div>
  );
}
