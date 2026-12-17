import { useMemo } from 'react';
import { fmtShort, todayISO } from '../../core/dates';
import { cash } from '../../core/money';
import { useBudget } from '../../state/store';
import { modeOutlook, PAYDAY_MODE_LABEL } from './logic/paydayModes';
import type { PaydayMode } from '../../core/types';

/**
 * What each payday mode would send this account over the next pays: the row in use is shaded, so you can
 * see which pays a different choice changes. A one-pay change (balancing, or yours) is starred, with why.
 */
export function ModeTable({ accountId, modes }: { accountId: string; modes: PaydayMode[] }) {
  const { budget } = useBudget();
  const today = todayISO();
  const key = modes.join();
  const o = useMemo(() => modeOutlook(budget, accountId, key.split(',') as PaydayMode[], today), [budget, accountId, key, today]);
  const starred = new Set(o.notes.map((n) => n.start));
  return (
    <div className="stack gap-4">
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr><th>Sends</th>{o.pays.map((p) => <th key={p.start} style={{ whiteSpace: 'nowrap' }}>{fmtShort(p.start)}</th>)}</tr>
          </thead>
          <tbody>
            {o.rows.map((r) => (
              <tr key={r.mode} className={r.mode === o.inUse ? 'picked' : undefined}>
                <td>{r.mode === o.inUse ? <b>{PAYDAY_MODE_LABEL[r.mode]}</b> : PAYDAY_MODE_LABEL[r.mode]}</td>
                {r.amounts.map((c, i) => (
                  <td key={o.pays[i].start}>{cash(c)}{r.mode === o.inUse && starred.has(o.pays[i].start) ? '*' : ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {o.notes.map((n) => (
        <p key={n.start} className="small muted">
          * {fmtShort(n.start)}: {cash(n.sends)} instead of {cash(n.own)}. {n.why}
        </p>
      ))}
    </div>
  );
}
