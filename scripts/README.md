# scripts/

Node scripts run by `npm` (see `package.json`), not part of the app itself.

`inspect`, `screenshot` and `compare` show the owner's own money: never paste it into the repo, a commit or a PR
(the privacy checks stop it; make numbers up: `src/testing/fixtures.ts`).

## Files
- `real-budget.md`: reading the real budget (`../budget-data`) and trying a change on it: matching it to GitHub, NZ dates, the gotchas, and a throwaway `_try.ts`.
- `uses.mjs`: `npm run uses -- <name>` lists every file and line in `src/` that uses a function, type or field; `npm run uses -- engine/envelope.ts` does it for each thing a file exports. A whole-word search, so a field with the same name shows up too.
- `inspect.ts`: `npm run inspect -- [account] [--today YYYY-MM-DD] [--file path]` prints the real budget (`../budget-data/budget.json` by default) as the app loads and sees it (`src/state/upgrade.ts`, `src/testing/inspect.ts`). Read-only.
- `screenshot.mjs`: `npm run screenshot -- '#/accounts' [--today …] [--file …] [--width 400] [--dark] [--out file.png]` pictures a page of the running dev server (`npm run dev` first) holding the real budget, in NZ time, and prints where it saved it. Options below.
- `live.mjs`: `npm run live -- <text> [--wait]` says whether some text is in the published app's code or stylesheet; `--wait` checks every 10s for up to 8 minutes.
- `stop-checks.sh`: the Stop hook (`.claude/settings.json`): when an agent finishes, runs tests, type-check and lint (about 10s) and hands failures back. Skips when nothing changed since its last pass (`.git/claude-checks-passed`); after 3 blocks in a row it lets the agent stop.
- `privacy-scan.ts`, `privacy-hook.sh`: the privacy checks (`src/testing/README.md`) before a commit or push (git: `.githooks/`, on after `npm install`) and before Claude Code sends text out (gh, curl, a GitHub tool). `-- --why <file:line>`: what a flagged line matched.
- `copy-ocr.mjs`: copies Tesseract.js and its English data into `public/ocr/` (git-ignored) for the on-device reader. Runs before `npm run dev` and `npm run build`.
- `crawl.mjs`: `npm run crawl -- savings[,planner]` (options in its header, as `screenshot.mjs`) clicks everything on a page of the dev server and in each pop-up it opens, then lists errors, odd text (NaN, undefined) and sideways overflow. "Are you sure?" pop-ups (`ui/confirm.tsx`) are answered Cancel. A page takes about 2 minutes: run it in the background, and don't merge or check out meanwhile (the reload shows a false "useBudget must be inside BudgetProvider").
- `compare.ts`: `npm run compare [-- <commit>]` says what a change altered: each word, figure and box that differs from another version (default `origin/main`) on every page and pop-up, with the real budget and made-up ones on 8 days. Options in its header; see below.
- `walk.js`: the part of `compare` that runs inside the page. It finds what there is to open, so a new pop-up needs adding nowhere.
- `speed.ts`: `npm run build && npm run speed` times opening the app, each page and one change at phone speed (4x CPU slowdown), and sizes the first download.
- `browser.mjs`: serves a built app and opens it on a given day with a budget (`serve`, `openApp`), for `compare` and `speed`. Start a throwaway script from it when `screenshot` can't do something (type, drag, a faked service).

## Comparing with compare
- A speed-up or tidy-up shows **No difference**. For a fix, read every line: one you didn't mean is a bug.
- Run it in the background: a few minutes, twice that the first time against a commit (its walk is kept in the system's temp folder, with the report). While you work, narrow it: `--page savings --budget full`.
- It only sees what its budgets hold: give `src/testing/fullBudget.ts` an example of anything new.
- It taps nothing that changes the budget, unless `--deep`. A new button that does is put back after each tap, which is slow: add it to `CHANGES` in `walk.js`.

## Screenshot options
- A state the real budget isn't in (payday morning before the split lands): in a scratchpad script, build it from `src/testing/fixtures.ts` (absolute imports) and `writeFileSync(process.argv[2], JSON.stringify(b))`; run it with `npx vite-node <script> <out.json>`, then screenshot with `--file <out.json>`. Made-up figures, so the picture can be shared.
- The Planner opens on the next pay: `--click '[aria-label="Previous pay period"]'` for the pay you're in (So far); open its Payday's plan with `--click '.disc-head:has-text("plan")'` (an apostrophe inside a quoted selector doesn't survive the shell).
- `--click <selector>` taps things first. On Accounts (Bill check) and Debts (Plan check) a pop-up covers the page: add `--click 'text="Later"'` (quoted, exact: `text=Later` hits "for later costs" under it).
  It can open late, or again after the first Later: give that click twice (one with nothing to click waits 3s and carries on).
- Open a card with `--click '.acct:has-text("Rent") >> text=Details'`, and picture only it with `--only '.acct:has-text("Rent")'` (Debts cards are `.acct` too).
  A pop-up itself: `--only '.modal'` (payday settings: `--click '.acct:has-text("Rent") >> [aria-label*=dit]' --click '.modal >> text="Payday split"'`: without `.modal >>` it taps the page's own Payday split button behind it); tap an answer with `--click '.ask-row:has-text("…") >> text=12 months'`.
  A pop-up's list longer than the screen: `--hover` a row in it (`'.modal .list-row:has-text("…")'`) scrolls it into view. A Planner calendar chip's tip: `--hover '.wk-chip[aria-label^="…"]'` (a click opens it and shuts it again); a bar part's: `--hover '.acct:has-text("Misc bills") .parts-bar button[aria-label^="Haircut"]'`.
  A cost's pop-up (`shared/ItemModal.tsx`), from the Planner: `--click 'text="Edit"' --click '.modal >> text=<its account>' --click 'button:has-text("<cost>")' --only '.modal >> nth=-1'` (pop-ups stack: `nth=-1` is the top one).

## Checking a deploy with live
- It looks for plain text, case and all, not a pattern (`/credited:/` looks for the slashes too). Built JSX text is split up, comments are dropped and names of functions and variables are shortened: search a CSS class, a string prop (`sub="…"`), a `localStorage` key, an object key (`credited:`) or a string from a `.ts` file, exactly as the code has it (`plan transfer`, not "PLAN TRANSFER" from a comment), or `--wait` runs 8 minutes for nothing. Only the first download is searched: code loaded when used (the upload flow, `services/reader/`) never shows, so pick a string elsewhere in the change.
- It also finds text the old build had, so pick something new to this change, and check the file it names (`assets/index-….js`) differs from before the merge: the same name means the deploy hasn't finished. The app keeps an offline copy (`public/sw.js`), so a phone can need a reopen before it shows it.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
