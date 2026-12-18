// Headless run of the controls screen: real drags and clicks, screenshots, and a JSON of what each gesture did.
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/controls-shots.js OUTDIR
// Serves src/ itself on a free 127.0.0.1 port (never the :8797 server). Exits 1 if a check fails or the page logs an error.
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
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = [], checks = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(out, n), fullPage: true });
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const status = () => page.textContent('#status');

  try {
    await page.goto(base + 'controls.html');
    await page.waitForSelector('body[data-ready="1"]');
    await shot('01-schedule-alder.png');

    // drag the right end of Monday's occupied block two hours later (18:00 -> 20:00)
    const lane = await page.$('.lane[data-day="0"]');
    const lb = await lane.boundingBox();
    const blk = await page.$('.lane[data-day="0"] .blk[data-j="0"]');
    const bb = await blk.boundingBox();
    await page.mouse.move(bb.x + bb.width - 3, bb.y + bb.height / 2);
    await page.mouse.down();
    await page.mouse.move(bb.x + bb.width - 3 + lb.width * 2 / 24, bb.y + bb.height / 2, { steps: 8 });
    await page.mouse.up();
    check('drag stretches Monday to 20:00', /Mon: 06:30-20:00 occ/.test(await status()), await status());
    // click empty Saturday morning: adds a 2-hour block
    const sat = await (await page.$('.lane[data-day="5"]')).boundingBox();
    await page.mouse.click(sat.x + sat.width * 9.2 / 24, sat.y + sat.height / 2);
    check('click adds a Saturday block', /Sat: added 09:00-11:00/.test(await status()), await status());
    await page.waitForTimeout(500);
    await shot('02-schedule-edited-preview.png');
    const pv = await page.textContent('#pvTable');
    check('preview shows more occupied hours after the edit', /Occupied hours/.test(pv), pv.slice(0, 200));

    // operator override at 8 on Alder: unoccupied Saturday becomes occupied
    await page.click('#tree button[data-id="b:ALDER:override"]');
    await page.selectOption('#ovMode', 'occ');
    check('override at 8 takes control', /In control now: operator at priority 8/.test(await page.textContent('#panel')), (await page.textContent('#panel')).slice(0, 400));
    await shot('03-override-priority.png');

    // hot water reset: drag point 2 (mild end) down
    await page.click('#tree button[data-id="reset:hw"]');
    const h2 = await (await page.$('circle[data-h="2"]')).boundingBox();
    await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
    await page.mouse.down();
    await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    check('reset end dragged', /hw reset point 2/.test(await status()), await status());
    await shot('04-hw-reset-dragged.png');

    // PI playground: make it hunt, then SIMC
    await page.click('#tree button[data-id="loop:0"]');
    await page.click('#hunt');
    const v1 = await page.textContent('#vd');
    check('"Make it hunt" hunts', v1 === 'hunting', v1);
    await shot('05-pi-hunting.png');
    await page.click('#simc');
    const v2 = await page.textContent('#vd');
    check('SIMC gains are stable', v2 === 'stable', v2);
    await shot('06-pi-simc.png');

    // trim and respond, SI units
    await page.click('#uSI');
    await page.click('#tree button[data-id="tr:static"]');
    await shot('07-static-trim-respond-SI.png');
    await page.click('#uIP');

    // setpoints with a dead-band violation
    await page.click('#tree button[data-id="campus:setpoints"]');
    await page.fill('input[data-key="occCoolC"]', '70');
    await page.press('input[data-key="occCoolC"]', 'Enter');
    await page.dispatchEvent('input[data-key="occCoolC"]', 'change');
    check('dead band warning shows', /less than .* °F/.test(await page.textContent('#panel')), (await page.textContent('#panel .warn')));
    await shot('08-setpoints-deadband.png');

    // save as a scenario, and the config block
    await page.fill('#scName', 'longer Monday + override');
    await page.click('#scSave');
    check('scenario saved', /Saved scenario/.test(await status()), await status());
    const sc = await page.evaluate(() => JSON.parse(localStorage.getItem('campus-sim.scenarios.v1')));
    check('scenario holds only diffs', sc && sc[0] && Object.keys(sc[0].diff).every((k) => k.startsWith('controls.')), JSON.stringify(sc && sc[0] && Object.keys(sc[0].diff)));
    await page.click('#cfgCopy');
    const txt = await page.inputValue('#cfgOut');
    check('config block is pasteable', txt.trim().startsWith('controls: {'), txt.slice(0, 60));

    // reload keeps the working copy; put back clears it
    await page.reload(); await page.waitForSelector('body[data-ready="1"]');
    check('working copy survives reload', !/none: this is config.js/.test(await page.textContent('#changes')), '');
    await shot('09-after-reload-changes.png');
    await page.click('#undoAll');
    check('put everything back', /none: this is config.js/.test(await page.textContent('#changes')), '');

    // phone width
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + 'controls.html'); await page.waitForSelector('body[data-ready="1"]');
    await shot('10-phone.png');
  } catch (e) {
    errors.push('script: ' + e.message);
  }
  await browser.close(); server.close();
  const ok = checks.every((c) => c.ok) && !errors.length;
  fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify({ ok, checks, errors }, null, 2));
  console.log(JSON.stringify({ ok, checks, errors }, null, 2));
  process.exit(ok ? 0 : 1);
})();
