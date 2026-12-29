import { Fragment, useState } from 'react';
import { peopleOf, whoPaid, type Contribution } from './logic/contributions';
import { fmtWhen, todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import { useBudget } from '../../state/store';
import type { GoalGift, SavingsGoal } from '../../core/types';
import { Dot } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { ListGroup, ListLine } from '../../ui/List';
import { GiftModal, PersonModal, SplitModal } from './GiftModals';
import { NEW_PERSON, saveGift, personColor, personLabel } from './logic/gifts';

/** On the card while some of the balance isn't down to anyone: a tap splits it. */
export function GoalUnassigned({ goal }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const [splitting, setSplitting] = useState(false);
  const left = goal.balance - sum(whoPaid(budget, goal).fund, (p) => p.total);
  if (left <= 0) return null;
  return (
    <div className="tip small between">
      <span className="grow"><b>{cash(left)}</b> of the balance isn't assigned to anyone yet. Split it to show who put in what.</span>
      <button className="btn small primary" onClick={() => setSplitting(true)}>Split {cash(left, { whole: true })}</button>
      {splitting && <SplitModal goal={goal} onClose={() => setSplitting(false)} />}
    </div>
  );
}

/** Who's put in what (a tab of the card's Details): their money in the fund, then the costs they paid themselves, each with their colour in the card's ring. A tap on someone changes their name or total. */
export function GoalPeople({ goal }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const [person, setPerson] = useState<Contribution | 'new' | null>(null);
  const { fund, costs } = whoPaid(budget, goal);
  const over = sum(fund, (p) => p.total) - goal.balance;
  const line = (p: Contribution, amount: number, note?: string) => (
    <ListLine key={p.person} mark={<Dot color={personColor(goal, p.person)} />} name={personLabel(p.person)} note={note} amount={<span className={amount < 0 ? 'neg' : undefined}>{money(amount)}</span>} onClick={() => setPerson(p)} />
  );
  return (
    <div className="list">
      <ListGroup title="Put in the fund" total={money(sum(fund, (p) => p.total))}>
        {fund.map((p) => line(p, p.total, [p.remainder && 'the rest', p.expected > 0 && `${cash(p.expected)} to come`].filter(Boolean).join(' · ')))}
      </ListGroup>
      {costs.length > 0 && <ListGroup title="Paid for costs" total={money(sum(costs, (p) => p.direct))}>{costs.map((p) => line(p, p.direct))}</ListGroup>}
      {over > 0 && <span className="small muted">Everyone's totals come to {cash(over)} more than the balance (costs already spent, or returns down).</span>}
      <button className="btn small ghost" onClick={() => setPerson('new')}>Add person</button>
      {person && <PersonModal goal={goal} person={person === 'new' ? undefined : person} onClose={() => setPerson(null)} />}
    </div>
  );
}
const sum = (people: Contribution[], of: (p: Contribution) => number) => people.reduce((t, p) => t + of(p), 0);

/** Every amount in and out of a goal, with who it was from or for. */
export function GoalGifts({ goal }: { goal: SavingsGoal }) {
  const { update } = useBudget();
  const [edit, setEdit] = useState<GoalGift | null>(null);
  const [adding, setAdding] = useState<'in' | 'out' | null>(null);
  const today = todayISO();
  const entries = [...(goal.gifts ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const received = entries.filter((x) => x.received && !x.out).reduce((t, x) => t + x.amount, 0);
  const out = entries.filter((x) => x.out).reduce((t, x) => t + x.amount, 0);
  const expected = entries.filter((x) => !x.received && !x.out).reduce((t, x) => t + x.amount, 0);

  return (
    <div className="stack gap-8">
      <div className="row gap-8 wrap">
        <button className="btn small primary" onClick={() => setAdding('in')}><Icon name="plus" size={16} /> Add deposit</button>
        <button className="btn small" onClick={() => setAdding('out')}>Take money out</button>
      </div>
      {entries.length === 0
        ? <p className="small muted">One-off deposits and gifts show here (payday transfers are counted automatically). Taking money out records who it was for.</p>
        : <p className="small muted">{cash(received)} in{out ? ` · ${cash(out)} out` : ''}{expected ? ` · ${cash(expected)} expected` : ''}</p>}
      <div className="list">
        {entries.map((x) => (
          <Fragment key={x.id}>
            <ListLine onClick={() => setEdit(x)}
              name={x.out ? `For ${x.person ? personLabel(x.person) : '…'}` : x.person ? `From ${personLabel(x.person)}` : 'Money added'}
              note={[fmtWhen(x.date, today), !x.out && !x.received && 'expected', x.note].filter(Boolean).join(' · ')} amount={`${x.out ? '−' : '+'}${money(x.amount)}`} />
            {!x.received && !x.out && (
              <button className="btn small" style={{ alignSelf: 'flex-end' }} onClick={() => update((b) => { saveGift(b, goal.id, { ...x, received: true, date: x.date > today ? today : x.date }, x); return b; })}>Received</button>
            )}
          </Fragment>
        ))}
      </div>
      {edit && <GiftModal goal={goal} gift={edit} out={edit.out} onClose={() => setEdit(null)} />}
      {adding && <GiftModal goal={goal} out={adding === 'out'} onClose={() => setAdding(null)} />}
    </div>
  );
}

/** Choose a person (or add a new one) for an entry. */
export function PersonPicker({ goal, value, onChange, label }: { goal: SavingsGoal; value: string; onChange: (v: string) => void; label: string }) {
  const [custom, setCustom] = useState('');
  const people = peopleOf(goal);
  return (
    <>
      <label className="field">{label}
        <select value={value.startsWith(NEW_PERSON) ? NEW_PERSON : value} onChange={(e) => onChange(e.target.value === NEW_PERSON ? `${NEW_PERSON}${custom}` : e.target.value)}>
          {people.map((p) => <option key={p} value={p}>{personLabel(p)}</option>)}
          <option value={NEW_PERSON}>+ New person…</option>
        </select>
      </label>
      {value.startsWith(NEW_PERSON) && (
        <label className="field">Their name
          <input autoFocus value={custom} placeholder="Mum and Dad" onChange={(e) => { setCustom(e.target.value); onChange(`${NEW_PERSON}${e.target.value}`); }} />
        </label>
      )}
    </>
  );
}
