# services/wedding/

The wedding planner (the Planner tab of the wedding website's host page): its Budget page is a savings goal's
costs, kept the same both ways. This app owns the money: a change made in the planner waits there until this app
makes it, by the same rules as the cost pop-up (`features/savings/CostModal.tsx`), and reports it made.

## Files
- `weddingConfig.ts`: the connection in this browser (`readWeddingConfig` / `writeWeddingConfig`: the planner's address, its public key, the key it made for this app, the goal, changes made but not yet reported back), and its link or code (`readWeddingCode`; `takeWeddingLink` reads `#/wedding/<code>` as the app opens, `weddingLink` offers it in Settings).
- `weddingApi.ts`: the planner's two functions, with plain `fetch`: `pullChanges` (changes waiting there), `sendCopy` (this app's copy, with the changes made), `WeddingError`.
- `weddingCosts.ts`: the rules, plain functions: `checkChanges` (which can be made, which wait), `applyChanges` (makes them as the cost pop-up would), `weddingCopy` (what the planner is sent), `fingerprint`, `weddingGoals` / `guessWeddingGoal`.
- `WeddingSync.tsx`: `WeddingAutoSync` (mounted by `app/App.tsx`: takes the planner's changes on open and on coming back, sends the copy after any change).
- `weddingStatus.ts`: how it's going (`useWeddingStatus`, set by the sync, shown by the card) and `syncWeddingNow`.
- `WeddingCard.tsx`: Settings → Wedding planner: connect (a link or a pasted code, checked first, then choose the goal), the goal, status, Sync now, disconnect.
- `weddingCosts.test.ts`, `weddingConfig.test.ts`: the rules, the copy, the link, and the planner's replies (all made up).

## Watch out for
- The planner's side is in the wedding website's repo (`supabase/planner.sql`: `paydays_wedding_pull`, `paydays_wedding_push`). Change both together: a field renamed on one side is dropped by the other.
- Changes are taken only once the budget has just synced with GitHub (or isn't syncing): made to an old copy, they'd make that copy the newest and replace another device's changes.
- A link only offers the connection: you choose the goal and connect in Settings, as the link says where the goal's costs are sent.
- A change made but not yet reported back is kept (`acks`) and not made again: a cost changed here in between would be put back. A change that can't be made (a new cost with no amount) isn't reported, so it waits in the planner.
- The copy leaves out a cost whose id the planner can't keep (letters, digits, - and _), rather than the planner refusing the whole copy.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
