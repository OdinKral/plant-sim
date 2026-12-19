// Headless play of one troubleshooting challenge (and the round-3 "why" panels): screenshots, a screen recording, checks.
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/faults-shots.js OUTDIR [--video]
// Serves src/ itself on a free 127.0.0.1 port. --video records the challenge (Playwright webm, ~45 s, paced for a person).
// Exits 1 if a check fails or a page logs an error.
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

(async () => {
  const out = process.argv[2] || 'out';
  const video = process.argv.includes('--video');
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
  const errors = [], checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const wire = (page) => { page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); };
  const pause = (page, ms) => page.waitForTimeout(video ? ms : 50);

  try {
    // ---- one challenge, played like a tech would (economizer stuck at minimum, seed 2026)
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 } }, video ? { recordVideo: { dir: out, size: { width: 1280, height: 800 } } } : {}));
    const page = await ctx.newPage(); wire(page);
    const shot = (n) => page.screenshot({ path: path.join(out, n), fullPage: false });
    await page.goto(base + 'faults.html?seed=2026&level=medium&fault=econ-stuck');
    await page.waitForSelector('body[data-ready="1"]');
    await pause(page, 3500);
    await shot('01-work-order.png');
    check('work order shown', /chiller running/i.test(await page.textContent('#fx-ticket')), await page.textContent('#fx-ticket'));
    await page.click('button[data-tab="screens"]'); await pause(page, 1200);
    await page.click('button[data-screen="ahu"]'); await pause(page, 3000);
    await shot('02-ahu-screen.png');
    for (const id of ['CAMPUS/AHU-1/OA_DMPR', 'CAMPUS/AHU-1/MA_T', 'CAMPUS/AHU-1/RA_T', 'CAMPUS/WEATHER/OAT']) {
      await page.click('button[data-tab="screens"]');
      await page.click(`button[data-add="${id}"]`); await pause(page, 1500);
    }
    await page.evaluate(() => window.scrollTo(0, 260)); await pause(page, 3000);
    await shot('03-trends.png');
    check('four points on the trend', (await page.$$('#fx-tab-trend svg')).length === 4);
    await page.click('button[data-tab="field"]'); await pause(page, 1200);
    await page.click('button[data-read="linkage"]'); await pause(page, 3000);
    await shot('04-field-reading.png');
    check('the damper blades are at minimum', /20 %/.test(await page.textContent('#fx-tab-field')), await page.textContent('#fx-tab-field'));
    const steps = +(await page.textContent('#fx-steps'));
    check('steps counted (1 screen + 4 points + 2 for the trip = 7)', steps === 7, steps);
    await page.click('button[data-tab="call"]'); await pause(page, 1500);
    await page.check('input[name="fx-guess"][value="econ-stuck"]'); await pause(page, 1000);
    await page.click('#fx-submit'); await pause(page, 2500);
    const deb = await page.textContent('#fx-debrief');
    check('debrief says right and scores 88', /Right\./.test(deb) && /Score 88/.test(deb), deb.slice(0, 160));
    await page.click('#fx-replay'); await page.waitForTimeout(video ? 7500 : 6800); // the replay sweeps for ~6 s
    await page.screenshot({ path: path.join(out, '05-debrief.png'), fullPage: true });
    check('debrief marks clues on at least two charts', (await page.$$('#fx-clue-charts svg')).length >= 2);
    check('clue windows shaded', (await page.$$('#fx-clue-charts rect.fx-clue')).length >= 2);
    await pause(page, 2000);
    await ctx.close();
    if (video) { const v = await page.video(); if (v) fs.renameSync(await v.path(), path.join(out, 'challenge-econ-stuck.webm')); }

    // ---- a wrong call, on a phone: the debrief explains the tempting guess
    const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p2 = await ph.newPage(); wire(p2);
    await p2.goto(base + 'faults.html?seed=77&level=hard&fault=ch-lowcharge');
    await p2.waitForSelector('body[data-ready="1"]');
    await p2.screenshot({ path: path.join(out, '06-phone-work-order.png') });
    await p2.click('button[data-tab="call"]');
    await p2.check('input[name="fx-guess"][value="coil-fouled"]');
    await p2.click('#fx-submit');
    const d2 = await p2.textContent('#fx-debrief');
    check('wrong call: score 0 and the tempting reason shown', /Score 0/.test(d2) && /coil pressure drop and airflow are normal/.test(d2), d2.slice(0, 200));
    await p2.screenshot({ path: path.join(out, '07-phone-debrief.png'), fullPage: true });
    await ph.close();

    // ---- the two "why" panels of round 3
    const c3 = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const p3 = await c3.newPage(); wire(p3);
    await p3.goto(base + 'controls.html');
    await p3.waitForSelector('body[data-ready="1"]');
    await p3.click('#tree button[data-id="loop:2"]');
    await p3.click('#wtest');
    const mt = await p3.textContent('#mt');
    check('windup test: anti-windup off overshoots more than on', /Anti-windup is OFF/.test(mt), mt);
    await (await p3.$('#whyWindup')).screenshot({ path: path.join(out, '08-why-windup-text.png') });
    await p3.screenshot({ path: path.join(out, '09-why-windup.png'), fullPage: true });
    await p3.goto(base + 'boiler.html?reset');
    await p3.waitForSelector('body[data-ready="1"]');
    const cyc = await p3.$('#why-cycling');
    check('boiler cycling panel present', !!cyc);
    await cyc.scrollIntoViewIfNeeded();
    await p3.screenshot({ path: path.join(out, '10-why-cycling.png') });
    await c3.close();
  } catch (e) { errors.push(String(e && e.stack || e)); }
  await browser.close(); server.close();
  fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify({ checks, errors }, null, 2));
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : ' :: ' + JSON.stringify(c.detail)}`);
  for (const e of errors) console.log('ERROR ' + e);
  process.exit(checks.every((c) => c.ok) && !errors.length ? 0 : 1);
})();
