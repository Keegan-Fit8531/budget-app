# features/accounts/logic/

Plain functions for accounts (no React).

## Files
- `history.ts`: an account's history (`budget.accountHistory`): `setBalance` (a balance from your banking app, noted in the history), `recordCost` (a one-off cost: taken off the balance straight away), `removeCost` (optionally putting the money back), `accountHistory` (latest first).
- `history.test.ts`: balances and one-off costs.
- `costList.ts`: `costList`, the costs paid from an account: by the month each next comes out, then what's put aside, then what's finished, with a note of what makes one different from a plain monthly bill. `costList.test.ts`: every cost once, its amount unchanged.
- `billCheck.ts`: what the bill check asks after a bank sync (`billChecks`), each with its answers (`apply`, `asks`, `skip`; `edit` opens the cost's editor): a bill on another day (`usualShift`, or `realStart` for one not started yet), amount (`usualAmount`) or a whole number of times it (`wholeBill`: shared?), money to move back for a bill paid on another card, one not seen 3 days after it was due, a held debt paid from another account (`held`), and the rest of a part-paid held payment (`rest`). `answeredChecks`: answers from the last 40 days, each with an `undo` that puts the cost back.
- `newBill.ts`: `realStart`: a monthly bill set to start after today that the bank already shows on another day (Canva set for the 10th, charged on the 20th), for the bill check's 'day' question. `usualShift` can't see it: a bill has no matches before its start.
- `billCheck.test.ts`: the bill check.
- `asideSpends.ts`: what money put aside was spent on (Car maintenance → $200 to Weekly allowance → NZ Transport there): `unsortedAsideSpends` (money out this pay to ask about; not money that came back within a week, and only on an account with no bills), `asideSpends` (your answers, `budget.asideSpends`, plus a capped cost's purchases found by shop: `engine/asideBought.ts`), `asideSpentSince`.
- `asideSpends.test.ts`: the above.
- `moneyFlow.ts`: `lastMonthFlow`, money out and in over 30 days for a card that isn't planned around (the pay account's): Spent leaves out money moved to your own accounts (`engine/transfers.ts`). `moneyFlow.test.ts`.
- `sharedBills.ts`: a shared bill on the card (`engine/paidBack.ts`): `sharedBills` (each bill's whole amount, your share, each person's state: here / moved / sent / missing once the bill is `FLAG_DAYS` (7) away, or after their usual day for someone who pays after the bill / expected; and `paidBackFlag`: red only when the account's own money (`standing.ts` → `ownLeft`) can't pay the bill without theirs), `paidBackState`, `expectedBy`, `keptAhead` (others' money here for a later pay's bill, kept out of Spare up to what's left: never makes the account short). `sharedBills.test.ts`.
- `standing.ts`: `accountStanding`, where an account stands this pay (`billTracker` plus envelopes, money put aside, a Level amount's Buffer, payday morning's bills, others' money for a later bill): `label` and `amount` are its third tile (Spare / Short / Buffer / Put aside), with `tileNote`; a Level amount account's Buffer is what it needs with what paydays will send (`needed`) and `extra` what's beyond it, free to move (`extraBeyondBuffers` adds them up). `standing.test.ts` tests that, and payday morning's bills. `MonthTracker.tsx` draws it; the Planner's So far adds it up.
- `paydayModes.ts`: the payday-amount choice (fixed / exact / Level amount): `PAYDAY_MODE_LABEL`, `PAYDAY_MODE_HINT`, and `modeOutlook` (what each mode would send over the next pays, and why the one in use differs from its own amount). `paydayModes.test.ts`.

## Watch out for
- `matchBills` is cached per budget object: in a test, change a `structuredClone` of the budget (as the store does), not the one you already checked, or you get the old answer.
- `asideSpends.ts` never counts money out without an answer (unlike envelope transfers): the real car fund has had wedding and card payments go out of it too.
- A one-off cost here (`recordCost`: money already spent) changes the entered balance itself, so every projection drops by that much from then on. A cost set to One-off (`Item.frequency: 'once'`) is different: a bill still to come (`engine/balances/estimate.ts` → `unseenOneOffs`).
- The bank connection and document reader also write balances and history (`services/bank/bank.ts`, `services/reader/apply.ts`) using these functions.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
