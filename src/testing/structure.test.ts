import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------------------------
// The folder rules in AGENTS.md ("Rules the code relies on"), checked so they can't drift:
// files stay small enough to read in one go, logic folders stay free of React, ui/ stays generic,
// and core/ only borrows types from the rest of the app. Each failure says what to change.
// ---------------------------------------------------------------------------------------------

/** The most lines a file may have. Past this, split it by its sections. */
const MAX_LINES = 500;
/** What a file should stay under. A new file over it fails; one already over may shrink but never grow. */
const AIM_LINES = 400;
/**
 * A file's size is its lines, or its non-space characters in lines of the code's average density, whichever
 * is more. So joining lines, dropping blank lines or squeezing out spaces never gets a file under a limit:
 * only moving code out does. (The averages across this code: 45 characters a line, 63 in stylesheets.)
 */
const CHARS_PER_LINE = 45;
const CSS_CHARS_PER_LINE = 63;
/**
 * The files already over AIM_LINES, at their size now (counted as above). Split one before adding to it.
 * When one shrinks, lower its number here (or remove it once it's under AIM_LINES): this list only gets shorter.
 */
const OVER_AIM: Record<string, number> = {
  '/src/services/reader/check/check.test.ts': 447,
};

const code = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/personal/**', '!/src/vite-env.d.ts'], { query: '?raw', import: 'default', eager: true });
// Vitest hands back CSS as an empty string, so stylesheets are read from disk to be measured too.
const styles = Object.fromEntries(Object.keys(import.meta.glob('/src/**/*.css')).map((f) => [f, readFileSync(`.${f}`, 'utf8')]));
const sources: Record<string, string> = { ...code, ...styles };
const paths = new Set(Object.keys(sources));

/** Resolve a relative import from `file` to a path under /src (without extension), like Vite does. */
function resolve(file: string, spec: string): string {
  const parts = file.split('/').slice(0, -1);
  for (const s of spec.split('/')) {
    if (s === '..') parts.pop();
    else if (s !== '.') parts.push(s);
  }
  return parts.join('/');
}

interface Import { spec: string; typeOnly: boolean; line: number }
/** Static imports and re-exports (`import … from`, `export … from`, `import '…'`). */
function importsOf(text: string): Import[] {
  const out: Import[] = [];
  const re = /^\s*(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ spec: m[3], typeOnly: !!m[2], line: text.slice(0, m.index).split('\n').length });
  }
  return out;
}
const isTsx = (file: string, spec: string) => spec.startsWith('.') && (spec.endsWith('.tsx') || paths.has(resolve(file, spec) + '.tsx'));
const layerOf = (file: string, spec: string) => (spec.startsWith('.') ? resolve(file, spec).split('/')[2] : undefined);

const pure = (f: string) => f.startsWith('/src/core/') || f.startsWith('/src/engine/') || /\/logic\//.test(f);
/** A file's size in lines: its real lines, or its non-space characters in average lines, whichever is more. */
function sizeInLines(text: string, perLine = CHARS_PER_LINE): number {
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return Math.max(lines, Math.ceil(text.replace(/\s/g, '').length / perLine));
}
const perLine = (f: string) => (f.endsWith('.css') ? CSS_CHARS_PER_LINE : CHARS_PER_LINE);
const sizes = Object.entries(sources).map(([f, text]) => [f, sizeInLines(text, perLine(f))] as const);
const counted = (f: string) => `lines (its lines, or its non-space characters at ${perLine(f)} a line, whichever is more)`;

