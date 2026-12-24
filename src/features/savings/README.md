# features/savings/

Savings (`#/savings`): savings goals, each with its own account that payday sends money to; a goal's costs
and the money people put in (the wedding fund); and KiwiSaver, a goal payday sends nothing to.

## Files
- `SavingsPage.tsx`: the page: what's saved and what this pay adds, the goals' cards, KiwiSaver's (on the right on a laptop), Reorder under them, then the projection.
- `GoalCard.tsx`: one goal: its ring, with who each colour is; what it's short or has spare beside its balance, its figures (all from `logic/goalStanding.ts`); the buttons that add to it, in reach above its costs. Details: the sum behind what it's short, then People and Bank moves (to or from the fund, seen in your bank) as tabs.
- `GoalModal.tsx`: add a goal (from the Add button), or a goal's Goal tab (`embedded`): name, target, date, account.
- `GoalEditModal.tsx`: the one pop-up behind a goal's edit button (on Savings and Accounts), with tabs as an account's and a debt's: Goal, Payday split, Money in and out; KiwiSaver: Add a balance, Details.
- `SavingsChart.tsx`: the projection: what's saved now and at the end of each pay (`logic/projection.ts`), red where it's short, over what goes in and out each pay (`goals`: the ones to chart, not KiwiSaver).
- `GoalCosts.tsx`: what a goal has to pay for, on its card: by when (`logic/costDates.ts`), then all of it as a ring, with a row for each category that opens its costs. A tap on a cost opens it; on money spent on one, it asks about taking that off.
- `CostModal.tsx`: add or edit a goal cost. `SpendModal.tsx`: spend from the goal on a cost (comes off the saved balance).
- `CostCategories.tsx`: rename (a blank or taken name stays in its box, marked), add and remove the cost categories (`CostCategoriesEditor`, and `CostCategoriesModal`; also on Settings).
- `GoalGifts.tsx`: money in and out of a goal and who it was from: `GoalGifts`, `GoalPeople` (who's put in what), `GoalUnassigned` (the card's tip while some of the balance isn't down to anyone), `PersonPicker`. Its plain helpers are in `logic/gifts.ts`.
- `GiftModals.tsx`: the pop-ups for it: `GiftModal` (an amount in or out; a deposit asks who it's from only when others pay into the goal, `tracksPeople`), `PersonModal` (a person's total, rename, remove), `SplitModal` (share the saved balance between people).
- `KiwiSaver.tsx`: the KiwiSaver card: a ring of its funds, returns, what went in, what each fund holds, and its value month by month over what went in; `KiwiBalanceModal`, typing in a balance (a tab of `GoalEditModal`).
- `SavingsPage.test.ts`: draws the whole page: every graph is there as it opens, and each category is listed once.
- `logic/`: forecasts, costs, contributions and KiwiSaver maths (its own README).

## Watch out for
- The owner likes the graphs: every goal's ring, the costs' ring, KiwiSaver's ring and chart, and the projection stay in view as the page opens, never folded or behind Details.
- A goal's % counts its balance and every bill already paid, from the fund too (`goalRing`), or paying one would look like going backwards.
- Costs with no date are all checked on the goal's target date, so which of them is "short" is only their order: neither the list by date nor a category's row says it, the figure beside the balance has the total.
- A goal's saved balance is "as at" a date (`savedAsOf`); pays after that date add on top in projections.
- Received money goes straight into the saved balance; expected money is shown separately until it arrives.
- A goal kept in step with the wedding planner (`services/wedding/weddingCosts.ts`) takes the planner's changes by the cost pop-up's rules (`CostModal.tsx`): change the two together.
- KiwiSaver is never sent anything on payday (it comes from salary); payslips and statements add to it.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
