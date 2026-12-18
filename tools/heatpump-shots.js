// Screenshots of the heat-pump page, for the report. Serves src/ itself on a random 127.0.0.1 port (never :8797).
// Playwright is NOT a dependency of this repo (same as tools/record.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/heatpump-shots.js OUTDIR
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

(async () => {
  const out = process.argv[2] || 'out';
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/heatpump.html?reset`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.waitForTimeout(400);
  const shot = async (name, sel) => {
    if (sel) await page.locator(sel).first().screenshot({ path: path.join(out, name) });
    else await page.screenshot({ path: path.join(out, name) });
  };
  const set = async (id, v) => {
    await page.$eval('#' + id, (e, val) => { e.value = val; e.dispatchEvent(new Event('input')); }, String(v));
    await page.waitForTimeout(900);
  };
  await shot('01-top-tiles-and-math.png');
  await page.screenshot({ path: path.join(out, '00-full-page.png'), fullPage: true });
  await shot('02-carnot-vs-real.png', '#perf');
  await shot('03-balance-point.png', '#bal');
  await shot('04-one-day.png', '#day');
  await page.click('[data-calc="defrost"]').catch(() => {});
  await page.waitForTimeout(200);
  await shot('05-defrost-math.png', '#math');
  await set('c-lwtC', 140);
  await shot('06-hot-water-140F.png');
  await set('c-source', 'ground');
  await page.waitForTimeout(500);
  await shot('07-ground-source.png');
  await shot('08-ground-balance.png', '#bal');
  await set('c-mode', 'cool');
  await set('c-oatC', 95);
  await shot('09-cooling.png');
  await browser.close();
  server.close();
  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
})();
