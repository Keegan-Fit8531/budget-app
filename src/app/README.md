# app/

The app shell: which page is showing, the navigation around it, and the Add button. No budget maths here.

## Files
- `App.tsx`: which page is drawn for the address. The Planner is in the first download; the other pages (`LATER`) follow once something is drawn, the lock screen too (`OtherPages`, in `main.tsx`). Draws the sidebar and phone bars from `MAIN` and `SETUP`, wraps each page in an `ErrorBoundary`, provides the viewed pay (`state/period.tsx`), and mounts the jobs that run while open: `BankAutoSync`, `WeddingAutoSync`, `ReviewAutoRun`, `ShopSortAutoRun`.
- `route.ts`: `useRoute`: the page and the rest of its address, from the URL hash: one for each page (`#/planner` is the default); `#/accounts/deposits/<accountId>` opens Deposits (older `#/deposits/…` links still work). It keeps how far down each page was, and goes back there when you do.
- `onDemand.tsx`: `onDemand(() => import(…))`: a page whose code is downloaded when it's shown, or before with `load()`; `onDemand.test.ts`.
- `AddMenu.tsx`: the Add button's pop-up: add a cost (`shared/ItemModal.tsx`), a debt or a payment (`features/debts/DebtModal.tsx`, `PaymentModal.tsx`), a savings goal (`features/savings/GoalModal.tsx`), or upload documents (starts a read with `services/reader/job.ts` and shows `services/reader/ui/UploadFlow.tsx`).
- `LockScreen.tsx`: `PasscodeGate`, around the app in `main.tsx` (so a budget change doesn't redraw the whole app from there): the lock screen instead of the app while this browser needs the passcode (`state/lock.ts`), with nothing of the budget drawn behind it; Remember this browser.
- `Notices.tsx`: `Notices`, above every page: this browser couldn't save the latest change (storage full: `useBudget().saveFailed`), a budget just opened had pieces that couldn't be read and were set aside (`loadNotes`, from `core/repair.ts`), sync has stopped (`sync.state` error), or another browser changed the budget too (`clash`: which copy is in use and where the other is kept, until dismissed).

## Watch out for
- A new page: add it to `MAIN` or `SETUP`, `LATER` and the `content` switch in `App.tsx`, and give it a folder in `features/`.
- Keep the first download small: it's what a phone waits for before it can draw. What the Planner, the bars or a job that runs while open doesn't import stays out of it, so such a job goes in a file apart from its settings card (`services/bank/BankSync.tsx`). `testing/speed.test.ts` fails when it grows, and lists what's in it. The upload flow is loaded only when used (`lazy(() => import(...))`).
- A page not in `LATER` isn't fetched until it's tapped: it opens late, and not at all in a tab left open while a new version goes live. Offline, `public/sw.js` has every file of the last version that arrived whole.
- A pop-up opened from another (a form from the Add menu) stays in the first download: arriving a moment after the first has closed, it loses the first's place in the history, and Back leaves the page.
- The Add button is outside `PeriodProvider` (the pay being viewed), so a pop-up that asks for it (`useViewPeriod`: any with a Payday split tab) can't open from there: it fails as soon as it's shown.
- A page comes back as you left it: as far down (`route.ts`), with the same things open (`ui/kept.ts`). A tap on the icon of the page you're on goes to its top. A pop-up opened by address (Deposits) doesn't move the page behind it.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
