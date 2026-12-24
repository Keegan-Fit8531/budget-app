// Runs inside the app's page (compare.ts puts it there). `walk(page)` opens everything a page can open: every section,
// tab, view, list choice and pop-up (and theirs), and writes down each word, figure and box shown, and where it sits.
// What changes the budget is left alone (CHANGES). With `deep` it's used too, once in each place, and each kind of form
// is filled in and saved: what that showed and changed in the saved budget is noted, then the budget is put back.
// `light` opens every section, tab and pop-up, but doesn't try what's inside the pop-ups or each choice in a list, and
// opens a form twice, not for every row that has one (it shows what's saved, which is the same on any day).
(() => {
  const KEY = 'paydays.budget.v1';
  /** Never tapped: what leaves the app (files, other services), and what only shuts things. */
  const LEAVE = /^(Close|Cancel|Later|Not now|Dismiss|Move .* (up|down)|Reload|Download|Export|Sync|Connect|Disconnect|Restore|Upload|Refresh|Review|Sort them|Test|Read )/i;
  /** Changes the budget straight away, by its words or by where it is. (One missing from here is still put back, but slows the walk.) */
  const CHANGES = new RegExp('^(Save|Delete|Remove|Undo|Done|Apply|Reset|Back to|Archive|Bring back|Record|Spend$|Take out|Received|Add$|Add group|Account$|Use |Put |Leave the balance|Turn off|'
    + 'Not paying|No more|Balance this pay|Re-balance|It.s been|Friday before|Monday after|Pay lands in|Change payday|Pay exactly|Send what|Round when|Start over|Forget|Remember|\\d+/\\d+/\\d+|Custom$)', 'i');
  const CHANGES_AT = '.acc-section .seg button, .acc-section select, .group-row select, .swatch, .ask-row button, .ask-row select, .spend-shops select';
  /** The last answer to "What was it for?": the buttons beside it are answers too. */
  const ANSWERS = /^(Something else|No, just moving money)$/;
  /** Asks something first, opens an editor, or only picks what's shown (the savings projection), though it's in one of those places. */
  const ASKS = /^(Change$|Change its date|Yes, .*(shared|more to send)|No, .* (paid|will pay) it|Which goal$|\d years?$)/;
  /** Arrows, and the way back. */
  const BACK = { 'Next pay period': 'Previous pay period', 'Previous pay period': 'Next pay period', 'Next pay': 'Previous pay', 'Previous pay': 'Next pay', 'Next day': 'Previous day', 'Previous day': 'Next day' };
  const THINGS = 'button, summary, select, input[type=checkbox], input[type=radio], tr[role=button]';
  /** More taps than this in one page or pop-up is a list growing under the finger. */
  const MOST = 400;

  // Fades and slides off, and what follows them at once: a view is noted as it ends up, not part way there.
  document.head.appendChild(document.createElement('style')).textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  const later = window.setTimeout.bind(window);
  window.setTimeout = (f, ms = 0, ...rest) => later(f, ms < 1000 ? 0 : ms, ...rest);
  // Going away and back has to show a page as it first opens, so what the app keeps for then ("/accounts/rent/open", ui/kept.ts) isn't kept here.
  const keep = Map.prototype.set;
  Map.prototype.set = function (k, v) { return typeof k === 'string' && k[0] === '/' ? this : keep.call(this, k, v); };
  // New things get the same ids in every walk, and a passcode the same scrambling.
  let ids = 0;
  crypto.randomUUID = () => `new-${String(++ids).padStart(4, '0')}`;
  crypto.getRandomValues = (a) => a.fill(7);

  let views, kinds, used, deep, light, stirs = 0;
  new MutationObserver((l) => { stirs += l.length; }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  const frame = () => new Promise((ok) => requestAnimationFrame(() => later(ok, 0)));
  /** Wait for three frames in which nothing on the page changes: a chart draws again a frame or two after it first shows, once it knows its width. */
  const settle = async () => { for (let i = 0, still = 0, was = stirs; i < 200 && still < 3; i++) { await frame(); still = was === stirs && document.querySelector('.page-head') ? still + 1 : 0; was = stirs; } };
  /** The same, and for what the app reads from the browser's database first: the saved copies, which can change the budget again. */
  const settleAll = async () => { await settle(); await new Promise((ok) => later(ok, 60)); await settle(); };

  const modals = () => [...document.querySelectorAll('.modal-back:not(.inline) > .modal')];
  const main = () => document.querySelector('.main');
  const shown = (el) => el.getClientRects().length > 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden';
  const tidy = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const noFigures = (s) => s.replace(/[$−-]*\d[\d,.]*/g, '#');

  // ---------- Writing down what's shown ----------

  /** Every word, figure, label, tip and box value in `root`, a line for each block, in reading order. */
  function words(root) {
    const out = [];
    let line = '';
    const flush = () => { if (tidy(line)) out.push(tidy(line)); line = ''; };
    const visit = (el) => {
      if (el.nodeType === 3) { line += el.data; return; }
      if (el.nodeType !== 1 || el.hasAttribute('inert')) return;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return;
      const block = !s.display.startsWith('inline');
      if (block) flush();
      for (const a of ['aria-label', 'title', 'data-tip', 'href', 'placeholder']) if (el.getAttribute(a)) line += ` ⟨${el.getAttribute(a)}⟩ `;
      if (el.tagName === 'SELECT') line += ` ⟦${[...el.options].map((o) => (o.selected ? `*${tidy(o.text)}` : tidy(o.text))).join(' | ')}⟧`;
      else if (el.type === 'checkbox' || el.type === 'radio') line += el.checked ? ' ⟦x⟧ ' : ' ⟦ ⟧ ';
      else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') line += ` ⟦${el.value}⟧ `;
      else el.childNodes.forEach(visit);
      for (const a of ['aria-pressed', 'aria-selected', 'aria-current']) if (/^(true|page)$/.test(el.getAttribute(a))) line += ' ⟨chosen⟩ ';
      if (el.disabled) line += ' ⟨off⟩ ';
      if (block) flush();
    };
    visit(root);
    flush();
    return out;
  }

  const DRAWN = ['d', 'points', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'stroke-dasharray', 'transform'];
  /** Where each thing in `root` sits, its size, colours and type, and a drawing's lines: a change of layout shows here. */
  function look(root) {
    const at = root.getBoundingClientRect();
    // (A hair more, so a size halfway between two steps, like an icon's 8.75, always rounds the same way, even 30,000px down a list.)
    const n = (x) => Math.round(x * 2 + 0.03) / 2;
    return [...root.querySelectorAll('*')].filter(shown).map((el) => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      const drawn = el.namespaceURI?.endsWith('svg') ? DRAWN.flatMap((a) => (el.getAttribute(a) ? [`${a}=${el.getAttribute(a)}`] : [])) : [];
      const name = String(el.className?.baseVal ?? el.className).trim().replace(/\s+/g, '.');
      // (Something pinned to the screen sits wherever the page was scrolled to.)
      return [`${el.tagName.toLowerCase()}.${name}`, el.closest('.mobile-top, .modal-tabs, .list-head') ? '' : `${n(r.x - at.x)},${n(r.y - at.y)}`, `${n(r.width)}x${n(r.height)}`,
        s.color, s.backgroundColor, s.borderTopWidth !== '0px' ? s.borderTopColor : '', s.fontSize, s.fontWeight, s.opacity, s.fill !== 'rgb(0, 0, 0)' ? s.fill : '', s.stroke !== 'none' ? s.stroke : '', ...drawn].filter(Boolean).join(' ');
    });
  }

  /** The lines of `now` that weren't in `was` (nothing new: the ones that went). */
  function fresh(was, now) {
    const left = new Map();
    for (const l of was) left.set(l, (left.get(l) ?? 0) + 1);
    const more = now.filter((l) => { const n = left.get(l) ?? 0; if (n) left.set(l, n - 1); return !n; });
    return more.length ? more : [...left].flatMap(([l, n]) => (n ? [`gone: ${l}`] : []));
  }

  /** Note a view: all of it, or with `was` only what's new since then. Returns all its lines, to compare the next with. */
  function note(name, root, was, withLook = !was) {
    const now = words(root);
    const lines = was ? fresh(was, now) : now;
    if (!lines.length) return now;
    let id = name;
    for (let n = 2; views[id]; n++) id = `${name} (${n})`;
    views[id] = { words: lines, ...(withLook && { look: look(root) }) };
    return now;
  }

  /** What's different in the saved budget, field by field, and what the app said about it. */
  function changes(before, after) {
    const out = [...document.querySelectorAll('.toast')].map((t) => `says: ${tidy(t.innerText)}`);
    const visit = (a, b, path) => {
      // (`split-morning-…` is added by a second save, a moment after the first change of a day: state/store.tsx.)
      if (a === b || path === 'updatedAt' || (path.startsWith('flags.') && /^split-morning/.test(b))) return;
      if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) visit(a[k], b[k], path ? `${path}.${k}` : k);
      else out.push(`saved: ${path}: ${JSON.stringify(a) ?? 'none'} → ${JSON.stringify(b) ?? 'none'}`);
    };
    visit(JSON.parse(before), JSON.parse(after), '');
    return out;
  }

  // ---------- Finding and tapping things ----------

  function label(el) {
    const box = /^(SELECT|INPUT)$/.test(el.tagName) && el.closest('label');
    const own = box ? [...box.childNodes].map((n) => (n === el || (n.nodeType === 1 && n.contains(el)) ? '' : n.textContent)).join(' ') : el.innerText;
    return tidy(el.getAttribute('aria-label') || own || el.title || el.dataset.tip || el.tagName).slice(0, 70);
  }
  /** The card or section something is in, by its heading. */
  function heading(el, root) {
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
      const h = p.matches('.acct, .card, section, .acc-section, .acc-card') && p.querySelector('.h2, h2, h3, b');
      if (h && !h.contains(el)) return tidy(h.innerText).slice(0, 40);
    }
    return '';
  }
  /** A list (ui/List.tsx) has a row for every payment and a heading for every month, which all open alike: use the first closed one of each. */
  const picks = new WeakMap();
  function oneOfMany(el) {
    const list = el.matches('.line[aria-expanded], button.list-head') && el.closest('.list');
    if (!list) return true;
    if (!picks.has(list)) picks.set(list, {});
    const picked = picks.get(list), kind = el.classList[0];
    if (!picked[kind]?.isConnected) picked[kind] = closed(el) ? el : undefined;
    return picked[kind] === el;
  }
  /** Everything in `root` a finger can use, each with a name that stays the same when its figures change. */
  function things(root) {
    if (!root) return [];
    const count = new Map();
    return [...root.querySelectorAll(THINGS)].filter((el) => shown(el) && !el.disabled && !el.closest('.parts-bar') && oneOfMany(el)).map((el) => {
      const text = label(el);
      const name = noFigures([heading(el, root), text].filter(Boolean).join(': '));
      const n = (count.get(name) ?? 0) + 1;
      count.set(name, n);
      return { el, name: n > 1 ? `${name} (${n})` : name, label: text, kind: `${el.tagName}.${el.className}:${noFigures(text).split(' ').slice(0, 2).join(' ')}` };
    });
  }
  const isTab = (el) => el.getAttribute('role') === 'tab';
  const closed = (el) => el.getAttribute('aria-expanded') === 'false';
  /** Would change the budget straight away. */
  const changer = (t) => !ASKS.test(t.label) && (CHANGES.test(t.label) || t.el.matches(CHANGES_AT) || [...t.el.parentElement.children].some((x) => ANSWERS.test(tidy(x.innerText))));
  const skip = (t, path) => LEAVE.test(t.label) || (light && t.el.matches('select, input')) || used.has(`${path}|${t.kind}`) || (!deep && changer(t));

  async function tapOn(el) { el.scrollIntoView({ block: 'nearest' }); el.focus({ preventScroll: true }); el.click(); await settle(); }
  function set(el, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }

  /** Shut pop-ups until `keep` are left, throwing away what was typed. */
  async function shut(keep) {
    for (let i = 0; i < 12 && modals().length > keep; i++) {
      const top = modals()[modals().length - 1];
      const discard = top.matches('.confirm') && [...top.querySelectorAll('button')].find((b) => tidy(b.innerText) === 'Discard');
      if (discard) discard.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
    }
    // Each pop-up's own entry in the browser's history comes off a moment later: the next one mustn't open before it has.
    for (let i = 0; i < 400 && !!history.state?.paydaysModal !== modals().length > 0; i++) await frame();
  }

  // ---------- Walking ----------

  let kept = {}, saved = '', home = '';
  async function goTo(hash) {
    await shut(0); location.hash = hash; await settle();
    if (hash === '#/settings') await settleAll();
    await shut(0);
  }
  const away = () => goTo(home === '#/debts' ? '#/settings' : '#/debts');
  /** The page as it opens, with nothing left from before. */
  async function freshPage() { await away(); await goTo(home); }
  /** The budget (and what this browser remembers) as it was at the start, taken as another tab's newer save would be. */
  async function putBack() {
    await away();
    for (const k of Object.keys(localStorage)) if (!(k in kept)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
    const newest = JSON.stringify({ ...JSON.parse(kept[KEY]), updatedAt: new Date(Date.now() + 1000).toISOString() });
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: newest }));
    await settleAll();
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    await goTo(home);
    saved = localStorage.getItem(KEY);
  }

  /** Open every closed section, and the ones inside. One that shuts when another opens is left to be opened on its own. */
  async function unfold(root, path) {
    const tried = new Set();
    for (let round = 0; round < 5; round++) {
      const todo = things(root).filter((t) => closed(t.el) && !tried.has(t.name) && !skip(t, path));
      if (!todo.length) return;
      for (const t of todo) { tried.add(t.name); if (t.el.isConnected && closed(t.el)) t.el.click(); }
      await settle();
    }
  }

  /**
   * A page or pop-up: note it, open it up, then use each thing in it, tab by tab. `place.root` is what's open now (none once
   * it has shut) and `place.enter` opens it again from the start. `brief`: only what it shows, not what its buttons do.
   */
  async function explore(place, path, brief = false) {
    let was = note(path, place.root());
    const tapped = new Set(), forms = new Map();
    let tab = 0;
    const tabLists = () => (place.root() ? [...place.root().querySelectorAll('[role=tablist]')].filter(shown).map((l) => [...l.querySelectorAll('[role=tab]')]) : []);
    const pickTab = async (k) => { for (const l of tabLists()) if (l[k] && l[k].getAttribute('aria-selected') !== 'true') { l[k].click(); await settle(); } };
    /** Open it again as it was: the same tab, opened up. */
    const again = async () => { await place.enter(); if (!place.root()) return false; if (tab) await pickTab(tab); await unfold(place.root(), path); return true; };
    const find = (name) => things(place.root()).find((x) => x.name === name)?.el;

    /** After a tap: note what's new, and what changed in the saved budget. True when it has to be opened again. */
    const moved = async (where, lines, kind) => {
      if (localStorage.getItem(KEY) !== saved) await settleAll();
      const root = place.root();
      const now = localStorage.getItem(KEY);
      if (now === saved) { if (root) note(where, root, lines); return !root; }
      used.add(`${path}|${kind}`);
      views[where] = { words: [...(root ? fresh(lines, words(root)) : words(main())), ...changes(saved, now)] };
      await putBack();
      return true;
    };

    /** Use each thing once: note what it shows, then put it back as it was. */
    const each = async () => {
      for (let n = 0; n < MOST; n++) {
        const t = things(place.root()).find((x) => !tapped.has(x.name) && !isTab(x.el) && !skip(x, path) && (!x.el.hasAttribute('aria-expanded') || closed(x.el)));
        if (!t) return;
        tapped.add(t.name);
        const where = `${path} › ${t.name}`;
        const lines = words(place.root());
        if (t.el.tagName === 'SELECT') {
          const first = t.el.value;
          for (const o of [...t.el.options].map((x) => x.value).filter((v) => v !== first).slice(0, 8)) {
            const el = find(t.name);
            if (!el || used.has(`${path}|${t.kind}`)) break;
            const choice = tidy([...el.options].find((x) => x.value === o)?.text);
            set(el, o); await settle();
            if (await moved(`${where} = ${choice}`, lines, t.kind) && !await again()) return;
          }
          const el = find(t.name);
          if (el && el.value !== first) { set(el, first); await settle(); }
          continue;
        }
        const depth = modals().length;
        const sort = `${t.el.tagName}.${t.el.className}`;
        if (light && forms.get(sort) > 1) continue;
        const group = t.el.hasAttribute('aria-pressed') ? [...t.el.parentElement.querySelectorAll(':scope > [aria-pressed]')] : [];
        const chosen = group.find((x) => x.getAttribute('aria-pressed') === 'true');
        await tapOn(t.el);
        if (modals().length > depth && localStorage.getItem(KEY) === saved) {
          if (modals()[depth].querySelector('input')) forms.set(sort, (forms.get(sort) ?? 0) + 1);
          await popUp(depth, `${path} › ${noFigures(t.label)}`, async () => {
            if (modals().length > depth) return;
            if ((modals().length < depth || !find(t.name)) && !await again()) return;
            const el = find(t.name);
            if (el) await tapOn(el);
          });
          await shut(depth);
          if ((!place.root() || modals().length < depth) && !await again()) return;
          continue;
        }
        if (await moved(where, lines, t.kind)) { if (await again()) continue; return; }
        const back = BACK[t.label] && [...place.root().querySelectorAll('button')].find((b) => [b.getAttribute('aria-label'), tidy(b.innerText)].includes(BACK[t.label]));
        if (group.length > 1 && chosen?.isConnected) await tapOn(chosen);
        else if (back && !back.disabled) await tapOn(back);
        else if (t.el.isConnected && (group.length === 1 || t.el.type === 'checkbox' || t.el.getAttribute('aria-expanded') === 'true')) await tapOn(t.el);
      }
    };

    await unfold(place.root(), path);
    was = note(`${path} › opened up`, place.root(), was, true);
    if (!brief) await each();
    const most = Math.max(0, ...tabLists().map((l) => l.length));
    for (tab = 1; tab < most && place.root(); tab++) {
      await pickTab(tab);
      await unfold(place.root(), path);
      note(`${path} › ${tidy(tabLists().find((l) => l[tab])?.[tab].innerText)}`, place.root(), was, true);
      if (!brief) await each();
    }
    tab = 0;
    if (deep && !brief && modals().length) await fillIn(place, path, again);
  }

  /** The pop-up just opened over `depth` others: all of it the first time, only what it shows for more of its kind. */
  async function popUp(depth, path, enter) {
    const root = () => modals()[depth];
    const kind = things(root()).map((t) => noFigures(t.label)).join('|');
    const seen = kinds.has(kind);
    kinds.add(kind);
    await explore({ root, enter }, path, light || seen || depth > 2);
  }

  /** Fill in every box of a pop-up's form and save it, on each of its tabs. */
  async function fillIn(place, path, again) {
    const tabs = place.root()?.querySelectorAll('[role=tab]').length || 1;
    for (let k = 0; k < tabs; k++) {
      if (!await again()) return;
      const pick = place.root().querySelectorAll('[role=tab]')[k];
      if (pick) await tapOn(pick);
      for (const el of place.root().querySelectorAll('input, textarea')) {
        if (!shown(el) || el.disabled || !el.isConnected || /checkbox|radio|file|color|range/.test(el.type)) continue;
        el.focus({ preventScroll: true });
        set(el, el.type === 'date' ? '2027-03-10' : el.inputMode === 'decimal' || el.type === 'number' ? '123.45' : el.inputMode === 'numeric' ? '12' : el.value || 'Something new');
        el.blur();
        await settle();
      }
      const save = [...(place.root()?.querySelectorAll('.btn.primary') ?? [])].filter((b) => shown(b) && !b.disabled && !LEAVE.test(label(b))).pop();
      if (!save) continue;
      const where = `${path} › filled in: ${noFigures(label(save))}`;
      await tapOn(save);
      if (localStorage.getItem(KEY) !== saved) await settleAll();
      const top = modals()[modals().length - 1] ?? main();
      const now = localStorage.getItem(KEY);
      views[where] = { words: [...words(top), ...(now === saved ? [] : changes(saved, now))] };
      if (now !== saved) await putBack();
    }
  }

  window.walk = async (page, options = {}) => {
    views = {}; kinds = new Set(); used = new Set();
    deep = !!options.deep; light = !!options.light;
    kept = Object.fromEntries(Object.entries(localStorage));
    saved = kept[KEY];
    home = page === 'add' ? '#/planner' : `#/${page}`;
    location.hash = home;
    await settle();
    if (page === 'settings') await settleAll();
    // Bill check and Plan check open by themselves when there's something new.
    if (modals().length) note(`${page} › opens with`, modals()[0]);
    await shut(0);
    if (page === 'add') {
      const enter = async () => { if (!modals().length) await tapOn([...document.querySelectorAll('.fab, .side-add')].find(shown)); };
      await enter();
      await popUp(0, page, enter);
      await shut(0);
      return views;
    }
    await explore({ root: main, enter: freshPage }, page);
    // The pays after this one, opened up.
    await freshPage();
    for (let n = 1; n <= (options.ahead ?? 0); n++) {
      const next = [...main().querySelectorAll('button')].find((b) => /^Next pay( period)?$/.test(b.getAttribute('aria-label') ?? ''));
      if (!next || next.disabled) break;
      await tapOn(next);
      await unfold(main(), page);
      note(`${page} › ${n} pay${n === 1 ? '' : 's'} on`, main());
    }
    for (const k of Object.keys(sessionStorage)) if (k !== 'opened' && k !== 'paydays.lock.open') sessionStorage.removeItem(k);
    return views;
  };
})();
