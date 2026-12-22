---
name: ship
description: How every change to the Paydays budget app (budget-app repo) is done from start to finish - follow the agent notes, make the change, improve the notes with what cost time, then merge it live without being asked. Use at the start of any task that will change code, tests, scripts or notes in budget-app, and again before finishing it. Also when the owner types /ship.
---

# Ship a change to Paydays

The owner wants every finished change **live**, without having to say "make it live", and wants the notes
(AGENTS.md and the folder READMEs) to get a little better each time. Work through the four steps in order.

**Don't go live** (stop after step 3, push the branch, and say why) when:
- the owner said not to ("don't push", "just look", "draft", "check with me first"), or only asked a question and nothing changed;
- the change needs a decision only the owner can make (a money rule you're unsure of, a figure that looks wrong on the real budget);
- a check is still red after three honest fixes, or the deploy fails.

## 1. Start: follow the notes

1. AGENTS.md is already loaded (CLAUDE.md imports it). Find the task in **Where to look**.
2. Read only that folder's `README.md`, then only the files it points to. Search (`grep`, `npm run uses -- <name>`) before opening big files.
3. `npm install` if `node_modules` is missing. Sync first: `git fetch origin main && git merge origin/main`.
4. Keep a running list as you go of **what cost time**: a note that was wrong, missing or said in the wrong place; a file you read for
   nothing; a command that failed; a gotcha you only found by trial. Step 3 turns this list into fixes.

## 2. Make the change

Follow AGENTS.md → **Rules the code relies on** and **Where new code goes**: logic in `logic/` or `engine/`, a test next to it with
made-up amounts from `src/testing/fixtures.ts`, files under 400 lines, every changed folder's README updated.
If the change is visible, look at it: `npm run dev`, then `npm run screenshot` (scripts/README.md). The real budget is private: none of it in the repo, commits or PR.

## 3. Before going live: make the notes save the next agent time

Go through your list from step 1. For each item, make the smallest fix where the next agent looks **first**:
- **Wrong or out of date** → rewrite it as it is now (no "since", "used to", dates). Delete what's said twice.
- **Missing, cost you time, and would cost the next agent in that folder time too** (not a one-off snag) → one bullet in the folder README's **Watch out for** (AGENTS.md only if most tasks need it), with its rule and why.
- **A rule you broke or nearly broke that a test could catch** → add the check (`src/testing/structure.test.ts`, `notes.test.ts`) rather than a sentence.
- **A slow manual step you'd repeat** (a long command, a jq query, a screenshot recipe) → a line in `scripts/README.md`, or an `npm run` script if it's used often.
- **This skill itself** was wrong or slow → fix this file too.

Keep the notes short (AGENTS.md → **Keeping the notes short**): adding means editing, and `notes.test.ts` enforces the size limits.
Nothing learned? Change nothing: don't pad the notes.

Then run the checks and fix anything red: `npm test`, `npx tsc -b`, `npm run lint` (warnings are OK), and `npm run build` if you touched config or imports.
If the change could alter a figure or a page, run `npm run compare` in the background too (scripts/README.md): every difference it lists must be one you meant.

## 4. Go live

Repo: `keegan-fit8531/budget-app`. Use `gh api` (REST) for GitHub. `gh pr` and GraphQL are refused in the cloud.

1. **Catch up with main** (other chats merge often): `git fetch origin main && git log --oneline HEAD..origin/main --stat`.
   If it moved, `git merge origin/main`, check the files you both touched, and run the checks again.
2. **Commit and push** the session branch: a short message saying what the owner will notice, then `git push -u origin <branch>`.
   The privacy hook checks the push. If it stops you, take the private text out. Never skip the hook.
3. **Open a PR into `main`** (or reuse the branch's open one): `gh api repos/keegan-fit8531/budget-app/pulls -f base=main -f head=<branch> -f title=… -f body=…`.
   The body says what changed for the owner and, in one line, what changed in the notes and why. No real figures.
   If the PR was opened as a draft, mark it ready: `gh api -X POST repos/keegan-fit8531/budget-app/pulls/<n>/ccr/ready_for_review`.
4. **Wait for the Checks** in the background (not a foreground sleep), on the PR's head commit:
   ```bash
   until c=$(gh api repos/keegan-fit8531/budget-app/commits/<sha>/check-runs --jq '[.check_runs[]|select(.name=="checks")|.conclusion][0]') && [ -n "$c" ] && [ "$c" != "null" ]; do sleep 20; done; echo "$c"
   ```
   Red ✗ → read the failing step (`gh api repos/keegan-fit8531/budget-app/actions/runs?head_sha=<sha>`), fix, push, wait again.
   Never merge red, and never skip, disable or loosen a test to get green.
5. **Merge**, squashed: `gh api -X PUT repos/keegan-fit8531/budget-app/pulls/<n>/merge -f merge_method=squash`.
   Refused because main moved? Go back to 1.
6. **Check it's published**: `pages.yml` tests again and publishes in 2 to 3 minutes. Confirm its run is green, as the site keeps
   serving the old copy when a deploy fails (a Pages server error: re-run the failed jobs once):
   `gh api 'repos/keegan-fit8531/budget-app/actions/runs?branch=main&per_page=1' --jq '.workflow_runs[0]|{id,name,status,conclusion}'`.
   Then, for a change the owner can see, run `npm run live -- <text new to this change> --wait` in the background
   (which text works: scripts/README.md → **Checking a deploy with live**).
7. **Tell the owner**, in a few lines: what changed for them, that it's live and to refresh (on a phone, close and reopen the app),
   and what you changed in the notes and why (if you shortened a note, what it lost). If you stopped short of live, say where and why.

After merging, bring the session branch up to date with a plain merge and push it: `git fetch origin main && git merge origin/main && git push`.
The squashed copy changes no files, and later PRs from the branch then show only new work. Don't reset the branch to `main`
(`checkout -B`): the remote branch would then need a force push, which Claude Code's auto mode refuses. More work goes on the same branch, in a new PR.
