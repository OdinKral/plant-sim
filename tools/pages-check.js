// tools/pages-check.js: the GitHub Pages check (2026-12-18).
// Load every page under a /plant-sim/ subpath, record console errors, page errors and failed/404 requests, screenshot each.
// usage: PLAYWRIGHT=... CHROMIUM=... node pages-check.js BASE OUTDIR
// Every screen: the landing page plus every src/*.html (integration 2026-12-18; the list was the first four screens).
// A page that sets <body data-ready="1"> when drawn is given up to 15 s to get there.
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT);
const [base, out] = process.argv.slice(2);
const SRC = path.join(__dirname, '..', 'src');
const first = ['campus.html', 'index.html'];
const html = fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).sort((a, b) => ((first.includes(a) ? first.indexOf(a) : 9) - (first.includes(b) ? first.indexOf(b) : 9)) || a.localeCompare(b));
const pages = [''].concat(html.map((f) => 'src/' + f));
// pages whose own script sets data-ready: a script under src/ that mentions dataset.ready / data-ready, loaded by the page
const readyScripts = new Set(fs.readdirSync(SRC).filter((f) => f.endsWith('.js') && /dataset\.ready|data-ready/.test(fs.readFileSync(path.join(SRC, f), 'utf8'))));
const readyPages = new Set(html.filter((f) => [...fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/src="([^"]+\.js)"/g)].some((m) => readyScripts.has(m[1]))));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  let bad = 0;
  for (const [i, p] of pages.entries()) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('requestfailed', (r) => errs.push('failed: ' + r.url()));
    page.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + ': ' + r.url()); });
    await page.goto(base + p, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    if (p && readyPages.has(path.basename(p))) {
      await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 }).catch(() => errs.push('never set data-ready="1" (15 s)'));
    }
    // every same-site link on the page must resolve under the subpath
    const links = await page.$$eval('a[href]', (as) => as.map((a) => new URL(a.getAttribute('href'), location.href).href) /* SVG <a> too */.filter((h) => h.startsWith(location.origin)));
    for (const l of new Set(links.map((h) => h.split('#')[0]))) {
      if (!l.includes('/plant-sim/')) errs.push('link escapes subpath: ' + l);
      const r = await page.request.get(l);
      if (r.status() >= 400) errs.push('link ' + r.status() + ': ' + l);
    }
    const footer = await page.$$eval('footer', (fs) => fs.map((f) => f.textContent).join(' '));
    if (!footer.includes('Made-up data, for learning. Not affiliated with any institution.')) errs.push('footer missing');
    const name = String(i + 1).padStart(2, '0') + '-' + (p ? path.basename(p, '.html') : 'landing') + '.png';
    await page.screenshot({ path: path.join(out, name), fullPage: true });
    console.log((errs.length ? 'FAIL ' : 'ok   ') + (p || '(landing)') + `  links=${new Set(links).size}  ${name}`);
    for (const e of errs) console.log('     ' + e);
    bad += errs.length;
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} problem(s)` : 'all pages clean under /plant-sim/');
  process.exit(bad ? 1 : 0);
})();
