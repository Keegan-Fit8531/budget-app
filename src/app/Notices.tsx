import { useBudget } from '../state/store';
import { readSyncConfig } from '../services/sync/sync';
import { Icon } from '../ui/Icon';

/**
 * What every page must show when the budget isn't safe: this browser couldn't save the latest change
 * (its storage is full), or what was saved couldn't all be read when the app opened.
 */
export function Notices() {
  const { saveFailed, loadNotes } = useBudget();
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
    </>
  );
}
