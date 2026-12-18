// Headless run of the trend screen: screenshots + a real CSV download.
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/trends-shots.js OUTDIR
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
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(out, n), fullPage: true });
  const result = {};

  await page.goto(base + 'trends.html');
  await page.waitForSelector('body[data-ready="1"]');
  await shot('01-first-load-year.png');

  // add dew point + enthalpy via the outdoor air buttons, zoom to one week
  await page.click('[data-oa="CAMPUS/WEATHER/DEWPT"]');
  await page.click('[data-oa="CAMPUS/WEATHER/ENTH"]');
  await page.evaluate(() => TrendsApp.setView(180 * 1440, 187 * 1440));
  // second axis for RH
  await page.click('[data-ax="CAMPUS/WEATHER/RH"]');
  const box = await page.locator('#chart').boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 150);
  await shot('02-july-week-two-axes-hover.png');

  // export what is on screen
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button.export-csv')]);
  const f = path.join(out, dl.suggestedFilename());
  await dl.saveAs(f);
  result.week = { file: f, name: dl.suggestedFilename() };

  // plant run: a winter week at 5-minute steps
  await page.selectOption('#src', 'plant-sim');
  await page.click('#lens button[data-d="7"]');
  await page.click('#run');
  await page.waitForFunction(() => document.querySelector('#run').disabled === false && TrendsApp.state.run && TrendsApp.state.run.source === 'plant-sim');
  await page.fill('#q', 'heat pump');
  await page.evaluate(() => { for (const id of ['PLANT/HP-1/HEAT', 'PLANT/HP-1/RUN', 'PLANT/HP/COP', 'CAMPUS/ALDER/ZONE_T']) { const el = document.querySelector(`input[data-id="${id}"]`); if (el && !el.checked) el.click(); } });
  await page.fill('#q', '');
  await page.evaluate(() => TrendsApp.setView(TrendsApp.state.view.from, TrendsApp.state.view.from + 2 * 1440));
  await page.mouse.move(box.x + box.width * 0.6, box.y + 150);
  await shot('03-plant-week-lanes.png');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('button.export-csv')]);
  const f2 = path.join(out, dl2.suggestedFilename());
  await dl2.saveAs(f2);
  result.plant = { file: f2, name: dl2.suggestedFilename() };

  // reload: the last log comes back from IndexedDB
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  result.restored = await page.textContent('#runstatus');

  // phone width
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await shot('04-phone.png');

  result.errors = errors;
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
  server.close();
  if (errors.length) process.exit(1);
})();
