# services/sync/

Sync: the budget is saved to a file (`budget.json`) in your own private GitHub repo (`budget-data`), so every
browser and device sees the same budget. Each browser keeps the repo name and a GitHub token (one that can
only read and write that repo) in its own storage.

## Files
- `sync.ts`: the GitHub contents API, with plain `fetch`: `pullBudget` (the repo's copy and its version, `sha`), `pushBudget` (save, replacing `sha`), `readSyncConfig` / `writeSyncConfig`, `SyncError`; `planSync` (which copy wins) and its base (`readSyncBase` / `writeSyncBase`); `joinRepo` / `leaveRepo` (connecting, disconnecting). Another device: `pairingLink` (the QR-code link, optionally carrying the Gemini key and bank passphrase); `takePairingFromUrl` reads and *holds* it (`pairingOffer` / `clearPairingOffer`); `applyPairingKeys` saves those keys on confirm.
- `SyncCard.tsx`: Settings → Sync: confirm an incoming connect link before connecting, connect a repo by hand, the sync status, and the connect-another-device QR code (`ConnectQr`; `guessRepo` suggests the repo name).
- `sync.test.ts`: pairing links and the config they carry, a file over 1 MB, connecting again, and which copy wins.

## Watch out for
- A connect link is only an offer: `takePairingFromUrl` saves nothing, it holds the repo, token and keys until you press Connect in `SyncCard` (behind the passcode, as sync runs while locked but the card is inside the gated app). Don't move the saving back to the address-reading step: opening a stranger's `#/connect/…` link would then repoint the app and push your whole budget to their repo, before the passcode. `sync.test.ts` checks a link saves no config on its own.
- `state/store.tsx` decides when to pull and push; `planSync`, which copy wins: the newer `updatedAt` (the repo's, on connecting to one that's new to this browser). The last copy both sides agreed on (`SyncBase`, kept in this browser) says whether the copy being replaced had changes of its own: then it's kept as a saved copy first and a notice says so (`clash`, `app/Notices.tsx`).
- `updatedAt` is only as good as `state/store.tsx` → `stamp`: a change by hand is later than the copy it was made from (a device's clock can be behind), and one the app makes itself (`'auto'`) only just later.
- Connecting again to the same repo with changes it hasn't got (a new token, as the old one expired) is a sync like any other (`joinRepo`): taking the repo's copy dropped them without a word.
- Over 1 MB, GitHub's contents API leaves a file's content out: `pullBudget` then reads its git blob (`rawBlob`). The real budget is near that size.
- Every repo copy is checked with `core/valid.ts` → `looksLikeBudget` before it can replace the budget.
- The app writes `budget.json` at the repo root by default (`SyncConfig.path`). Moving it in the repo breaks sync for every connected device.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
