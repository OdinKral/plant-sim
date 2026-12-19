// tools/ui-audit.js: the polish ratchet's scoreboard in one command (polish round 2, 2026-12-19).
// Serves the repo itself under /plant-sim/ (like GitHub Pages) on a random 127.0.0.1 port, walks every page at
// desktop (1440, light + dark) and phone (390, light), and counts what round 1 checked by hand:
//   errors     console errors, page errors, failed or 4xx requests
//   sideways   px of sideways scroll (document wider than the window)
//   a11y       unlabelled form controls, nameless buttons/links, img without alt, canvas without a name,
//              not exactly one <h1>, tables without <th>, focus that lands off-screen or shows no ring (first 40 Tabs)
//   contrast   text under WCAG AA (4.5:1, 3:1 for large text) against the colour actually behind it
//   svgContrast SVG text (machine drawings) under AA against the background behind its <svg> (round 3; canvas charts stay blind)
//   print      under print media at A4 width (desk view only): controls printed, tiles or headers hidden, content cut off (round 3)
// usage:  PLAYWRIGHT=/path/to/node_modules/playwright CHROMIUM=/path/to/chrome-headless-shell \
//         node tools/ui-audit.js OUTDIR [--only campus,meters] [--compare OLD/audit.json]
// Writes OUTDIR/audit.json (every finding) and prints one line per page plus the scoreboard row for docs/POLISH-LEDGER.md.
// --compare prints the change per metric and exits 1 if any total got worse (the ratchet only turns one way).
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = process.env.AUDIT_ROOT ? path.resolve(process.env.AUDIT_ROOT) : path.join(__dirname, '..'); // AUDIT_ROOT: audit another checkout with today's checks
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) || 'ui-audit-out';
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const only = opt('--only') ? new Set(opt('--only').split(',')) : null;
const compare = opt('--compare');

const SRC = path.join(ROOT, 'src');
const pages = ['index.html'].concat(fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).sort().map((f) => 'src/' + f), ['404.html'])
  .filter((p) => !only || only.has(path.basename(p, '.html')) || (p === 'index.html' && only.has('landing')));
// pages whose own script sets data-ready (same rule as tools/pages-check.js)
const readyScripts = new Set(fs.readdirSync(SRC).filter((f) => f.endsWith('.js') && /dataset\.ready|data-ready/.test(fs.readFileSync(path.join(SRC, f), 'utf8'))));
const readyPages = new Set(pages.filter((p) => p.startsWith('src/') && [...fs.readFileSync(path.join(ROOT, p), 'utf8').matchAll(/src="([^"]+\.js)"/g)].some((m) => readyScripts.has(m[1]))));
const VIEWS = [
  { id: 'desk', width: 1440, height: 900, scheme: 'light' },
  { id: 'dark', width: 1440, height: 900, scheme: 'dark' },
  { id: 'phone', width: 390, height: 844, scheme: 'light', mobile: true },
];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.json': 'application/json', '.md': 'text/markdown', '.csv': 'text/csv', '.txt': 'text/plain', '.xml': 'application/xml' };

function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!u.startsWith('/plant-sim/')) { res.writeHead(404); return res.end(); }
    let f = path.join(ROOT, u.slice('/plant-sim/'.length));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(path.join(ROOT, '404.html'))); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// Runs inside the page: everything except focus.
