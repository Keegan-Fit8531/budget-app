// Did a change alter anything the app shows? Opens every page and pop-up in two versions of the code, with several
// budgets on several days, and lists each word, figure and box that differs, and each view that looks different.
//   npm run compare                    this working copy against origin/main
//   npm run compare -- HEAD~1          against another commit or branch
//   npm run compare -- --deep          changes the budget too: taps what changes it, fills in and saves every form (slow)
//   npm run compare -- --page savings,debts --budget real --day 2027-01-19     only these (each can be a list)
// No difference is what a speed-up or a tidy-up should show. For a fix, read each one: one you didn't mean is a bug.
// Each budget's first day is walked in full; the rest open every page, section, tab and pop-up (walk.js, `light`).
// The other version is walked once and kept, so a second run takes half as long. Run one at a time: they share a folder.
// What's saved can show the owner's money, so it goes outside the repo (where is printed at the end): read it, never
// paste it into a commit, a PR or code.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { foodGasBudget, heldGemBudget } from '../src/testing/fixtures';
import { fullBudget } from '../src/testing/fullBudget';
import { launch, openApp, serve } from './browser.mjs';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const list = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1].split(',') : undefined; };
const deep = flag('--deep');
const [pages, onlyBudgets, onlyDays] = [list('--page'), list('--budget'), list('--day')];
const against = args[0] ?? 'origin/main';

/** Payday is the 19th: on a Saturday it's the Friday before, on a Sunday the Monday after. */
const DAYS: Record<string, string> = {
  '2026-12-23': 'mid-pay, in a pay with five Fridays',
  '2027-01-01': 'New Year',
  '2027-01-18': 'the day before payday',
  '2027-01-19': 'payday morning',
  '2027-01-20': 'the day after payday',
  '2027-06-18': 'a payday moved from Saturday to Friday',
  '2027-09-20': 'a payday moved from Sunday to Monday',
  '2028-02-29': '29 February',
};
const REAL = resolve('../budget-data/budget.json');
const BUDGETS: Record<string, { json: string | null; days: string[] }> = {
  ...(existsSync(REAL) && { real: { json: readFileSync(REAL, 'utf8'), days: Object.keys(DAYS) } }),
  full: { json: JSON.stringify(fullBudget()), days: Object.keys(DAYS) },
  food: { json: JSON.stringify(foodGasBudget()), days: ['2027-01-19', '2027-09-20'] },
  held: { json: JSON.stringify(heldGemBudget()), days: ['2026-12-23', '2027-01-19'] },
  blank: { json: null, days: ['2026-12-23'] },
};
const PAGES = ['planner', 'accounts', 'debts', 'savings', 'insights', 'settings', 'add'];

interface View { words: string[]; look?: string[] }
type Shown = Record<string, View>;
interface Job { budget: string; day: string }

const jobs: Job[] = Object.entries(BUDGETS)
  .filter(([name]) => !onlyBudgets || onlyBudgets.includes(name))
  .flatMap(([budget, { days }]) => (onlyDays ?? (deep ? days.slice(0, 1) : days)).map((day) => ({ budget, day })));
const titled = (j: Job) => `${j.budget}, ${j.day}`;
const inFull = (j: Job) => deep || j.day === BUDGETS[j.budget].days[0];
if (!jobs.length) { console.error(`Nothing to open. Budgets: ${Object.keys(BUDGETS).join(', ')}.`); process.exit(2); }

const OUT = join(tmpdir(), 'paydays-compare');
const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1e9 }).trim();
const walker = readFileSync('scripts/walk.js', 'utf8');
/** The same walk of the same budgets: another version's kept result only counts for that. */
const inputs = createHash('sha256').update(JSON.stringify([walker, readFileSync('scripts/browser.mjs', 'utf8'), deep, pages, jobs.map((j) => [j, BUDGETS[j.budget].json])])).digest('hex').slice(0, 12);

async function buildFrom(root: string, to: string): Promise<string> {
  await build({ root, logLevel: 'error', build: { outDir: to, emptyOutDir: true, copyPublicDir: false, reportCompressedSize: false } });
  return to;
}
/** Another version's code, taken out of git into a folder of its own (this working copy isn't touched). */
async function buildCommit(sha: string): Promise<string> {
  const dir = join(OUT, sha), src = join(dir, 'code'), to = join(dir, 'dist');
  if (existsSync(join(to, 'index.html'))) return to;
  mkdirSync(src, { recursive: true });
  execFileSync('tar', ['-x', '-C', src], { input: execFileSync('git', ['archive', sha], { maxBuffer: 1e9 }) });
  if (!existsSync(join(src, 'node_modules'))) symlinkSync(resolve('node_modules'), join(src, 'node_modules'));
  return buildFrom(src, to);
}

