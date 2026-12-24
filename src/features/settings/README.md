# features/settings/

Settings (`#/settings`): pay and payday rules, the budget rule (50/30/20), groups, theme, backups, saved
copies, export, and the settings card of each outside service.

## Files
- `SettingsPage.tsx`: the page, in sections: Pay (payday day, weekend rules, expected pay, your next paydays), Budgeting rule (`RULES`, e.g. 50/30/20), Appearance (theme, `ui/theme.ts`), Pay history (Remove: `features/planner/logic/thisPay.ts` → `removePay`), Groups, Savings cost categories (`features/savings/CostCategories.tsx`), and Your data. Group names and the rule's percentages save on leaving the box (`ui/DraftInput.tsx`), and a rule that doesn't add to 100% says so. Places each service's settings card, from its `services/` folder: sync, reading documents, bank, wedding planner.
- `Passcode.tsx`: `Passcode`, the Passcode section: turn it on (typed twice, `core/passcode.ts`; this browser is remembered unless unticked), change it or turn it off (both ask for the current passcode first, via `VerifyCurrent`, so an unlocked phone can't quietly remove the lock), remember or forget this browser.
- `YourData.tsx`: `YourData`: Download / Restore backup (checked with `core/valid.ts`), download a budget that couldn't all be read when it was opened (kept by `state/store.tsx` under `UNREADABLE_PREFIX`), and start again.
- `ExportMonth.tsx`: export one pay as a spreadsheet (`logic/export.ts`).
- `SavedCopies.tsx`: the daily saved copies (`state/versions.ts`), to put one back; it lists again when a copy is kept (`COPIES_CHANGED`).
- `logic/`: the spreadsheet export (its own README).

## Watch out for
- A restored backup goes through `replace()` in `state/store.tsx`, which brings it up to date (freezes locked pays, counts past payments as paid, re-balances). The current budget is kept as a saved copy first.
- Keys and tokens typed in here are kept in this browser's storage only, never in the budget.
- A download isn't revoked straight away (`YourData.tsx` → `download`): Safari on an iPhone starts it later, and it fails.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
