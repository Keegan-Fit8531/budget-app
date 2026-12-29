# Building a screen: the Paydays design system

Every page is put together from the same few pieces, in the same order, so a new screen looks like the
old ones without anyone deciding again. Values (colours, sizes, spacing, corners) are tokens in
`styles/tokens.css`; the pieces are in this folder. `testing/structure.test.ts` and `phone.test.ts` fail on the ones marked ✓.

## A page
`PayNav` (or `DayPicker` for a page that looks at a day) → the page's figures (`.stats`) → its cards →
`ReorderToggle` under the cards. The header's line says which pay ("This pay", "Next pay"). Adding things
is the + button, never a page button (an empty page may offer its own Add).

## A card (an account, a debt, a goal) — `Card.tsx` ✓
1. `CardHead`: colour mark (`AccIcon`), name, one line under it (cut off when it's long: a type and a rate, not a sentence); on the right the `SyncPill`, then one `EditButton`.
2. The card's own figure (`.acct-fig` > `.fig`), with "Allocated this pay" or the like on the right, and a goal's ring on its left.
3. `Tiles` of two to four `Tile`s: label, figure, a note under ~15 characters.
4. One line per item (envelopes, a bar from `PartsBar.tsx`), plus anything that needs doing.
5. `DetailsToggle`, then the Details: a few sentences explaining the figures, then the lists as
   `DetailTabs`, each laid out as **A list**, below.
The edit button opens one pop-up with a tab per thing to change (`.modal-tabs` > `.seg.fill`).

## A list — `List.tsx`, `shared/MonthList.tsx` ✓
Every list is laid out like a bank statement, for what you open it to find:
- One line a row, straight on the card: never a box, a badge or an icon each. The day down the left margin, once (`dayMark`),
  or a `Dot`; the name; the amount lined up down the right in cents (`money`), the one thing that stands out. What doesn't
  count, or is done, is `muted`.
- What most rows would repeat goes in their heading, or behind a tap on the row (`more`). A `note` only for what the others don't
  say, red only for "short".
- A tap on a row opens its form. No pencil or ✕ on each row: Delete is in the form.
- What's coming is soonest first, what's happened is latest first, what's finished is folded at the end (`ListRest`).
- `ListGroup` headings (a month, a day, a category) stay put while the rows scroll and say what they come to.
- Over 50 rows it's a `MonthList`: a search box, and months that fold. Never "Show 10 more": it takes 30 taps to go back two months.
- Changing how one is laid out keeps every row and the total: test that where it's sorted (`logic/costList.test.ts`, `logic/planList.test.ts`, `logic/costDates.test.ts`).

## A graph — `Donut.tsx`, `PartsBar.tsx`, `chart.tsx`
- In view as the page opens, never folded away: the owner looks at them.
- What each colour is, is in words beside it (`.key`, or a `Dot` on its row). A line is named where it ends, with its amount.
- A tap reads the share or the month under it, and it stays up until a tap elsewhere: on a phone nothing shows by pointing.
- Start at what's there now and stop where nothing more changes. Red is only for the part under $0.

## A pop-up — `components.tsx`, `confirm.tsx` ✓
`Modal` always. Buttons in `ModalFoot`: Delete or Remove on the left, then Cancel, then the main button. They stay on screen
while the form scrolls, above the keyboard too, so what's wrong (`error`) and what's left to hand out (`total`) are said there.
Deleting anything saved asks first, from a list's ✕ too: `askDelete(what, what else that changes)`. Any other
"Are you sure?" is `askConfirm`, never the browser's. A form shown as another pop-up's tab is `inline`.
A form with a Save button passes `dirty={useChanged({ …its fields })}`, or calls `useUnsaved({ … })` when it's drawn
inside another pop-up: Back is a swipe from the phone's edge, so closing it any way but its own buttons asks before
typing is lost.

## What you type, and saying it's saved ✓
- A number is a `NumberInput`, or a `DraftInput number` that saves as you leave it: typing replaces the old amount. Every box has the
  same look without a class; at the end of a row it's `className="amt"`.
- Every change says it was saved: `update(fn)` shows "Saved". Pass `{ say: 'Gym added' }` where other words say more (added, deleted,
  undone), and `{ say: '' }` only where the page itself shows it.

## Choices and things that open ✓
- Up to four short choices: `.seg`. Names (accounts, debts, goals) or longer lists: `<select>`; one that picks what a card shows is `className="plain"`, words and a chevron with no box.
- `Disclosure` (a row that opens), `Section` (a whole card that opens), `DetailsToggle` (a card's foot).
  One may hold another kind, never its own kind. Never a native `<details>`.
- What's open, picked or searched for on a page is `useKept` (`kept.ts`), not `useState`, so it's as you left it when you come back. A pop-up opens the same way every time.

## Words
- "pay" for the span between paydays (not period or cycle); "Payday split" for what payday sends where;
  "Expected pay" before a payslip.
- Figures first; a sentence that explains goes behind Details. Short, plain and specific: "next 23 Nov".

## Colour ✓
- Petrol (`--brand`, `--band`) only for primary buttons, the sidebar and payday (the Planner's payday band); ochre (`--accent`) marks payday.
- `--good` / `--bad` (`.pos` / `.neg`) only mean "fine" and "short".
- An account's palette colour (`--pal-*`) is only a small mark beside its name, or its share of a graph, never a surface.
- Every colour has a dark value; check both themes (`npm run screenshot -- … --dark`).

## Size and touch ✓
- Type: the `--fs-*` scale only (`.xs`, `.small`, `.h1`–`.h3`, `.fig`, `.big`); a new size is a new token. Three weights: 400, 600 (what
  stands out in a line), 700 (titles and big figures). No capitals for a label.
- A box inside a card is for something you type in or press. Figures, rows and notes sit on the card, split by space or a thin line.
- Spacing `--s-*`, corners `--r-*`.
- A finger gets `--tap` (44px) both ways of everything it can tap: a smaller button keeps its look and gets the rest around it
  (`styles/popups.css` → Touch targets). Leave `--s-2` between small buttons, `--s-4` between two 28px ones, or those areas
  overlap and a tap lands on the wrong one. `npm run crawl` measures it.
- A box you type in or pick from has 16px text (`--fs-lg`, its look by default): an iPhone zooms in on anything smaller.
- Nothing is said only on hover: a tip names an icon. Read on a phone first: 400px wide, dark mode. No sideways scroll.
