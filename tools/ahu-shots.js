// Headless run of the air-handler screen: screenshots of each unit and a few hours, and any page errors.
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/ahu-shots.js OUTDIR
// Serves src/ itself on a free 127.0.0.1 port (never the :8797 server).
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
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(out, n), fullPage: true });
  const set = (k, v) => page.evaluate(([k2, v2]) => AhuApp.set(k2, v2), [k, v]);

  await page.goto(base + 'ahu.html?reset');
  await page.waitForSelector('body[data-ready="1"]');
  await shot('01-alder-cooling-design-2pm.png');
  await page.click('.tile[data-calc="cc"]');
  await shot('02-alder-cooling-coil-maths.png');
  await set('day', 'date'); await set('date', '2029-04-20'); await set('hour', 10);
  await shot('03-alder-april-economizer.png');
  await set('unit', 1); await set('day', 'heat'); await set('hour', 10);
  await shot('04-birch-heating-design-humidifier.png');
  await set('unit', 2); await set('hour', 7);
  await shot('05-cedar-wheel-frost.png');
  await set('unit', 3); await set('day', 'cool'); await set('hour', 15);
  await shot('06-dunmore-cv-cooling.png');
  await set('unit', 4); await set('hour', 15);
  await shot('07-elm-lab-100pct-oa.png');
  // each unit, each kind of day, every hour: no page errors
  for (let u = 0; u < 5; u++) for (const d of ['cool', 'heat', 'date']) { await set('unit', u); await set('day', d); for (const h of [0, 6, 9, 13, 17, 22]) await set('hour', h); }
  await set('unit', 0); await set('day', 'cool'); await set('hour', 14);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await shot('08-phone.png');
  console.log(JSON.stringify({ out, errors }, null, 1));
  await browser.close();
  server.close();
  if (errors.length) process.exit(1);
})();
