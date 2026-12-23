import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Modal } from './components';

/**
 * Why a part of the app that's downloaded later (another page, the upload screen) couldn't be: there's no connection, or it
 * just didn't come: a weak signal, or this tab has an older copy of the app than the one now online, so that part is no
 * longer there. Undefined: some other error. Reloading is the way out of all: a browser may remember a failed download until then.
 */
export function failedDownload(e: unknown): 'offline' | 'missing' | undefined {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (!/dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk/i.test(msg)) return undefined;
  return typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'missing';
}

const FAILED = {
  offline: { title: 'You’re offline', body: 'This part of the app isn’t on this device yet. Connect, then reload the app (your budget is saved).' },
  missing: { title: 'This part didn’t load', body: 'The signal may have dropped, or Paydays has been updated since you opened it. Reload the app (your budget is saved), then try again.' },
};

/**
 * If a page hits something it can't show, say so in its place (the menu keeps working) instead of the
 * whole app going blank. Your saved budget isn't touched: what's on screen failed, not what's stored.
 * With `onClose` it's shown as a dialog (for something opened over the page, like the upload screen).
 */
export class ErrorBoundary extends Component<{ children: ReactNode; onClose?: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('A page couldn’t be shown', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { onClose } = this.props;
    const why = failedDownload(error);
    const failed = why && FAILED[why];
    const heading = failed ? failed.title : onClose ? 'This couldn’t be shown' : 'This page couldn’t be shown';
    const body = (
      <section className={onClose ? 'stack gap-12' : 'card stack gap-12'} role="alert">
        {!onClose && <h1 className="h2">{heading}</h1>}
        {failed ? <p className="small muted">{failed.body}</p> : (
          <>
            <p className="small muted">
              Something on it went wrong. Your budget is still saved. Try again, or open another page from the menu.
              If it keeps happening, Settings has <b>Saved copies → Restore last saved</b> and <b>Your data → Download backup</b>.
            </p>
            <p className="small muted" style={{ overflowWrap: 'anywhere' }}>What went wrong: {error.message || String(error)}</p>
          </>
        )}
        <div className="row wrap gap-8">
          {failed
            ? <button className="btn primary" onClick={() => window.location.reload()}>Reload the app</button>
            : <>
              {!onClose && <button className="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>}
              <button className="btn" onClick={() => window.location.reload()}>Reload the app</button>
              {!onClose && <a className="btn" href="#/settings">Open Settings</a>}
            </>}
          {onClose && <button className="btn" onClick={onClose}>Close</button>}
        </div>
      </section>
    );
    if (!onClose) return body;
    return <Modal title={heading} onClose={onClose}>{body}</Modal>;
  }
}
