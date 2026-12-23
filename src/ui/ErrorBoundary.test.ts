import { afterEach, expect, it, vi } from 'vitest';
import { failedDownload } from './ErrorBoundary';

afterEach(() => vi.unstubAllGlobals());

it('a part of the app that couldn’t be downloaded: offline, or it didn’t come (a weak signal, a new version). Any other error is neither', () => {
  // What Chrome, Safari and Firefox each say.
  const said = ['Failed to fetch dynamically imported module: https://x/assets/DebtsPage-a1b2c3d4.js', 'Importing a module script failed.', 'error loading dynamically imported module'];
  for (const m of said) {
    vi.stubGlobal('navigator', { onLine: true });
    expect(failedDownload(new TypeError(m)), m).toBe('missing');
    vi.stubGlobal('navigator', { onLine: false });
    expect(failedDownload(new TypeError(m)), m).toBe('offline');
    expect(failedDownload(new TypeError('x is undefined'))).toBeUndefined();
  }
});
