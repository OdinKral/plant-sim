// Screenshots of the boiler page for the report. Serves src/ itself on a free 127.0.0.1 port (leaves :8797 alone).
// Playwright is NOT a dependency of this repo (same as tools/record.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/boiler-shots.js OUTDIR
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
  const url = `http://127.0.0.1:${server.address().port}/boiler.html?reset`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.waitForTimeout(400);
  const shot = async (name, sel) => {
    if (sel) await page.locator(sel).first().screenshot({ path: path.join(out, name) });
    else await page.screenshot({ path: path.join(out, name), fullPage: false });
  };
  const set = async (id, v) => {
    await page.$eval('#' + id, (e, val) => { e.value = val; e.dispatchEvent(new Event('input')); }, String(v));
    await page.waitForTimeout(900);
  };
  await page.screenshot({ path: path.join(out, '00-full-page.png'), fullPage: true });
  await shot('01-top.png');
  await page.click('[data-calc="tin"]'); await page.waitForTimeout(200);
  await shot('02-math-decoupler.png', '#math');
  await shot('03-why-charts.png', '#why-charts');
  await shot('04-losses.png', '#losses');
  await shot('05-day.png', '#day');
  await shot('06-season.png', '#season-table');
  await shot('07-season-charts.png', '#season-charts');
  await set('c-oatC', 40);
  await set('c-piping', 'variable-primary');
  await shot('08-changed-variable-primary.png', '#changed');
  await set('c-staging', 'manyLowFire');
  await shot('09-many-low-fire.png', '#tiles');
  await set('c-type', 'noncondensing');
  await shot('10-noncondensing-why.png', '#why-charts');
  await set('c-oatC', 58);
  await page.click('[data-calc="cyc"]'); await page.waitForTimeout(200);
  await shot('11-cycling-math.png', '#math');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url); await page.waitForSelector('body[data-ready="1"]'); await page.waitForTimeout(300);
  await shot('12-phone.png');
  await browser.close();
  server.close();
  if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok', out);
})();
