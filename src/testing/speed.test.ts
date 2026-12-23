import { Session } from 'node:inspector';
import { gzipSync } from 'node:zlib';
import { build, type Rollup } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autoBalance } from '../engine/rebalance';
import { fullBudget } from './fullBudget';

// ---------------------------------------------------------------------------------------------
// What keeps the app quick on a phone: how much work one change does (every change balances the pays before the
// screen updates), and how much has to arrive before the Planner shows. Counted, never timed, so a slow computer
// can't fail them: `npm run speed` does the timing.
// ---------------------------------------------------------------------------------------------

/** The most calls to the app's functions one change may make: what it makes now, and a twentieth more. */
const MOST_CALLS = 550_000;
/** The most the first download may be, in thousands of bytes, zipped: what it is now, and one more. */
const MOST_KB = 206;

const sum = (m: Map<string, number>) => [...m.values()].reduce((t, n) => t + n, 0);
const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
/** The biggest, for a failure's message. */
const biggest = (m: Map<string, number>, show = (n: number) => n.toLocaleString('en-NZ')) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${show(n)} ${k}`).join('\n  ');

/** How many times each of the app's functions runs while `work` does (exact, and the same on any computer: the JavaScript engine counts them). */
function callsIn(work: () => void): Map<string, number> {
  interface Counted { result: { url: string; functions: { functionName: string; ranges: { count: number }[] }[] }[] }
  const session = new Session();
  session.connect();
  const ask = (method: string, params?: object): unknown => {
    let answer: unknown;
    session.post(method, params, (err, r) => { if (err) throw err; answer = r; });
    return answer;
  };
  ask('Profiler.enable');
  ask('Profiler.startPreciseCoverage', { callCount: true });
  work();
  const { result } = ask('Profiler.takePreciseCoverage') as Counted;
  session.disconnect();
  const calls = new Map<string, number>();
  for (const { url, functions } of result) {
    const file = url.split('/src/')[1];
    if (!file || file.startsWith('testing/')) continue;
    // "get" is how Vitest hands one file's exports to another: there's none in the app itself.
    for (const f of functions) if (f.functionName !== 'get' && f.ranges[0].count) add(calls, `${file} ${f.functionName || '(unnamed)'}`, f.ranges[0].count);
  }
  return calls;
}

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('what keeps the app quick', () => {
  it('one change does no more work than it does now', () => {
    const today = '2026-12-23';
    vi.setSystemTime(`${today}T12:00:00Z`); // the card's plan reads the computer's own date
    const before = autoBalance(fullBudget(), today);
    const next = structuredClone(before);
    next.balances!.food = { amount: 43210, asOf: today };
    const calls = callsIn(() => autoBalance(next, today));
    expect(sum(calls), `One change now makes this many calls. Most by:\n  ${biggest(calls)}\nWork each thing out once a change (engine/README.md → Watch out for). If the app really needs more, raise MOST_CALLS and say so to the owner.\n`).toBeLessThanOrEqual(MOST_CALLS);
  });

  it('the first download is no bigger than it is now', async () => {
    vi.stubEnv('NODE_ENV', 'production'); // or React's much bigger development version goes in
    const { output } = await build({
      logLevel: 'silent', build: { write: false },
      // The owner's own files (git-ignored) aren't in the published app.
      plugins: [{ name: 'without-personal', enforce: 'pre', load: (id) => (id.includes('/src/personal/') ? 'export const migrate = () => {};' : null) }],
    }) as Rollup.RollupOutput;
    const html = output.find((f) => f.fileName === 'index.html') as Rollup.OutputAsset;
    // What the page asks for by itself: its script, any part of the script it lists, and its styles.
    const first = output.filter((f) => f === html || String(html.source).includes(f.fileName));
    const zipped = first.reduce((t, f) => t + gzipSync(f.type === 'chunk' ? f.code : f.source).length, 0) / 1000;
    const parts = new Map<string, number>();
    for (const f of first) if (f.type === 'chunk') for (const [id, m] of Object.entries(f.modules)) add(parts, id.split('node_modules/')[1]?.match(/^(@[^/]+\/)?[^/]+/)?.[0] ?? id.replace(/^.*\/src\//, 'src/').replace(/\/[^/]*$/, '/'), m.renderedLength);
    expect(zipped, `The first download is now this many KB, zipped. Biggest parts (KB, before zipping):\n  ${biggest(parts, (n) => String(Math.round(n / 1000)))}\napp/README.md → Watch out for says what can come later and what can't (a form opened from another). If it all has to be here, raise MOST_KB and say so to the owner.\n`).toBeLessThanOrEqual(MOST_KB);
  }, 120000);
});
