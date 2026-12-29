# ui/

The design system: how the app looks, in one place, so every page stays consistent. Nothing here knows about
the budget's rules (it can use `core/` helpers for dates, money and colours).

**Start with `DESIGN.md`**: how a page, a card, a pop-up and Details are put together, and the rules for
words, colour and size. The pieces below are what it's built from.

## Files
- `DESIGN.md`: building a screen: the pieces in their order, and the rules (✓ = checked by `testing/structure.test.ts` or `phone.test.ts`).
- `Card.tsx`: what every card is built from: `CardHead` (mark, name, one line; sync then edit on the right), `EditButton` (the one pencil), `Tiles` and `Tile` (figure tiles).
- `components.tsx`: the shared building blocks: `PageHead` (page header), things that open (`Disclosure`, `Section`, `Collapse`, `DetailsToggle`), `Modal`, every pop-up (Escape closes the top one only; `inline` for a form shown as another pop-up's tab; `dirty`, from `useChanged`: ✕, Escape, Back or a tap outside asks before losing unsaved work), `ModalFoot` (its buttons, always in reach; `error` and a running `total` beside them), `Dot` and `AccIcon` (colour marks), `Chevron`, Reorder (`ReorderToggle`, `MoveButtons`, `useFlip`), `CardColumns`, and `ago` ("5 min ago").
- `kept.ts`: a page as you left it, until the app closes: `useKept(name, start)`, a `useState` that's still there when you come back; `Place` (a page or a card, so two cards' `open` are kept apart; `placed` for a list of cards), `Fresh` (a pop-up: nothing in it is kept). `kept.test.ts`.
- `ColorPicker.tsx`: `ColorPicker`, a colour from the palette (a button that opens the swatches; Escape closes just them).
- `List.tsx`: a list laid out like a bank statement (`DESIGN.md` → A list), inside a `.list`: `ListGroup` (a heading that stays put, a note, its total, folding), `ListRest` (what's finished, folded), `ListLine` (day or mark, name, note, amount; a tap opens its form or shows more), and `Words` (a name and its note, for a row you tick: `.line.pick`).
- `DetailParts.tsx`: `DetailTabs`, a card's Details lists one at a time (a tab with nothing in it is left out).
- `confirm.tsx`: the app's own "Are you sure?", drawn by `ConfirmHost` in `app/App.tsx`: `askDelete(what, changes)` before anything saved is deleted, `askConfirm({ title, text, yes, danger })` for the rest (both resolve true for yes). Never the browser's `confirm()` (a test fails on it).
- `unsaved.ts`: whether a form holds typing that isn't saved: `useChanged` (its `Modal`'s `dirty`), `useUnsaved` (a form with no `Modal` of its own: the pop-up around it asks).
- `useModalFocus.ts`: what `Modal` does with focus, Back, keys and double taps: `useModalFocus` (focus moves in, and goes back on close; a phone's Back closes the top pop-up, through a history entry of its own), `popUpKeys` (Tab stays inside; an Enter that saves and closes doesn't also press the button focus goes back to), `popUpMoved` (the second half of a double tap on Save doesn't press the bottom bar behind it). `useModalFocus.test.ts`.
- `useAboveKeyboard.ts`: keeps a pop-up, its buttons and the box being typed in above an iPhone's keyboard (for `Modal`).
- `NumberInput.tsx`: `NumberInput`, the one box for a number (`whole`: a day, not an amount): coming into it picks out what's there, so typing replaces it.
- `FundRows.tsx`: `FundRows`, a KiwiSaver's funds, each with a box for what it's worth. A fund you have is its name in words, as a phone's box cuts a long one off; only a new one has a box for its name. Typing a balance in (Savings) and checking an upload both use it. `FundRows.test.ts`.
- `DraftInput.tsx`: `DraftInput`, a text box (`number`: a `NumberInput`) that hands over what's typed once (on leaving it, Enter, or when it goes), for a value that's slow to save; Escape puts back what was there. `check` keeps a mistyped value in the box, marked, with why under it.
- `Icon.tsx`: `Icon`, the app's line icons by name.
- `Ring.tsx`: `Ring`, one share of a whole as a ring with a label inside (the Planner's % of pay left); colours passed in as tokens. `Donut.tsx`: `Donut`, a ring of several shares (who paid for a goal, a KiwiSaver's funds): a tap on one says what it is.
- `BarList.tsx`: a ranked list of shares, each with its own thin bar.
- `chart.tsx`: what the charts over time share (Debts, Savings, KiwiSaver): `useWidth`, `useReading` (the point a tap, the mouse or the arrow keys are on) and `ChartTip` (what it says), `axisSteps` and `axisY` (the amounts up an axis, under $0 too), `labelled` (the dates that fit), `stretches` (a line cut where it crosses $0), `GridLines`, `columnPath`, `Crosshair`, `TipRow`. `chart.test.ts`.
- `tapAway.ts`: `useTapAway`, which closes a tip on a tap anywhere else (a phone has no pointer to move away).
- `TabsModal.tsx`: a pop-up with a tab for each thing to change (an account, a debt, a goal).
- `PartsBar.tsx`: `PartsBar`, one bar split into parts (`thin` for envelopes); point, tap or slide along it for a floating tip with the part's name and amount (picked by how far along, 12px above and below count too, so thin parts are easy to hit). The tip is one line: a long label and note run off a phone's card (a payer named as the bank shows them). Use it for any bar of amounts. `keyed` adds a one-line key underneath, adding up parts that share a `key` and leaving out `noKey` ones; it shows only with two or more entries.
- `LogoMark.tsx`: the Paydays logo.
- `ErrorBoundary.tsx`: shows a message instead of a blank screen when a page fails (`failedDownload`: a part of the app loaded later couldn't be: offline, or it didn't come (a weak signal, a newer version live); both offer a reload). `ErrorBoundary.test.ts`.
- `toast.ts`: `showToast`, a short note at the bottom of the screen that goes by itself; a tap on it reaches what's behind. A change to the budget has one already (`state/store.tsx` → `update`).
- `theme.ts`: light, dark or follow the device, kept in this browser only (`readTheme`, `saveTheme`, `applyTheme` sets `data-theme` on `<html>`).
- `styles/`: the stylesheet: tokens, base, shared component classes and page classes (its own README).

## Watch out for
- `PartsBar`: a tap also focuses the part's button, so only keyboard focus (`:focus-visible`) may set or clear the tip, or a tap next to it hides it again. Picture a tip with `npm run screenshot -- … --tap '<part selector>'` (or `--hover`); for a hand-written Playwright check, touch needs `newContext({ hasTouch: true })` and `page.touchscreen.tap(x, y)`.
- A tap closes a `Modal` only if it starts on the backdrop, so selecting text and letting go outside doesn't. A pop-up with its own address (Payday split, `#/accounts/deposits`) passes `history={false}`: two history entries for one pop-up make Back reopen it.
- Back and focus (`useModalFocus.ts`): a pop-up opening as another closes (the Add menu swapped for its form) takes over that one's history entry, the steps back taken for one closed by X are eaten before any pop-up sees them, and one that closes under another (a form under its "Are you sure?") has its entry taken off after.
- Checking Back: on `npm run build` + `npx vite preview` too (React's development double-run hid two such bugs), after the flow one Back should leave the page. In a script, wait 1.5s after a pop-up closes before Back: sooner, its own step back swallows it and the page seems to stay.
- Things that open never nest one of their own kind (a Details inside Details): two of the same read as one list. Accounts' Details tabs are This pay · Next pay · History · Transactions; Debts' are Plans · Payments · Transactions · Payday.
- An iPhone lays its keyboard over the page: `100vh`, `position: fixed` and `window.innerHeight` don't change, only `visualViewport` does (`npm run screenshot -- … --keyboard 300` pretends one). Its number pad has no Enter key, so a form can't rely on one.
- A name never goes in a `.seg`: a long one scrolls the choice out of sight sideways on a phone; that's what `<select>` is for.
- Page headers (`.page-head`): title (`.page-title`), then the page's buttons (`.page-actions`) or view switch, then the pay arrows (`.pay-nav-steps`), always last at the right edge so ‹ › sit in the same place on every page. On a phone the buttons get their own row, in one line. The "Today" / "Next pay" button beside the arrows is always shown, dimmed when you're already there, so nothing moves.
- The line under a page's title starts with `state/period.tsx` → `payName` ("This pay", "Next pay"): Planner, Savings and Insights open on the next pay, Accounts and Debts on this one. A page's adding is the + button; Reorder sits under its cards (`ReorderToggle`). Check by screenshotting each page's header: `npm run screenshot -- '#/debts' --width 400 --dark --only '.page-head'`.
- A `SyncPill` that's current is quiet (grey, no box on a phone) and only stands out once old. Its words ("2h ago") are how a phone sees when a balance came in, so they give way to the card's name only under 360px.
- `useKept` needs a name of its own for each row or card (its id): two with the same one both come back open when only one was. A card with a `key` in `CardColumns` or `placed([...])` has it already.
- A card's summary must fit a phone screen with room to spare (the owner checks on an iPhone, in dark mode).
  Put `DetailsToggle` directly above the `Collapse` it opens, so it stays where it was tapped.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
