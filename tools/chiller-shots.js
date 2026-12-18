// Screenshots of the chiller page for the report, plus a console-error check. Serves src/ itself on a free 127.0.0.1 port.
// Playwright is NOT a dependency of this repo (same as tools/record.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/chiller-shots.js OUTDIR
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
  const url = `http://127.0.0.1:${server.address().port}/chiller.html?reset`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.waitForTimeout(300);
  const shot = (name, sel) => (sel ? page.locator(sel).first().screenshot({ path: path.join(out, name) }) : page.screenshot({ path: path.join(out, name) }));
  const set = async (key, v) => {
    await page.evaluate(([k, val]) => { const el = document.getElementById('c-' + k); el.value = val; el.dispatchEvent(new Event('input')); }, [key, String(v)]);
    await page.waitForTimeout(900);
  };
  await shot('01-top.png');
  await page.locator('#g-machine').scrollIntoViewIfNeeded(); await shot('02-machine.png', '#g-machine');
  await shot('03-plant.png', '#g-plant');
  await shot('04-weather-tower.png', '#g-weather');
  await shot('05-low-dt.png', '#g-dt');
  await shot('06-pumps.png', '#g-pumps');
  await shot('07-sheet.png', '#sheet');
  await set('coilDTK', 4);
  await page.locator('#tiles').scrollIntoViewIfNeeded(); await shot('08-low-dt-4F.png', '#results');
  await set('coilDTK', 10);
  await set('econ', 'true'); await set('loadTons', 300); await set('twbC', 38); await set('tdbC', 45);
  await shot('09-free-cooling.png', '#results');
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(url); await page.waitForSelector('body[data-ready="1"]'); await page.waitForTimeout(300);
  await shot('10-phone.png');
  await browser.close();
  server.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  process.exitCode = errors.length ? 1 : 0;
})();
