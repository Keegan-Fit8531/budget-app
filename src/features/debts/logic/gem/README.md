# features/debts/logic/gem/

Gem Visa (Latitude NZ): how a payment is split across its plans, the recommended payment, and its plans, which the
bank doesn't send and are rebuilt from the card's own transactions. Come here for anything about Gem's plans,
Plan check, or a card linked to the bank (then `services/bank/README.md`).

## Files
- `gem.ts`: Gem's rules from its Conditions of Use, clause 14: how a payment is split (instalments due, then expiring interest-free purchases by expiry date…), the minimum payment, plan lengths (`GEM_PLAN_MONTHS`, `gemPlanType`, `gemPlanEnds`), `gemPlan` (the recommended payment, statement by statement: `gemDue`; kept until something in its key changes), `gemApply` (a payment before the statement that clears this pay's statement payment logs it in `debt.paid`, so the hold account counts it paid), `gemTakeOff` (Gem's order, with no payment recorded), `beforeStatement`.
- `cardPlans.ts`: Gem's 6-month plans from the card's own transactions: one `card-` plan per statement month, named as Gem does, "Purchases from Oct 2026 – Nov 2026" (`syncCardPlans`, `cycleName`; months made: `Debt.cardPlans`), holding purchases moved in it (`movedOnPlan`; `beforeTransfers`: older ones too) and those Gem will move (`awaitingPurchases`). A screenshot's plan is used instead. `planForPurchase`: a purchase's own plan. `pendingPlans`: a pending purchase's plan is whole. Guessed plans (`isGuess`: `card-`, Plan check's `ask-`) are fitted to the balance afresh (`refitPlans`).
- `planCheck.ts`: Plan check: `planQuestions` (a $250+ Gem purchase posted with no plan transfer after a few days, not answered, not already a 12+ month plan), `answerPlan` (only the length; sets up or corrects its plan, then `refitPlans`, which makes the month plans again: the purchase leaves its month's plan at once; kept in `Debt.planAnswers`), `undoPlanAnswer`, `planAnswers` (each with what's left now).
- `repair.ts`: `repairGemPlans`, run once by `state/upgrade.ts`: end dates made a month short, and a deal made twice by Plan check.
- `gem.test.ts` (when `gemPlan` is worked out again), `cardPlans.test.ts` (through `applyBank`, as a sync does), `planCheck.test.ts`, `repair.test.ts`.

## Watch out for
- What the bank doesn't show about Gem (checked against the owner's "My plans" screen):
  - Every $250+ purchase moved onto a plan in a statement month (21st–20th, by the transfer's date: bought on the 19th and moved on the 22nd is next month's) is one 6-month plan, all ending the same day. One transfer can move several purchases (their total), so `movedOnPlan` matches a transfer to a set of purchases, not only one.
  - The bank only shows plan transfers from some point on (the owner's card: months after its first purchases). A purchase over 30 days before the first transfer is taken as on its month's 6-month plan, not asked: asking about each older purchase was noise (the owner: "they group to Gem's month, 20th to 20th").
  - The owner's rule: every $250+ purchase goes on its statement month's 6-month plan. One Gem hasn't moved yet (pending, or posted in the last 30 days with no transfer) is on that plan from the start, as moved 3 days after it was bought, or today once that's passed (`awaitingPurchases`). Counted as "Other purchases", it was due in full at the next statement and the payment asked for the whole purchase.
  - A special deal (12, 36 or 60 months) posts as a plain purchase with no plan transfer, and some 6-month plans have none either, so a plan's length comes from the owner: Plan check asks once it has posted with no transfer, never while pending (answered then, Gem's later transfer put it on a second plan).
  - How much is left on each plan isn't sent at all. The plans add up to the card's balance, so a missing plan shows up as too much left on another one.
- A plan ends its length in statement months after the month it started in, not counting that one (`core/dates.ts` → `gemEndsFromMonthsLeft`; Gem's "My plans": moved 17 Nov → expires 20 May, "33 of 36 months remaining" in December → September in 3 years). Counted a month short, the recommended payment spread each plan over one statement too few.
- A deal set up while pending can post weeks later under another name ("IN STORE PURCHASE"): match it by amount to the plan whose purchase never posted (`planForPurchase`), or Plan check asks again and the answer makes it twice, taking the balance from every guessed plan.
- Don't ask the owner for a figure the app can work out: the plans add up to the balance and payments go in Gem's order, so a plan's length is enough and what's left follows (it can be a few dollars out between plans).
- Compare plan logic plan by plan with a screenshot of Gem's own app ("My plans") before shipping; ask the owner. The bank data alone isn't enough, and a wrong guess moves money between plans on every sync.
- When the plans add up to more than the balance, what's over comes off our guesses (`card-` plans) first, never off a pending purchase's plan: Gem's payment order would otherwise move money between plans on every sync.
- The recommended payment is worked out per statement (each instalment, other purchases in full, each interest-free plan over its statements left), so it drops as plans finish (to just the instalments once the interest-free plans are clear), not one level amount.
- A guessed plan starts each sync from what Gem last showed on it (`DebtPlan.seen`, from an uploaded statement or "My plans" screenshot), else full: started full, a sync undid the screenshot's exact split.
- Gem's split can't be directed at one plan; `gem.ts` reproduces Latitude's order. Keep it in line with the clause quoted at the top of that file.
- Check a change here with two syncs and a reload of a copy of the real budget (`scripts/real-budget.md`): if the plans move between syncs, they'll drift every hour.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
