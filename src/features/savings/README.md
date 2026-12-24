# features/savings/

Savings (`#/savings`): savings goals, each with its own account that payday sends money to; a goal's costs
and the money people put in (the wedding fund); and KiwiSaver, a goal payday sends nothing to.

## Files
- `SavingsPage.tsx`: the page: what's saved and what this pay adds, the goals' cards, KiwiSaver's (on the right on a laptop), Reorder under them, then the projection.
- `GoalCard.tsx`: one goal: what it's short or has spare beside its balance, its figures (`logic/goalStanding.ts`), its costs, and the buttons that add to it. Details: the sum behind what it's short, then Categories, People and Bank moves (to or from the fund, seen in your bank) as tabs.
- `GoalModal.tsx`: add a goal (from the Add button), or a goal's Goal tab (`embedded`): name, target, date, account.
- `GoalEditModal.tsx`: the one pop-up behind a goal's edit button (on Savings and Accounts), with tabs as an account's and a debt's: Goal, Payday split, Money in and out; KiwiSaver: Add a balance, Details.
- `SavingsChart.tsx`: the projection, folded under its one sentence: the balance pay by pay against the goal's target and date, less what the fund pays out for costs as they fall due (`logic/goalcosts.ts` → `fundCostsDue`) (`goals`: the ones to chart, not KiwiSaver).
- `GoalCosts.tsx`: what a goal has to pay for: `GoalCosts` (on the card, by when: `logic/costDates.ts`) and `CostsByCategory`. A tap on a cost opens it; on money spent on one, it asks about taking that off.
- `CostModal.tsx`: add or edit a goal cost. `SpendModal.tsx`: spend from the goal on a cost (comes off the saved balance).
- `CostCategories.tsx`: rename (a blank or taken name stays in its box, marked), add and remove the cost categories (`CostCategoriesEditor`, and `CostCategoriesModal`; also on Settings).
- `GoalGifts.tsx`: money in and out of a goal and who it was from: `GoalGifts`, `GoalPeople` (who's put in what), `GoalUnassigned` (the card's tip while some of the balance isn't down to anyone), `PersonPicker`. Its plain helpers are in `logic/gifts.ts`.
- `GiftModals.tsx`: the pop-ups for it: `GiftModal` (an amount in or out; a deposit asks who it's from only when others pay into the goal, `tracksPeople`), `PersonModal` (a person's total, rename, remove), `SplitModal` (share the saved balance between people).
- `KiwiSaver.tsx`: the KiwiSaver card: returns, what went in and what each fund holds, with its value over time behind Details; `KiwiBalanceModal`, typing in a balance (a tab of `GoalEditModal`).
- `logic/`: forecasts, costs, contributions and KiwiSaver maths (its own README).

## Watch out for
- Costs with no date are all checked on the goal's target date, so which of them is "short" is only their order: the card's list doesn't say it on each, the figure beside the balance has the total.
- A goal's saved balance is "as at" a date (`savedAsOf`); pays after that date add on top in projections.
- Received money goes straight into the saved balance; expected money is shown separately until it arrives.
- A goal kept in step with the wedding planner (`services/wedding/weddingCosts.ts`) takes the planner's changes by the cost pop-up's rules (`CostModal.tsx`): change the two together.
- KiwiSaver is never sent anything on payday (it comes from salary); payslips and statements add to it.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