function inspect() {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const key = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const name = (e) => (e.getAttribute('aria-label') || '').trim() || (e.getAttribute('aria-labelledby') && [...e.getAttribute('aria-labelledby').split(/\s+/)].map((i) => document.getElementById(i)?.textContent || '').join(' ').trim()) || (e.getAttribute('title') || '').trim();
  const a11y = [];
  for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
    if (!vis(e)) continue;
    const lab = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest('label');
    if (!lab && !name(e)) a11y.push('unlabelled ' + key(e));
  }
  for (const e of document.querySelectorAll('button, [role=button]')) if (vis(e) && !e.textContent.trim() && !name(e)) a11y.push('nameless button ' + key(e));
  for (const e of document.querySelectorAll('a[href]')) if (vis(e) && !e.textContent.trim() && !name(e) && !e.querySelector('img[alt]:not([alt=""]), svg title')) a11y.push('nameless link ' + key(e));
  for (const e of document.querySelectorAll('img')) if (!e.hasAttribute('alt')) a11y.push('img without alt ' + (e.getAttribute('src') || ''));
  for (const e of document.querySelectorAll('canvas')) if (vis(e) && !name(e) && !e.textContent.trim() && e.getAttribute('aria-hidden') !== 'true') a11y.push('canvas without a name ' + key(e));
  const h1 = [...document.querySelectorAll('h1')].filter(vis).length;
  if (h1 !== 1) a11y.push(`${h1} visible <h1>`);
  if (!document.documentElement.lang) a11y.push('no <html lang>');
  for (const t of document.querySelectorAll('table')) if (vis(t) && !t.querySelector('th')) a11y.push('table without <th> ' + key(t));

  // contrast: each element with its own text, against the first opaque background up the tree
  const rgb = (s) => { const m = s.match(/[\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 1]; };
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (fg, bg) => { const a = fg[3] ?? 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
  function bgOf(e) {
    const layers = [];
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none' && !/gradient/.test(s.backgroundImage)) return null; // a picture behind: unknown
      const c = rgb(s.backgroundColor);
      if ((c[3] ?? 1) > 0) { layers.push(c); if ((c[3] ?? 1) >= 1) break; }
    }
    let bg = [255, 255, 255];
    if (!layers.length || (layers[layers.length - 1][3] ?? 1) < 1) bg = matchMedia('(prefers-color-scheme: dark)').matches ? [0, 0, 0] : [255, 255, 255];
    for (const l of layers.reverse()) bg = blend(l, bg);
    return bg;
  }
  const contrast = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.textContent.trim().length > 1 ? 1 : 2) });
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const e = t.parentElement;
    if (!e || seen.has(e) || !vis(e) || e.closest('svg, noscript, script, style, [aria-hidden=true]')) continue;
    seen.add(e);
    const s = getComputedStyle(e);
    if (parseFloat(s.opacity) === 0) continue;
    const bg = bgOf(e);
    if (!bg) continue;
    const fg = blend(rgb(s.color), bg);
    const [L1, L2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (L1 + 0.05) / (L2 + 0.05);
    const px = parseFloat(s.fontSize);
    const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) contrast.push(`${ratio.toFixed(2)}:1 ${key(e)} "${t.textContent.trim().slice(0, 30)}"`);
  }
  // SVG text (machine drawings, charts drawn as SVG): its fill against the background behind the <svg> (polish r3).
  // Canvas charts are pixels and stay a blind spot.
  const svgContrast = [];
  for (const e of document.querySelectorAll('svg text')) {
    if (!vis(e) || !e.textContent.trim() || e.closest('[aria-hidden=true]')) continue;
    const s = getComputedStyle(e);
    if (!/^rgb/.test(s.fill) || parseFloat(s.opacity) === 0 || parseFloat(s.fillOpacity) === 0) continue;
    let bg = bgOf(e.closest('svg'));
    if (!bg) continue;
    // a label drawn on a shape (a unit box): blend the shapes under the text's centre, bottom up
    const b = e.getBoundingClientRect();
    const under = document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      .filter((x) => x !== e && x.closest('svg') === e.closest('svg') && /^(rect|circle|ellipse|path|polygon)$/.test(x.tagName));
    for (const x of under.reverse()) {
      const xs = getComputedStyle(x);
      if (!/^rgb/.test(xs.fill)) continue;
      const c = rgb(xs.fill); c[3] = (c[3] ?? 1) * parseFloat(xs.fillOpacity || 1) * parseFloat(xs.opacity || 1);
      bg = blend(c, bg);
    }
    const f = rgb(s.fill); f[3] = (f[3] ?? 1) * parseFloat(s.fillOpacity || 1);
    const fg = blend(f, bg);
    const [L1, L2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (L1 + 0.05) / (L2 + 0.05);
    const px = parseFloat(s.fontSize);
    const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) svgContrast.push(`${ratio.toFixed(2)}:1 svg ${key(e)} "${e.textContent.trim().slice(0, 30)}"`);
  }
  const sideways = Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { a11y, contrast, svgContrast: [...new Set(svgContrast)], sideways };
}

