import { useId, useState } from 'react';
import { Icon } from './Icon';
import { NumberInput } from './NumberInput';

/** A fund's line as it's being typed: its name, and what it's worth as text. */
export interface FundDraft { name: string; value: string }

/**
 * Each fund and what it's worth. One you have already (`known`) is its name in words, so a long one is read in full and
 * a tap on it goes to its amount. Any other name has a box, until you leave it.
 */
export function FundRows({ funds, known, onChange }: { funds: FundDraft[]; known: string[]; onChange: (next: FundDraft[]) => void }) {
  const id = useId();
  const [naming, setNaming] = useState(-1);
  const set = (i: number, d: Partial<FundDraft>) => onChange(funds.map((f, j) => (j === i ? { ...f, ...d } : f)));
  return (
    <>
      {funds.map((f, i) => (
        <div key={i} className="row nowrap gap-8">
          {known.includes(f.name) && naming !== i
            ? <label className="grow" htmlFor={`${id}${i}`}>{f.name}</label>
            : <input aria-label="Fund" value={f.name} placeholder="High Growth" onFocus={() => setNaming(i)} onBlur={() => setNaming(-1)} onChange={(e) => set(i, { name: e.target.value })} />}
          <NumberInput id={`${id}${i}`} className="amt" aria-label={`${f.name || 'Fund'} value`} value={f.value} placeholder="0.00" onChange={(e) => set(i, { value: e.target.value })} />
          <button className="icon-btn plain" aria-label={`Remove ${f.name || 'fund'}`} onClick={() => onChange(funds.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>
        </div>
      ))}
      <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...funds, { name: '', value: '' }])}><Icon name="plus" size={16} /> Add a fund</button>
    </>
  );
}
