# state/

Where the budget lives while the app runs, and the little shared state pages need.

## Files
- `store.tsx`: `BudgetProvider` and `useBudget()`: the one `Budget`, saved to localStorage (`paydays.budget.v1`). `update(fn)` clones it, runs `fn`, re-balances (`autoBalance`), keeps the day's copy (`versions.ts`), stamps `updatedAt` (`stamp`), by which a sync keeps the newest, and says "Saved" once it's kept (`How`: `{ say }` for other words, `'auto'` for none); `replace`, `reset` and `restoreVersion` swap in a whole budget. Syncs with the GitHub repo (`services/sync/`: pulls on open and on coming back into view, pushes after each change). Loads through `upgrade.ts`. `newId()`.
- `upgrade.ts`: how a loaded budget is made current, with no React (so `scripts/inspect.ts` and tests load a budget exactly as the app does). `tidy()` repairs damaged data (`core/repair.ts`), fills in what older saves are missing, converts renamed fields (`monthEnvelope` → `envelope`) and makes one-off fixes, each once behind a `budget.flags` entry (`export-twins` drops export rows saved beside the bank's own); `bringUpToDate()` runs `tidy`, freezes locked pays, counts payments due before today as paid, and re-balances.
- `upgrade.test.ts`: older envelope fields converted; a one-off fix runs once; early card payments re-dated; export twins dropped; account endings given their suffix.
- `lock.ts`: whether this browser asks for the passcode: `useLock` (for `app/LockScreen.tsx`), `rememberBrowser`, `isRemembered`, `forgetLock`. "Remember this browser" is kept in localStorage and a typed passcode in sessionStorage (this tab: a reload doesn't ask), each holding the saved passcode it was given for, so changing the passcode makes every other browser ask once.
- `versions.ts`: saved copies in IndexedDB: the whole budget as it was before each day's first change, kept 3 months (`KEEP_DAYS`), and any budget this one took the place of, marked (`kind`). `keepCopy`, `listCopies`, `readCopy`, `ownCopies`, `morningCopy` (this budget before today's first change), `needsCopy`, `toForget`; `COPIES_CHANGED` (an event when one's kept). Settings → Saved copies puts one back.
- `period.tsx`: the pay being viewed, shared by Planner, Debts, Savings and Deposits: `PeriodProvider`, `useViewPeriod()` (offset, period, view mode), and the `PayNav` (‹ November pay ›) and `ViewModes` (This period · Week · Fortnight · Month avg · Year) controls. `PayNav` draws the whole page header of Planner, Savings and Insights (title, its `children` such as the page's buttons, then the arrows); `compact` is the small one in Deposits.
- `store.test.ts`: a saved budget that can't be opened is kept as it was; a change is stamped later than what it changed. `versions.test.ts`: when a copy is taken, which one is this morning's, which are forgotten.

## Watch out for
- To see the lock screen in a browser check, open a new page in the same browser context (its own sessionStorage, the same localStorage): a reload of the tab that typed the passcode stays open.
- Never change the budget except through `update(fn)` (or `replace` / `restoreVersion`). `fn` gets a copy: change it and return it.
- A change the app makes by itself (the bank's news, shops sorted) is `update(fn, 'auto')`, which never counts as newer than one made by hand on another device: a laptop that was weeks behind took in the bank's news on opening, and its old budget replaced the phone's.
- React can run a change after `update()` has returned: when you need what it did (what a sync added), `await updateAndGet(update, fn)`. A variable set inside `update` read empty on the next line, and a new card's history was never fetched.
- `update` runs `autoBalance` every time, so a change to what's saved can change what payday sends in the next 12 pays. That's intended.
- `src/personal/migrate.ts` (git-ignored, owner's computer only) is picked up here with `import.meta.glob` and run on load.
- A connect link (QR code from Settings → Sync) is read before anything else runs (`takePairingFromUrl`), but only *held*: it connects nothing until you confirm it in `SyncCard`, so a stranger's link can't repoint the app (`services/sync/README.md`).
- A save from another tab is taken in when it's newer (the `storage` event), or the older tab's next change saves over it.
- What a load repaired (`loadNotes`), a save the browser refused (`saveFailed`: storage full, so changes aren't kept), a sync error and a clash between browsers (`clash`, `dismissClash`) show in `app/Notices.tsx` and stay until dealt with: a toast would be gone before it was read.
- A budget that can't all be read on opening is kept as it was saved (`UNREADABLE_PREFIX`, downloadable in Settings → Your data) before the repaired one replaces it.
- Once a pay is locked, the first change after it (each pay, once) puts that pay's split back as this morning's saved copy had it (`restoreSplitFromMorningCopy`), unless the change was to that split by hand (`engine/balances/freeze.ts` → `keepSplitChange`). Only today's copy of this budget counts (`morningCopy`): a new phone's blank one set every amount to $0, and an earlier day's undid what was changed since.
- Editing `store.tsx`, or anything it imports (`upgrade.ts` takes in most of `engine/` and debts logic), while the dev server has a page open makes a new context there (hot reload): "useBudget must be inside BudgetProvider" until you reload. Don't edit while a browser check runs.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
