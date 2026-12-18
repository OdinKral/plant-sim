// Screenshots of the electric-meter screen (meters.html), one per section, for the report. Fails on any page error.
// Playwright is NOT a dependency of this repo (same as tools/record.js and tools/ground-shots.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/meters-shots.js OUTDIR [dark]
// It serves src/ itself on 127.0.0.1 with a random port (never :8797).
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

(async () => {
  const [out = 'out', scheme = 'light'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/meters.html`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, colorScheme: scheme });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const go = async (qs) => { await page.goto(base + (qs || '')); await page.waitForSelector('body[data-ready="1"]'); await page.waitForTimeout(250); };
  const shot = async (name, sel) => page.locator(sel).first().screenshot({ path: path.join(out, `${scheme}-${name}`) });
  await go();
  await page.screenshot({ path: path.join(out, `${scheme}-00-top.png`) });
  await shot('01-tree.png', '#s-tree');
  await shot('02-day.png', '#s-day');
  await shot('03-demand-fixed.png', '#s-demand');
  await go('?type=rolling&shave=60');
  await shot('03b-demand-rolling-shave60.png', '#s-demand');
  await go();
  await shot('04-bill.png', '#s-bill');
  await shot('05-ldc.png', '#s-ldc');
  await shot('06-heat.png', '#s-heat');
  await shot('07-compare.png', '#s-cmp');
  await go('?node=plant&day=200&hour=15');
  await shot('08-plant-tree.png', '#s-tree');
  await shot('09-plant-day.png', '#s-day');
  await page.setViewportSize({ width: 390, height: 844 });
  await go();
  await page.screenshot({ path: path.join(out, `${scheme}-10-phone.png`), fullPage: true });
  const info = await page.evaluate(() => ({ kwh: document.body.dataset.kwh, bill: document.body.dataset.bill, closed: document.body.dataset.closed }));
  console.log(JSON.stringify({ info, errors }));
  await browser.close(); server.close();
  if (errors.length) process.exit(1);
})();
