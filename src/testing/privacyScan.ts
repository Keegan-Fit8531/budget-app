// ---------------------------------------------------------------------------------------------
// The privacy checks' reading side: which files and commits to check, and the patterns to check them for.
// Used by privacy.test.ts (every file, and the branch's commits), and by scripts/privacy-scan.ts, which git
// (.githooks/: before a commit and a push) and Claude Code (.claude/settings.json: before a command that
// sends text to GitHub) run. Nothing here ships in the app.
// ---------------------------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { badFiles, LEAK_TERMS } from './leaks';
import { findPrivate, privateTerms, type PrivateTerm } from './realData';

/** The owner's budget and own word list, next to the repo where they're on this machine (not on GitHub). */
export const REAL = '../budget-data/budget.json';
export const WORDS = '../budget-data/private-words.txt';

function git(...args: string[]): string | null {
  try { return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}

/** The patterns to check for: the generic ones (keys, emails, phones), and the real budget's when it's here. */
export function allTerms(): PrivateTerm[] {
  if (!existsSync(REAL)) return LEAK_TERMS;
  const words = existsSync(WORDS) ? readFileSync(WORDS, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  return [...privateTerms(JSON.parse(readFileSync(REAL, 'utf8')), words), ...LEAK_TERMS];
}

const BINARY = /\.(?:png|ico|woff2?|gz|wasm|traineddata)$/i;
/** A file's text, or null for a binary, a folder or one that's gone. */
export function readText(path: string): string | null {
  try { return !BINARY.test(path) && statSync(path).isFile() && statSync(path).size < 5_000_000 ? readFileSync(path, 'utf8') : null; } catch { return null; }
}

/** Every file a commit would take in (tracked and new, not ignored): its path. */
export function repoPaths(): string[] {
  return (git('ls-files', '-co', '--exclude-standard') ?? '').split('\n').filter((p) => p && existsSync(p));
}

/** Every file's text by path (the lock file left out: only package names and hashes). */
export function repoFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of repoPaths()) {
    const t = p === 'package-lock.json' ? null : readText(p);
    if (t !== null) out[p] = t;
  }
  return out;
}

/**
 * What a range of commits ("origin/main..HEAD") puts in git for good: each message, the lines each one adds
 * (a line deleted by a later commit stays in history) and the files each one adds. Null when the range can't
 * be read (no origin/main, as in GitHub's shallow checkout).
 */
export function commitsText(...range: string[]): { texts: Record<string, string>; added: string[] } | null {
  const log = git('log', '-p', '-U0', '--no-color', '--no-ext-diff', '--format=%x00%h%n%B%x00', ...range);
  if (log === null) return null;
  const texts: Record<string, string> = {};
  const parts = log.split('\0');
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const [sha, ...message] = parts[i].split('\n');
    texts[`commit ${sha}: its message`] = message.join('\n');
    let file = '';
    for (const l of parts[i + 1].split('\n')) {
      if (l.startsWith('+++ ')) file = l.replace(/^\+\+\+ (?:b\/)?/, '');
      else if (l.startsWith('+')) texts[`commit ${sha}: ${file}`] = `${texts[`commit ${sha}: ${file}`] ?? ''}${l.slice(1)}\n`;
    }
  }
  const added = (git('log', '--format=', '--name-only', '--diff-filter=A', ...range) ?? '').split('\n').filter(Boolean);
  return { texts, added: [...new Set(added)] };
}

/** Everything wrong with some texts and file names, as lines to show ("file:line (kind)"); empty when clean. */
export function problems(texts: Record<string, string>, paths: string[] = [], read: (p: string) => string | null = readText, terms = allTerms()): string[] {
  // The GitHub account the repo belongs to is public (in its address and GitHub's merge messages), so it's not checked.
  const owner = /github\.com[/:]([\w-]+)\//.exec(git('remote', 'get-url', 'origin') ?? '')?.[1];
  const shown = owner ? Object.fromEntries(Object.entries(texts).map(([k, t]) => [k, t.replace(new RegExp(owner, 'gi'), 'owner')])) : texts;
  return [...badFiles(paths, read), ...findPrivate(shown, terms)];
}
