# services/reader/check/

Checking what was read. The reader's answer (`Extraction`) becomes a `Draft` you can correct in the rundown;
every field is checked here, and only a draft with no blocking problems becomes a `Proposal`, the exact changes
`../apply.ts` makes. Nothing in this folder changes the budget.

## Files
- `draft.ts`: the types: `Draft` (one per document kind), `DraftBalances`, `DraftKiwiSaver`, `DraftTransactions`, `DraftPlanRow`, `DraftOrder`, `DraftPurchase`, `Proposal` (what will change), `Review` and `Issue` (`block` stops Confirm, `note` doesn't; `issueList` collects them). Constants: `NEW_DEBT`, `NEW_GOAL`, `NOT_MINE` (rundown choices), `MAX_CENTS`, `ENDS_SLACK_DAYS`.
- `figures.ts`: `toCents` (text as printed → cents; "CR" or a minus means in credit), `validDate`, and which debts a document can be for (`statementDebts`, `isStudentLoan`, `afterpayDebt`, `ordersOnly`, `keepsPlans`).
- `toDraft.ts`: `toDraft` (the reader's answer → a draft, matched to your debts, accounts and goals) and `guessDebt` (the card from the name on it).
- `review.ts`: `review(draft, budget, today)`, the entry point: picks the check for the document's kind. Also KiwiSaver statements, payslips, and matching statement rows and Afterpay orders to your plans (`resolvePlanRow`, `resolveOrder`, `purchaseRows`).
- `statement.ts`: the two biggest checks: card and loan statements, and card-app screenshots (`reviewStatement`), and Afterpay (`reviewAfterpay`).
- `balances.ts`: a bank's list of accounts and balances: `balanceTargets`, `matchAccount` (by number, else by name), `balancesDraft`, `reviewBalances`.
- `upcoming.ts`: Afterpay's Upcoming payments, a row per payment: `joinUpcoming` (rows back into whole orders, run by `toDraft`), `orderPieces` (orders saved earlier one payment each, taken over by their whole order). `upcoming.test.ts`: rows joined, pieces taken over, never blocked.
- `transactions.ts`: bank and card exports and bank statements: `csvTargets`, `matchEnding`, `csvBalance` (what's owed after them), `checkedBalance`, `reviewTransactions`.
- `duplicates.ts`: one payment from an export and from the bank connection kept once: `newTransactions` (the rows not saved already; every upload and sync goes through it), `withoutCopies` (a saved list without its copies). `duplicates.test.ts`.
- `charge.ts`: an order still to come out (Apple's Order Details, read as `charge`): `chargeDraft` (the account from where the bank last showed the payee: `payeeAccount`), `reviewCharge` (a one-off cost dated today, named as the bank shows the payee; the same order read again updates it, by `orderNote`; refused once the bank shows it came out: `alreadyOut`). `charge.test.ts`.
- `check.test.ts`: statements, Afterpay, payslips, card screenshots, telling cards apart, and bank balances. Each test reads a made-up answer through `toDraft` → `review` → `applyProposal`.

## Watch out for
- Any new kind of document needs: a `Raw…` type in `../types.ts`, the form and its kind in `../prompt.ts`, `KINDS` and `mergeReads` in `../gemini.ts` (not in `KINDS`, every read of it fails as unusable; tsc can't see either), a `Draft` case here, its check reached from `review()`, a `Proposal` case, its change and preview lines in `../apply.ts`, and the rundown's kind list and section (`../ui/`).
- One order matching a plan another already took isn't a reason to block: it's added as a new order, with a note (the rundown's "Which order" changes it). Upcoming payments has no order totals or dates to tell rows apart, so blocking there left Confirm stuck.
- A plan row with $0 left is a finished plan: matched, it's taken off; unmatched, it's skipped (never added). Gemini is told to send completed plans as 0 (`../prompt.ts`).
- One shop can be several costs in the bank (iCloud and app orders are both "Apple.Com/Bi"), cents apart. So an order is "already out" only by a payment of its exact total that `matchBills` didn't give to another cost; the cost it makes is `onOrder`, so the matcher doesn't give it an earlier payment. Change the two together (`charge.ts`, `engine/billMatch.ts`): if they disagree, Confirm is stuck or the order shows paid at once.
- Amounts are kept as typed text in a draft (so you can correct them) and turned into cents only when checked.
- An export and the bank connection word one payment differently ("VT SPARK PAY MO" / "Spark Pay Mo Card number …"), and an account's export dates one made in the evening or before a holiday up to 5 days later. So `duplicates.ts` matches the amount, the first 4 letters and digits after the type code, and the day, or a later one between an export's row and the bank's. Never between two of the bank's: lunch two days running is two. Each saved row is used up once, and transfers with different times are two.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
