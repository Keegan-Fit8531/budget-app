# features/insights/logic/

Plain functions behind Insights (no React).

## Files
- `spending.ts`: spending categories: `categorize` (a shop's category from its description, by built-in rules), `categorizeTxn` (uses the bank connection's tidy merchant name when there is one), `shopMap` (Gemini's guesses, then your own choices on top), `summarize` (purchases between two dates by category; not payments, refunds or transfers), `otherShops` (still in Other and not guessed yet), `cleanDescription`, `CATEGORY_LABEL`, `RULES` (the built-in shop patterns), `FUEL_SHOPS` (fuel brands), `EXPORT_CODE` (an ANZ export's or statement's type before the payee: "VT …", "BP …").
- `spending.test.ts`: shop names that keep their capitals; an export's type code isn't part of the shop.
- `review.ts`: the monthly cycle review: `lastCycle`, `cycleTransactions`, `cycleSoFar`, `reviewDue`, `cycleNumbers` (what was spent and on what, against the cycle before), `plannedSpend` (paid from the accounts payday fills for their costs: rent, bills), `reviewInput` (the text sent to Gemini), `REVIEW_INSTRUCTIONS` / `REVIEW_SCHEMA`, `parseReview`, `makeReview`, `saveReview` (keeps `KEEP_REVIEWS`), `reviewFrom`, `reviewForPay` (the review for the pay Insights is on). `MonthlyReview` is stored in `budget.reviews`.
- `review.test.ts`: cycles, numbers and parsing a review.
- `split.ts`: `paySplit`: where pay goes in Insights' view (this pay, a week … a year): by account (the pay account gets what's left; a held debt counted once, as on the Planner: `engine/plan.ts` → `splitShown`), by group, by rule bucket against its target, and a tip for each bucket well off it.
- `split.test.ts`: accounts add up to pay; the view's scale.

## Watch out for
- `FUEL_SHOPS` lists every NZ fuel brand; a new one (a rebrand, a merger) goes there with a line in its test. A pending card line has no merchant or category from the bank, only the brand and town ("Z Lincoln Rd"), so the brand alone has to say fuel. Before widening it, run it over the real budget's transactions (`scripts/real-budget.md` → Trying a change): a short brand can catch a shop that isn't fuel.
- `EXPORT_CODE` strips an export's capitals code ("BP " = bill payment); BP's own stations ("BP Connect", any case) must stay, or a fill isn't fuel.
- The numbers are worked out here, not by Gemini; Gemini only writes the words (what went well, what didn't, tips).
- `engine/envelopeMatch.ts` uses `categorizeTxn` and `shopMap` to tell which purchases count against an envelope (Gas → fuel, Food → groceries). `FUEL_SHOPS` is the one list of fuel brands for both: a fuel station counted as food means its brand is missing there.
- A rule matching a short word (`\bbp\b`) also matches an export's type code: ANZ's "BP" is a bill payment ("BP Kernel …" was counted as BP fuel). `cleanDescription` takes one code off first; test a new rule against an export row too.
- The review's spending total includes bills paid from their own accounts (rent): `plannedSpend` tells Gemini how much, or it says "slow right down" when rent comes out early in the cycle.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
