// The built app in a real browser, for compare.ts and speed.ts: a dist/ folder served from this computer and
// opened as the owner's phone would be (New Zealand time, a fixed day, a budget in its storage). Nothing leaves
// this computer: every other address is blocked. (crawl.mjs and screenshot.mjs use the dev server instead.)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/**
 * Chromium through Playwright: installed in Claude's cloud sessions, not a dependency of the app.
 * `hurry` draws as fast as it can instead of 60 times a second: for reading pages, not for timing them.
 */
export async function launch({ hurry = false } = {}) {
  let playwright;
  try {
    playwright = createRequire(import.meta.url)('playwright');
  } catch {
    console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }
  return playwright.chromium.launch({ args: hurry ? ['--disable-frame-rate-limit'] : [] });
}

/** Serve a built copy of the app. `asked` lists each file it was asked for: its size, and its size zipped (as GitHub Pages sends it). */
export async function serve(dist) {
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`No built app in ${dist}: npm run build`);
  const asked = [];
  const server = createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    const file = join(dist, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(join(dist, '/')) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const body = readFileSync(file);
    asked.push({ file: file.slice(dist.length + 1), bytes: body.length, zipped: gzipSync(body).length });
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, asked, close: () => server.close() };
}

/**
 * Open the app at `route` holding `budget` (its JSON, or null for a blank one), as if it were 9am on `today` in New Zealand.
 * `slow` divides the computer's speed (4 is about a phone). `storage`: other things to have in localStorage.
 */
export async function openApp(browser, { url, budget, today, route = 'planner', width = 400, dark = false, slow = 1, storage = {} }) {
  const ctx = await browser.newContext({
    viewport: { width, height: 900 }, timezoneId: 'Pacific/Auckland', colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  await ctx.addInitScript(({ now, budget, storage }) => {
    // Today is `today`. (Playwright's own clock does this too, but makes every date the app works out several times slower.)
    const Real = Date;
    window.Date = Object.assign(function Date(...a) { return !new.target ? new Real(now).toString() : a.length === 1 ? new Real(a[0]) : a.length ? new Real(...a) : new Real(now); },
      { now: () => now, parse: Real.parse, UTC: Real.UTC, prototype: Real.prototype });
    // When the page was first drawn, counted from the start of opening it.
    const look = () => (document.querySelector('.page-head') ? setTimeout(() => { window.openedAt = performance.now(); }, 0) : requestAnimationFrame(look));
    requestAnimationFrame(look);
    if (sessionStorage.getItem('opened')) return; // a reload keeps what was changed
    sessionStorage.setItem('opened', '1');
    for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    if (!budget) return;
    localStorage.setItem('paydays.budget.v1', budget);
    // A budget with a passcode opens as on a remembered browser (`state/lock.ts`), not on the lock screen.
    const code = JSON.parse(budget).settings?.passcode;
    if (code) localStorage.setItem('paydays.lock.remember', code);
  }, { now: Date.parse(`${today}T09:00:00+${nzOffset(today)}:00`), budget, storage });
  const page = await ctx.newPage();
  if (slow > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.goto(`${url}#/${route}`);
  await page.waitForSelector('.page-head');
  return page;
}

/** Hours New Zealand is ahead of UTC at 9am on a day: 13 in summer, 12 in winter. */
function nzOffset(day) {
  const at = new Date(`${day}T09:00:00+12:00`);
  const hour = Number(new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', hour: 'numeric', hourCycle: 'h23' }).format(at));
  return hour === 9 ? 12 : 13;
}
