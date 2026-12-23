import type { ISODate } from '../../../core/dates';
import { remember } from '../../../core/remember';
import type { Cents, Txn } from '../../../core/types';

// ---------------------------------------------------------------------------------------------
// Where money goes, from the transactions in bank and card exports. Each purchase is put in a
// category by the shop's name (worked out here, on this device), so Insights can show what adds up.
// ---------------------------------------------------------------------------------------------

export type SpendCategory =
  | 'groceries' | 'takeaways' | 'eating-out' | 'gambling' | 'games' | 'shopping' | 'transport' | 'bills'
  | 'health' | 'fees' | 'bnpl' | 'giving' | 'government' | 'transfers' | 'other';

export const CATEGORY_LABEL: Record<SpendCategory, string> = {
  groceries: 'Groceries', takeaways: 'Takeaways and fast food', 'eating-out': 'Cafés and eating out', gambling: 'Lotto and gambling',
  games: 'Games, hobbies and fun', shopping: 'Shopping', transport: 'Transport and car', bills: 'Bills and subscriptions',
  health: 'Health and personal care', fees: 'Fees and interest', bnpl: 'Afterpay and buy now pay later', giving: 'Donations',
  government: 'Government and council', transfers: 'Transfers and payments', other: 'Other',
};

/**
 * Fuel stations by brand (New Zealand). Also how Gas envelopes find fills (`engine/envelopeMatch.ts`), tested on a
 * description with its export code taken off. The majors (Z and Caltex, U-Go, BP, Mobil), the independents (Gull,
 * NPD and their Astra Energy, Waitomo, Allied, GAS, Challenge, Tasman, Fern, McFall, McKeown, RD Petroleum), and
 * any line saying fuel or petroleum. A pending card line is only the brand and the town ("Z Lincoln Rd",
 * "GAS Lincoln"), so a short brand counts at the start of the line.
 */
export const FUEL_SHOPS = new RegExp([
  /z energy|^z\s|\bcaltex\b|\bu-?go\b|\bbp\b|\bmobil\b|\bgull\b|\bnpd\b|astra energy/.source,
  /waitomo|\ballied\b(?!\s*(?:pickfords|press|security|telesis))|gasoline alley|^gas\s|\bchallenge\b|\btasman\b/.source,
  /fern (?:energy|fuels?)|mcfall|mckeown|petroleum|fuel/.source,
].join('|'), 'i');

/**
 * The transaction type an ANZ export or statement puts before the payee, in capitals: "VT SPARK PAY MO" (card),
 * "BP Gem Visa …" (bill payment), "DD", "DC", "AP"… Taken off before a shop is named, or "BP" reads as BP fuel.
 * Only one, and not BP's own stations: in "VT BP CONNECT" and "BP CONNECT" BP is the fuel brand. The bank
 * connection's rows have none ("Bp Connect …").
 */
export const EXPORT_CODE = /^(?:VT|DD|DC|AP|AT|EP|IF|BP(?! (?:CONNECT|2GO|EXPRESS|FUEL|Connect|2go|Express|Fuel)\b)) /;

