import { useBudget } from '../state/store';
import { readSyncConfig } from '../services/sync/sync';
import { Icon } from '../ui/Icon';

/**
 * What every page must show when the budget isn't safe: this browser couldn't save the latest change
 * (its storage is full), what was saved couldn't all be read when the app opened, or it isn't syncing.
 * A sync that found the budget changed in two browsers says which copy is in use, until it's dismissed.
 */
export function Notices() {
  const { saveFailed, loadNotes, sync, clash, dismissClash } = useBudget();
  const synced = !!readSyncConfig();
  return (
    <>
      {saveFailed && (
        <div className="alert small" role="alert" style={{ marginBottom: 12 }}>
          <Icon name="info" />
          <span>
            <b>This browser couldn’t save your latest change: its storage is full.</b>{' '}
            {synced ? 'It’s still saved to your GitHub repo, but not here.' : 'It’s only in this tab, and goes if you close it.'}{' '}
            Download a backup (Settings → Your data), then free some space in this browser.
          </span>
        </div>
      )}
      {loadNotes.length > 0 && (
        <div className="alert small" role="alert" style={{ marginBottom: 12 }}>
          <Icon name="info" />
          <span>
            <b>Some of what was saved couldn’t be read, so it was set aside:</b> {loadNotes.join(' ')}{' '}
            The budget as it was saved is kept: Settings → Your data → Download it.
          </span>
        </div>
      )}
      {sync.state === 'error' && (
        <div className="alert small" role="alert" style={{ marginBottom: 12 }}>
          <Icon name="info" />
          <span>
            <b>Not syncing.</b> {sync.message} Changes stay in this browser until it syncs again:{' '}
            <a href="#/settings">Settings → Sync across browsers</a>.
          </span>
        </div>
      )}
      {clash && (
        <div className="tip small" role="status" style={{ marginBottom: 12 }}>
          <Icon name="info" />
          <span className="grow">
            <b>Changed in another browser too.</b>{' '}
            {clash === 'here' ? 'That copy was newer, so it’s in use. What this browser had is kept in ' : 'This browser’s changes were newer, so they’re in use. The other copy is kept in '}
            <a href="#/settings">Settings → Saved copies</a>.
          </span>
          <button className="icon-btn mini plain" aria-label="Dismiss" onClick={dismissClash}><Icon name="x" size={16} /></button>
        </div>
      )}
    </>
  );
}