type Browser = Awaited<ReturnType<typeof launch>>;
async function walkJob(browser: Browser, url: string, j: Job, routes: string[]): Promise<Shown> {
  const page = await openApp(browser, { url, budget: BUDGETS[j.budget].json, today: j.day, dark: true });
  const wrong: string[] = [];
  page.on('pageerror', (e: Error) => wrong.push(e.message.split('\n')[0]));
  const all: Shown = {};
  await page.evaluate(walker);
  for (const p of routes) {
    const run = `walk(${JSON.stringify(p)}, ${JSON.stringify({ deep, light: !inFull(j), ahead: 3 })})`;
    try { Object.assign(all, await page.evaluate(run)); } catch (e) { all[`${p} › the walk stopped`] = { words: [String(e).split('\n')[0]] }; }
  }
  if (wrong.length) all[`errors on ${routes.join(', ')}`] = { words: wrong };
  await page.context().close();
  return all;
}

/** Every job for each version, a few at a time. */
async function walkAll(browser: Browser, dists: string[]): Promise<Record<string, Shown>[]> {
  const apps = await Promise.all(dists.map(serve));
  const found: Record<string, Shown>[] = dists.map(() => ({}));
  // A full walk is shared out page by page, and goes first, so none is left running on its own at the end.
  const routes = pages ?? PAGES;
  const todo = [...jobs].sort((a, b) => Number(inFull(b)) - Number(inFull(a)))
    .flatMap((j) => (inFull(j) ? routes.map((r) => [r]) : [routes]).flatMap((part) => dists.map((_, v) => ({ j, part, v }))));
  const total = todo.length;
  await Promise.all([...Array(Math.max(1, cpus().length))].map(async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const { j, part, v } = next;
      const shown = await walkJob(browser, apps[v].url, j, part);
      Object.assign(found[v][titled(j)] ??= {}, shown);
      process.stderr.write(`\r${total - todo.length} of ${total} `);
    }
  }));
  process.stderr.write('\n');
  apps.forEach((a) => a.close());
  return found;
}

/** The lines that differ, in runs: what went and what came in its place. */
function runs(a: string[], b: string[]): string[] {
  const len = [...Array(a.length + 1)].map(() => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: string[] = [];
  let run: string[] = [];
  const end = () => { if (run.length) out.push(run.join('\n')); run = []; };
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { end(); i++; j++; }
    else if (j >= b.length || (i < a.length && len[i + 1][j] >= len[i][j + 1])) run.push(`  - ${a[i++]}`);
    else run.push(`  + ${b[j++]}`);
  }
  end();
  return out;
}

/** Each difference once, with everywhere it's seen. */
function differences(was: Record<string, Shown>, now: Record<string, Shown>): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const add = (what: string, where: string) => found.set(what, [...(found.get(what) ?? []), where]);
  for (const j of jobs.map(titled)) {
    for (const name of new Set([...Object.keys(was[j]), ...Object.keys(now[j])])) {
      const a = was[j][name], b = now[j][name], where = `${j}: ${name}`;
      if (!a || !b) { add(`${a ? 'No longer there' : 'New'}: ${name}`, where); continue; }
      const words = runs(a.words, b.words);
      words.forEach((w) => add(w, where));
      if (words.length || !a.look || !b.look) continue;
      const at = a.look.findIndex((l, i) => l !== b.look![i]);
      if (at >= 0 || a.look.length !== b.look.length) add(`  The same words, but it looks different, from:\n  - ${a.look[at] ?? 'nothing'}\n  + ${b.look[at < 0 ? a.look.length : at] ?? 'nothing'}`, where);
    }
  }
  return found;
}

const sha = git('rev-parse', '--verify', `${against}^{commit}`);
const kept = join(OUT, sha, `${inputs}.json`);
mkdirSync(join(OUT, sha), { recursive: true });
const [before, after] = await Promise.all([existsSync(kept) ? undefined : buildCommit(sha), buildFrom(resolve('.'), join(OUT, 'now', 'dist'))]);
const browser = await launch({ hurry: true });
const walked = await walkAll(browser, [after, ...(before ? [before] : [])]);
await browser.close();
const now = walked[0];
const was = walked[1] ?? JSON.parse(readFileSync(kept, 'utf8')) as Record<string, Shown>;
if (walked[1]) writeFileSync(kept, JSON.stringify(was));
writeFileSync(join(OUT, 'now', 'shown.json'), JSON.stringify(now));

const found = differences(was, now);
const report = [...found].sort((a, b) => b[1].length - a[1].length)
  .map(([what, places]) => `${places.length} place${places.length === 1 ? '' : 's'}, first ${places[0]}\n${what}\n${places.slice(1).map((p) => `      also ${p}\n`).join('')}`);
writeFileSync(join(OUT, 'now', 'report.txt'), report.join('\n'));
const count = Object.values(now).reduce((t, s) => t + Object.keys(s).length, 0);
console.log(`${count} views of ${jobs.length} budgets and days, against ${against} (${sha.slice(0, 7)}).`);
for (const r of report.slice(0, 25)) console.log(`\n${r.split('\n').filter((l) => !l.startsWith('      also')).slice(0, 14).join('\n')}`);
console.log(found.size ? `\n${found.size} difference${found.size === 1 ? '' : 's'}. All of them, and everywhere each is seen: ${join(OUT, 'now', 'report.txt')}` : 'No difference.');
process.exit(found.size ? 1 : 0);
