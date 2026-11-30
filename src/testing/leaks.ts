// ---------------------------------------------------------------------------------------------
// What must never be in this repo (it's public) whoever's it is: keys and tokens, email addresses, phone numbers,
// and files that are data rather than code (bank exports, statements, photos, a saved budget). Unlike
// `realData.ts` these need no budget to compare against, so they run on GitHub too. Read only by the privacy
// checks (`privacyScan.ts`): nothing here ships in the app.
// ---------------------------------------------------------------------------------------------

import type { PrivateTerm } from './realData';

/** Text that is a key, a token or a way to reach someone. Made-up ones in tests are too short to match. */
export const LEAK_TERMS: PrivateTerm[] = [
  { kind: 'a GitHub token', re: /github_pat_[A-Za-z0-9_]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}/g },
  { kind: 'a Google (Gemini) key', re: /AIza[0-9A-Za-z_-]{30,}/g },
  { kind: 'a bank connection (Akahu) token', re: /\b(?:app|user)_token_[A-Za-z0-9]{16,}/g },
  { kind: 'a signed token (a Supabase key or a login)', re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { kind: 'a secret key', re: /\bsb_secret_[A-Za-z0-9_-]{16,}|\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  // Any address but the made-up and no-reply ones: example.com, GitHub's and Anthropic's no-reply addresses.
  {
    kind: 'an email address',
    re: /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b|users\.noreply\.github\.com\b)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b(?<!\bnoreply@anthropic\.com)/g,
  },
  // NZ mobiles (021, then 7 digits; or +64 21 …) and landlines written with spaces or dashes (09, then 7 digits).
  { kind: 'a phone number', re: /(?<![\d+])(?:\+64[ -]?|0)2[0-9][ -]?\d{3}[ -]?\d{3,4}(?!\d)|(?<![\d+])(?:\+64[ -]?|0)[3-79][ -]\d{3}[ -]\d{4}(?!\d)/g },
];

/** Settings files that are JSON; any other JSON file is data. */
const CONFIG_JSON = /^(?:package(?:-lock)?\.json|tsconfig(?:\.[a-z]+)?\.json|\.claude\/settings\.json|\.vscode\/extensions\.json)$/;
/** Files that are documents, exports or pictures, never code. */
const DATA_FILE = /\.(?:csv|tsv|ofx|qif|qfx|qbo|pdf|xlsx?|numbers|docx?|txt|heic|jpe?g|webp|gif|bmp|tiff?|mov|mp4|zip|gz|7z|sqlite|db)$/i;

/**
 * Why each of `paths` can't be in the repo (empty when all are fine): a document, export or photo; an image
 * outside public/ (the app's icons); a data file (JSON that isn't settings, a saved budget); an .env file;
 * the owner's own folder. `read` gives a file's text, to spot a saved budget under any name.
 */
export function badFiles(paths: string[], read: (path: string) => string | null): string[] {
  const out: string[] = [];
  for (const p of paths) {
    const name = p.replace(/^\//, '');
    const why = /(^|\/)src\/(?:lib\/)?personal\//.test(name) ? 'the owner’s own folder (git-ignored)'
      : /(^|\/)\.env(?!\.example$)(\.|$)/.test(name) ? 'an .env file (keys)'
      : DATA_FILE.test(name) ? 'a document, bank export or photo'
      : /\.(?:png|svg|ico)$/i.test(name) && !/^public\/[^/]+$/.test(name) ? 'an image outside public/ (a screenshot?)'
      : /\.json$/i.test(name) && !CONFIG_JSON.test(name) ? 'a data file (JSON that isn’t settings)'
      : null;
    if (why) { out.push(`${name}: ${why}`); continue; }
    if (/\.(?:png|svg|ico|woff2?)$/i.test(name)) continue;
    const t = read(name);
    if (t && /"accountTransactions"\s*:/.test(t) && /"version"\s*:\s*1\b/.test(t)) out.push(`${name}: a saved budget`);
  }
  return out;
}
