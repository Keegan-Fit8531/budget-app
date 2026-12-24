import { tone } from '../core/colors';
import { cash } from '../core/money';
import { Dot } from './components';

export interface Slice { label: string; value: number; color: string }

/**
 * A ranked list of shares (e.g. of every account): name, amount and share, each with its own
 * thin bar. The colour is only a mark.
 */
export function BarList({ slices }: { slices: Slice[] }) {
  const shown = slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  const total = shown.reduce((s, x) => s + x.value, 0) || 1;
  const max = shown[0]?.value || 1;
  return (
    <div className="bar-list" role="list">
      {shown.map((s) => (
        <div key={s.label} className="bar-list-row" role="listitem">
          <span className="row gap-8 min0"><Dot color={s.color} /><span className="clip">{s.label}</span></span>
          <span className="num muted">{cash(s.value, { whole: true })}</span>
          <b className="num right">{Math.round((s.value / total) * 100)}%</b>
          <div className="track" aria-hidden="true"><div style={{ width: `${(s.value / max) * 100}%`, background: tone(s.color) }} /></div>
        </div>
      ))}
    </div>
  );
}