describe('folder rules (AGENTS.md)', () => {
  it('squashing code onto fewer lines, or squeezing out spaces, makes a file no smaller', () => {
    const line = 'const total = items.reduce((sum, item) => sum + item.amount, 0);\n';
    const code = line.repeat(300);
    const squashed = line.trimEnd().repeat(300).replace(/ /g, '');
    expect(sizeInLines(squashed)).toBe(sizeInLines(code));
    expect(sizeInLines('\n'.repeat(10))).toBe(10);
  });

  it(`no file is longer than ${MAX_LINES} lines`, () => {
    const long = sizes
      .filter(([, n]) => n > MAX_LINES)
      .map(([f, n]) => `${f}: ${n} ${counted(f)} (split it by its sections and update the folder README)`);
    expect(long).toEqual([]);
  });

  it(`a file over ${AIM_LINES} lines doesn't grow`, () => {
    const bad = sizes.flatMap(([f, n]) => {
      if (n <= AIM_LINES) return [];
      const was = OVER_AIM[f];
      if (was === undefined) return [`${f}: ${n} ${counted(f)}, over ${AIM_LINES}. Split it by its sections (calculations into logic/) and update the folder README`];
      if (n > was) return [`${f}: grew from ${was} to ${n} ${counted(f)}. Split it before adding to it (joining lines doesn't help), and update OVER_AIM in this test`];
      return [];
    });
    expect(bad, bad.join('; ')).toEqual([]);
  });

  it('OVER_AIM lists each big file at its size now, so the list only gets shorter', () => {
    const now = new Map(sizes);
    const stale = Object.entries(OVER_AIM).flatMap(([f, was]) => {
      const n = now.get(f);
      if (n === undefined) return [`${f} is gone: remove it from OVER_AIM`];
      if (n <= AIM_LINES) return [`${f} is ${n} lines now, under ${AIM_LINES}: remove it from OVER_AIM`];
      if (n < was) return [`${f} is ${n} lines now: lower its number in OVER_AIM to ${n}`];
      return [];
    });
    expect(stale, stale.join('; ')).toEqual([]);
  });

  it('core/, engine/ and every logic/ folder are plain functions: no React, no components', () => {
    const bad: string[] = [];
    for (const [f, text] of Object.entries(sources)) {
      if (!pure(f) || f.endsWith('.css')) continue;
      if (f.endsWith('.tsx')) bad.push(`${f} is a component file: move it out of this logic folder`);
      for (const i of importsOf(text)) {
        if (/^react(-dom)?(\/|$)/.test(i.spec) || isTsx(f, i.spec)) bad.push(`${f}:${i.line} imports ${i.spec} (keep React in the *.tsx files around it)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('ui/ knows nothing about the budget: it never imports app/, engine/, state/, features/, services/ or shared/', () => {
    const bad: string[] = [];
    for (const [f, text] of Object.entries(sources)) {
      if (!f.startsWith('/src/ui/')) continue;
      for (const i of importsOf(text)) {
        const layer = layerOf(f, i.spec);
        if (layer && ['app', 'engine', 'state', 'features', 'services', 'shared'].includes(layer)) bad.push(`${f}:${i.line} imports ${i.spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('every pop-up is ui/components → Modal: a hand-made backdrop misses Escape and closes mid-edit', () => {
    const bad = Object.entries(code)
      .filter(([f, text]) => f !== '/src/ui/components.tsx' && !f.endsWith('.test.ts') && /modal-back/.test(text))
      .map(([f]) => `${f} draws its own pop-up: use <Modal> (inline for a form shown inside another pop-up)`);
    expect(bad).toEqual([]);
  });

  it('a form with a date box checks it with core/dates → dateError: cleared or half typed, it put up the error screen', () => {
    // The document reader checks its own (services/reader/check/figures.ts → validDate).
    const bad = Object.entries(code)
      .filter(([f, text]) => f.endsWith('.tsx') && !f.startsWith('/src/services/reader/') && /type="date"/.test(text) && !/dateError\(/.test(text))
      .map(([f]) => `${f} has a date box: check it with dateError before Save, and before a preview works with it`);
    expect(bad).toEqual([]);
  });

  it('a value set inside update(…) isn’t read after it: React can run the change later, so use state/store → updateAndGet', () => {
    const bad: string[] = [];
    for (const [f, text] of Object.entries(code)) {
      for (const m of text.matchAll(/(?<![\w.])update\(\(/g)) {
        let end = m.index + 'update'.length, depth = 0;
        do { depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0; end++; } while (depth && end < text.length);
        const inside = text.slice(m.index, end), before = text.slice(0, m.index);
        for (const [, name] of inside.matchAll(/(?<![\w.])([a-z]\w*) = /g)) {
          if (new RegExp(`\\blet ${name}\\b`).test(before) && !new RegExp(`\\b(let|const) ${name}\\b`).test(inside)) bad.push(`${f}:${before.split('\n').length} sets ${name} inside update()`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("asks with ui/confirm → askConfirm, never the browser's confirm(): an installed phone app titles that with the web address", () => {
    const bad = Object.entries(code)
      .filter(([f, text]) => !f.endsWith('.test.ts') && /(?<![\w.])confirm\(/.test(text))
      .map(([f]) => `${f} calls confirm(): use askConfirm({ title, text, yes }) from ui/confirm`);
    expect(bad).toEqual([]);
  });

  it('a class is styled in one stylesheet: a page reusing a shared name (.check-row) restyles it on every page', () => {
    const seen = new Map<string, string>();
    const bad: string[] = [];
    for (const [f, text] of Object.entries(styles)) {
      for (const c of new Set([...text.matchAll(/^\.([a-z][a-z0-9-]*)\s*\{/gm)].map((m) => m[1]))) {
        if (seen.has(c)) bad.push(`.${c} is styled in both ${seen.get(c)} and ${f}: give the page's one its own name`);
        else seen.set(c, f);
      }
    }
    expect(bad).toEqual([]);
  });

  it('a card is built from ui/Card.tsx: CardHead, Tiles, Tile, EditButton (so every card reads alike)', () => {
    const bad = Object.entries(code)
      .filter(([f, text]) => f.endsWith('.tsx') && f !== '/src/ui/Card.tsx' && /className="(acct-head|acct-side|trio)"|<Icon name="edit" size=\{14\}/.test(text))
      .map(([f]) => `${f} builds a card head, a row of tiles or the edit pencil by hand: use CardHead, Tiles + Tile, EditButton from ui/Card`);
    expect(bad).toEqual([]);
  });

  it('colours and type sizes are tokens (ui/styles/tokens.css), never raw values in a page or a shared stylesheet', () => {
    // The only raw colours: the palette and its names, the seed budget, and what isn't drawn by the app
    // (a spreadsheet's header, a QR code's white, a photo's background, the logo's own art).
    const RAW_OK = ['/src/core/colors.ts', '/src/core/seed.ts', '/src/features/settings/logic/export.ts', '/src/services/sync/SyncCard.tsx', '/src/services/reader/prepare.ts', '/src/ui/LogoMark.tsx'];
    const bad = [
      ...Object.entries(code)
        .filter(([f, text]) => !f.endsWith('.test.ts') && !f.startsWith('/src/testing/') && !RAW_OK.includes(f) && /['"`]#[0-9a-fA-F]{3,8}\b/.test(text))
        .map(([f]) => `${f} has a raw colour: use a token (var(--…)) or core/colors`),
      ...Object.entries(code)
        .filter(([f, text]) => f.endsWith('.tsx') && /fontSize: *\d/.test(text))
        .map(([f]) => `${f} sets a font size in px: use a class (.small, .fig …) or a --fs-* token`),
      ...Object.entries(styles)
        .filter(([f, text]) => !f.endsWith('/tokens.css') && /font-size: *\d+(\.\d+)?px/.test(text))
        .map(([f]) => `${f} has a font size in px: add it to the type scale in tokens.css (--fs-*) and use that`),
    ];
    expect(bad).toEqual([]);
  });

  it('a hover look is only for a pointer that hovers: on a phone a tapped button keeps it and looks stuck', () => {
    const bad: string[] = [];
    for (const [f, raw] of Object.entries(styles)) {
      const css = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')); // comments blanked, lines kept
      const hoverOnly: boolean[] = []; // each block now open: is it @media (hover: hover)?
      let from = 0;
      for (let i = 0; i < css.length; i++) {
        if (css[i] === '{') {
          const head = css.slice(from, i);
          if (/:hover/.test(head) && !head.trim().startsWith('@') && !hoverOnly.includes(true)) {
            bad.push(`${f}:${css.slice(0, i).split('\n').length}: put it in @media (hover: hover) { … }, and give a tap an :active look`);
          }
          hoverOnly.push(/^\s*@media[^{]*\(hover: *hover\)/.test(head));
          from = i + 1;
        } else if (css[i] === '}' || css[i] === ';') {
          if (css[i] === '}') hoverOnly.pop();
          from = i + 1;
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('things that open are ui/components → Disclosure, Section or DetailsToggle, never a native <details>', () => {
    const bad = Object.entries(code)
      .filter(([f, text]) => f.endsWith('.tsx') && /<details[\s>]/.test(text))
      .map(([f]) => `${f} uses <details>: use <Disclosure title=…> (it looks and opens like every other one)`);
    expect(bad).toEqual([]);
  });

  it("a pop-up's buttons go in ModalFoot, Cancel before the main button", () => {
    const bad: string[] = [];
    for (const [f, text] of Object.entries(code)) {
      if (!f.endsWith('.tsx') || f === '/src/ui/components.tsx') continue;
      const lines = text.split('\n');
      lines.forEach((l, i) => {
        // The main button straight before Cancel, or a pop-up's Cancel + main button left in a hand-made row.
        if (/className="btn[^"]*primary/.test(l) && /'?>Cancel</.test(lines[i + 1] ?? '')) bad.push(`${f}:${i + 1}: Cancel goes before the main button`);
        if (/className="row end"/.test(l) && />Cancel</.test(lines[i + 1] ?? '') && /className="btn primary/.test(lines[i + 2] ?? '')) bad.push(`${f}:${i + 1}: put a pop-up's buttons in <ModalFoot>`);
      });
    }
    expect(bad).toEqual([]);
  });

  it('a form with a Save button asks before it loses what’s typed (Back is a swipe from the edge of a phone)', () => {
    const bad = Object.entries(sources).filter(([f]) => f.endsWith('.tsx')).flatMap(([f, text]) => text.split(/^(?=(?:export )?(?:default )?function )/m)
      .filter((part) => /<ModalFoot/.test(part) && /btn primary/.test(part) && /<(input|select|textarea)\b/.test(part) && !/\b(useChanged|useUnsaved)\(/.test(part)
        && f !== '/src/services/reader/ui/Rundown.tsx') // its pop-up (UploadFlow.tsx) counts any change to what was read
      .map((part) => `${f}: ${/function (\w+)/.exec(part)?.[1]} needs dirty={useChanged({ …its fields })} on its Modal, or useUnsaved({ … }) if it's drawn inside another pop-up`));
    expect(bad).toEqual([]);
  });

  it('core/ only takes types from the rest of the app, never code', () => {
    const bad: string[] = [];
    for (const [f, text] of Object.entries(sources)) {
      if (!f.startsWith('/src/core/') || f.endsWith('.test.ts')) continue;
      for (const i of importsOf(text)) {
        const layer = layerOf(f, i.spec);
        if (layer && layer !== 'core' && !i.typeOnly) bad.push(`${f}:${i.line} imports code from ${i.spec} (use \`import type\`, or move the code)`);
      }
    }
    expect(bad).toEqual([]);
  });
});
