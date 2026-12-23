import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------------------------
// What a phone needs of every page (ui/DESIGN.md → Size and touch, Coming back to a page). `npm run crawl` measures the
// same in a real browser, on every page and pop-up.
// ---------------------------------------------------------------------------------------------

const pages = Object.entries(import.meta.glob<string>(['/src/**/*.tsx', '!/src/personal/**'], { query: '?raw', import: 'default', eager: true }));
const sheet = Object.keys(import.meta.glob('/src/**/*.css')).map((f) => readFileSync(`.${f}`, 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every CSS rule: what it styles (the last part of each selector, as its tag and classes), its text, and whether it's only for a finger. */
interface Rule { tag: string; classes: string[]; body: string; touch: boolean }
const rules: Rule[] = [];
for (let at = 0, blocks: string[] = []; at < sheet.length;) {
  const next = sheet.slice(at).search(/[{}]/);
  if (next < 0) break;
  const head = sheet.slice(at, at + next).trim();
  at += next + 1;
  if (sheet[at - 1] === '}') { blocks = blocks.slice(0, -1); continue; }
  if (head.startsWith('@')) { blocks = [...blocks, head]; continue; }
  const end = sheet.indexOf('}', at), body = sheet.slice(at, end);
  at = end + 1;
  for (const one of head.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, '').split(',')) {
    const last = one.trim().split(/[\s>+~]+/).pop() ?? '';
    rules.push({ tag: /^[a-z]+/.exec(last)?.[0] ?? '', classes: [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]), body, touch: blocks.some((b) => b.includes('pointer: coarse')) });
  }
}

/** The opening tags of some elements in a page, with their attributes. */
const tags = (text: string, names: string) => [...text.matchAll(new RegExp(`<(${names})\\b((?:=>|"[^"]*"|\`[^\`]*\`|[^>])*?)\\/?>`, 'g'))].map((m) => ({ tag: m[1], attrs: m[2] }));
/** The classes an element always has: a template's choices are left out. */
const classesOf = (attrs: string) => (/className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(attrs)?.slice(1).find((x) => x !== undefined) ?? '').replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean);
const TAP = 44;
/** How tall a rule makes something: 44 for `--tap`. */
const tall = (body: string) => [...body.matchAll(/(?:^|[;\s])(?:min-)?height:\s*([^;]+)/g)].map((m) => (m[1].includes('--tap') && !m[1].includes('- ') ? TAP : /^[\d.]+px/.test(m[1]) ? parseFloat(m[1]) : NaN)).filter((n) => !Number.isNaN(n));

describe('what a phone needs (ui/DESIGN.md)', () => {
  it('a finger gets 44px of everything it can tap: a small button gets the rest around it (popups.css → Touch targets)', () => {
    // A bar's piece, whose name under it does the same; a calendar's cost, as a tap anywhere in its day lists them.
    const OK = ['rule-part', 'wk-chip'];
    const small = pages.flatMap(([f, text]) => tags(text, 'button|a').flatMap(({ tag, attrs }) => {
      const has = classesOf(attrs);
      if (!has.length || has.some((c) => OK.includes(c))) return [];
      const mine = rules.filter((r) => r.classes.length > 0 && r.classes.every((c) => has.includes(c)) && (!r.tag || r.tag === tag));
      const sizes = mine.filter((r) => !r.touch).flatMap((r) => tall(r.body));
      const fine = mine.some((r) => r.touch && tall(r.body).some((n) => n >= TAP)) || (sizes.some((n) => n >= TAP) && !sizes.some((n) => n < TAP));
      return fine ? [] : [`${f}: <${tag} class="${has.join(' ')}">`];
    }));
    expect([...new Set(small)]).toEqual([]);
    // The buttons with no class of their own: a view switch, and rows of a table.
    expect(rules.some((r) => r.touch && r.tag === 'button' && !r.classes.length && tall(r.body).includes(TAP)), '.seg button').toBe(true);
    expect(rules.some((r) => r.touch && r.tag === 'tr' && tall(r.body).includes(TAP)), 'tr[role="button"]').toBe(true);
  });

  it('a box you type in or pick from has 16px text: an iPhone zooms the page in on anything smaller', () => {
    const boxes = 'input|select|textarea|NumberInput|DraftInput', own = new Set(pages.flatMap(([, text]) => tags(text, boxes).flatMap((t) => classesOf(t.attrs))));
    const sized = rules.filter((r) => /^(input|select|textarea)$/.test(r.tag) || r.classes.some((c) => own.has(c)))
      .flatMap((r) => { const size = /font(?:-size)?:\s*([^;]+)/.exec(r.body)?.[1].trim(); return size ? [`${r.tag}${r.classes.map((c) => `.${c}`).join('')}: ${size}`] : []; });
    // base.css clears the browser's own size, then components.css sets it for all three.
    expect(sized.filter((s) => !s.endsWith(': inherit')).sort()).toEqual(['input: var(--fs-lg)', 'select: var(--fs-lg)', 'textarea: var(--fs-lg)']);
    expect(sheet).toMatch(/--fs-lg:\s*16px/);
    expect(pages.filter(([, text]) => tags(text, boxes).some((t) => t.attrs.includes('fontSize'))).map(([f]) => f)).toEqual([]);
  });

  it('what’s open or picked on a page is kept while you look at another (ui/kept.ts → useKept, not useState)', () => {
    // Fine: what's read back from the browser's storage, a pop-up or a form to connect something (they open the same way every time), and the colours (a pick closes them).
    const bad = pages.filter(([f]) => !/(Modal|\/Deposits|\/WeddingCard|\/ColorPicker)\.tsx$/.test(f)).flatMap(([f, text]) => [...text.matchAll(/const \[(\w+), \w+\] = useState([\s\S]*?)\n {2}(?=\S)/g)]
      .filter(([, name, start]) => !/Storage|readTheme/.test(start)
        && new RegExp(`aria-(expanded|pressed|selected)=\\{[^}]*\\b${name}\\b|<(Collapse|ListGroup|DetailsToggle)\\b[^>]*\\bopen=\\{[^}]*\\b${name}\\b|<select\\b(?:=>|[^>])*?\\bvalue=\\{${name}\\}|\\bset\\w+\\(!${name}\\)`).test(text)).map(([, name]) => `${f}: ${name}`));
    expect(bad).toEqual([]);
  });

  it('a title or tip only names an icon or a colour, as its label does: they show on hover, which a phone hasn’t got', () => {
    // SyncPill's is the exact time of what it says ("2h ago").
    const bad = pages.filter(([f]) => f !== '/src/shared/SyncPill.tsx').flatMap(([f, text]) => tags(text, '[a-z][a-z0-9]*')
      .filter(({ attrs }) => /\s(title|data-tip)=/.test(attrs) && !(/aria-label=/.test(attrs) && classesOf(attrs).some((c) => c === 'icon-btn' || c === 'swatch')))
      .map((t) => `${f}: <${t.tag}> ${/(?:title|data-tip)=("[^"]*"|\{.{0,40})/.exec(t.attrs)?.[1]}`));
    expect(bad).toEqual([]);
  });
});
