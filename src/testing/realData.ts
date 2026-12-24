// ---------------------------------------------------------------------------------------------
// What in the owner's real budget must never be in this repo (it's public): its numbers and references, the
// people in it, the card holder's and the employer's names, shops with their suburb, its payments (a day, an
// amount and who it went to, on one line), and the plan's figures.
// `privacy.test.ts` checks every file against these where the budget is on the machine (../budget-data).
// Read only by tests: nothing here ships in the app.
// ---------------------------------------------------------------------------------------------

import { categorize, RULES } from '../features/insights/logic/spending';

/** `joined`: matched against the text with the separators inside numbers taken out. `is`: whether what `re` found counts. */
export interface PrivateTerm { kind: string; re: RegExp; joined?: boolean; is?: (found: string) => boolean }

/** Names that are also everyday words: a person called Will mustn't fail every "will" (or Math.max). */
const COMMON_WORDS = new Set(['will', 'max', 'mark', 'bill', 'may', 'june', 'april', 'august', 'grace', 'rose', 'page', 'jack', 'frank', 'art', 'ray', 'hope', 'joy', 'sky', 'dawn', 'summer', 'river', 'pay', 'card', 'rent']);
/** Words a pay deposit's description has that aren't the employer. */
const PAY_WORDS = new Set(['salary', 'wages', 'payroll', 'direct', 'credit', 'deposit', 'limited', 'company', 'transfer', 'payment', 'from']);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Where an amount is a shop's or a bank line's, not the plan's (those are too many, and too ordinary, to check). */
const NOT_PLAN = /ransactions|bankPayments|bankMoves|pending|\.history\[|count|months|rate|statementDay|round|version|paydayDay|\.rule\./;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function walk(v: unknown, path: string, onText: (s: string) => void, onNumber: (n: number, path: string) => void): void {
  if (typeof v === 'string') onText(v);
  else if (typeof v === 'number') onNumber(v, path);
  else if (Array.isArray(v)) v.forEach((x) => walk(x, `${path}[]`, onText, onNumber));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      onText(k);
      walk(x, `${path}.${/\d/.test(k) ? '*' : k}`, onText, onNumber);
    }
  }
}

/** Every bank line in the budget. */
const bankLines = (b: Obj): Obj[] => [...Object.values(obj(b.accountTransactions)).flatMap(list), ...list(b.debts).flatMap((d) => list(obj(d).transactions))].map(obj);

/** A day as a test or an export writes it: 2026-11-19 or 19/11/26. */
const DAY = /\b(20\d\d)-(\d\d)-(\d\d)\b|\b(\d{1,2})\/(\d{1,2})\/(?:20)?(\d\d)\b/g;
/** Words in many descriptions, so not a payee. */
const ANY_PAYEE = new Set([...PAY_WORDS, 'debit', 'card', 'number', 'bill', 'shop', 'store', 'visa', 'mastercard']);

/**
 * Whether a line of text has one of the real payments in it: its day, its amount (in cents or dollars) and a word of who
 * it went to. Not a multiple of $5: a made-up $20 to a card on some day is often a real one too.
 */
function realPayment(rows: Obj[]): (line: string) => boolean {
  const on = new Map<string, { amount: RegExp; payee: string[] }[]>();
  for (const r of rows) {
    const a = Math.abs(Number(r.amount)), payee = [...new Set(text(r.description).toLowerCase().match(/[a-z]{4,}/g))].filter((w) => !ANY_PAYEE.has(w));
    if (!a || a % 500 === 0 || !payee.length) continue;
    const dollars = `${Math.floor(a / 100)}${a % 100 ? `\\.${String(a % 100).padStart(2, '0')}` : '(?:\\.00)?'}`;
    on.set(text(r.date), [...(on.get(text(r.date)) ?? []), { amount: new RegExp(`(?<![\\d.])(?:${a}|${dollars})(?!\\d|\\.\\d)`), payee }]);
  }
  return (line) => {
    const days = [...line.matchAll(DAY)].map((m) => (m[1] ? m[0] : `20${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`));
    const rest = line.replace(DAY, ' ').replace(/(\d),(?=\d{3}\b)/g, '$1').toLowerCase();
    return days.some((d) => on.get(d)?.some((p) => p.payee.some((w) => rest.includes(w)) && p.amount.test(rest)));
  };
}

