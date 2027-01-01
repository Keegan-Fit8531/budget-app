# Working with the real budget

How to read the owner's real budget (`../budget-data/budget.json`) as the app sees it, and try a change on it.
Everything here prints the owner's money: read it, never put it in the repo, a commit or a PR (the privacy checks stop it).
`scripts/README.md` lists the tools themselves.

## Reading it
- Not next to the repo (a cloud session)? Attach the private `keegan-fit8531/budget-data` repo to the session, then `git clone --depth 1 https://github.com/Keegan-Fit8531/budget-data ../budget-data`.
  The clone is shallow: `git -C ../budget-data fetch --depth=400 origin main` (a few weeks of saves) before comparing old ones.
- Match `../budget-data` to GitHub first (`git -C ../budget-data fetch origin main && git -C ../budget-data checkout -B main origin/main`): the app saves to `main`. Not `pull`: the history can be rewritten, so a pull stops ("divergent branches").
  `inspect`'s first line says when that copy was saved: older than the owner's screenshot means the browser has changes the repo hasn't got.
- Give `--today` as the NZ date: this container's clock is UTC, a day behind NZ until 1pm.
- Saves just after a merge can still come from the old version open on the owner's phone (it re-balances and saves as before until reopened): figures in `.overrides` / `.autoBalanced` from then aren't what the new code does. `inspect` shows what it does.
- A bill "to come" that's already gone was often paid on the EFTPOS card under a cut-off name ("Paypal *Canv"): look in `inspect -- weekly` for it and its make-up transfer.
- Every save is a commit, so compare saves to see what an upload or tap changed: `git -C ../budget-data show <commit>:budget.json | jq '.debts[] | select(.id=="gem")'`.
  One field across the last saves: `for c in $(git -C ../budget-data log --format=%h -20); do git -C ../budget-data show $c:budget.json | jq -c .billChecks; done`.
  A figure that moved ("it wasn't there before"): `inspect` each day's last save (`show` it to a file in your scratchpad, then `--file` it with `--today <that day>`) to find the day,
  then list what changed between the two saves around it, transactions left out: `jq -c 'del(.accountTransactions,.pendingTransactions,.accountHistory,.bankSeen) | paths(scalars) as $p | [$p, getpath($p)]'` on each, then `diff`. An edit in the app changes one item.
  Old code vs new on a save: `inspect` it, `git stash push <changed files>`, `inspect` again, `git stash pop`, `diff`. A payday rule (`depositPending`): every save
  from a payday (`git log --format='%h %cI'`, times in UTC), as the morning ones (before pay lands) and the afternoon ones differ. To compare one rule over many saves, copy the old
  one into `_try.ts` (below) and print where the two disagree.
- `inspect -- gem` shows a debt's payday account, not its plans: query them with `jq '.debts[]|select(.id=="gem")|{balance,plans,pending,t:.transactions[-20:]}' ../budget-data/budget.json`, or as the app loads it with `_try.ts` (below).
- A jump in one pay (a debt's amount in one month) is often a one-pay amount, not the rules: `jq .overrides`, and `jq .autoBalanced` says if balancing set it and why. A card's payment jumping with its owed: compare `.history` with `.pending` (a purchase counted twice); for Gem, a purchase on no plan (under $250, answered "No plan" in Plan check, or posted over 30 days with no transfer) is "Other purchases", due in full at the next statement (`gemPlan(debt, settings).schedules`); a $250+ one not moved yet is on its month's plan (`awaitingPurchases`). The owner resets it in that pay's "What's different this pay".
- To see a state the real budget isn't in yet (a card newly linked, a payment made today the bank hasn't sent: ask for the bank app's screenshot), make a changed copy in your scratchpad with `jq` (the line in `.accountTransactions`, the new balance in `.balances` and `.accountHistory`) and pass it with `--file`.

## Trying a change on it
To see what an answer or a change would do ("what if Bill check is answered Still to send?"), or old vs new figures pay by pay, write a throwaway
`scripts/_try.ts` (vite-node won't load a file outside the repo), run it with `npx vite-node scripts/_try.ts`, then delete it (it prints the owner's money; it's git-ignored, but lint still fails on an `any`):
```ts
import { readFileSync } from 'node:fs';
import { bringUpToDate } from '../src/state/upgrade';
let b = bringUpToDate(JSON.parse(readFileSync('../budget-data/budget.json', 'utf8')));
// change it as the app would (call a check's apply/undo, set a field), then look with a fresh copy:
b = structuredClone(b); // matching results are cached per budget object, so clone after each change
```
An upload that went wrong: `checkDoc(b, answer, today)` (what the rundown says) and `upload(b, answer, today)` (confirmed) from `../src/testing/fixtures`, with the `Extraction` Gemini would have given.
Then call what you need (`billTracker`, `billChecks`, `recordCardPayments`…) with a fixed `today`; code that reads `todayISO()` itself (Gem's hold top-up) needs `Date` pinned as `scripts/inspect.ts` does.
For anything a sync changes (`applyBank`), replay it on the latest save too (a figure an older version already got wrong must repair itself), run it twice, then load the result again (`bringUpToDate(JSON.parse(JSON.stringify(b)))`): if the figures move, they'll drift on every sync.
A bank reply for a linked card can be rebuilt from what's saved (`accounts: [{ id, type: 'CREDITCARD', balance: -owed, … }]`, `pending` from `debt.pending`).
