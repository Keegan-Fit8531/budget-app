import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------------------------
// Every command the notes tell you to run still runs: each npm script's program is installed and its files
// exist, and so do the scripts the git and Claude Code hooks call. An upgrade can drop a program another
// package used to bring in (Vitest 5 stopped installing vite-node, and `npm run inspect` broke unnoticed):
// add it to devDependencies.
// ---------------------------------------------------------------------------------------------

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string>; devDependencies: Record<string, string> };
const BUILT_IN = new Set(['node', 'npm', 'npx', 'git', 'bash', 'sh', 'echo', 'true']);

/** The program and any repo files in one command ("vite-node scripts/inspect.ts --" → vite-node, scripts/inspect.ts). */
function parts(command: string): { program: string; files: string[] }[] {
  return command.split(/&&|\|\||;/).map((c) => c.trim().split(/\s+/)).filter((w) => w[0])
    .map((w) => ({ program: w[0], files: w.slice(1).filter((x) => /^(?:\.?\/)?(?:scripts|src|\.githooks)\/[\w./-]+$/.test(x)) }));
}

describe('every command in package.json, .githooks/ and .claude/settings.json can run', () => {
  it('each npm script’s program is installed and its files are there', () => {
    const missing = Object.entries(pkg.scripts).flatMap(([name, cmd]) => parts(cmd).flatMap(({ program, files }) => [
      ...(BUILT_IN.has(program) || existsSync(`node_modules/.bin/${program}`) ? [] : [`npm run ${name}: ${program} isn't installed (add it to devDependencies)`]),
      ...files.filter((f) => !existsSync(f)).map((f) => `npm run ${name}: ${f} is missing`),
    ]));
    expect(missing).toEqual([]);
  });

  it('each git hook runs, and the scan it calls is there', () => {
    const hooks = readdirSync('.githooks');
    expect(hooks).toEqual(expect.arrayContaining(['pre-commit', 'commit-msg', 'pre-push', 'run-privacy-scan']));
    for (const h of hooks) expect(statSync(`.githooks/${h}`).mode & 0o111, `.githooks/${h} must be executable (git skips it)`).not.toBe(0);
    expect(pkg.scripts.prepare, 'npm install switches the hooks on').toContain('core.hooksPath .githooks');
    expect(existsSync('scripts/privacy-scan.ts')).toBe(true);
    expect(pkg.devDependencies['vite-node'], 'the hooks run the scan with vite-node').toBeDefined();
  });

  it('each Claude Code hook’s script is there', () => {
    const settings = readFileSync('.claude/settings.json', 'utf8');
    const scripts = [...settings.matchAll(/\$CLAUDE_PROJECT_DIR\/([\w./-]+)/g)].map((m) => m[1]);
    expect(scripts).toEqual(expect.arrayContaining(['scripts/stop-checks.sh', 'scripts/privacy-hook.sh']));
    expect(scripts.filter((s) => !existsSync(s))).toEqual([]);
  });
});
