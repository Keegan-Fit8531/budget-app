# shared/

Components that know about the budget and are used by more than one page. (Generic pieces with no budget
logic go in `ui/` instead; a component only one page uses goes in that page's folder.)

## Files
- `ItemModal.tsx`: add or edit a cost (`Item`): name, amount, how often, account, put aside or an envelope (with an optional "only purchases under" limit), skip near payday, breaks (`BreaksField.tsx`). Others paying back part of it (`PaidBackField.tsx`). A first date with payments already gone this pay warns and offers the next one (`goneThisPay`). A new cost starts Monthly (a mistaken One-off counts in one pay only). Delete asks first; an amount that isn't above $0 says why (`core/money.ts` → `amountError`). Used by the Add button, Deposits and the bill check (`checkDate`, `shared`).
- `BreaksField.tsx`: a cost's breaks, like school holidays for kindergarten fees (`Item.breaks`; `engine/occurrences.ts` leaves those dates out). `withDraft` adds the break still being typed, so Save keeps it without Add break; `breakLabel`. Read a timetable: a photo or PDF of term dates fills the breaks, and a whole year's sets the cost's end date to its last term's last day (`services/reader/timetable.ts`). Only for ordinary costs that repeat: `ItemModal` drops breaks from put-aside and envelopes.
- `PaidBackField.tsx`: who pays back part of a shared cost (`Item.paidBack`), a name and amount each, with your share; `toDrafts` / `fromDrafts` (refuses a blank name, an amount not above $0, or a total that's the whole bill). Ordinary costs that repeat only. `open`: starts open, the first name ready (the bill check's "Yes, it's shared"). Names as the bank shows their payments tell two people paying the same amount apart (`engine/paidBack.ts`).
- `accountChoices.ts`: `accountChoices`: the accounts a form's list offers, always with the one it's set to (an archived one too, or the list would show the first instead). `accountChoices.test.ts`.
- `BreaksField.test.ts`: a typed break saved, half a break refused, labels.
- `PaydayControl.tsx`: "Sent each payday": a fixed amount or worked out each pay (`PaydayControl`), and an account's rounding (`RoundSetting`: whole dollars to $100; balancing and Level amounts follow it). Used by Deposits, Debts and Savings. `sentOn`: the pay is already sent, so it says "Payday sent $X" and that a change applies from the next pay.
- `DayPicker.tsx`: pick a day to see a balance on (`useDayView`, `DayPicker`). Draws the page header of Accounts and Debts, laid out like `PayNav`'s (Today, calendar, ‹ › last), with `payLine.ts` under the title. Used by Accounts and Debts.
- `payLine.ts`: the line under the Accounts and Debts titles: "This pay · day 22 of 29", or another pay by its month ("December pay"), then a day you picked. Not "Next pay · 18 Jan": Debts shows a pay on its last day, and that date read as January; a pay's dates don't fit beside the buttons on a phone.
- `payLine.test.ts`: this pay, another pay, a day picked.
- `PaySettings.tsx`: `PaySettings`, the pay settings (payday's day, changed only once confirmed; weekend rules; expected pay; the account it lands in; the next paydays). On Settings and in the Planner's Pay pop-up.
- `MonthList.tsx`: `MonthList`, a long list by month like a bank statement (`ui/DESIGN.md` → A list): a search box over 50 rows, what's pending, then a heading for each month that opens and folds. Transactions, payments to a debt, an account's history, a goal's bank moves and the saved copies all use it.
- `monthRows.ts`: what it holds: `monthGroups` (pending, then months), `openMonths` (the ones that start open), `rowSearch`, `monthTitle`. `monthRows.test.ts`.
- `Transactions.tsx`: `TransactionList`, an account's or a card's transactions as a `MonthList`: a tap on a row shows its category and the bank's whole text. Used by Accounts and Debts.
- `txnList.ts`: its rows: `txnRows` (latest first), `txnName` (what a row is called), `categoryOf`, `spentIn`. `txnList.test.ts`: the same rows and total as the bank sent.
- `Questions.tsx`: what Bill check (Accounts) and Plan check (Debts) share: `useOpensForNew` (the pop-up opens by itself when a sync turns up a question not shown on this device yet), `QuestionsButton` (the header button) and `YourAnswers` (each with Undo).
- `SyncPill.tsx`: the pill that says where a balance came from (bank connection, entered, none) and how current it is; tapping it syncs. An entered balance a sync can still change (`canSync`: a card on Debts while the bank connection is set up) is a sync button too. Used by Accounts, Debts and Savings.

## Watch out for
- A transaction's name in the list (`txnName`) is only for reading. Don't tidy `spending.ts` → `cleanDescription` or `shopName` to match: the categories you chose for shops are saved under what those return.
- If a component here ends up used by one page only, move it into that page's folder (and update both READMEs).

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
