# features/debts/

Debts (`#/debts`): cards (Gem Visa, Q Mastercard), buy-now-pay-later (Afterpay), loans (the student loan,
repaid from salary) and people you owe. Each debt has payment plans; payday sends each debt an amount.

## Files
- `DebtsPage.tsx`: the page: the total owed and the chart, then each debt's card (what's owed, what this pay sends against what's recommended, its Details: the recommendation and balance, then Plans, Payments, Transactions and Payday (history and payday settings) as tabs, `ui/DetailParts.tsx`). A later day shows the limit used then (`BalanceEditor`'s `on`). `AllocationRow` shows one debt's recommended payment.
- `DebtPlans.tsx`: a card's Payment plans: what's paid of them all, then each by the day it's next paid (`logic/planList.ts`): the payment, and what's left on it (Afterpay: which instalment it is). A tap opens the plan by its id: looking at a later pay, the list has each as it will be then, and the form is for what's owed today.
- `PlanCheck.tsx`: Plan check, the Debts pop-up for big card purchases the bank can't say the plan of (a special deal, an older 6-month plan): tap its plan length, or "No plan"; what's left isn't asked (it's worked out from the balance and shown under Your answers, "6 months, paid off"); answers can be undone. Opens by itself after a sync when there's a new one (`usePlanCheck`), like Bill check on Accounts; `PlanCheckButton` in the page header. Logic: `logic/gem/planCheck.ts`.
- `DebtActivity.tsx`: `DebtPayments` (payments to the card: from which account, Pending until the card shows it, then Received), `DebtPaydayHistory` (what payday sent for it each pay), `StatementDueLine` (the latest statement's amount to avoid interest and minimum, beside the recommendation).
- `DebtChart.tsx`: what's owed over the coming pays, by debt.
- `DebtModal.tsx`: add or edit a debt (name, type, card rules, limit, statement day, rate, the account that holds its payment); what's typed is read by `logic/debtForm.ts`. Also opened from the Add button.
- `DebtEditModal.tsx`: an existing debt's pop-up with tabs (`DebtTab`: balance, purchase, payment, details); `BalanceEditor` sets what's owed (plans adding up to more come down to it: `fitPlansToBalance`).
- `PlanModal.tsx`: add or edit a payment plan (interest-free, equal payments, Afterpay instalments, or a balance paid down each pay). One you open says how it's going, with the list's own figures (`planSays`: paid so far, months left, next payment, paid off by); once you change a figure, what it would take on its own. A Regular or Equal plan can be paused until a day (`DebtPlan.startsOn`, "First payment"): `logic/schedule.ts` starts its payments at the first payday on or after it.
- `DebtPayday.tsx`: a debt card's Payday section: what payday sends it (`PaydayControl`), and for a held debt (Gem in Misc bills) what's been paid from there this month, with "No more this month" (`logic/held/held.ts`). A pay payday has already sent says "Payday sent $X" and is never called short.
- `PaymentModal.tsx`: record a payment you've made (split across plans the way the card does it). The date starts on today, as it decides which pay and plan it counts in; this month's statement day, while still ahead, is one tap away. Also opened from the Add button, with a chooser for the debt (`pick`).
- `logic/`: schedules, amounts owed, which account pays, recording payments, Gem Visa's rules and payment advice (its own README).

## Watch out for
- Cards are read on a phone: the Gem card says why its amount in one line (`logic/advice.ts` → `reason`); don't add a second box repeating it.
- Plan types (`PlanType` in `core/types.ts`): `interest-free` (clear by a deadline), `equal` (equal monthly payments), `afterpay` (fixed instalments), `balance` (a set amount each pay).
- Some debts keep their payday money in another account until statement day (`Debt.holdAccountId`, e.g. Gem in Misc bills): sending it early would count as an extra payment. The Planner shows them under Debt.
- A payroll debt (`Debt.payroll`, the student loan) isn't part of the payday split; payslips bring its balance down.
- Payments to cards are picked up from your bank accounts (`services/bank/cardPayments.ts`). A card linked to the bank itself (Gem Visa through Akahu) keeps the card's own balance: payments are only noted, and show Pending until the card has them. Its pending purchases are `Debt.pending`.
- Akahu doesn't send a card's minimum or the amount to avoid interest: those come from an uploaded statement (`Debt.statementDue`).

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
