# features/planner/

The Planner (`#/planner`, the home page): one pay at a time (it opens on the next pay to come). What's left
after the plan, the pay itself, where it goes, the payday split card by card, and what's due. The pay you're in,
once payday has split it, opens with where you stand now instead ("So far": `SoFar.tsx`).

## Files
- `PlannerPage.tsx`: the page. One top card (`.planner-hero`): the payday band (`PayBand.tsx`), one bar of the whole pay (the groups, then what's Left; it links to Insights), the "Not balanced yet / Re-balance / Reset to defaults" note (a short pay with nothing to balance gets See what to cut, to Insights) and What's different; then the payday split, the weeks view and the due list. Its figures come from `logic/plannerFigures.ts`; the page keeps only what's typed or clicked (pay, Balance this pay, Optimise's Undo); amounts for one pay only change through `logic/thisPay.ts`.
- `PayBand.tsx`: `PayBand`, the payday band at the top of the Planner's card (petrol), grouped by purpose: the big figure and a ring (`BandRing`, `ui/Ring.tsx`: share of the pay left, or days left); then the pay, with the card's one edit button (the This pay pop-up), and a second figure (Budgeted, or Next payday). `pages.css` → Planner lays it out: stacked on a phone, one strip on a laptop, the pay's figures right after what's left.
- `SoFar.tsx`: the pay you're in, after payday: `soFarBand` (the band: what's spare across your accounts now, a days-left ring, Next payday) and `SoFarDetail` (bills paid and to come, by account; each short account with the move that covers it). The page puts payday's plan behind "Payday's plan", hides ShortAlert, and offers no Balance this pay (payday has sent it).
- `PayModal.tsx`: `PayModal`, the This pay pop-up: what's left with Put it to work (opens Optimise), this pay's amount received (`logic/thisPay.ts` → `recordPay`) and `shared/PaySettings.tsx`. Payslips come in through Add.
- `PaydayCard.tsx`: one account in the payday split, and its details pop-up: what payday sends it (or on average; an account that tops up, as a sum: `logic/plannerFigures.ts` → `topUpSum`), the Short / Spare / Ends / Buffer pill (Ends is after the next payday's morning bills, as this pay pays them; buffer from `engine/balances/buffer.ts`), each cost this pay, Change this pay / Back to auto (not for the pay account or a debt), and links to its debt, goal or settings. `PlannerView` is the view it's given.
- `PayNotes.tsx`: "What's different this pay": accounts sending more or less than usual and why, with Change / Back to auto for an amount set for this pay only.
- `ThisPayEdit.tsx`: `ThisPayEdit`, the box for typing an account's amount for this pay (Save, Cancel; Escape closes the box, not the pop-up), used by both of those.
- `ShortAlert.tsx`: "Gem Visa runs out before next payday: it needs $50 more" ("…needs $50 more by the morning of 18 Dec" when it's the next payday's bills), with Dismiss (kept in localStorage until what's short changes).
- `DueList.tsx`: "Coming up before next pay" / "Due this period", grouped by day.
- `WeeksView.tsx`: the pay as a calendar, with the weekly costs you chose to show ("Show in Weeks this pay"). A tap anywhere in a day lists its costs (each chip alone is too small for a finger).
- `OptimiseModal.tsx`: Optimise: hand out what's left over to goals, debts, the allowance or spending, for this pay or every pay, with Undo (kept in localStorage: `readOptimiseUndo`, `clearOptimiseUndo`).
- `logic/`: the page's figures, allocation for Optimise, the weeks view, and what balancing changed (its own README).

## Watch out for
- A new figure on the page goes in `logic/plannerFigures.ts` with a test, not in `PlannerPage.tsx`.
- Amounts follow the view mode (`state/period.tsx`): this period, or per week / fortnight (this pay split by its days), or month / year (the next 12 pays averaged). Use `view.v()` for a pay's figure in the view's terms.
- The pay account (where pay lands) isn't in the split: what's left there is the big number.
- A shared bill (others pay back part: `Item.paidBack`) is your share in every amount here, with "your share of" the whole bill beside it: use `engine/plan.ts` → `dueShare` for a due, `yourShare` for a cost. With `item.amount` (the whole bill), a card's costs add up to more than its total.
- Once payday has passed, a change isn't sent by payday any more, so the Planner says to make it as a transfer.
- So far's figures are Accounts' tiles added up (`accounts/logic/standing.ts`): change what a tile counts there, never in `logic/soFar.ts`, or the two pages disagree.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