/** A single word as a name is written (Ana, ANA), so code (`ana`) and everyday words don't count. */
const nameWord = (w: string) => `${w[0].toUpperCase()}${w.slice(1).toLowerCase()}|${w.toUpperCase()}`;

/**
 * The patterns, one per kind, for the budget `b` (as saved: any shape) and `extraWords` (the owner's own list:
 * names, places, anything else). Single words need 3+ letters; a shop needs two words of 4+ letters ("tofu kingdom").
 */
export function privateTerms(b: unknown, extraWords: string[] = []): PrivateTerm[] {
  const root = obj(b);
  const refs = new Set<string>();
  const amounts = new Set<number>();
  walk(root, '', (s) => {
    if (/^#[0-9a-f]{3,8}$/i.test(s)) return; // a colour
    // The scrambled passcode (`core/passcode.ts`): its salt and hash are private, its format and rounds aren't.
    s = s.replace(/^pbkdf2\$\d+\$/, '');
    for (const m of s.matchAll(/\d{6,}/g)) refs.add(m[0]);
    for (const m of s.matchAll(/[A-Za-z0-9]{6,}/g)) if (/\d/.test(m[0]) && /[A-Za-z]/.test(m[0])) refs.add(m[0]);
  }, (n, path) => {
    const a = Math.abs(n);
    if (Number.isInteger(n) && a >= 10000 && a % 1000 !== 0 && !NOT_PLAN.test(path)) amounts.add(a);
  });
  for (const r of [...refs]) if (/^20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(r)) refs.delete(r); // a date

  const words = new Set<string>();
  const phrases = new Set<string>();
  const addName = (s: string) => s.split(/[^A-Za-z']+/).filter((w) => w.length >= 3).forEach((w) => words.add(w.toLowerCase()));
  for (const g of list(root.savings).map(obj)) {
    list(g.people).forEach((p) => addName(text(p)));
    addName(text(g.remainderPerson));
    Object.keys(obj(g.personBase)).forEach(addName);
    list(g.gifts).forEach((x) => addName(text(obj(x).person)));
    for (const c of list(g.costs).map(obj)) {
      addName(text(c.paidBy));
      list(c.paidSplit).forEach((p) => addName(text(obj(p).person)));
    }
  }
  const debts = list(root.debts).map(obj);
  debts.filter((d) => d.kind === 'person').forEach((d) => addName(text(d.name).split('·')[0]));

  // Shops, and payments to people (filed as transfers or other), as the budget keeps them: "sam brown", "tofu kingdom".
  const own = new Set([...list(root.accounts), ...list(root.savings), ...debts, ...list(root.groups)].map((x) => text(obj(x).name).toLowerCase()));
  const shops = { ...obj(root.shopGuesses), ...obj(root.shopCategories) };
  for (const [key, category] of Object.entries(shops)) {
    const parts = key.toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.every((w) => /^[a-z][a-z'-]*$/.test(w)) || own.has(key.toLowerCase())) continue;
    const person = category === 'transfers' || category === 'other';
    // A shop the app's own rules already name is a public one ("public transport" of AT Public Transport).
    if (!person && (categorize(key).category !== 'other' || RULES.some(([re]) => re.source.toLowerCase().includes(key.toLowerCase())))) continue;
    if (parts.length === 1 && person && parts[0].length >= 3) words.add(parts[0]);
    else if (parts.length > 1 && (parts.every((w) => w.length >= 4) || (person && parts.every((w) => w.length >= 3)))) phrases.add(parts.join(' '));
  }

  // The card holder: the word after a card's name in its payments ("Gem Visa Smith J"), seen 3 times or more.
  const rows = bankLines(root), lines = rows.map((r) => text(r.description));
  const after = new Map<string, number>();
  for (const d of debts.filter((x) => x.kind === 'card')) {
    const re = new RegExp(`${escape(text(d.name)).replace(/\s+/g, '\\s+')}\\s+([A-Za-z]{3,})`, 'i');
    for (const l of lines) {
      const w = l.match(re)?.[1].toLowerCase();
      if (w) after.set(w, (after.get(w) ?? 0) + 1);
    }
  }
  for (const [w, n] of after) if (n >= 3 && !PAY_WORDS.has(w) && w !== 'card') words.add(w);

  // The employer: the words of money in that's exactly a recorded pay.
  const pays = new Set<unknown>([...Object.values(obj(root.payActuals)), ...Object.values(obj(root.payslips)).map((p) => obj(p).net), obj(root.settings).expectedPay].filter((x) => typeof x === 'number'));
  for (const r of Object.values(obj(root.accountTransactions)).flatMap(list).map(obj)) {
    if (!pays.has(r.amount)) continue;
    for (const w of text(r.description).toLowerCase().split(/[^a-z]+/)) {
      if (w.length >= 5 && !PAY_WORDS.has(w) && !MONTHS.some((m) => m.startsWith(w) || w.startsWith(m))) words.add(w);
    }
  }

  const single = [...words].filter((w) => !COMMON_WORDS.has(w));
  const cents = [...amounts];
  const dollars = cents.map((a) => `${Math.floor(a / 100).toLocaleString('en-NZ').replace(/,/g, ',?')}\\.${String(a % 100).padStart(2, '0')}`);
  const whole = cents.filter((a) => a % 100 === 0).map((a) => (a / 100).toLocaleString('en-NZ').replace(/,/g, ',?'));
  const extra = extraWords.map((w) => w.trim()).filter(Boolean);
  // An account number's body (7+ digits) also found with its dashes or spaces taken out, or inside a longer run.
  const longNumbers = [...refs].filter((r) => /^\d{7,}$/.test(r));
  const terms: [string, string, string][] = [
    ['a number or reference', refs.size ? `(?<![A-Za-z0-9])(?:${[...refs].join('|')})(?![A-Za-z0-9])` : '', 'g'],
    ['a number written another way', longNumbers.length ? `(?:${longNumbers.join('|')})` : '', 'gj'],
    ['a name', single.length ? `\\b(?:${single.map(nameWord).join('|')})\\b` : '', 'g'],
    ['a shop or person', phrases.size ? `\\b(?:${[...phrases].map((p) => escape(p).replace(/ /g, '\\s+')).join('|')})` : '', 'gi'],
    ['an amount', cents.length ? `(?<![\\d.,])(?:${cents.join('|')})(?!\\d|\\.\\d)|(?<![\\d,])(?:${dollars.join('|')})(?!\\d)` : '', 'g'],
    ['an amount', whole.length ? `\\$(?:${whole.join('|')})(?![\\d,]|\\.\\d)` : '', 'g'],
    ['a private word', extra.length ? `\\b(?:${extra.map((w) => escape(w).replace(/\s+/g, '\\s+')).join('|')})\\b` : '', 'gi'],
  ];
  return [
    ...terms.filter(([, source]) => source).map(([kind, source, flags]) => ({ kind, re: new RegExp(source, flags.replace('j', '')), ...(flags.includes('j') ? { joined: true } : {}) })),
    { kind: 'a real payment', re: new RegExp(`^.*(?:${DAY.source}).*$`, 'gm'), is: realPayment(rows) },
  ];
}

/** The text with the separators inside numbers taken out ("12-3456 0654321" → "1234560654321"): same lines. */
const joinDigits = (t: string) => t.replace(/(\d)[ .\-_/]+(?=\d)/g, '$1');

/** Where `terms` match in `files` (path → text), as "file:line (kind)": never the value itself. */
export function findPrivate(files: Record<string, string>, terms: PrivateTerm[]): string[] {
  const found = new Set<string>();
  for (const [file, raw] of Object.entries(files)) {
    // The address the app is published at names its GitHub account: that's public.
    const t = raw.replace(/[\w-]+(?=\.github\.io)|(?<=github\.com\/)[\w-]+/gi, 'owner');
    const j = terms.some((x) => x.joined) ? joinDigits(t) : t;
    const lines = new Set<number>();
    // Plain matches first; a number found only once its separators are gone counts where nothing else did.
    for (const { kind, re, joined, is } of [...terms.filter((x) => !x.joined), ...terms.filter((x) => x.joined)]) {
      const s = joined ? j : t;
      for (const m of s.matchAll(re)) {
        if (is && !is(m[0])) continue;
        const line = s.slice(0, m.index).split('\n').length;
        if (joined && lines.has(line)) continue;
        lines.add(line);
        found.add(`${file}:${line} (${kind})`);
      }
    }
  }
  return [...found];
}
