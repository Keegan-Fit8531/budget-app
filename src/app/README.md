# app/

The app shell: which page is showing, the navigation around it, and the Add button. No budget maths here.

## Files
- `App.tsx`: routing by URL hash: `#/planner` (default), `#/accounts`, `#/debts`, `#/savings`, `#/insights`, `#/settings`; `#/accounts/deposits/<accountId>` opens Deposits (older `#/deposits/…` links still work). Draws the sidebar and phone bars from `MAIN` and `SETUP` (the phone's top bar stays as the page scrolls; its links are labelled like the bottom bar's), wraps each page in an `ErrorBoundary`, provides the viewed pay (`state/period.tsx`), and mounts the jobs that run while open: `BankAutoSync`, `WeddingAutoSync`, `ReviewAutoRun`, `ShopSortAutoRun`.
- `AddMenu.tsx`: the Add button's pop-up: add a cost (`shared/ItemModal.tsx`), a debt or a payment (`features/debts/DebtModal.tsx`, `PaymentModal.tsx`), a savings goal (`features/savings/GoalModal.tsx`), or upload documents (starts a read with `services/reader/job.ts` and shows `services/reader/ui/UploadFlow.tsx`).
- `LockScreen.tsx`: `PasscodeGate`, around the app in `main.tsx` (so a budget change doesn't redraw the whole app from there): the lock screen instead of the app while this browser needs the passcode (`state/lock.ts`), with nothing of the budget drawn behind it; Remember this browser.
- `Notices.tsx`: `Notices`, above every page: this browser couldn't save the latest change (storage full: `useBudget().saveFailed`), a budget just opened had pieces that couldn't be read and were set aside (`loadNotes`, from `core/repair.ts`), sync has stopped (`sync.state` error), or another browser changed the budget too (`clash`: which copy is in use and where the other is kept, until dismissed).

## Watch out for
- A new page: add it to `MAIN` or `SETUP` and to the `content` switch in `App.tsx`, and give it a folder in `features/`.
- The upload flow is loaded only when used (`lazy(() => import(...))`), so it isn't in the app's first load. Keep it that way.
- Going to another page scrolls to the top, but opening Deposits on Accounts doesn't (see `useHash`).

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
