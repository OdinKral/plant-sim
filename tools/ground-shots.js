// Screenshots of each view of the ground-loop page, for the report.
// Playwright is NOT a dependency of this repo (same as tools/record.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/ground-shots.js http://127.0.0.1:8797/src/ground.html?reset OUTDIR
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

(async () => {
  const [url = 'http://127.0.0.1:8797/src/ground.html?reset', out = 'out'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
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
    else await page.screenshot({ path: path.join(out, name), fullPage: false });
  };
  const set = async (id, v) => {
    await page.$eval('#' + id, (e, val) => { e.value = val; e.dispatchEvent(new Event('input')); }, String(v));
    await page.waitForTimeout(900);
  };
  await shot('01-top-tiles-and-math.png');
  await page.screenshot({ path: path.join(out, '00-full-page.png'), fullPage: true });
  // hover the sweep at the chosen flow
  const c = page.locator('#sweep canvas').first();
  const b = await c.boundingBox();
  await page.mouse.move(b.x + b.width * 0.32, b.y + b.height / 2);
  await page.waitForTimeout(200);
  await shot('02-best-flow-sweep.png', '#sweep');
  await page.mouse.move(0, 0);
  await shot('03-inside-one-bore.png', '#bore-views');
  await shot('04-field-and-g-function.png', '#field-views');
  await shot('05-long-run.png', '#long');
  await page.locator('#sheet tr[data-calc="Re"]').click();
  await page.waitForTimeout(300);
  await shot('06-calc-sheet.png', '#sheet');
  await shot('07-how-sure.png', '#howsure');
  // try 1: glycol 30 %, flow 3 gpm -> laminar
  await set('c-glycolPct', 30);
  await set('c-flowGpm', 3);
  await page.locator('[data-calc="Re"]').first().click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot('08-try1-glycol30-laminar.png');
  await shot('09-try1-sweep.png', '#sweep');
  // try 3: heating only, 30 years
  await set('c-flowGpm', 6);
  await set('c-coolEflh', 0);
  await set('c-heatEflh', 2500);
  await set('c-years', 30);
  await shot('10-try3-heating-only-drift.png', '#long');
  console.log(JSON.stringify({ errors }));
  await browser.close();
})();
