# Building a screen: the Paydays design system

Every page is put together from the same few pieces, in the same order, so a new screen looks like the
old ones without anyone deciding again. Values (colours, sizes, spacing, corners) are tokens in
`styles/tokens.css`; the pieces are in this folder. `testing/structure.test.ts` fails on the ones marked ✓.

## A page
`PayNav` (or `DayPicker` for a page that looks at a day) → the page's figures (`.stats`) → its cards →
`ReorderToggle` under the cards. The header's line says which pay ("This pay", "Next pay"). Adding things
is the + button, never a page button (an empty page may offer its own Add).

## A card (an account, a debt, a goal) — `Card.tsx` ✓
1. `CardHead`: colour mark (`AccIcon`), name, one line under it (cut off when it's long: a type and a rate, not a sentence); on the right the `SyncPill`, then one `EditButton`.
2. The card's own figure (`.acct-fig` > `.fig`), with "Allocated this pay" or the like on the right.
3. `Tiles` of two to four `Tile`s: label, figure, a note under ~15 characters.
4. One line per item (envelopes, a bar from `PartsBar.tsx`), plus anything that needs doing.
5. `DetailsToggle`, then the Details: a few sentences explaining the figures, then the lists as
   `DetailTabs`, every row a `DateRow` (`DetailParts.tsx`), 5 rows then "Show more" (`ShortList`).
The edit button opens one pop-up with a tab per thing to change (`.modal-tabs` > `.seg.fill`).

## A pop-up — `components.tsx`, `confirm.tsx` ✓
`Modal` always. Buttons in `ModalFoot`: Delete or Remove on the left, then Cancel, then the main button.
Deleting anything saved asks first, from a list's ✕ too: `askDelete(what, what else that changes)`. Any other
"Are you sure?" is `askConfirm`, never the browser's. A form shown as another pop-up's tab is `inline`.
A form with a Save button passes `dirty={useChanged({ …its fields })}`, or calls `useUnsaved({ … })` when it's drawn
inside another pop-up: Back is a swipe from the phone's edge, so closing it any way but its own buttons asks before
typing is lost.

## Choices and things that open ✓
- Up to four short choices: `.seg`. Names (accounts, debts, goals) or longer lists: `<select>`.
- `Disclosure` (a row that opens), `Section` (a whole card that opens), `DetailsToggle` (a card's foot).
  One may hold another kind, never its own kind. Never a native `<details>`.

## Words
- "pay" for the span between paydays (not period or cycle); "Payday split" for what payday sends where;
  "Expected pay" before a payslip.
- Figures first; a sentence that explains goes behind Details. Short, plain and specific: "next 23 Nov".

## Colour ✓
- Petrol (`--brand`, `--band`) only for primary buttons, the sidebar and payday (the Planner's payday band); ochre (`--accent`) marks payday.
- `--good` / `--bad` (`.pos` / `.neg`) only mean "fine" and "short".
- An account's palette colour (`--pal-*`) is only a small mark beside its name, never a surface.
- Every colour has a dark value; check both themes (`npm run screenshot -- … --dark`).

## Size and touch ✓
- Type: the `--fs-*` scale only (`.xs`, `.small`, `.h1`–`.h3`, `.fig`, `.big`); a new size is a new token.
- Spacing `--s-*`, corners `--r-*`. Touch targets at least `--tap` (44px); small buttons get it on a phone.
- Read on a phone first: 400px wide, dark mode. No sideways scroll.