/** Shop name patterns, in order (the first that matches wins), with a tidy name for the shop. */
export const RULES: [RegExp, SpendCategory, string?][] = [
  [/payment received|thank you|\btfr\b|transfer|internet banking|online banking|automatic payment|\bA\/P\b|direct credit|salary|wages/i, 'transfers'],
  // Money put into an investment or savings fund (Kernel's custodian, Sharesies…) is saved, not spent.
  [/custodial|\bkernel\b|sharesies|simplicity|investnow|\bkiwisaver\b/i, 'transfers'],
  // Paying a card or loan from a bank account: what was bought is counted on the card, not again here.
  [/mastercard|\bvisa\b|\bamex\b|credit card|card repayment|loan repayment/i, 'transfers'],
  [/\binterest\b|\bfees?\b|\bcharges?\b/i, 'fees'],
  [/afterpay/i, 'bnpl', 'Afterpay'], [/laybuy/i, 'bnpl', 'Laybuy'], [/\bzip\b/i, 'bnpl', 'Zip'],
  [/mylotto|lotto/i, 'gambling', 'Lotto'], [/casino|skycity|\bTAB\b|betting|pokies/i, 'gambling'],
  [/uber\s*\*?\s*eats|menulog|delivereasy|doordash/i, 'takeaways', 'Food delivery'],
  [/mcdonald/i, 'takeaways', 'McDonald’s'], [/\bkfc\b/i, 'takeaways', 'KFC'], [/pizza hut|pizza hutt/i, 'takeaways', 'Pizza Hut'],
  [/domino/i, 'takeaways', 'Domino’s'], [/burger king/i, 'takeaways', 'Burger King'], [/subway/i, 'takeaways', 'Subway'],
  [/nando/i, 'takeaways', 'Nando’s'], [/hell pizza/i, 'takeaways', 'Hell Pizza'], [/st pierre/i, 'takeaways', 'St Pierre’s'],
  [/sushi|kebab|noodle|fish ?(&|and|n) ?chips|takeaway|\bpies?\b|carl'?s jr|wendy|taco|popeyes|dumpling/i, 'takeaways'],
  [/caf[eé]|coffee|espresso|restaurant|buffet|bistro|eatery|\bbar\b|brew|pub\b|grill|kitchen|diner|bakery|bubble tea/i, 'eating-out'],
  // A supermarket's fuel station ("Pak N Save Fuel") is fuel, not groceries.
  [/(pak\W*n\W*sav\w*|new world|woolworths|countdown)\W+fuel/i, 'transport', 'Fuel'],
  [/countdown|woolworths/i, 'groceries', 'Woolworths'], [/pak\W*n\W*sav/i, 'groceries', 'Pak’nSave'], [/new world/i, 'groceries', 'New World'],
  [/freshchoice/i, 'groceries', 'FreshChoice'], [/four square/i, 'groceries', 'Four Square'], [/supervalue|super value/i, 'groceries', 'SuperValue'],
  [/supermark|mini ?mart|dairy|butcher|\bmeat\b|fruit|veg|grocer/i, 'groceries'],
  [FUEL_SHOPS, 'transport', 'Fuel'],
  [/at public transport|at hop|uber\s*\*?\s*trip|\bola\b|taxi|parking|car ?park|inpark|wilson|vtnz|\baa\b|supercheap|repco|tyre|bridgestone|panel ?beat|\blime\b|\bbeam\b/i, 'transport'],
  [/amazon prime|netflix|spotify|disney|neon|youtube|apple\.com|google|icloud|spark|one ?nz|vodafone|2degrees|skinny|mercury|genesis|contact energy|electric|insurance/i, 'bills'],
  [/chemist|pharm|doctor|medical|dental|dentist|hair|barber|physio|optometr|gym|fitness|beauty|nail/i, 'health'],
  [/playstation|\bpsn\b|steam|xbox|nintendo|hobby|hobbies|games?\b|escape room|cinema|playground|amusement|bowling/i, 'games'],
  [/red cross|st vincent|spca|salvation|charity|donat|hospice|unicef/i, 'giving'],
  [/internal affai|land information|council|\bird\b|nzta|waka kotahi|police|court/i, 'government'],
  [/kmart|warehouse|farmers|briscoes|spotlight|cotton on|postie|shein|aliexpress|temu|amazon|trade ?me|mitre 10|bunnings|noel leeming|harvey norman|jb hi|pascoes|michael hill|liquor|jewel|paypal|ebay/i, 'shopping'],
];

/** The description without an export's type code ("VT "), card deal notes ("5 Months No Payments No Interest") and extra spaces. */
export function cleanDescription(d: string): string {
  return d.replace(EXPORT_CODE, '').replace(/\s+\d+\s*(months?|mths?)\b.*$/i, '').replace(/\s{2,}/g, ' ').trim();
}

/** A shop's name to group its purchases: the tidy name if known, else its first words without store numbers. */
function shopName(d: string): string {
  const words = cleanDescription(d).replace(/[*#]/g, ' ').split(/\s+/).filter((w) => w && !/\d/.test(w));
  const name = words.slice(0, 2).join(' ') || d;
  // Title case, but short capitals stay as they are ("NZ", "ATM", "BP").
  return name.split(' ').map((w) => (/^[A-Z]{2,3}$/.test(w) ? w : w.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()))).join(' ');
}

/** Categories you've chosen for shops (Insights → tap a category → change a shop's), by shop name in lower case. */
export type ShopCategories = Record<string, SpendCategory>;

/** A description's category and shop. Read only: the rules' answer is kept and shared. */
type Sorted = Readonly<{ category: SpendCategory; shop: string }>;

/** What the rules alone make of a description. */
const byRules = remember((description): Sorted => {
  const d = cleanDescription(description); // so a deal's "No Interest" isn't taken for interest charged
  const [, category, shop] = RULES.find(([re]) => re.test(d)) ?? [undefined, 'other' as const];
  return { category, shop: shop ?? shopName(d) };
});

export function categorize(description: string, mine?: ShopCategories): Sorted {
  const found = byRules(description);
  const chosen = mine?.[found.shop.toLowerCase()];
  return chosen ? { ...found, category: chosen } : found;
}

/**
 * A transaction's category and shop. From the bank connection there's often a tidy shop name and the
 * bank's own category: the shop name is used to group it, and the bank's category when the shop's
 * name alone doesn't say. Your own choice for the shop always wins.
 */
export function categorizeTxn(t: Pick<Txn, 'description' | 'merchant' | 'category'>, mine?: ShopCategories): Sorted {
  const own = categorize(t.description, mine);
  if (!t.merchant && !t.category) return own;
  const shop = t.merchant?.trim() || own.shop;
  const chosen = mine?.[shop.toLowerCase()];
  if (chosen) return { category: chosen, shop };
  let category = t.merchant ? categorize(t.merchant).category : own.category;
  if (category === 'other') category = own.category;
  if (category === 'other' && t.category) category = categorize(t.category).category;
  return { category, shop };
}

export interface CategoryTotal { category: SpendCategory; total: Cents; count: number; shops: { shop: string; total: Cents; count: number }[] }
export interface SpendSummary {
  total: Cents;
  count: number;
  categories: CategoryTotal[];
  /** Purchases under $20: small, but they add up. */
  small: { count: number; total: Cents };
}

/** Spending between `from` and `to` (inclusive): purchases only, not payments, refunds or transfers. */
export function summarize(txns: Txn[], from: ISODate, to: ISODate, mine?: ShopCategories): SpendSummary {
  const map = new Map<SpendCategory, CategoryTotal>();
  let total = 0, count = 0;
  const small = { count: 0, total: 0 };
  for (const t of txns) {
    if (t.amount >= 0 || t.date < from || t.date > to) continue;
    const { category, shop } = categorizeTxn(t, mine);
    if (category === 'transfers') continue;
    const spent = -t.amount;
    total += spent; count++;
    if (spent < 2000) { small.count++; small.total += spent; }
    const c = map.get(category) ?? { category, total: 0, count: 0, shops: [] };
    c.total += spent; c.count++;
    const s = c.shops.find((x) => x.shop === shop);
    if (s) { s.total += spent; s.count++; } else c.shops.push({ shop, total: spent, count: 1 });
    map.set(category, c);
  }
  const categories = [...map.values()].sort((a, b) => b.total - a.total);
  for (const c of categories) c.shops.sort((a, b) => b.total - a.total);
  return { total, count, categories, small };
}

/**
 * The categories used for shops: Gemini's guesses for ones the rules couldn't place, then your own
 * choices over them. A guess of "other" is kept too (so it isn't asked again), and changes nothing.
 */
export function shopMap(b: { shopCategories?: Record<string, string>; shopGuesses?: Record<string, string> }): ShopCategories {
  const guesses = Object.fromEntries(Object.entries(b.shopGuesses ?? {}).filter(([, c]) => c in CATEGORY_LABEL && c !== 'other'));
  return { ...guesses, ...(b.shopCategories ?? {}) } as ShopCategories;
}

export interface UnsortedShop { shop: string; example: string; count: number; total: Cents }

/** Shops whose purchases are still in Other and haven't been guessed yet, biggest spend first. */
export function otherShops(txns: Txn[], b: { shopCategories?: Record<string, string>; shopGuesses?: Record<string, string> }): UnsortedShop[] {
  const map = shopMap(b);
  const out = new Map<string, UnsortedShop>();
  for (const t of txns) {
    if (t.amount >= 0) continue;
    const { category, shop } = categorizeTxn(t, map);
    if (category !== 'other') continue;
    const key = shop.toLowerCase();
    if (b.shopGuesses?.[key] || b.shopCategories?.[key]) continue;
    const s = out.get(key) ?? { shop, example: cleanDescription(t.description).slice(0, 60), count: 0, total: 0 };
    s.count++; s.total += -t.amount;
    out.set(key, s);
  }
  return [...out.values()].sort((x, y) => y.total - x.total);
}
