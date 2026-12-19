// tools/flows-check.js: the keyboard and share flows that round 2 added, walked in a real browser (polish r2 2026-12-19).
//   1. the first Tab stop on a screen is "Skip to the screen", and Enter puts focus on the screen's <h1>
//   2. phone: ☰ opens the drawer and moves focus into it; Escape closes it and hands focus back to ☰
//   3. a shared-settings link made on one browser restores the same setting in a fresh one (boiler: outdoor temperature)
//   4. (round 3) a table[data-sort] sorts by a header button, both ways, from the keyboard (Meters buildings)
//   5. (round 3) an uncaught error shows one role=alert fault line on the page
// usage: PLAYWRIGHT=... CHROMIUM=... node tools/flows-check.js   (serves the repo itself on a random 127.0.0.1 port; exit 1 on a failure)
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown' };
const srv = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});

let fails = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails++; };

srv.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${srv.address().port}/src/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

  // 1. skip link
  let ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let page = await ctx.newPage();
  await page.goto(base + 'weather.html', { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement.textContent) === 'Skip to the screen', 'desktop: first Tab stop is "Skip to the screen"');
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.activeElement.tagName) === 'H1', 'desktop: Enter on it focuses the <h1>');
  await ctx.close();

  // 2. phone drawer
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page = await ctx.newPage();
  await page.goto(base + 'meters.html', { waitUntil: 'networkidle' });
  check(await page.$eval('.shell-open', (b) => b.getAttribute('aria-expanded')) === 'false', 'phone: ☰ says the menu is closed');
  await page.focus('.shell-open');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => !!document.activeElement.closest('.shell-nav')), 'phone: opening the drawer moves focus into it');
  check(await page.$eval('.shell-open', (b) => b.getAttribute('aria-expanded')) === 'true', 'phone: ☰ says the menu is open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.activeElement.classList.contains('shell-open')), 'phone: Escape closes it and focus is back on ☰');
  const stops = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); stops.push(await page.evaluate(() => !!document.activeElement.closest('.shell-nav'))); }
  check(!stops.some(Boolean), 'phone: with the drawer closed, Tab never lands in the menu');
  await ctx.close();

  // 3. shared settings link
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  page = await ctx.newPage();
  await page.goto(base + 'boiler.html', { waitUntil: 'networkidle' });
  const before = await page.$eval('#c-oatC', (e) => e.value);
  await page.$eval('#c-oatC', (e) => { e.value = String(Number(e.min) + 1); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(800);
  const want = await page.$eval('#c-oatC', (e) => e.value);
  await page.click('.shell-share');
  await page.waitForTimeout(300);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  check(/\?set=[A-Za-z0-9_-]+$/.test(link), 'share: the copied link carries ?set=');
  check(/Link copied/.test(await page.textContent('.shell-share-said')), 'share: the screen says "Link copied."');
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); // a fresh browser: nothing saved
  page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(link, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const got = await page.$eval('#c-oatC', (e) => e.value);
  check(want !== before && got === want, `share: a fresh browser opens the link at the same setting (${before} -> ${want}, got ${got})`);
  check(!/[?&]set=/.test(page.url()), 'share: the address bar is tidied after the settings are written');
  check(!errs.length, 'share: no page errors' + (errs.length ? ': ' + errs.join('; ') : ''));
  await ctx.close();

  // 4. one table helper (round 3): Meters' building table sorts by a header, both ways, from the keyboard too
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  await page.goto(base + 'meters.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('table[data-sort="meters-buildings"] button.shell-sort', { timeout: 20000 }).catch(() => {});
  const col = (i) => page.$$eval(`table[data-sort="meters-buildings"] tbody tr`, (rs, i) => rs.map((r) => parseFloat(r.cells[i].textContent.replace(/,/g, ''))), i);
  const sorted = (a, d) => a.every((v, i) => !i || (v - a[i - 1]) * d >= 0);
  const btn = 'table[data-sort="meters-buildings"] th:nth-child(3) button.shell-sort'; // kWh / year
  check(!!(await page.$(btn)), 'table: the headers are buttons');
  await page.focus(btn);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const up = await col(2);
  check(up.length > 2 && sorted(up, 1), `table: Enter on "kWh / year" sorts low to high (${up.join(', ')})`);
  check(await page.$eval('table[data-sort="meters-buildings"] th:nth-child(3)', (th) => th.getAttribute('aria-sort')) === 'ascending', 'table: the header says aria-sort="ascending"');
  await page.click(btn);
  await page.waitForTimeout(200);
  check(sorted(await col(2), -1), 'table: a second click sorts high to low');
  await ctx.close();

  // 5. one fault line (round 3): an error a screen does not catch shows on the page, not only in the console
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  page.on('pageerror', () => {}); // expected here
  await page.goto(base + 'weather.html', { waitUntil: 'networkidle' });
  check(!(await page.$('.shell-fault')), 'fault: a healthy screen shows no fault line');
  await page.evaluate(() => { setTimeout(() => { throw new Error('test fault'); }, 0); Promise.reject(new Error('test rejection')); });
  await page.waitForTimeout(300);
  const said = await page.$eval('.shell-fault', (e) => e.getAttribute('role') + ' | ' + e.textContent).catch(() => '');
  check(/^alert \| Something on this screen stopped working/.test(said), 'fault: an uncaught error shows one alert line under the title');
  check((await page.$$('.shell-fault')).length === 1, 'fault: two failures still make one line');
  await ctx.close();

  await browser.close();
  srv.close();
  console.log(fails ? `${fails} flow(s) failed` : 'all flows pass');
  process.exit(fails ? 1 : 0);
});
