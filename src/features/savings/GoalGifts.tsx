import { Fragment, useState } from 'react';
import { Disclosure, Dot } from '../../ui/components';
import { contributions, peopleOf, UNASSIGNED, type Contribution } from './logic/contributions';
import { fmtShort, todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import { useBudget } from '../../state/store';
import type { GoalGift, SavingsGoal } from '../../core/types';
import { Icon } from '../../ui/Icon';
import { ListLine } from '../../ui/List';
import { GiftModal, PersonModal, SplitModal } from './GiftModals';
import { NEW_PERSON, saveGift, personLabel, colorFor } from './logic/gifts';

/** One-off deposit into a goal (on the card, and again under Money in and out). */
export function AddMoneyButton({ goal }: { goal: SavingsGoal }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn small primary" onClick={() => setOpen(true)}><Icon name="plus" size={16} /> Add deposit</button>
      {open && <GiftModal goal={goal} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Who's put in what (the ring above has their colours): a tap on someone changes their name or total. */
export function GoalPeople({ goal }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const [person, setPerson] = useState<Contribution | 'new' | null>(null);
  const [splitting, setSplitting] = useState(false);
  const people = contributions(budget, goal).filter((p) => p.person !== UNASSIGNED);
  const named = people.reduce((t, p) => t + p.total, 0);
  const unassigned = goal.balance - named;
  return (
    <div className="stack gap-6">
      <Disclosure title="Who put it in" meta={`${people.length} ${people.length === 1 ? 'person' : 'people'}`} storageKey={`paydays.goalpeople.${goal.id}`}>
        <div className="list">
          {people.map((p) => (
            <ListLine key={p.person} mark={<Dot color={colorFor(goal, p.person)} />} name={personLabel(p.person)} onClick={() => setPerson(p)}
              amount={<span className={p.total < 0 ? 'neg' : undefined}>{money(p.total)}</span>}
              note={[p.remainder && 'the rest', p.direct > 0 && `paid ${cash(p.direct)} of costs`, p.expected > 0 && `${cash(p.expected)} to come`].filter(Boolean).join(' · ')} />
          ))}
          <button className="btn small ghost" onClick={() => setPerson('new')}><Icon name="plus" size={16} /> Person</button>
        </div>
      </Disclosure>
      {unassigned > 0 && (
        <div className="tip small between">
          <span className="grow"><b>{cash(unassigned)}</b> of the balance isn't assigned to anyone yet. Split it to show who put in what.</span>
          <button className="btn small primary" onClick={() => setSplitting(true)}>Split {cash(unassigned, { whole: true })}</button>
        </div>
      )}
      {unassigned < 0 && <span className="small muted">Everyone's totals come to {cash(-unassigned)} more than the balance (costs already spent, or returns down).</span>}
      {person && <PersonModal goal={goal} person={person === 'new' ? undefined : person} onClose={() => setPerson(null)} />}
      {splitting && <SplitModal goal={goal} onClose={() => setSplitting(false)} />}
    </div>
  );
}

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
            <ListLine mark={<Dot color={colorFor(goal, x.person ?? UNASSIGNED)} />} onClick={() => setEdit(x)}
              name={x.out ? `For ${x.person ? personLabel(x.person) : '…'}` : x.person ? `From ${personLabel(x.person)}` : 'Money added'}
              note={[`${fmtShort(x.date)} ${x.date.slice(0, 4)}`, !x.out && !x.received && 'expected', x.note].filter(Boolean).join(' · ')} amount={`${x.out ? '−' : '+'}${money(x.amount)}`} />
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
