# features/savings/

Savings (`#/savings`): savings goals, each with its own account that payday sends money to; a goal's costs
and the money people put in (the wedding fund); and KiwiSaver, a goal payday sends nothing to.

## Files
- `SavingsPage.tsx`: the page: each goal's card (`GoalCard`: pie, saved, one status line, costs; its edit button opens `GoalEditModal`), Reorder under the cards, and moves to or from the goal's fund seen in your bank (`BankMoves`). KiwiSaver goals get `KiwiSaver.tsx` instead.
- `GoalModal.tsx`: add a goal (from the Add button), or a goal's Goal tab (`embedded`): name, target, date, account.
- `GoalEditModal.tsx`: the one pop-up behind a goal's edit button (on Savings and Accounts), with tabs as an account's and a debt's: Goal, Payday split, Money in and out; KiwiSaver: Add a balance, Details.
- `SavingsChart.tsx`: the projected balance pay by pay against the goal's target and date, less what the fund pays out for costs as they fall due (`logic/goalcosts.ts` → `fundCostsDue`) (`goals`: the ones to chart, not KiwiSaver).
- `GoalCosts.tsx`: costs paid from a goal by category (folding; which are open is remembered): what's still to pay first, with when it's due and any it's short, then what's paid.
- `CostModal.tsx`: add or edit a goal cost. `SpendModal.tsx`: spend from the goal on a cost (comes off the saved balance).
- `CostCategories.tsx`: rename (a blank or taken name stays in its box, marked), add and remove the cost categories (`CostCategoriesEditor`, and `CostCategoriesModal`; also on Settings).
- `GoalGifts.tsx`: money in and out of a goal and who it was from: `GoalGifts`, `GoalPeople` (who's put in what), `PersonPicker`, and `AddMoneyButton` (a goal card's Add deposit). Its plain helpers are in `logic/gifts.ts`.
- `GiftModals.tsx`: the pop-ups for it: `GiftModal` (an amount in or out; a deposit asks who it's from only when others pay into the goal, `tracksPeople`), `PersonModal` (a person's total, rename, remove), `SplitModal` (share the saved balance between people).
- `KiwiSaver.tsx`: the KiwiSaver card: balances over time with each fund, what went in, gains and losses; `KiwiBalanceModal`, typing in a balance (a tab of `GoalEditModal`).
- `logic/`: forecasts, costs, contributions and KiwiSaver maths (its own README).

## Watch out for
- A goal's saved balance is "as at" a date (`savedAsOf`); pays after that date add on top in projections.
- Received money goes straight into the saved balance; expected money is shown separately until it arrives.
- A goal kept in step with the wedding planner (`services/wedding/weddingCosts.ts`) takes the planner's changes by the cost pop-up's rules (`CostModal.tsx`): change the two together.
- KiwiSaver is never sent anything on payday (it comes from salary); payslips and statements add to it.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
