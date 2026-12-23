import { useState } from 'react';
import { costCategories, removeCostCategory, renameCostCategory } from './logic/goalcosts';
import { useBudget } from '../../state/store';
import { Icon } from '../../ui/Icon';
import { Modal, ModalFoot } from '../../ui/components';
import { askConfirm } from '../../ui/confirm';
import { DraftInput } from '../../ui/DraftInput';

/** Rename, add and remove the categories used for savings-goal costs (e.g. wedding). */
export function CostCategoriesEditor() {
  const { budget, update } = useBudget();
  const cats = costCategories(budget);
  const used = (c: string) => (budget.savings ?? []).reduce((t, g) => t + (g.costs ?? []).filter((x) => x.category === c).length, 0);
  const [adding, setAdding] = useState('');
  const [err, setErr] = useState('');

  // The box's check has already turned away a blank name or one that exists.
  function rename(from: string, to: string) {
    const name = to.trim();
    if (name && name !== from) update((b) => { renameCostCategory(b, from, name); return b; });
  }
  function add() {
    const name = adding.trim();
    if (!name) return;
    if (cats.includes(name)) { setErr(`"${name}" already exists.`); return; }
    setErr('');
    update((b) => { b.costCategories = [...costCategories(b), name]; return b; });
    setAdding('');
  }
  async function remove(name: string) {
    const n = used(name);
    const moveTo = cats.find((c) => c !== name && c === 'Other') ?? cats.find((c) => c !== name) ?? 'Other';
    if (n && !await askConfirm({ title: `Remove "${name}"?`, text: `${n} cost${n === 1 ? '' : 's'} use it. ${n === 1 ? 'It moves' : 'They move'} to "${moveTo}".`, yes: 'Remove', danger: true })) return;
    update((b) => { removeCostCategory(b, name, moveTo); return b; }, { say: `${name} removed` });
  }

  return (
    <div className="stack gap-12">
      <p className="small muted">Used for costs on savings goals, like the wedding, and their pie chart. Renaming updates every cost in that category.</p>
      {cats.map((c) => (
        <div key={c} className="row gap-8">
          {/* A column, so the check's reason sits under the box. */}
          <div className="field grow">
            <DraftInput aria-label={`Category name: ${c}`} value={c} onCommit={(t) => rename(c, t)}
              check={(t) => { const n = t.trim(); return !n ? 'Enter a name.' : n !== c && cats.includes(n) ? `"${n}" already exists.` : ''; }} />
          </div>
          <span className="small muted right" style={{ flex: '0 0 64px' }}>{used(c)} cost{used(c) === 1 ? '' : 's'}</span>
          <button className="icon-btn plain" aria-label={`Remove ${c}`} onClick={() => remove(c)}><Icon name="x" size={16} /></button>
        </div>
      ))}
      <div className="row gap-8">
        <input aria-label="New category" value={adding} placeholder="New category, e.g. Cake" onChange={(e) => { setAdding(e.target.value); setErr(''); }}
          onKeyDown={(e) => e.key === 'Enter' && add()} className="grow" />
        <button className="btn" onClick={add}><Icon name="plus" size={16} /> Add</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}


/** The same editor in a pop-up, for use from the wedding costs. */
export function CostCategoriesModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Cost categories" onClose={onClose}>
      <CostCategoriesEditor />
      <ModalFoot><button className="btn primary" onClick={onClose}>Done</button></ModalFoot>
    </Modal>
  );
}
