// Is a change live? Looks for some text in the published app's code and stylesheet.
//   npm run live -- parts-tip            once: found or not
//   npm run live -- parts-tip --wait     after merging to main: checks every 10s for up to 8 minutes
// Search for a CSS class you added, or a string built in a .ts file. Text written in JSX is split up when
// built, so a sentence from a page usually isn't found. Case matters: copy the text exactly. Exits 1 if it isn't there (yet).
const SITE = 'https://keegan-fit8531.github.io/budget-app/';
const args = process.argv.slice(2);
const wait = args.includes('--wait');
const text = args.find((a) => !a.startsWith('--'));
if (!text) {
  console.error('Usage: npm run live -- <text to find> [--wait]');
  process.exit(2);
}

const BUILT = /[\w.]+-[\w-]{8}\.(?:js|css)/g; // name-hash.js, as in public/sw.js: a new name whenever what's in it changes
const read = new Map(); // so each is downloaded once
/** The file `text` is in: the ones the published page loads (read fresh, not from a cache), then every one those name (loaded later). */
async function found() {
  const files = new Set((await (await fetch(`${SITE}?t=${Date.now()}`, { cache: 'no-store' })).text()).match(BUILT));
  for (const f of files) {
    if (!read.has(f)) {
      const res = await fetch(`${SITE}assets/${f}`);
      if (!res.ok) continue;
      read.set(f, await res.text());
    }
    if (read.get(f).includes(text)) return f;
    for (const more of read.get(f).match(BUILT) ?? []) files.add(more);
  }
  return undefined;
}

const until = Date.now() + 8 * 60 * 1000;
for (;;) {
  let f;
  try { f = await found(); } catch (e) { console.error(`Couldn't reach ${SITE}: ${e.message}`); }
  if (f) {
    console.log(`Live: "${text}" is in ${f}. Tell the owner to refresh (on a phone, close and reopen the app).`);
    process.exit(0);
  }
  if (!wait || Date.now() > until) {
    console.log(`Not live${wait ? ' after 8 minutes' : ''}: "${text}" isn't in the published app.${wait ? ' Check the Pages run in the repo\'s Actions tab.' : ' Add --wait to keep checking.'}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 10000));
}
