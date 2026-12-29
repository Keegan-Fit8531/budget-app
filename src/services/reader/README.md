# services/reader/

Reading documents: payslips, card and loan statements (PDF or photo), Afterpay and card-app screenshots,
KiwiSaver statements, bank account statements, screenshots of a bank's balances, and orders still to come out (Apple's Order Details: a one-off cost, `check/charge.ts`). Read by Google's Gemini
with the owner's own key, or on the device when Gemini can't be used. Nothing changes until you've checked a
rundown and pressed Confirm.

## How a read flows
1. `job.ts` → `startRead(file, budget)`, called from a file picker (Add button or Planner). A CSV export is read on the device (`../bank/csv.ts`). A long PDF with real text is read as text, a few pages at a time (`pdftext.ts`).
2. `prepare.ts` gets the file ready (photos shrunk to JPEG, PDFs as they are); `gemini.ts` sends it with `prompt.ts`'s instructions and form; `parseReply` turns the answer into an `Extraction` (`types.ts`).
3. `check/` turns that into a `Draft` you can correct in the rundown (`ui/Rundown.tsx`), checks every field, and makes a `Proposal`: the exact changes.
4. `apply.ts` → `preview` runs the proposal on a copy (the rundown shows what will change); Confirm runs `applyProposal` inside `useBudget().update()`.

## Files
- `job.ts`: starting a read (`startRead`, `ReadJob`, `ReadStage`), `isCsv`, `testKey` (check a Gemini key). Loads the reader code only when a read starts.
- `config.ts`: the model (`DEFAULT_MODEL`, the only place it's named), limits (`TIMEOUT_MS`, `MAX_PDF_BYTES`, `MAX_IMAGE_EDGE`) and the key, kept in this browser only (`readReaderConfig`, `writeReaderConfig`, `modelOf`).
- `prepare.ts`: `prepareFile`, `isPdf`.
- `prompt.ts`: what Gemini is told (`instructions`), the fixed form it answers in (`RESPONSE_SCHEMA`), and `buildContext` (the debts' and plans' names and ids; for Afterpay orders, which print nothing to match on, their dates and amounts too).
- `ask.ts`: `asker`: puts questions to Gemini with your key (read once), each answered as JSON in the form you give (Insights' review, sorting shops, a timetable). It loads `gemini.ts` only when called, so that stays out of the first download.
- `gemini.ts`: the Gemini API with plain `fetch` (`call`; the key goes in a header, never the URL), `requestFor` and `answerOf` (a request for JSON, and what came back), `parseReply`, `geminiProvider`, long documents in parts (`PAGES_AT_ONCE`, `REQUESTS_AT_ONCE`, `mergeReads`, `splitRow`).
- `pdftext.ts`: a PDF's text page by page with its columns kept by spacing (`readPdfPages`, `layoutPage`, `hasText`).
- `types.ts`: the reader's form: `Extraction` and its parts (`RawPayslip`, `RawStatement`, `RawAfterpay`, `RawKiwiSaver`, `RawBalances`, `RawCharge`), `DocKind`, `Provider`, `ReadContext`.
- `errors.ts`: every way a read can fail, each with its own message (`ReaderError`, `ReaderErrorKind`, `classifyHttpError`, `blockedError`, `errorMessage`); `DEVICE_FALLBACK` lists the ones where reading on the device is offered.
- `local.ts`: the on-device reader (`readOnDevice`, `toExtraction`): fills in the same form, so it goes through the same checks.
- `documents.ts`: on-device reading itself: PDF text or text recognised in a photo (Tesseract OCR, copied to `public/ocr/` by `scripts/copy-ocr.mjs`), `classifyText`, `parseStatementText`, `parseDate`, `matchDebt`, and recording a payslip or statement (`recordPayslip`; `recordStatement` is only used by tests: statements go through `apply.ts` → `applyStatement`).
- `payslip.ts`: the `Payslip` type (your employer's KiwiSaver is saved after its tax: `employerIn`) and reading the one known payslip layout (`parsePayslipText`, `readPdfText`).
- `sortShops.ts`: asking Gemini to place shops the rules left in Other (only shop names and one example each are sent): `sortShops`, `sortInput`, `parseSorted`, `allTxns`.
- `timetable.ts`: a term timetable (kindergarten or school term dates, photo or PDF) into a cost's breaks: `readTimetable` (Gemini reads only the terms), `timetableBreaks` (gaps between terms, 1 January to Term 1; a whole year also gives the cost's `end`, its last term's last day), `withTimetable` (the cost's breaks cut back where a read term runs, then joined; next year read into an ended cost carries it on), `joinRanges`. Used by `shared/BreaksField.tsx`; nothing is saved until the cost's Save. `timetable.test.ts`: its rules.
- `apply.ts`: making the changes: `applyProposal`, `applyStatement`, `applyKiwiSaver`, `windBack` (a debt as it was on a date), `preview` and `fingerprint` (to tell whether the preview changed before Confirm).
- `applyAfterpay.ts`: an Afterpay screenshot's changes (`applyAfterpay`): instalments replaced, orders paid off or joined (`merged`) taken off, new orders added.
- `check/`: the checks between the reader's answer and the changes (its own README).
- `ui/`: the upload screens and the Settings card (its own README).
- `gemini.test.ts`, `bankStatements.test.ts`, `documents.test.ts`: tests. Gemini is always faked.

## Watch out for
- Savings goals, deposits and account balances aren't edited by `apply.ts` directly: they move when the next 12 pays re-balance.
- A statement's or card app's figure for each plan is kept on it (`DebtPlan.seen`), so a bank sync starts from it rather than guessing the split again.
- A card statement's minimum, amount to avoid interest and due date are kept on the debt (`Debt.statementDue`, set in `apply.ts`); an app screenshot's aren't.
- A card app screenshot's balance dated today leaves out purchases still pending, like the bank's: `apply.ts` adds the debt's `pending` back and leaves their plans whole (`cardPlans.ts` → `pendingPlans`).
- A statement's balance is used as it is. `applyStatement` then takes off plans shown finished ($0) and brings plans that still add up to more than the balance down to it (`fitPlansToBalance`: plans the statement didn't list first), so you never have to fix the plans by hand.
- Reading a document twice must not double anything (transactions are de-duplicated in `check/transactions.ts` → `newTransactions`).
- Google retires models: change `DEFAULT_MODEL` in `config.ts` only.
- To try a prompt against the real Gemini in a cloud session (the proxy adds the key, if the environment has one saved: `bad_key` means it hasn't; send a made-up image, never the owner's): a throwaway `*.test.ts` that stubs `localStorage` with a `paydays.ai` entry holding a dummy key, run with `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt npx vitest run <it>`; delete it after. Tests have no `localStorage`: `vi.stubGlobal` it (`timetable.test.ts`).

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
