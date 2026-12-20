/* shell.js: the shared side menu for every campus-sim screen. Include with ONE line, first thing in <body>:
 *   <script src="shell.js"></script>
 * It loads shell.css itself. To add a screen, edit SCREENS below (docs/ENGINE.md, "Screens").
 * built: false links to soon.html?s=<id>, a placeholder that shows the note.
 */
(function () {
  'use strict';
  // Shareable settings (polish r2 2026-12-19). A screen that keeps its settings in localStorage lists those keys in
  // SCREENS (`keys`). "Copy a link to these settings" packs them into ?set=<base64url JSON>; opening such a link writes
  // them back BEFORE the screen's own script reads them (shell.js is the first script in <body>). A link is someone
  // else's input: only the screen's own keys are written, and only numbers, true/false and short plain words survive.
  const SAFE_WORD = /^[\w .%:+-]{0,40}$/;
  function clean(v, depth) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'boolean' || v === null) return v;
    if (typeof v === 'string') return SAFE_WORD.test(v) ? v : undefined;
    if (depth > 3 || typeof v !== 'object') return undefined;
    if (Array.isArray(v)) return v.length <= 64 ? v.map((x) => clean(x, depth + 1)).filter((x) => x !== undefined) : undefined;
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      if (!/^[\w-]{1,40}$/.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const c = clean(x, depth + 1);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  function packSettings(keys, read) { // read(key) -> stored string or null
    const o = {};
    for (const k of keys) { const s = read(k); if (s) { try { o[k] = JSON.parse(s); } catch (e) { /* not JSON: skip */ } } }
    return Object.keys(o).length ? b64u(JSON.stringify(o)) : '';
  }
  function unpackSettings(code, keys) { // -> { key: JSON string } with only the allowed keys, cleaned; {} on any problem
    const out = {};
    if (!code || code.length > 8000) return out;
    let o;
    try { o = JSON.parse(unb64u(code)); } catch (e) { return out; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    for (const k of keys) if (Object.prototype.hasOwnProperty.call(o, k)) { const c = clean(o[k], 0); if (c !== undefined) out[k] = JSON.stringify(c); }
    return out;
  }
  // The table helper's order (polish r3 2026-12-19), here so node tests can reach it: cells -> row indexes. A column that is
  // of numbers (cells that START with one: "1,240 kW", "−3.5 °F", "$12") sorts by value; blanks, "–" and "off" go last either
  // way; anything else ("Birch 9", "COP 3.2") sorts as text.
  function sortOrder(cells, dir) {
    const num = (s) => { const m = s.replace(/,/g, '').replace(/\u2212/g, '-').match(/^\$?(-?\d+(\.\d+)?)/); return m ? parseFloat(m[1]) : NaN; };
    const vals = cells.map((s, i) => ({ i, s, n: num(s) }));
    const words = vals.filter((v) => v.s && v.s !== '\u2013' && v.s.toLowerCase() !== 'off');
    const numeric = words.length > 0 && words.every((v) => Number.isFinite(v.n));
    vals.sort((a, b) => {
      if (numeric) {
        const fa = Number.isFinite(a.n), fb = Number.isFinite(b.n);
        if (fa !== fb) return fa ? -1 : 1;
        return fa ? (a.n - b.n) * dir || a.i - b.i : a.i - b.i;
      }
      return a.s.localeCompare(b.s, undefined, { numeric: true }) * dir || a.i - b.i;
    });
    return vals.map((v) => v.i);
  }
  if (typeof document === 'undefined') { // node: the tests load the codec only
    if (typeof module !== 'undefined') module.exports = { packSettings, unpackSettings, clean, sortOrder };
    return;
  }

  const SCREENS = [
    { id: 'campus', label: 'Campus', href: 'campus.html', built: true, group: 'Campus', help: 'campus', units: true },
    { id: 'scenarios', label: 'Scenarios', href: 'scenarios.html', built: true, group: 'Campus', help: 'scenarios' },
    { id: 'controls', label: 'Controls', href: 'controls.html', built: true, group: 'Campus', help: 'controls', units: true },
    { id: 'meters', label: 'Electric meters', href: 'meters.html', built: true, group: 'Campus', help: 'meters', units: true },
    { id: 'weather', label: 'Weather', href: 'weather.html', built: true, group: 'Campus', help: 'weather', keys: ['campus-weather-params'], units: true },
    { id: 'buildings', label: 'Buildings', href: 'buildings.html', built: true, group: 'Loads', help: 'buildings', keys: ['campus-buildings-params'], units: true },
    { id: 'ahu', label: 'Air handlers', href: 'ahu.html', built: true, group: 'Loads', help: 'ahu', keys: ['ahu-params', 'ahu-ranges', 'ahu-ranges-si'], units: true },
    { id: 'chiller', label: 'Chiller plant', href: 'chiller.html', built: true, group: 'Machines', help: 'chiller', keys: ['chiller-params', 'chiller-ranges', 'chiller-ranges-si'], units: true },
    { id: 'boiler', label: 'Boiler', href: 'boiler.html', built: true, group: 'Machines', help: 'boiler', keys: ['boiler-params', 'boiler-ranges', 'boiler-ranges-si'], units: true },
    { id: 'heatpump', label: 'Heat pump', href: 'heatpump.html', built: true, group: 'Machines', help: 'heatpump', keys: ['heatpump-params', 'heatpump-ranges', 'heatpump-ranges-si'], units: true },
    { id: 'ground', label: 'Ground loop', href: 'ground.html', built: true, group: 'Machines', help: 'ground', keys: ['ground-loop-params', 'ground-loop-ranges', 'ground-loop-ranges-si'], units: true },
    { id: 'trends', label: 'Trend logs', href: 'trends.html', built: true, group: 'Data', help: 'trends', units: true },
    { id: 'why', label: 'Why (six lessons)', href: 'why.html', built: true, group: 'Learn', help: 'why', units: true },
    { id: 'faults', label: 'Find the fault', href: 'faults.html', built: true, group: 'Learn', help: 'faults', units: true },
    // The first model (2026-12-17): one week, 4 buildings, air-source heat pumps. Kept, and labelled as such (polish 2026-12-18).
    { id: 'plant', label: 'Plant', href: 'index.html', built: true, group: 'First model (one week)', help: 'first-model', first: true, keys: ['plant-sim-params'], units: true },
    { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', built: true, group: 'First model (one week)', help: 'first-model', first: true, units: true },
    { id: 'assumptions', label: 'How it works', href: 'assumptions.html', built: true, group: 'First model (one week)', help: 'first-model', first: true },
  ];
  const KEY = 'campus-shell-collapsed';
  const here = (location.pathname.split('/').pop() || 'index.html');
  const soonId = here === 'soon.html' ? new URLSearchParams(location.search).get('s') : null;

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'shell.css';
  document.head.appendChild(css);

  const nav = document.createElement('nav');
  nav.className = 'shell-nav';
  nav.id = 'shell-nav';
  nav.setAttribute('aria-label', 'Screens');
  let html = '<div class="shell-top"><a class="shell-brand" href="../index.html" title="All pages and the start-here path">plant-sim</a><button type="button" class="shell-hide" aria-label="Hide menu" title="Hide menu">\u00ab</button></div><ul>';
  let group = null;
  for (const s of SCREENS) {
    if (s.group !== group) { group = s.group; html += `<li class="shell-group">${group}</li>`; }
    const href = s.built ? s.href : `soon.html?s=${s.id}`;
    const cur = s.built ? s.href === here : s.id === soonId;
    html += `<li><a href="${href}"${cur ? ' aria-current="page"' : ''}${s.built ? '' : ' class="soon"'}>${s.label}${s.built ? '' : ' <small>soon</small>'}</a></li>`;
  }
  const me = SCREENS.find((s) => s.href === here && here !== 'help.html');
  // a shared-settings link: write its values before the screen's script runs, then tidy the address bar
  const shared = new URLSearchParams(location.search).get('set');
  if (me && me.keys && shared) {
    const vals = unpackSettings(shared, me.keys);
    try { for (const [k, v] of Object.entries(vals)) localStorage.setItem(k, v); } catch (e) { /* private window: the defaults show */ }
    try { const u = new URL(location.href); u.searchParams.delete('set'); history.replaceState(null, '', u); } catch (e) { /* file: URLs */ }
  }
  // Units (polish r4 2026-12-19): a link may say ?units=IP|SI (share links do). Written before any screen script runs, so
  // the screen draws in those units from the start; then the address bar is tidied like ?set=.
  const UNITS_KEY = 'plant-sim.units';
  const linkUnits = new URLSearchParams(location.search).get('units');
  if (linkUnits === 'IP' || linkUnits === 'SI') {
    try { localStorage.setItem(UNITS_KEY, linkUnits); } catch (e) { /* private window */ }
    try { const u = new URL(location.href); u.searchParams.delete('units'); history.replaceState(null, '', u); } catch (e) { /* file: URLs */ }
  }
  const unitsNow = () => { try { return localStorage.getItem(UNITS_KEY) === 'SI' ? 'SI' : 'IP'; } catch (e) { return 'IP'; } };
  const helpFor = here === 'help.html' ? new URLSearchParams(location.search).get('s') : null;
  html += `<li class="shell-group">Help</li><li><a href="help.html?s=${me ? me.help : 'start'}"${helpFor === 'start' ? ' aria-current="page"' : ''}>${me ? 'Help for this screen' : 'Start here'}</a></li>`;
  html += `<li><a href="help.html?s=glossary"${helpFor === 'glossary' ? ' aria-current="page"' : ''}>Glossary</a></li>`;
  html += '</ul><p class="shell-foot">Everything here is invented.</p>';
  nav.innerHTML = html;

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'shell-open';
  open.setAttribute('aria-label', 'Show menu');
  open.setAttribute('aria-controls', 'shell-nav');
  open.textContent = '\u2630';
  const scrim = document.createElement('div');
  scrim.className = 'shell-scrim';

  const body = document.body;
  body.classList.add('has-shell');
  body.insertBefore(scrim, body.firstChild);
  body.insertBefore(open, body.firstChild);
  body.insertBefore(nav, body.firstChild);

  // Keyboard path (polish r2 2026-12-19): the first Tab stop skips the menu; on a phone the closed drawer is out of the
  // Tab order (shell.css hides it), opening it moves focus in, closing it hands focus back to the button.
  const skip = document.createElement('a');
  skip.className = 'shell-skip';
  skip.href = '#screen';
  skip.textContent = 'Skip to the screen';
  skip.addEventListener('click', (e) => {
    const t = document.getElementById('screen') || document.querySelector('h1');
    if (!t) return;
    e.preventDefault();
    if (!t.hasAttribute('tabindex')) t.tabIndex = -1;
    t.focus();
  });
  body.insertBefore(skip, body.firstChild);
  function markScreen() { // the skip link's target: the page's <h1>, unless the page names its own #screen
    const h1 = document.querySelector('h1');
    if (h1 && !document.getElementById('screen') && !h1.id) h1.id = 'screen';
    // polish r7: an <h1> that already has its own id (Meters, Soon) is the target by that id, so the href resolves
    // without JS too (axe skip-link; the click handler alone hid it)
    if (h1 && !document.getElementById('screen') && h1.id) skip.href = '#' + h1.id;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markScreen); else markScreen();

  const phone = () => window.matchMedia('(max-width: 860px)').matches;
  try { if (localStorage.getItem(KEY) === '1') body.classList.add('shell-collapsed'); } catch (e) { /* private window */ }
  const expanded = () => open.setAttribute('aria-expanded', String(phone() ? body.classList.contains('shell-drawer') : !body.classList.contains('shell-collapsed')));
  function setCollapsed(c) {
    body.classList.toggle('shell-collapsed', c);
    try { localStorage.setItem(KEY, c ? '1' : '0'); } catch (e) { /* ignore */ }
    expanded();
    window.dispatchEvent(new Event('resize')); // charts redraw to the new width
  }
  function drawer(on) {
    const was = body.classList.contains('shell-drawer');
    body.classList.toggle('shell-drawer', on);
    expanded();
    if (on) (nav.querySelector('a[aria-current]') || nav.querySelector('a')).focus();
    else if (was) open.focus();
  }
  expanded();
  open.addEventListener('click', () => (phone() ? drawer(true) : (setCollapsed(false), nav.querySelector('.shell-hide').focus())));
  nav.querySelector('.shell-hide').addEventListener('click', () => (phone() ? drawer(false) : (setCollapsed(true), open.focus())));
  scrim.addEventListener('click', () => drawer(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && body.classList.contains('shell-drawer')) drawer(false); });
  window.matchMedia('(max-width: 860px)').addEventListener('change', expanded);

  // Clickable calculation rows (<tr data-calc>) on any screen: reachable with Tab, opened with Enter or Space (polish 2026-12-18).
  function keyRows(root) {
    (root.querySelectorAll ? root : document).querySelectorAll('tr[data-calc]:not([tabindex])').forEach((r) => { r.tabIndex = 0; r.setAttribute('role', 'button'); });
  }
  document.addEventListener('keydown', (e) => {
    const r = e.target.closest && e.target.closest('tr[data-calc]');
    if (r && e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); }
  });
  // One table helper (polish r3 2026-12-19): any <table data-sort="name"> gets click-to-sort headers (buttons, aria-sort) and a
  // header row that stays in view (shell.css). The pick is kept per name, so it survives a screen redrawing the table.
  // Only for tables of like rows (buildings, zones, units): a step-by-step sheet keeps its order, so it never gets data-sort.
  const sortPick = {}; // name -> { col, dir: 1 | -1 }
  function headOf(t) {
    if (t.tHead && t.tHead.rows.length) return t.tHead.rows[t.tHead.rows.length - 1];
    const r = t.rows[0];
    return r && r.cells.length && [...r.cells].every((c) => c.tagName === 'TH') ? r : null;
  }
  function sortTable(t) {
    const head = headOf(t);
    if (!head || t.tBodies.length !== 1) return;
    const name = t.dataset.sort;
    const pick = sortPick[name];
    [...head.cells].forEach((th, i) => {
      let b = th.querySelector('button.shell-sort');
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'shell-sort';
        b.title = 'Sort by this column (click again to reverse)';
        while (th.firstChild) b.appendChild(th.firstChild);
        th.appendChild(b);
        b.addEventListener('click', () => {
          const p = sortPick[name];
          sortPick[name] = { col: i, dir: p && p.col === i ? -p.dir : 1 };
          sortTable(t);
        });
      }
      if (pick && pick.col === i) th.setAttribute('aria-sort', pick.dir > 0 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort');
    });
    if (!pick) return;
    const tb = t.tBodies[0];
    const rows = [...tb.rows].filter((r) => r !== head);
    const order = sortOrder(rows.map((r) => { const c = r.cells[pick.col]; return c ? c.textContent.trim() : ''; }), pick.dir);
    const vals = order.map((i) => ({ r: rows[i] }));
    if (vals.every((v, i) => v.r === rows[i])) return; // already in order: touch nothing (no observer loop)
    for (const v of vals) tb.appendChild(v.r);
  }
  function sortTables(root) { (root.querySelectorAll ? root : document).querySelectorAll('table[data-sort]').forEach(sortTable); }

  // One glossary (polish r6 2026-12-19). src/glossary.js is STAMPED from docs/help/glossary.md and units.js NAMES (one source
  // each). The first use of each term on a screen becomes <abbr data-gloss title="meaning">, found again after a screen redraws.
  // Never inside controls, links, code, drawings, the menu or the footer. A text node that is its parent's FIRST child among
  // others is never split: buildings, weather and controls rewrite `el.firstChild.textContent`, and a split there would leave
  // the old tail behind (AGENTS trap). On a touch screen (no hover) a tap opens the meaning beside the term.
  const GLOSS_SKIP = 'script,style,noscript,textarea,input,select,option,output,button,a,abbr,code,pre,svg,canvas,h1,summary,.shell-nav,.shell-help,.shell-terms,.shell-skip,.site-foot,.shell-busy,.shell-fault,.shell-gloss-tip,[data-no-gloss]';
  let glossRe = null, glossMap = null, glossAt = 0, glossTimer = 0;
  function markGlossary() {
    const g = window.PlantGlossary;
    if (!g || helpFor === 'glossary') return 0;
    if (!glossRe) {
      glossMap = new Map(g.marks);
      const terms = [...glossMap.keys()].sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
      glossRe = new RegExp('(^|[^\\w/])(' + terms.join('|') + ')(?![\\w/²³])', 'g');
    }
    const have = new Set([...document.querySelectorAll('abbr[data-gloss]')].map((a) => a.dataset.gloss));
    if (have.size >= glossMap.size) return 0;
    const nodes = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode(n) {
      const p = n.parentElement;
      if (!p || !n.nodeValue.trim() || p.closest(GLOSS_SKIP)) return NodeFilter.FILTER_REJECT;
      if (p.firstChild === n && p.childNodes.length > 1) return NodeFilter.FILTER_REJECT;
      // values ("1,000 MBH", "COP 3.2") are not prose: mark only where a word is left once the terms are taken out
      if (!/[A-Za-z]{2}/.test(n.nodeValue.replace(glossRe, '$1'))) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    } });
    for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n);
    let made = 0;
    for (let n of nodes) {
      while (n) {
        let hit = null;
        for (const m of n.nodeValue.matchAll(glossRe)) { if (!have.has(m[2])) { hit = m; break; } }
        if (!hit) break;
        const word = n.splitText(hit.index + hit[1].length);
        const tail = word.splitText(hit[2].length);
        const ab = document.createElement('abbr');
        ab.dataset.gloss = hit[2];
        ab.title = glossMap.get(hit[2]);
        word.replaceWith(ab);
        ab.appendChild(word);
        have.add(hit[2]); made += 1;
        n = tail;
      }
    }
    return made;
  }
  function glossSoon() { // at most once every 0.8 s: Campus Play redraws every frame
    if (glossTimer) return;
    glossTimer = setTimeout(() => { glossTimer = 0; glossAt = Date.now(); markGlossary(); termsShown(); }, Math.max(0, 800 - (Date.now() - glossAt)));
  }
  // "Terms on this screen" (polish r7 2026-12-19): a keyboard or screen-reader reader gets each marked term's meaning from one
  // <details> under the help line: ONE Tab stop, not one per term. Shown once the page has a mark; its list is built from the
  // page's own marks each time it opens, so it follows a redraw. (summary is in GLOSS_SKIP: a tap on a term inside a summary
  // would also open or close it.)
  let termsBox = null;
  function termsShown() { if (termsBox) termsBox.hidden = !document.querySelector('abbr[data-gloss]'); }
  function termsList() {
    const box = document.createElement('details');
    box.className = 'shell-terms';
    box.hidden = true;
    box.innerHTML = '<summary>Terms on this screen</summary><dl></dl><p><a href="help.html?s=glossary">All terms (Glossary)</a></p>';
    box.addEventListener('toggle', () => {
      if (!box.open) return;
      const dl = box.querySelector('dl');
      dl.textContent = '';
      for (const ab of document.querySelectorAll('abbr[data-gloss]')) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = ab.dataset.gloss;
        dd.textContent = ab.title;
        dl.append(dt, dd);
      }
    });
    termsBox = box;
    return box;
  }
  document.addEventListener('click', (e) => {
    const ab = e.target.closest && e.target.closest('abbr[data-gloss]');
    if (!ab || !window.matchMedia('(hover: none)').matches) return;
    if (ab.closest('label')) e.preventDefault(); // a tap on the term reads it; it does not flip the label's checkbox
    const open = ab.nextElementSibling && ab.nextElementSibling.classList.contains('shell-gloss-tip') ? ab.nextElementSibling : null;
    if (open) { open.remove(); return; }
    const tip = document.createElement('span');
    tip.className = 'shell-gloss-tip';
    tip.setAttribute('role', 'note');
    tip.textContent = ab.title + ' ';
    const more = document.createElement('a');
    more.href = 'help.html?s=glossary';
    more.textContent = 'Glossary';
    tip.appendChild(more);
    ab.after(tip);
  });
  const glossJs = document.createElement('script');
  glossJs.src = 'glossary.js';
  glossJs.onload = glossSoon;
  document.head.appendChild(glossJs);

  // Sideways scroll boxes from the keyboard (polish r7 2026-12-19, axe scrollable-region-focusable): on a phone a wide table or
  // drawing scrolls inside its box, and a box with nothing focusable inside cannot be scrolled without a mouse or a finger. Such a
  // box gets one Tab stop (arrow keys then scroll it); it loses it again when it stops scrolling (wider window). Tables keep
  // their table role (no role=region on them). Throttled like the glossary: at most once a second.
  const FOCUSABLE = 'a[href],button,input,select,textarea,summary,[tabindex]';
  let boxesAt = 0, boxesTimer = 0;
  function scrollBoxes() {
    boxesAt = Date.now();
    for (const e of document.querySelectorAll('main *, [role="main"] *, body > article *, table, pre')) {
      if (e.closest('svg') || e.closest('.shell-nav')) continue;
      const mine = e.hasAttribute('data-scrollbox');
      if (!mine && e.hasAttribute('tabindex')) continue;
      const ox = getComputedStyle(e).overflowX;
      const scrolls = (ox === 'auto' || ox === 'scroll') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0;
      if (scrolls && !mine && !e.querySelector(FOCUSABLE)) { e.tabIndex = 0; e.setAttribute('data-scrollbox', ''); }
      else if (!scrolls && mine) { e.removeAttribute('tabindex'); e.removeAttribute('data-scrollbox'); }
    }
  }
  function boxesSoon() {
    if (boxesTimer) return;
    boxesTimer = setTimeout(() => { boxesTimer = 0; scrollBoxes(); }, Math.max(0, 1000 - (Date.now() - boxesAt)));
  }
  window.addEventListener('resize', boxesSoon);

  let rowsQueued = false;
  new MutationObserver(() => { if (!rowsQueued) { rowsQueued = true; requestAnimationFrame(() => { rowsQueued = false; keyRows(document); sortTables(document); glossSoon(); boxesSoon(); }); } }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boxesSoon); else boxesSoon();

  // One place for "something broke" (polish r3 2026-12-19): before this, an error in a screen's script left a half-drawn
  // screen and said nothing. Any uncaught error, failed promise or failed file shows one line at the top of the page.
  // Screens that handle their own failures (Export alerts, scenario workers falling back) are unchanged.
  let faultEl = null;
  function fault(what) {
    if (!faultEl) {
      faultEl = document.createElement('p');
      faultEl.className = 'shell-fault';
      faultEl.setAttribute('role', 'alert');
      const h1 = document.querySelector('h1');
      const head = document.querySelector('body > header') || (h1 && h1.parentElement);
      if (head) head.appendChild(faultEl); else body.appendChild(faultEl);
    }
    faultEl.textContent = 'Something on this screen stopped working (' + String(what).slice(0, 160) + '). ' +
      'The numbers shown may be out of date. Reloading the page usually clears it.';
    document.body.dataset.fault = '1';
  }
  // One place for "working on it" (polish r5 2026-12-19), the other half of the fault line. Before this, each long run said it
  // its own way (a button's label, "running…", a progress bar) or not at all, and nothing told a screen reader the numbers
  // were being remade. busy(region, text) marks the region aria-busy and dims it, and puts one role=status line above it
  // that counts seconds after 2 s (so a slow machine does not look stuck). It returns done(msg): call it when the run ends;
  // msg (optional) stays in the line as the result, else the line goes. Several runs may overlap; each has its own line.
  // body[data-busy] counts open runs, so checks can wait for 0.
  let busyN = 0;
  function busy(region, text, opts) {
    opts = opts || {};
    // inside a host's own status slot (opts.status, which already says role=status) it is a plain span; else its own line
    const line = document.createElement(opts.status ? 'span' : 'p');
    line.className = 'shell-busy' + (opts.status ? ' inline' : '');
    if (!opts.status) line.setAttribute('role', 'status');
    const words = document.createElement('span'), clock = document.createElement('span');
    clock.className = 'shell-busy-clock';
    words.textContent = text || 'Working…';
    line.append(words, clock);
    const at = opts.status || null; // put the line inside this element instead of above the region
    if (at) { at.textContent = ''; at.appendChild(line); } else if (region && region.parentNode) region.parentNode.insertBefore(line, region); else document.body.appendChild(line);
    if (region) { region.setAttribute('aria-busy', 'true'); region.classList.add('shell-busy-region'); }
    busyN += 1; document.body.dataset.busy = String(busyN);
    const t0 = Date.now();
    const tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 2) clock.textContent = ` ${s} s so far.`; }, 1000);
    let open = true;
    return function done(msg) {
      if (!open) return; open = false;
      clearInterval(tick);
      if (region) { region.removeAttribute('aria-busy'); region.classList.remove('shell-busy-region'); }
      busyN = Math.max(0, busyN - 1); document.body.dataset.busy = String(busyN);
      if (msg) { line.classList.add('done'); words.textContent = msg; clock.textContent = ''; } else line.remove();
    };
  }
  window.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) { fault('a file did not load: ' + String(t.src || t.href).split('/').pop()); return; }
    if (/ResizeObserver loop/.test(e.message || '')) return; // harmless browser notice
    fault(e.message || 'an error');
  }, true);
  window.addEventListener('unhandledrejection', (e) => fault((e.reason && e.reason.message) || 'a background step failed'));

  // The campus name lives in config.js only (2026-12-18). A page writes a fallback inside <span data-campus-name>,
  // and may give <title data-campus-title="%s ..."> ; with config.js loaded, both take the configured name.
  function campusName() {
    const c = window.CampusConfig;
    const name = c && c.instance && c.instance.campus;
    if (!name) return;
    document.querySelectorAll('[data-campus-name]').forEach((e) => { e.textContent = name; });
    const t = document.querySelector('title[data-campus-title]');
    if (t) document.title = t.getAttribute('data-campus-title').replace('%s', name);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', campusName); else campusName();

  // Polish 2026-12-18: every screen links its help under the title, and the first model says which model it is.
  function screenNotes() {
    const h1 = document.querySelector('h1');
    const head = document.querySelector('body > header') || (h1 && h1.parentElement);
    if (!me || !head || head.querySelector('.shell-help')) return;
    const p = document.createElement('p');
    p.className = 'shell-help';
    p.innerHTML = `<a href="help.html?s=${me.help}">Help for this screen</a> · <a href="help.html?s=start">Start here</a>`;
    if (me.keys) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shell-share';
      b.textContent = 'Copy a link to these settings';
      const said = document.createElement('span');
      said.className = 'shell-share-said';
      said.setAttribute('role', 'status');
      b.addEventListener('click', async () => {
        let code = '';
        try { code = packSettings(me.keys, (k) => localStorage.getItem(k)); } catch (e) { /* private window */ }
        const u = new URL(location.href);
        u.search = code ? '?set=' + code : '';
        u.searchParams.set('units', unitsNow()); // the reader sees the numbers in the units they were shared in
        u.hash = '';
        try { await navigator.clipboard.writeText(u.href); said.textContent = code ? ' Link copied.' : ' Link copied (these are the default settings).'; } catch (e) {
          window.prompt('Copy this link:', u.href); // no clipboard (http or an old browser): show it to copy by hand
        }
      });
      p.append(' · ', b, said);
    }
    if (me.units) p.append(' · ', unitsSwitch());
    if (me.first) { // prepend, not innerHTML +=: rewriting the HTML dropped the share button's click handler (found r4)
      p.className += ' shell-first';
      const note = document.createElement('span');
      note.innerHTML = '<b>First model.</b> One week, 4 buildings, air-source heat pumps: the simpler model this site started with. ' +
        'The whole campus (5 buildings, ground-source heat pumps, chillers, a year) is on the <a href="campus.html">Campus</a> screen. ';
      p.prepend(note);
    }
    const sub = head.querySelector('.sub');
    if (sub) sub.after(p); else if (head.tagName === 'HEADER') head.appendChild(p); else h1.after(p);
    if (helpFor !== 'glossary') { p.after(termsList()); termsShown(); }
  }
  // The units switch (polish r4 2026-12-19), on every screen whose SCREENS row says units: true (its numbers go through
  // units.js). A screen that redraws in place registers Units.onChange; any other screen reloads, keeping its settings
  // (they are stored in SI) and drawing its sliders afresh in the new units.
  function unitsSwitch() {
    const g = document.createElement('span');
    g.className = 'shell-units';
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', 'Units');
    g.innerHTML = 'Units <button type="button" data-u="IP" title="°F, MBH, tons, gpm, cfm">IP</button><button type="button" data-u="SI" title="°C, kW, L/s, m³/s">SI</button>';
    const sync = () => { const m = unitsNow(); for (const b of g.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.u === m)); };
    g.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.dataset.u === unitsNow()) return;
      const heard = window.Units ? window.Units.set(b.dataset.u) : (localStorage.setItem(UNITS_KEY, b.dataset.u), false);
      sync();
      if (!heard) location.reload();
    });
    window.addEventListener('plant-sim:units', sync);
    sync();
    return g;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', screenNotes); else screenNotes();
  // numbers written into a page's own prose follow the switch too (units.js prose, polish r6)
  const proseNow = () => { if (window.Units && window.Units.prose) window.Units.prose(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', proseNow); else proseNow();

  window.CampusShell = { SCREENS, campusName, fault, busy, sortTables };
})();
