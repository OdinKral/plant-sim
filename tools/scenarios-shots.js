// Headless smoke + screenshots of the scenarios screen. Playwright is NOT a dependency (same as tools/ground-shots.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/scenarios-shots.js http://127.0.0.1:8831/scenarios.html OUTDIR
// Exits non-zero on any page error, a missing table, or a changed-settings row that is not shown.
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

(async () => {
  const [url = 'http://127.0.0.1:8831/scenarios.html', out = 'out'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
  const shot = (name) => page.screenshot({ path: path.join(out, name), fullPage: true });
  await shot('1-week.png');
  const cols = await page.$$eval('#cmp thead th', (t) => t.length);
  const diffs = await page.$$eval('#cmp tr.diffrow li', (t) => t.length);
  // year
  await page.selectOption('#period', 'year');
  await page.waitForFunction(() => document.querySelector('#prog').textContent === '');
  await page.waitForTimeout(600);
  await shot('2-year.png');
  // overlay a different point
  await page.selectOption('#pt', 'PLANT/CHW/SUP_T');
  await page.waitForTimeout(500);
  await shot('3-hp-cop.png');
  // edit a scenario
  await page.selectOption('#period', 'design');
  await page.click('.lib button:has-text("Edit") >> nth=0');
  await page.fill('#f-controls_setpoints_occHeatC', '68');
  await page.dispatchEvent('#f-controls_setpoints_occHeatC', 'change');
  await page.waitForTimeout(800);
  await shot('4-editor-design.png');
  await browser.close();
  console.log(JSON.stringify({ cols, diffs, errors }));
  if (errors.length || cols < 3 || diffs < 2) process.exit(1);
})();
