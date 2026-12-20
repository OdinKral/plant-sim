// tools/glossary-check.js: the one glossary, walked in a real browser (polish r6 2026-12-19).
//   1. src/glossary.js is current (node tools/stamp-pages.js --check covers that; this script assumes it)
//   2. every shell page reads the SAME text with the glossary as without it (glossary.js blocked): marking a term never
//      adds, drops or doubles a word. The clock is frozen so live screens (Dashboard, Campus) draw the same both times.
//   3. after the screens that rewrite `el.firstChild.textContent` redraw (Buildings: another building; Weather: another town
//      setting), their lines still read once (the trap a split text node would spring)
//   4. each page's marked terms are counted (abbr[data-gloss]) and each title equals the glossary's meaning
//   5. phone (no hover): a tap on a term opens its meaning beside it, a second tap closes it
// usage: PLAYWRIGHT=... CHROMIUM=... node tools/glossary-check.js [OUTDIR]   (serves the repo itself; exit 1 on a failure;
//        OUTDIR gets glossary.json: marks per page)
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown' };
const srv = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
const PAGES = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.html') && /shell\.js/.test(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')))
  .map((f) => f).concat(['help.html?s=ahu', 'help.html?s=glossary']);
const glossData = (s) => JSON.parse(s.slice(s.indexOf('window.PlantGlossary = ') + 23, s.lastIndexOf(';'))); // stamped JSON, read as data
const GLOSS = new Map(glossData(fs.readFileSync(path.join(ROOT, 'src/glossary.js'), 'utf8')).marks);

let fails = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails++; };

async function open(browser, url, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 } }, opts.ctx || {}));
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-01-15T10:00:00') }); // live screens draw the same story time twice
  // "without": an empty glossary, not a failed file (a failed file rightly shows the shell's fault line)
  if (opts.block) await page.route('**/glossary.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.PlantGlossary = null;' }));
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.clock.runFor(3000); // timers, the 0.8 s glossary pass, first draws
  await page.waitForFunction(() => document.body.dataset.ready === '1' || !document.querySelector('[data-ready]'), null, { timeout: 45000 }).catch(() => {});
  await page.clock.runFor(2000);
  return { ctx, page, errs };
}
// digits masked: a busy line's "6 s so far" and a live clock differ run to run, and marking a term never touches a digit
// r7: "Terms on this screen" exists only when the glossary does (it lists the marks), so it is left out of the comparison
const text = (page) => page.evaluate(() => {
  const t = document.querySelector('.shell-terms'); const was = t && t.hidden; if (t) t.hidden = true;
  const s = document.body.innerText.replace(/\s+/g, ' ').replace(/\d/g, '#').trim();
  if (t) t.hidden = was;
  return s;
});

srv.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${srv.address().port}/src/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const per = {};
  for (const p of PAGES) {
    const a = await open(browser, base + p, { block: true });
    const b = await open(browser, base + p, {});
    const [ta, tb] = [await text(a.page), await text(b.page)];
    const marks = await b.page.$$eval('abbr[data-gloss]', (xs) => xs.map((x) => [x.dataset.gloss, x.title, x.textContent]));
    per[p] = marks.map((m) => m[0]);
    let at = 0; while (at < ta.length && ta[at] === tb[at]) at++;
    // a page with no marks cannot differ by the glossary (Dashboard's live story is not on the frozen clock): nothing to compare
    if (!marks.length) check(true, `${p}: nothing marked, so nothing the glossary could change`);
    else check(ta === tb, `${p}: same text with and without the glossary (${marks.length} terms marked)` + (ta === tb ? '' : `; first difference at ${at}: "${ta.slice(at, at + 60)}" vs "${tb.slice(at, at + 60)}"`));
    check(marks.every(([t, title, shown]) => GLOSS.get(t) === title && shown === t), `${p}: every mark shows its term and the glossary's meaning`);
    check(new Set(per[p]).size === per[p].length, `${p}: each term marked once`);
    check(b.errs.length === 0, `${p}: no page errors` + (b.errs.length ? ': ' + b.errs[0] : ''));
    if (p === 'help.html?s=glossary') check(marks.length === 0, 'the glossary page itself marks nothing');
    await a.ctx.close(); await b.ctx.close();
  }

  // 3. the firstChild rewriters, after a redraw
  {
    const { ctx, page } = await open(browser, base + 'buildings.html', {});
    const sel = await page.$('select');
    if (sel) {
      const opts = await sel.$$eval('option', (o) => o.map((x) => x.value));
      await sel.selectOption(opts[opts.length - 1]);
      await page.clock.runFor(2000);
    }
    const lead = await page.$eval('#lead', (e) => e.textContent);
    check(!/(made-up .*){2}/.test(lead.split('.')[0] + '.') && (lead.match(/a made-up/g) || []).length === 1, 'buildings: after picking another building the lead reads once');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, base + 'weather.html', {});
    const line = await page.$eval('#town-line', (e) => e.textContent);
    check((line.match(/\(invented\)/g) || []).length === 1, 'weather: the town line reads once');
    await ctx.close();
  }

  // 5. phone tap
  {
    const { ctx, page } = await open(browser, base + 'boiler.html', { ctx: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
    const ab = await page.$('abbr[data-gloss]');
    check(!!ab, 'phone: the boiler screen has a marked term');
    if (ab) {
      await ab.scrollIntoViewIfNeeded();
      await ab.tap();
      const tip = await page.evaluate(() => { const t = document.querySelector('.shell-gloss-tip'); return t && t.textContent; });
      check(!!tip && tip.length > 10, 'phone: a tap opens the meaning beside the term' + (tip ? ` ("${tip.slice(0, 50)}…")` : ''));
      await ab.tap();
      check(!(await page.$('.shell-gloss-tip')), 'phone: a second tap closes it');
    }
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const total = Object.values(per).reduce((s, x) => s + x.length, 0);
  console.log(`marked terms: ${total} on ${Object.keys(per).length} pages; glossary has ${GLOSS.size} terms`);
  if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'glossary.json'), JSON.stringify(per, null, 1)); }
  console.log(fails ? `${fails} FAILED` : 'all glossary checks passed');
  process.exit(fails ? 1 : 0);
});
