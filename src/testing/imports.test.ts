import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------------------------
// Who may import whom (AGENTS.md → "Dependencies point inward"), so a change to a page can't reach into the maths and
// a file can be read and tested without the ones that use it. `import type` is let through (it's gone once the app is
// built), except into ui/, and from a service into core/ or engine/.
// ---------------------------------------------------------------------------------------------

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/personal/**', '!/src/vite-env.d.ts'], { query: '?raw', import: 'default', eager: true });

/** Each part of the app, and the parts it may import code from (and always its own). `logic`: every page's logic/ folder. `screens`: a service's own settings cards and pop-ups. */
const MAY_USE: Record<string, string[]> = {
  core: [],
  engine: ['core', 'logic'],
  logic: ['core', 'engine'],
  ui: ['core'],
  services: ['core', 'engine', 'logic'],
  state: ['core', 'engine', 'logic', 'services', 'ui'],
  screens: ['core', 'engine', 'logic', 'services', 'state', 'ui'],
  shared: ['core', 'engine', 'logic', 'services', 'screens', 'state', 'ui'],
  pages: ['core', 'engine', 'logic', 'services', 'screens', 'state', 'shared', 'ui'],
  app: ['core', 'engine', 'logic', 'services', 'screens', 'state', 'shared', 'ui', 'pages'],
};
function partOf(file: string): string {
  const top = file.split('/')[2];
  if (top === 'main.tsx') return 'app';
  if (top === 'features') return file.includes('/logic/') ? 'logic' : 'pages';
  return top === 'services' && (file.endsWith('.tsx') || file.includes('/ui/')) ? 'screens' : top;
}

/** The app itself. A test may use more (fixtures, a service that fills in its budget), except ui/'s: they need no budget either. */
const files = Object.keys(sources).filter((f) => partOf(f) === 'ui' || !(f.endsWith('.test.ts') || f.startsWith('/src/testing/')));

interface Import { file: string; to: string; typeOnly: boolean; line: number }
/** The app's files `file` imports as it loads (`import … from`, `export … from`, `import '…'`), not ones it loads later. */
function importsOf(file: string): Import[] {
  const text = sources[file];
  return [...text.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)].flatMap((m) => {
    const parts = file.split('/').slice(0, -1);
    for (const s of m[2].split('/')) { if (s === '..') parts.pop(); else if (s !== '.') parts.push(s); }
    const path = parts.join('/');
    const to = [`${path}.ts`, `${path}.tsx`, path].find((f) => f in sources);
    return to ? [{ file, to, typeOnly: !!m[1], line: text.slice(0, m.index + m[0].search(/\S/)).split('\n').length }] : [];
  });
}
const imports = files.flatMap(importsOf);

/**
 * The files that already import each other, round in a loop. In one, what a file sees of another depends on which
 * loads first, and none can be read, tested or moved without the rest. This list only gets shorter.
 */
const LOOPS = [
  ['engine/balances/deposits.ts', 'engine/balances/estimate.ts', 'engine/balances/freeze.ts', 'engine/balances/level.ts', 'engine/balances/outflows.ts',
    'engine/balances/runs.ts', 'engine/balances/topUps.ts', 'engine/billMatch.ts', 'engine/plan.ts', 'features/savings/logic/savings.ts'],
  ['features/debts/logic/amounts.ts', 'features/debts/logic/gem/gem.ts', 'features/debts/logic/payments.ts', 'features/debts/logic/schedule.ts'],
  ['features/savings/GiftModals.tsx', 'features/savings/GoalGifts.tsx'],
  ['services/reader/check/review.ts', 'services/reader/check/statement.ts'],
  ['services/reader/ui/Rundown.tsx', 'services/reader/ui/RundownChecks.tsx'],
];
/** Every group of files that all reach each other through their imports. */
function loops(): string[][] {
  const uses = new Map(files.map((f) => [f, imports.filter((i) => i.file === f && !i.typeOnly).map((i) => i.to)]));
  const reached = new Map(files.map((f) => {
    const seen = new Set<string>(), todo = [...uses.get(f)!];
    for (let g = todo.pop(); g; g = todo.pop()) if (!seen.has(g)) { seen.add(g); todo.push(...uses.get(g)!); }
    return [f, seen];
  }));
  const groups = files.map((f) => files.filter((g) => reached.get(f)!.has(g) && reached.get(g)!.has(f)).map((g) => g.slice('/src/'.length)).sort().join(' '));
  return [...new Set(groups)].map((g) => g.split(' ')).filter((g) => g.length > 1).sort((a, b) => a[0].localeCompare(b[0]));
}

describe('who may import whom (AGENTS.md → Rules the code relies on)', () => {
  it('each part imports only the parts below it: move what both need into the lower one', () => {
    const bad = imports.filter((i) => {
      const from = partOf(i.file), to = partOf(i.to);
      return from !== to && (from === 'ui' || !i.typeOnly) && !MAY_USE[from].includes(to);
    }).map((i) => `${i.file}:${i.line} (${partOf(i.file)}) imports ${i.to} (${partOf(i.to)}): it may use ${MAY_USE[partOf(i.file)].join(', ') || 'only itself'}`);
    expect(bad).toEqual([]);
  });

  it('core/ and engine/ never import a service, not even its types (only core/types.ts borrows one)', () => {
    const bad = imports.filter((i) => /^\/src\/(core|engine)\//.test(i.file) && i.to.startsWith('/src/services/') && !(i.file === '/src/core/types.ts' && i.typeOnly))
      .map((i) => `${i.file}:${i.line} imports ${i.to}: have the caller pass in what it needs`);
    expect(bad).toEqual([]);
  });

  it('no new import loops: move what both files need into one of its own, or pass it in', () => {
    const now = loops();
    const bad = now.flatMap((l) => {
      const was = LOOPS.find((k) => k.some((f) => l.includes(f))) ?? [];
      const joined = l.filter((f) => !was.includes(f));
      return joined.length ? [`${joined.join(' and ')}: in a loop now (${l.join(' → ')})`] : [];
    });
    expect(bad).toEqual([]);
    expect(now, 'a loop is gone or smaller: shorten LOOPS in this test to match').toEqual(LOOPS);
  });

  it('core/, engine/ and every logic/ folder are plain functions, their tests too: no React, no components', () => {
    const plain = Object.keys(sources).filter((f) => ['core', 'engine', 'logic'].includes(partOf(f)));
    const bad = plain.filter((f) => f.endsWith('.tsx') || importsOf(f).some((i) => i.to.endsWith('.tsx')) || /^\s*import[^'"]*['"]react(-dom)?(\/[^'"]*)?['"]/m.test(sources[f]))
      .map((f) => `${f}: keep React in the *.tsx files around it, and only plain functions here`);
    expect(bad).toEqual([]);
  });
});
