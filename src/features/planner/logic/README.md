# features/planner/logic/

Plain functions behind the Planner (no React).

## Files
- `plannerFigures.ts`: everything the Planner shows for one pay and view: `plannerFigures` (totals, leftover, what needs balancing and why it isn't balanced by itself (`notBalancedWhy`), whether Optimise is offered; an estimated pay is the last one's, else Settings' expected pay), `viewScale` (per week, fortnight, month or year), `payNotes` ("What's different this pay"), `paydayCards`, `topUpSum` (below), `shortAccounts` (short this pay, less a debt the bank shows paid), `chartSlices` (by group; a held debt counted once, via `engine/plan.ts` → `splitShown`), `payParts` (+ Left), `leftShare`.
- `plannerFigures.test.ts`: the view scale, notes and their reasons, which cards show, the chart, Month avg with a held debt, when to balance or optimise, and a top-up's sum against Accounts' Spare.
- `splitRow.ts`: one account in the payday split: `splitRow` (what it's sent, and the few words beside its name with the sentence behind them: short, spare, its buffer (`engine/balances/buffer.ts`), or what it ends with, after the next payday's morning bills, as this pay pays them), `costRows` (each cost this pay, adding up to what it needs), `dueItem` (the cost a payment due is for). `PlannerView` is the view it's given.
- `dueList.ts`: `dueDays`, the payments due by day: whole days only, so a day's total is all of it.
- `splitRow.test.ts`: both: every cost and payment there once, the totals, and the words.
- `allocate.ts`: Optimise. `allocationTargets` (where leftover money can go: goals, the weekly allowance, debts, spending), `applyAllocation`, `undoAllocation` (puts back only what Optimise changed), `existingExtras` (extra already added for this pay only), `allowancePerWeek`, `typedError` (an amount it can't read).
- `allocate.test.ts`: optimising the leftover, then changing it.
- `weeks.ts`: the weeks view: `calendarWeeks` (Mon–Sun weeks spanning a pay) and `weeklyCoverage` (weekly costs switched on for it).
- `thisPay.ts`: amounts for one pay only: `recordPay` (the pay received, from the Pay pop-up), `removePay` (a recorded pay and its payslip, from Settings → Pay history), `setThisPay` (Change, and Back to auto with null) and `resetPay` (Reset to defaults), keeping a locked pay's frozen split in step; `setForThisPay` (an amount you set is in play, even one balancing lowered: Back to auto is offered). `thisPay.test.ts`: before and after payday.
- `soFar.ts`: the pay you're in, for the top card from the day after payday (on payday the Planner shows payday's plan): `paySoFar` (days to payday, Accounts' Spare less Short tiles over `plannedAccounts`, bills paid and to come, accounts with no balance) and `coverShorts` (each short account covered from the ones with Spare, most first). `soFar.test.ts`.
- `modeMemory.ts`: the payday modes "Balance this pay" changed (e.g. Fixed → Level amount), remembered per pay in localStorage so "Reset to defaults" can put them back: `rememberModes`, `takeModes`, `modesChangedIn`.

## Watch out for
- `coverShorts` takes only Spare, never a Buffer: a Level amount spreads a top-up over several pays, so $70 taken from Rent's buffer left it short for the next pay.
- Optimise only runs on a balanced pay (nothing short, nothing left to re-balance) with at least $1 left.
- An account that tops up (Misc bills) shows what payday sends as a sum (`topUpSum`): "$180 of bills + $50 on 19 Jan − $60 already there". It must add up and match the cost list below it and Accounts' Spare, so the next payday's morning bills are a part of their own (`AccountPlan.early`: this pay pays them); netted into "already there", that read less than Spare. A pay's own payday-morning bills are in its cost list but paid by the pay before, so they count as already there (`alreadyThere`).
- One-pay amounts go in `budget.overrides` (accounts) or a debt's `DebtPay.byPeriod`; every-pay amounts change the account's usual amount.
- Once a pay is locked (payday passed or payslip in), `planFor` freezes it in `budget.splitSent`, one-pay amounts there at the time included. Removing an override alone leaves the frozen figure in place, so `undoAllocation` and `thisPay.ts` take the amount out of `splitSent` too. Taking a recorded pay away before its payday has to unlock it as well (`forgetPay`): the first lock wins, so the right payslip would get the wrong one's split. Tests here fix "today" both before and after payday, so they don't depend on the real date.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