// Runs inside the page under print media (polish r3): what a printed sheet loses or shows by mistake.
function inspectPrint() {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const miss = [];
  for (const sel of ['.shell-nav', '.shell-open', '.shell-skip', '.export-bar', 'aside']) if ([...document.querySelectorAll(sel)].some(vis)) miss.push('prints the controls: ' + sel);
  const tiles = [...document.querySelectorAll('.tile')];
  if (tiles.length && !tiles.some(vis)) miss.push(`hides the numbers: ${tiles.length} tiles`);
  for (const t of document.querySelectorAll('table')) if (vis(t) && [...t.querySelectorAll('th')].some((th) => th.textContent.trim() && !th.innerText.trim())) miss.push('hides table headers');
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.closest('svg')) continue;
    const s = getComputedStyle(e);
    // a scroll box cannot scroll on paper; overflow: hidden is a deliberate clip (Controls schedule blocks) and is left alone
    if (/(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 4 && e.clientWidth > 0) miss.push(`cut off on paper: ${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]} (${e.scrollWidth} > ${e.clientWidth} px)`);
  }
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 4) miss.push(`page wider than paper by ${document.documentElement.scrollWidth - document.documentElement.clientWidth} px`);
  return [...new Set(miss)];
}

// Tab through the first 40 stops: each must be on screen and show a visible focus ring.
async function focusWalk(page) {
  const miss = [];
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      const b = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
      const k = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.getAttribute('href') ? `[${e.getAttribute('href')}]` : '');
      const off = b.right <= 0 || b.left >= innerWidth || b.width === 0 || b.height === 0;
      return { k, ring, off };
    });
    if (!r) break;
    if (r.off) miss.push('focus off-screen ' + r.k);
    else if (!r.ring) miss.push('focus without a ring ' + r.k);
  }
  return [...new Set(miss)];
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/plant-sim/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const res = [];
  for (const p of pages) {
    for (const v of VIEWS) {
      const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, colorScheme: v.scheme, isMobile: !!v.mobile, hasTouch: !!v.mobile, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 160)));
      page.on('requestfailed', (r) => errors.push('failed: ' + r.url()));
      page.on('response', (r) => { if (r.status() >= 400 && !(p === '404.html')) errors.push(r.status() + ': ' + r.url()); });
      await page.goto(base + p, { waitUntil: 'networkidle' }).catch((e) => errors.push('goto: ' + e.message.slice(0, 120)));
      // ready time is a measurement, not a pass/fail at 15 s: under a busy machine (load ~25) Campus took longer and counted as an
      // error in round 2 and the round-3 baseline. Only a page that never gets there in 45 s is an error (polish r3).
      const t0 = Date.now();
      let readyMs = null;
      if (readyPages.has(p)) await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 45000 }).then(() => { readyMs = Date.now() - t0; }).catch(() => errors.push('never set data-ready="1" (45 s)'));
      await page.waitForTimeout(1200);
      const r = await page.evaluate(inspect);
      // the shot first: the focus walk scrolls the page
      if (v.id !== 'dark') await page.screenshot({ path: path.join(out, `${path.basename(p, '.html')}${p.startsWith('src/') ? '' : p === 'index.html' ? '-landing' : ''}-${v.id}.png`), fullPage: false });
      if (v.id !== 'dark') r.a11y.push(...await focusWalk(page));
      // print: once per page, on the light desktop view, at A4 width (794 px at 96 dpi)
      let print = [];
      if (v.id === 'desk') {
        await page.setViewportSize({ width: 794, height: 1123 });
        await page.emulateMedia({ media: 'print' });
        await page.waitForTimeout(300);
        print = await page.evaluate(inspectPrint);
      }
      res.push({ page: p, view: v.id, readyMs, errors, sideways: r.sideways, a11y: r.a11y, contrast: r.contrast, svgContrast: r.svgContrast, print });
      await ctx.close();
    }
    const rows = res.filter((x) => x.page === p);
    const n = (k) => rows.reduce((s, x) => s + (k === 'sideways' ? (x.sideways > 0 ? 1 : 0) : x[k].length), 0);
    console.log(`${n('errors') + n('sideways') + n('a11y') + n('contrast') + n('svgContrast') + n('print') ? '!!' : 'ok'} ${p.padEnd(22)} errors ${n('errors')}  sideways ${rows.map((x) => x.sideways).join('/')}  a11y ${n('a11y')}  contrast ${n('contrast')}  svg ${n('svgContrast')}  print ${n('print')}`);
  }
  await browser.close();
  srv.close();
  const tot = {
    pages: pages.length,
    // pagesClean keeps round 2's meaning (so rows compare); pagesCleanAll also counts the round-3 checks (svg text, print)
    pagesClean: pages.filter((p) => res.filter((x) => x.page === p).every((x) => !x.errors.length && !x.sideways && !x.a11y.length && !x.contrast.length)).length,
    pagesCleanAll: pages.filter((p) => res.filter((x) => x.page === p).every((x) => !x.errors.length && !x.sideways && !x.a11y.length && !x.contrast.length && !x.svgContrast.length && !x.print.length)).length,
    errors: res.reduce((s, x) => s + x.errors.length, 0),
    sidewaysViews: res.filter((x) => x.sideways > 0).length,
    a11y: res.reduce((s, x) => s + x.a11y.length, 0),
    contrast: res.reduce((s, x) => s + x.contrast.length, 0),
    svgContrast: res.reduce((s, x) => s + x.svgContrast.length, 0),
    print: res.reduce((s, x) => s + x.print.length, 0),
    slowestReadyMs: Math.max(0, ...res.map((x) => x.readyMs || 0)), // information only: how long the slowest page took to draw
  };
  fs.writeFileSync(path.join(out, 'audit.json'), JSON.stringify({ when: new Date().toISOString(), totals: tot, results: res }, null, 1));
  console.log(`\nscoreboard: pages clean ${tot.pagesClean}/${tot.pages} (all checks ${tot.pagesCleanAll}/${tot.pages}) | console errors ${tot.errors} | sideways scroll ${tot.sidewaysViews} views | a11y misses ${tot.a11y} | contrast misses ${tot.contrast} | svg text contrast ${tot.svgContrast} | print misses ${tot.print} | slowest page ready ${(tot.slowestReadyMs / 1000).toFixed(1)} s`);
  if (compare) {
    const old = JSON.parse(fs.readFileSync(compare, 'utf8')).totals;
    let worse = false;
    for (const k of ['errors', 'sidewaysViews', 'a11y', 'contrast', 'svgContrast', 'print']) {
      if (old[k] === undefined) { console.log(`  ${k.padEnd(14)} (new check: ${tot[k]})`); continue; } // a check the old run did not have
      const d = tot[k] - old[k]; if (d > 0) worse = true; console.log(`  ${k.padEnd(14)} ${old[k]} -> ${tot[k]} (${d > 0 ? '+' : ''}${d})`);
    }
    console.log(`  pagesClean     ${old.pagesClean}/${old.pages} -> ${tot.pagesClean}/${tot.pages}`);
    process.exit(worse ? 1 : 0);
  }
})();
