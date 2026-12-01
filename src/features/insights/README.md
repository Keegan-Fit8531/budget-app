# features/insights/

Insights (`#/insights`): where pay goes by account, where money was spent by category (from bank and card
transactions), and the monthly cycle review written by Gemini.

## Files
- `InsightsPage.tsx`: the page: the pay review, then where pay goes (`logic/split.ts`) against the rule and by account, then the spending card.
- `RuleCard.tsx`: Needs, wants and savings: each rule bucket as a bar of its groups against the target (tap a group for its accounts), and a line for each bucket well off target. The only place groups are shown: the Planner's bar links here.
- `SpendingCard.tsx`: "Where your money went": spending by category; tap a category to see its shops and change a shop's category (saved in `budget.shopCategories`).
- `MonthlyInsights.tsx`: the Pay review card: the review of the pay picked with the page's arrows (`logic/review.ts` → `reviewForPay`; the latest one for the next pay), with figures, headline and the went well / watch / try lists; the write-up, category totals and sources behind Details, and two jobs mounted by `app/App.tsx` that run while the app is open: `ReviewAutoRun` (makes the review after payday) and `ShopSortAutoRun` (asks Gemini to place shops the rules left in Other).
- `logic/`: spending categories and the review's numbers (its own README).

## Watch out for
- Shop categories: your own choice wins, then Gemini's guess (`budget.shopGuesses`), then the built-in rules (`logic/spending.ts`).
- Gemini only gets shop names and one example description each for sorting; for the review it gets the cycle's totals and account names, never account numbers.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
