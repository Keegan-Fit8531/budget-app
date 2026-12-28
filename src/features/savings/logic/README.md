# features/savings/logic/

Plain functions for savings goals (no React). The engine uses `savings.ts`: goal amounts are part of every pay's plan.

## Files
- `savings.ts`: `forecast` (a goal's projection to its date), `requiredPerPay`, `savingsNeedIn` (what an auto savings account needs in a pay), `savedAsOf`, `firstPayToCome`, `accountHasGoals`.
- `goalcosts.ts`: a goal's costs: `summariseCosts`, `costGroups` (by category, adding up to the same total), `spentOn`, `leftOn`, `costTotal`, `projectedAt` (the fund at a date), `fundCostsDue` (what the fund pays out for costs between two days), `savedToday`, `changeSaved` (money in or out today), `expectedGifts`, `spendFromGoal` / `removeSpend`, and cost categories (`DEFAULT_COST_CATEGORIES`, `groupCostCategories`, `costCategories`, `renameCostCategory`, `removeCostCategory`).
- `contributions.ts`: who put in how much: `contributions`, `whoPaid` (the same people as two lists: the fund, and costs they paid themselves), `peopleOf` (you first), `fromPay` (what payday sent), `paidShares` / `paidDirect` (costs paid outside the fund), `setPersonTotal`, `addPerson`, `renamePerson`, `removePerson` (`removeError` says why it can't). `ME` and `UNASSIGNED` are the special people.
- `gifts.ts`: money in and out of a goal: `saveGift` (received money moves the saved balance), `signed`, `tracksPeople`, `personLabel`, `personColor` (theirs in the ring and in every list). `NEW_PERSON` means "add a new person" in a picker.
- `goalStanding.ts`: what a goal's card says: `goalStanding` (the one thing beside its balance, its tiles), `goalRing` (its ring's shares and the words in the middle) and `costSum` (the sum behind what it's short or has spare).
- `projection.ts`: `projection`: what some goals hold now, then at the end of each pay to come, until nothing more goes in or out.
- `costDates.ts`: a goal's costs by when they're paid: by month, no date, then done. Each is there once.
- `kiwisaver.ts`: KiwiSaver: `isKiwiSaver`, `recordReading` (a balance on a day, one per day), `kiwiHistory` (balances with each fund's value and returns), `kiwiMonths` (the chart: a point a month), `contributedBetween` (what went in, from a statement or payslips), `slipContribution` and `kiwiPerPay` (what a payslip puts in), `employerIn` (your employer's part after its tax, `esctRate`), `statementIn`, `statementEarned`.
- `wallet.ts`: a goal's fund and the cash beside it with the same provider (Kernel's Save and Wallet), together its balance: `walletParts`, `walletLine` (the card's line), `settleWithWallet` (with the moves the bank's figures don't have yet), `typeWallet` (typed in, until the bank sends it).
- `savings.test.ts`: forecasts, costs by category, removing a person, undoing a spend from a goal, and costs the projection takes off (`fundCostsDue`). `kiwisaver.test.ts`: KiwiSaver readings, statements, what a payslip puts in and when, and the chart. `costDates.test.ts` and `goalStanding.test.ts`: every cost and person is listed once, and the totals (and the ring) add up. `projection.test.ts`, `wallet.test.ts`.

## Watch out for
- `savings.ts` and `engine/` call each other (a goal's per-pay amount depends on what payday sends its account).
- Money in or out of a goal (a spend, a gift, a cost paid from the fund, and undoing them) goes through `changeSaved`: it brings the balance up to today first, or the paydays since it was last updated would drop out of the fund.
- A wallet typed in isn't added to the fund's newer figures: money goes ANZ → wallet → fund, and the last step isn't seen, so it would count twice. `settleWithWallet` keeps the two's total from that day, plus moves since.
- KiwiSaver readings come from the bank connection, statements read by the reader, or typing in. All of them go through `recordReading`.
- A payslip can print your employer's KiwiSaver before its tax, after it, and the tax itself, and the reader may pick any of them. `employerIn` tells which by the cents, and it's saved after tax, so never take tax off it again: a payslip read as $246 after tax counted $165.
- KiwiSaver reaches the fund the working day after payday at the soonest, so a balance on payday doesn't have it yet (`contributedBetween`). Counted that day, returns read a whole pay's contributions too low every payday.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
