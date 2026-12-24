# core/

The data model and the small helpers everything else uses. Nothing here depends on React or on the rest of the app.

## Files
- `types.ts`: the shape of the saved budget: `Budget` (at the bottom), `Settings`, `Group`, `Account`, `Item` (a cost; `paidBack`: others' part of a shared bill), `SplitLine` (what payday sends an account), `SavingsGoal`, `Txn`, `BalanceEntry`, `AccountEvent`. Re-exports `debtTypes.ts`, so always import from `types.ts`. Search it for the type you need; each field has a comment.
- `debtTypes.ts`: `Debt`, `DebtPlan`, `PlanType`, `StatementDue`, `BankPayment`, `PaidPayment` (split out of `types.ts` for size). A new debt field goes here.
- `dates.ts`: dates as `ISODate` strings (`YYYY-MM-DD`), worked in UTC: `todayISO` (the device's own date: NZ on the owner's phone, UTC in this container, so tests pass `today`), `addDays`, `diffDays(a, b)` (days from a to b: `diffDays(today, payday)`), `addMonths`, `dateInMonth`, `weekday`, formatting (`fmtShort`, `fmtDay`, `monthName`, `fmtWhen` with the year only when it's needed), `isDay` (a real day), `dateError` (what a form says about its date box, which can be cleared or half typed), and Gem Visa's cycle-end dates (`gemCycleEndOnOrAfter`, `gemEndsFromMonthsLeft`: when a plan ends).
- `money.ts`: amounts are whole cents. `money` / `cash` (no ".00" on whole dollars) to show them, `moneyParts` for the big figures, `parseMoney` for typed amounts (null if invalid), `amountError` (what a form says about one; `zeroOk` where $0 is an answer, like what payday sends), `centsToInput`, `dollars` (always with its cents: the reasons and warnings the maths writes).
- `colors.ts`: the palette for accounts, groups, categories and people (`PALETTE`, `tone` maps a saved hex onto its `--pal-*` token, `nextColor`, `colorAt`).
- `order.ts`: `moveAmong`, what the Reorder buttons do (swap with the next one shown); `byDay` and `dayMark`, a list's rows by day, each date shown once.
- `valid.ts`: `looksLikeBudget`, checked before a backup or the repo's copy replaces the budget. It checks the shape only.
- `repair.ts`: `repairBudget`, run by `state/upgrade.ts` → `tidy` on every budget loaded: a piece no page can use (a cost with no start date, a balance dated "yesterday", a goal balance that isn't a number) is fixed or set aside, each said in a note (`app/Notices.tsx`).
- `repair.test.ts`: each kind of damage (including a cost's `breaks` that aren't two dates in order) that used to blank the budget, show an error screen or "$NaN".
- `passcode.ts`: the passcode the app asks for when it opens, kept scrambled in `settings.passcode` (`pbkdf2$rounds$salt$hash`, never the digits): `scramblePasscode`, `passcodeMatches`, `passcodeError` (4 or more digits), `isSavedPasscode` (`repair.ts` turns off one it can't check, so nobody is locked out).
- `passcode.test.ts`: only the same digits match; it opens with the rounds it was saved with; a damaged one is turned off.
- `seed.ts`: `seedBudget`, the blank budget a new install starts with.
- `remember.ts`: `remember(work)`: a small job done once for each text (a date, a name, a bank description), for what one change asks thousands of times. Only when the answer depends on nothing but the text. `remember.test.ts`.
- `core.test.ts`: tests for `dates.ts`, `money.ts`, `looksLikeBudget` and `order.ts`.

## Watch out for
- A new field on the budget: make it optional in `types.ts` (older saves haven't got it), and give `testing/fullBudget.ts` one, so `npm run compare` shows it. Words (a note) need no more. If the app needs a value there, fill it in for older saves in `state/upgrade.ts` → `tidy()`. One a page can't do without (a date it parses, a number it adds) also gets a check in `repair.ts`: a hand-edited budget.json can have anything in it.
- Renaming a field: keep the old one in `types.ts` marked "Older saves … don't use it" (see `Item.monthEnvelope`), and have `tidy()` move its value to the new one and delete it. Saves in the repo and on other devices still have the old name.
- When `types.ts` nears 400 lines, move a group of types into its own file the same way (re-exported from `types.ts`).
- `types.ts` takes two types from elsewhere: `Payslip` (`services/reader/payslip.ts`) and `MonthlyReview` (`features/insights/logic/review.ts`).
- This repo is public: the owner's passcode is never in it, not even scrambled (4 digits can be worked out from that). They set it in Settings → Passcode; tests use made-up ones.
- Never store dollars or `Date` objects in the budget: cents and `ISODate` strings only.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
