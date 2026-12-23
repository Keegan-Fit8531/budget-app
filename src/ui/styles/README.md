# ui/styles/

The whole stylesheet, imported once by `src/main.tsx` through `index.css`. Plain CSS, no framework.

## Files
- `index.css`: imports the five files below, in order. Order matters: later files build on earlier ones.
- `tokens.css`: the design tokens: colours (light, dark from the device, and dark chosen in Settings), the palette (`--pal-*`), type sizes, spacing, corner radii, shadows. The design system's rules are written at its top.
- `base.css`: element defaults, text styles, layout helpers (`.row`, `.stack`, `.between`, gaps), and the app shell (sidebar, phone top and bottom bars, the lock screen).
- `components.css`: shared classes: page header and pay nav, cards and card grids, buttons, the segmented control, figures and stats, dots and pills (the sync pill: quiet while current), messages, lists, bars, forms.
- `popups.css`: the rest of the shared classes, straight after `components.css`: pop-ups (`.modal-foot` sticks to the bottom, above the keyboard), tooltips, charts, things that open, toasts, touch targets (on a touch screen, small buttons, links, view switches, table rows and bars get a 44px tap area; swatches grow), Reorder under a page's cards.
- `pages.css`: classes used by one page: account cards, the check pop-ups' questions, the Planner, Savings, Insights, the Add menu.

## Watch out for
- New colours or sizes go in `tokens.css` as tokens (with a dark value too), never as raw values in a class.
- A class used by one page goes in `pages.css` under that page's heading; once two pages use it, move it to `components.css`.
- What sticks as it scrolls sits at `top: var(--stick)`: under the phone's top bar on a page, at a pop-up's edge inside one. It also
  needs `scroll-margin-top: var(--stick)` if anything scrolls to it, or it lands under the bar. In a box with padding, `bottom: 0`
  sticks at the padding, not the edge, and the rows show below it: take the padding off (`.modal-foot`).
- A tap shows at once: a pressed button gets the `--press` overlay (`:active`, `components.css` → Buttons), which works on any
  colour. A `:hover` look goes in `@media (hover: hover)`, or a phone keeps it after a tap (`testing/structure.test.ts`).
- `z-index: 1` on what has a bigger tap area than it draws keeps it over a plain neighbour. Two such areas that overlap: the later one wins, so a gap between them is the fix (`npm run crawl` lists what lost).
- Each file is split into sections by `/* ---------- Name ---------- */` headings. Add new rules to the right section.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).
