// tools/campus-screen-shots.js: pictures of the Campus screen (campus.html) once the full-chain year has landed, and a page-error check.
// Playwright is NOT a dependency here. Serve the repo's PARENT folder so the pages sit under /plant-sim/ (as on Pages), then:
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/campus-screen-shots.js http://127.0.0.1:PORT/plant-sim/ OUTDIR
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT);
const [base, out] = process.argv.slice(2);
const SHOTS = [
  ['campus-heating-design-0800', 'src/campus.html?day=heating&hour=8', 1440],
  ['campus-cooling-design-1500-limit', 'src/campus.html?day=cooling&hour=15&limit=700', 1440],
  ['campus-jan-21-0700-colder-10F', 'src/campus.html?day=21&hour=7&shift=-10', 1440],
  ['campus-phone', 'src/campus.html?day=cooling&hour=15', 390],
];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  let bad = 0;
  for (const [name, url, width] of SHOTS) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: width < 600 ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    const t0 = Date.now();
    await page.goto(base + url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.body.dataset.yearFull === '1', null, { timeout: 120000 }).catch(() => errs.push('full-chain year never landed (120 s)'));
    const info = await page.evaluate(() => ({ resid: document.body.dataset.residPct, year: document.body.dataset.yearResidPct, status: (document.getElementById('year-status') || {}).textContent }));
    await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
    console.log(`${errs.length ? 'FAIL' : 'ok  '} ${name}  ${((Date.now() - t0) / 1000).toFixed(1)} s  hour off ${(+info.resid).toExponential(1)} %  year off ${(+info.year).toExponential(1)} %  | ${info.status}`);
    for (const e of errs) console.log('     ' + e);
    bad += errs.length;
    await ctx.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
