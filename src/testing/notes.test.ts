import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------------------------
// The notes (AGENTS.md and the READMEs) are how an AI, or a person, finds its way around without reading
// the whole app, so they have to stay true and short:
// - every folder in src has a README.md, naming every file and folder in it;
// - every file, function and component a note names is there (rename one, and this says which notes to change);
// - AGENTS.md and each README stay under a size limit. When one fails, cut: shorten the longest lines,
//   drop lists of every export, move a feature's detail to its own folder's README. Don't raise the limit.
// See AGENTS.md → "Keeping the notes short".
// ---------------------------------------------------------------------------------------------

// Paths only (nothing is imported). src/personal is your own data, kept on your computer only.
const files = Object.keys(import.meta.glob(['/src/**/*', '!/src/personal/**']));
// (Vite needs each glob's options written out in place.)
const readmes = import.meta.glob<string>(['/src/**/README.md', '!/src/personal/**'], { query: '?raw', import: 'default', eager: true });
const otherNotes = import.meta.glob<string>('/scripts/README.md', { query: '?raw', import: 'default', eager: true });
const agents = Object.values(import.meta.glob<string>('/AGENTS.md', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
const design = import.meta.glob<string>(['/src/ui/DESIGN.md', '/scripts/real-budget.md'], { query: '?raw', import: 'default', eager: true });
const code = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/personal/**', '/scripts/*', '/public/*.js', '/*.{ts,js,html,json}', '!/package-lock.json'], { query: '?raw', import: 'default', eager: true });

/** Files a note may name that aren't in the repo: the owner's own, one you write to try something, and examples. */
const NOT_HERE = ['budget-data/budget.json', 'src/personal/migrate.ts', 'scripts/_try.ts', 'name.test.ts', 'index-….js'];

/** Every agent reads all of AGENTS.md, so it's the tightest. */
const AGENTS_MAX_CHARS = 14_000;
const AGENTS_MAX_LINE = 260;
/**
 * A README line is one file (what it's for, its main exports) or one gotcha. A folder with more in it gets more room
 * (`README_PER_ENTRY` for each file or folder), so notes grow with the app; each agent still reads only its folders'.
 */
const README_MIN_CHARS = 7_000;
const README_PER_ENTRY = 400;
const README_MAX_LINE = 600;

/** What to do when a note is over its limit: the order matters, so reasons aren't squeezed out of notes. */
const WHEN_OVER = 'Over the limit. In this order: delete whole notes that are wrong, out of date, said twice, or enforced by a test '
  + '(its failure message explains them); move a note most tasks don\'t need down a level (AGENTS.md → a folder README → a comment '
  + 'by the code); split a full folder by purpose, each part with its own README (as features/debts/logic/gem and held); only then '
  + 'tighten wording. Never shorten a note by dropping its reason or example, and raise a limit only if the owner agrees.';

const NEW_README = `add a README.md to each of these folders, like this:
# <folder>/

One or two sentences: what this folder is for and when you'd come here.

## Files
- \`file.ts\`: what it does (key exports).

## Watch out for
- The non-obvious rules and gotchas, each with why (what goes wrong, or one example), and links to related folders.

Keep this README current: update it in the same change when you add, remove, rename or repurpose a file here (see AGENTS.md).`;

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/'));
const folders = new Set<string>();
for (const f of files) for (let d = dirOf(f); d.startsWith('/src'); d = dirOf(d)) folders.add(d);

const longLines = (path: string, text: string, max: number) =>
  text.split('\n').flatMap((l, i) => (l.length > max ? [`${path}:${i + 1} is ${l.length} characters (limit ${max})`] : []));

describe('folder READMEs', () => {
  it('every folder in src has a README.md', () => {
    const missing = [...folders].filter((d) => !readmes[`${d}/README.md`]).sort();
    expect(missing, NEW_README).toEqual([]);
  });

  it('each README names every file and folder in it', () => {
    const unlisted: string[] = [];
    for (const d of folders) {
      const text = readmes[`${d}/README.md`];
      if (!text) continue;
      const here = new Set<string>();
      for (const f of files) {
        if (!f.startsWith(d + '/')) continue;
        const rest = f.slice(d.length + 1);
        here.add(rest.includes('/') ? rest.slice(0, rest.indexOf('/')) + '/' : rest);
      }
      for (const name of here) {
        if (name === 'README.md') continue;
        if (!text.includes(name)) unlisted.push(`${d}/README.md doesn't mention ${name}`);
      }
    }
    expect(unlisted.sort(), 'describe these in their folder README').toEqual([]);
  });
});

describe('notes stay true', () => {
  it('every file, function and component a note names is there', () => {
    // (A glob leaves out this file, and folders starting with a dot.)
    const hidden = ['.claude', '.github'].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => `/${d}/${f}`));
    const paths = [...Object.keys(import.meta.glob(['/**/*', '!/node_modules/**', '!/dist/**', '!/src/personal/**'])), ...hidden,
      '/src/testing/notes.test.ts', ...NOT_HERE.map((f) => `/${f}`)];
    const words = new Set(Object.values(code).flatMap((text) => text.match(/[\w$]+/g) ?? []));
    const gone: string[] = [];
    for (const [path, text] of Object.entries({ '/AGENTS.md': agents, ...readmes, ...otherNotes, ...design })) {
      text.split('\n').forEach((line, i) => {
        for (const [, name] of line.matchAll(/`([^`\s]+\.(?:tsx?|mjs|js|css|md|json|yml))`/g)) {
          const file = name.replace(/^(\.\.?\/)+/, '');
          if (!/[*{<$]/.test(file) && !paths.some((f) => f.endsWith(`/${file}`))) gone.push(`${path}:${i + 1} names ${name}`);
        }
        // Names written like code: thisPay, GoalCard, MOST_KB, with or without ( ).
        for (const [, name] of line.matchAll(/`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`/g)) {
          if (/[a-z][A-Z]|^[A-Z]/.test(name) && !words.has(name)) gone.push(`${path}:${i + 1} names ${name}`);
        }
      });
    }
    expect(gone, 'renamed, moved or deleted: change what these notes say').toEqual([]);
  });
});

describe('notes stay short', () => {
  it('AGENTS.md is under its limits', () => {
    expect(agents.length, 'AGENTS.md is read whole by every agent').toBeGreaterThan(0);
    const over = longLines('AGENTS.md', agents, AGENTS_MAX_LINE);
    if (agents.length > AGENTS_MAX_CHARS) over.push(`AGENTS.md is ${agents.length} characters (limit ${AGENTS_MAX_CHARS})`);
    expect(over, `AGENTS.md routes to the READMEs, it doesn't repeat them. ${WHEN_OVER}`).toEqual([]);
  });

  it('each README is under its limits', () => {
    const over: string[] = [];
    for (const [path, text] of Object.entries({ ...readmes, ...otherNotes })) {
      const dir = dirOf(path);
      // Files and folders directly in it (scripts/ isn't in `files`, so it gets the least).
      const entries = new Set(files.filter((f) => f.startsWith(`${dir}/`) && !f.endsWith('/README.md'))
        .map((f) => f.slice(dir.length + 1).split('/')[0])).size;
      const limit = Math.max(README_MIN_CHARS, 2000 + README_PER_ENTRY * entries);
      over.push(...longLines(path, text, README_MAX_LINE));
      if (text.length > limit) over.push(`${path} is ${text.length} characters (limit ${limit}, from what's in its folder)`);
    }
    expect(over.sort(), `A README line per file, main exports only. ${WHEN_OVER}`).toEqual([]);
  });
});
