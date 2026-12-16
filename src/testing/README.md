# testing/

Shared test helpers, and the tests that keep the notes honest and short. A feature's own tests sit next to its code as `*.test.ts`.

## Files
- `fixtures.ts`: test budgets and helpers: `budget()` (blank, paid on the 19th, balancing off), `foodGasBudget()` (shaped like the real Food and gas account), `debtBudget()` (Gem Visa, Q Mastercard, Afterpay, a student loan), `billsBudget()` / `billTxns` (bank-connected bills), `heldGemBudget()` (Gem held in Misc bills), `seq` (predictable ids), `debt`, document helpers (`checkDoc`, `upload`, `gemStatement`), a made-up card export (`qExport`, `csvDoc`).
- `inspect.ts`: `inspectAll` / `inspectAccount`: a plain-text report of a budget the way the Accounts page sees it (allocated this pay, balance, spare, each bill paid or to come with the bank line that paid it, money to move back, money put aside (and spare above the max), whose money paid back a shared bill (a later one's too), what Bill check asks (answers, keys), envelopes and what counted (a transfer's purchase), transfers it asks about, next pays, Steady buffer, recent transactions), and the Planner's So far. Printed by `npm run inspect` (`scripts/inspect.ts`). `inspect.test.ts` tests it.
- `privacy.test.ts`: the repo is public, so over every file git would commit and every commit on the branch (lines a later commit deleted too) it fails on: an account or card number that isn't made up; a key, token, email address or phone number, or a data file (`leaks.ts`); and, where the owner's budget sits next to the repo (`../budget-data`; not on GitHub), anything from it or a word in `../budget-data/private-words.txt`. It names the file and line, never the value.
- `realData.ts`: what in a budget must stay out of the repo: `privateTerms` (a pattern per kind: numbers and references (a scrambled passcode's salt and hash, not its format), people, the card holder, the employer, shops with their suburb, except public ones the app's `RULES` name, plan figures) and `findPrivate` ("file:line (kind)"). Only `privacy.test.ts` uses it.
- `leaks.ts`: what's never in the repo, whoever's it is: `LEAK_TERMS` (keys and tokens, email addresses, NZ phone numbers) and `badFiles` (bank exports, documents, photos, screenshots, data JSON, a saved budget, .env, `src/personal/`).
- `privacyScan.ts`: what to check and with what: `allTerms`, `repoFiles` / `repoPaths` (every file git would commit), `commitsText` (a range of commits' messages and added lines), `problems`. Shared with `scripts/privacy-scan.ts`, which git (`.githooks/`) and Claude Code run before a commit, a push or text sent to GitHub.
- `tooling.test.ts`: every npm script, git hook and Claude Code hook can run: its program is installed and its files are there (an upgrade can drop a program another package brought in).
- `notes.test.ts`: fails if a folder in `src/` has no `README.md`, a README doesn't mention a file or folder in it, or AGENTS.md or a README is over its size limit (see AGENTS.md → Keeping the notes short).
- `structure.test.ts`: the rules in AGENTS.md → **Rules the code relies on**: file sizes (those already over 400 are in `OVER_AIM` and may only shrink), the layers (no React in `core/`, `engine/`, `logic/`; `ui/` imports no budget code; `core/` only types), and the design pieces (pop-ups are `Modal` with `ModalFoot`, Cancel before the main button; `askConfirm`, not `confirm()`; no native `<details>`; each class styled in one stylesheet; a `:hover` look only in `@media (hover: hover)`). Each failure says what to change.

## Watch out for
- Tests never talk to real services: Gemini, GitHub, the bank and the wedding planner are always faked, and all data is made up.
- Tests run in Node, not a browser: there's no `location`, `history`, `localStorage` or `window` until a test stubs them (`vi.stubGlobal`, as in `services/wedding/weddingConfig.test.ts`).
  So a test can't load a file that imports `state/store.tsx` (every page, most components): it reads `location` as it loads. Put what you test in its own file (`shared/payLine.ts`).
- Pass a fixed `today` to the functions you test, so a test gives the same answer every day.
- File size counts lines, or non-space characters at the code's average a line (45; 63 in CSS), whichever is more: joining lines never makes room, splitting does.
- CSS imported with `?raw` comes back empty under Vitest, so `structure.test.ts` reads stylesheets from disk; `import.meta.glob` skips folders starting with a dot, so `privacy.test.ts` reads `.github/` and `.claude/` from disk.
- A made-up figure or name can match the real budget by chance (`privacy.test.ts` fails): change it. A person in the budget whose name is an everyday word (Will) goes in `realData.ts` → `COMMON_WORDS`, or every "will" fails. To see what a flagged line matched: `scripts/privacy-scan.ts -- --why file:line`.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
