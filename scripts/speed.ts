// How long the built app takes at phone speed (4x CPU slowdown): the first download (what it needs before it can draw),
// opening the app, opening each page from the Planner a second later, and one change to the budget (a new balance for the first account, from Save until it shows).
//   npm run build && npm run speed                    the build in dist/, with the real budget and a made-up one
//   npm run speed -- --dist ../other/dist --runs 9    another build, more runs (the middle one counts)
//   npm run speed -- --file full --today 2026-12-23   one budget: full (made up), or the path of a saved one
// Times depend on the computer and what else it's doing: measure two builds one after the other, never against a
// number written down. The download doesn't change from run to run.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fullBudget } from '../src/testing/fullBudget';
import { launch, openApp, serve } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const dist = resolve(opt('--dist') ?? 'dist');
const runs = Number(opt('--runs') ?? 3);
const today = opt('--today') ?? '2026-12-23';
const only = opt('--file');
const REAL = resolve('../budget-data/budget.json');
const files = only ? [only] : [...(existsSync(REAL) ? [REAL] : []), 'full'];

const PAGES = { accounts: 'Accounts', debts: 'Debts', savings: 'Savings', insights: 'Insights', settings: 'Settings' };
const middle = (list: number[]) => Math.round([...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]);

async function measure(file: string): Promise<string> {
  const budget = file === 'full' ? JSON.stringify(fullBudget()) : readFileSync(resolve(file), 'utf8');
  const app = await serve(dist);
  const browser = await launch();
  const times: Record<string, number[]> = {};
  const note = (what: string, ms: number) => (times[what] ??= []).push(ms);
  let download = '';
  const open = async () => {
    app.asked.length = 0;
    const page = await openApp(browser, { url: app.url, budget, today, slow: 4 });
    await page.waitForFunction('window.openedAt');
    const first = [...app.asked]; // the other pages' code follows once this one is drawn
    note('open the app', await page.evaluate('window.openedAt'));
    const kb = (k: 'bytes' | 'zipped') => (first.reduce((t: number, f: Record<string, number>) => t + f[k], 0) / 1000).toFixed(0);
    download ||= `${first.length} files, ${kb('bytes')} KB, ${kb('zipped')} KB zipped`;
    await page.waitForTimeout(1000);
    return page;
  };
  /** Tap `sel`, then wait until `done` (page code) is true and drawn. */
  const tap = (page: Awaited<ReturnType<typeof open>>, sel: string, done: string): Promise<number> => page.evaluate(`(async () => {
    const drawn = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
    const t = performance.now();
    document.querySelector(${JSON.stringify(sel)}).click();
    do await drawn(); while (!(${done}));
    await drawn();
    return performance.now() - t;
  })()`);

  for (let i = 0; i < runs; i++) {
    for (const [route, title] of Object.entries(PAGES)) {
      const page = await open();
      note(`open ${title}`, await tap(page, `a[href="#/${route}"]`, `document.querySelector('.page-head .h1')?.textContent === ${JSON.stringify(title)}`));
      if (route === 'accounts') {
        // Bill check opens by itself when there's something new.
        await page.waitForTimeout(500);
        for (let n = 0; n < 3 && await page.locator('.modal').count(); n++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
        await page.locator('.acct .acct-side .icon-btn').first().click();
        await page.locator('.modal input').first().fill(`${1200 + i}.50`);
        note('save a new balance', await tap(page, '.modal .btn.primary', '!document.querySelector(".modal")'));
      }
      await page.context().close();
    }
  }
  await browser.close();
  app.close();
  const line = ([what, list]: [string, number[]]) => `  ${what.padEnd(20)} ${String(middle(list)).padStart(6)} ms   (${Math.round(Math.min(...list))} to ${Math.round(Math.max(...list))})`;
  return [`\n${file === 'full' ? 'Made-up budget' : file} on ${today}, middle of ${runs} runs at 4x slowdown:`,
    `  ${'first download'.padEnd(20)} ${download}`, ...Object.entries(times).map(line)].join('\n');
}

// Each budget has a browser of its own, so they're measured side by side.
console.log((await Promise.all(files.map(measure))).join('\n'));
