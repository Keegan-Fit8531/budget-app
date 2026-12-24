// The privacy checks (src/testing/privacyScan.ts) at the moment something could leave this computer.
// Run by git (.githooks/, switched on by `npm install`) and by Claude Code (.claude/settings.json, via
// privacy-hook.sh); by hand: npx vite-node scripts/privacy-scan.ts -- <mode>
//   --staged            before a commit: the lines it adds, and the files it adds
//   --commit-msg <file> the commit's message
//   --push              before a push: every commit going up (git gives them on stdin), lines later deleted included
//   --hook              a Claude Code PreToolUse event on stdin: the command or tool input, and files it sends
//   --why <file:line>   what on that line matched, and as what: prints the value, so only in your own terminal
// Prints where ("file:line (kind)", never the value) and stops the commit, push or command.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { allTerms, commitsText, problems } from '../src/testing/privacyScan';

const mode = process.argv.find((a) => a.startsWith('--') && a !== '--') ?? '';
const stdin = () => { try { return readFileSync(0, 'utf8'); } catch { return ''; } };
const git = (...a: string[]) => { try { return execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }); } catch { return ''; } };

function staged(): string[] {
  const texts: Record<string, string> = {};
  let file = '';
  for (const l of git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff').split('\n')) {
    if (l.startsWith('+++ ')) file = l.replace(/^\+\+\+ (?:b\/)?/, '');
    else if (l.startsWith('+')) texts[file] = `${texts[file] ?? ''}${l.slice(1)}\n`;
  }
  const added = git('diff', '--cached', '--name-only', '--diff-filter=A').split('\n').filter(Boolean);
  return problems(texts, added, (p) => git('show', `:${p}`) || null);
}

function push(): string[] {
  const zero = /^0+$/;
  return stdin().split('\n').filter(Boolean).flatMap((line) => {
    const [, local, , remote] = line.split(' ');
    if (!local || zero.test(local)) return [];
    const range = remote && !zero.test(remote) ? [`${remote}..${local}`] : [local, '--not', '--remotes'];
    const c = commitsText(...range);
    return c ? problems(c.texts, c.added, () => null) : [`can't read the commits going up (${range.join(' ')})`];
  });
}

function hook(): { found: string[]; json: boolean } {
  const event = JSON.parse(stdin() || '{}') as { tool_name?: string; tool_input?: Record<string, unknown> };
  const input = event.tool_input ?? {};
  const text = typeof input.command === 'string' ? input.command : JSON.stringify(input);
  const texts: Record<string, string> = { [event.tool_name ?? 'the command']: text };
  // Files the command sends: gh api -F body=@file, --body-file file, git commit -F file, curl -d @file.
  for (const m of text.matchAll(/(?:=@|\s@|--body-file[ =]|--file[ =]|-F\s+)(["']?)([^\s"'=]+)\1/g)) {
    if (existsSync(m[2])) texts[m[2]] = readFileSync(m[2], 'utf8');
  }
  return { found: problems(texts), json: true };
}

let found: string[] = [];
if (mode === '--staged') found = staged();
else if (mode === '--commit-msg') {
  const f = process.argv[process.argv.indexOf('--commit-msg') + 1];
  found = problems({ 'the commit message': readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n') });
} else if (mode === '--push') found = push();
else if (mode === '--why') {
  // "/src/x.ts:53" as the checks print it (from the repo's root), or any path.
  const [, file, n] = (process.argv[process.argv.indexOf('--why') + 1] ?? '').match(/^(.*):(\d+)$/) ?? [];
  const line = readFileSync(existsSync(file) ? file : file.replace(/^\//, ''), 'utf8').split('\n')[Number(n) - 1] ?? '';
  for (const { kind, re, is } of allTerms()) for (const m of line.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) if (!is || is(m[0])) console.log(`${kind}: ${JSON.stringify(m[0])}`);
  process.exit(0);
}
else if (mode === '--hook') {
  const r = hook();
  if (r.found.length) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
      permissionDecisionReason: `Privacy check: this would send private data or a key to GitHub or another site. Take it out (make it up), then try again:\n${r.found.join('\n')}` } }));
  }
  process.exit(0);
} else {
  console.error('Use --staged, --commit-msg <file>, --push, --hook or --why <file:line> (see the top of this file).');
  process.exit(2);
}

if (found.length) {
  console.error(`Privacy check: stopped. This has private data, a key or a data file (src/testing/privacy.test.ts says what each is).\nTake it out (make it up), then try again:\n${found.join('\n')}`);
  process.exit(1);
}
