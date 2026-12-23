import { useEffect, useState } from 'react';
import { Modal, ModalFoot } from './components';

// ---------------------------------------------------------------------------------------------
// "Are you sure?" as the app's own pop-up, not the browser's built-in one: that shows the web address
// as its title on an installed phone app and looks like nothing else here. `askConfirm` opens it from
// anywhere and resolves true only for the yes button; `ConfirmHost` (mounted once in app/App.tsx) draws it.
// ---------------------------------------------------------------------------------------------

export interface ConfirmAsk {
  title: string;
  text?: string;
  /** The yes button's words ("Delete", "Archive"). */
  yes: string;
  /** A red yes button, for something that removes or overwrites. */
  danger?: boolean;
}

type Open = ConfirmAsk & { done: (ok: boolean) => void };
let show: ((ask: Open) => void) | null = null;

export function askConfirm(ask: ConfirmAsk): Promise<boolean> {
  return new Promise((done) => {
    if (show) show({ ...ask, done });
    else done(false);
  });
}

/** Before anything saved is deleted. `changes`: what else that changes, as a sentence ("Its payments stop being planned."). */
export const askDelete = (what: string, changes: string): Promise<boolean> =>
  askConfirm({ title: `Delete ${what}?`, text: `${changes} To get it back, add it again or use Settings → Saved copies.`, yes: 'Delete', danger: true });

export function ConfirmHost() {
  const [ask, setAsk] = useState<Open | null>(null);
  useEffect(() => {
    show = (a) => setAsk((was) => { was?.done(false); return a; });
    return () => { show = null; };
  }, []);
  if (!ask) return null;
  // A promise settles once, so the "no" sent when it finishes closing is ignored after a yes.
  return (
    <Modal title={ask.title} width={420} className="confirm" onClose={() => { ask.done(false); setAsk(null); }}>
      {(close) => (
        <div className="stack">
          {ask.text && <p className="small muted">{ask.text}</p>}
          <ModalFoot>
            <button className="btn" onClick={close}>Cancel</button>
            <button className={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={() => { ask.done(true); close(); }}>{ask.yes}</button>
          </ModalFoot>
        </div>
      )}
    </Modal>
  );
}
