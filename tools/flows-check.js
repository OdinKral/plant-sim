// tools/flows-check.js: the keyboard and share flows that round 2 added, walked in a real browser (polish r2 2026-12-19).
//   1. the first Tab stop on a screen is "Skip to the screen", and Enter puts focus on the screen's <h1>
//   2. phone: ☰ opens the drawer and moves focus into it; Escape closes it and hands focus back to ☰
//   3. a shared-settings link made on one browser restores the same setting in a fresh one (boiler: outdoor temperature)
//   4. (round 3) a table[data-sort] sorts by a header button, both ways, from the keyboard (Meters buildings)
//   5. (round 3) an uncaught error shows one role=alert fault line on the page
//   6. (round 4) the units switch: SI redraws, survives screens, share links carry it, Controls follows
//   7. (round 4) the Plant page's share button still copies (the first-model note once dropped its click)
//   8. (round 5) one busy line: Campus year and Scenarios show CampusShell.busy while they run and clear it after
//   9. (round 6) prose numbers (why.html) and Campus CO₂ follow the switch; the glossary marks a term
//  10. (round 7) "Terms on this screen" from the keyboard; skip links resolve by href; phone scroll boxes are Tab stops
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
  check(/\?set=[A-Za-z0-9_-]+&units=IP$/.test(link), 'share: the copied link carries ?set= and the units (r4)');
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

  // 6. the units switch (round 4): the shell's IP/SI buttons redraw the screen in SI, the pick survives a reload and
  //    another screen, and a share link opens in SI in a fresh browser; Controls' own buttons follow the same pick.
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  page = await ctx.newPage();
  const uerrs = [];
  page.on('pageerror', (e) => uerrs.push(e.message));
  const tile = () => page.$eval('#tiles .tile .v', (e) => e.firstChild.textContent.trim()).catch(() => '');
  await page.goto(base + 'boiler.html', { waitUntil: 'networkidle' });
  check(/MBH$/.test(await tile()) && await page.$eval('.shell-units [data-u="IP"]', (b) => b.getAttribute('aria-pressed')) === 'true', `units: a fresh browser starts in IP (${await tile()})`);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('.shell-units [data-u="SI"]')]);
  check(/kW$/.test(await tile()), `units: SI on the switch redraws the tiles in SI (${await tile()})`);
  check(/°C/.test(await page.$eval('#c-oatC-o', (e) => e.textContent)), 'units: the sliders read in SI');
  await page.goto(base + 'controls.html', { waitUntil: 'networkidle' });
  check(await page.$eval('#uSI', (b) => b.getAttribute('aria-pressed')) === 'true', 'units: another screen opens in SI (Controls\' own buttons agree)');
  await page.click('#uIP');
  await page.waitForTimeout(300);
  check(await page.$eval('.shell-units [data-u="IP"]', (b) => b.getAttribute('aria-pressed')) === 'true', 'units: Controls\' IP button moves the shell switch too (one pick)');
  await page.click('.shell-units [data-u="SI"]');
  await page.waitForTimeout(300);
  check(await page.$eval('#uSI', (b) => b.getAttribute('aria-pressed')) === 'true' && page.url().endsWith('controls.html'), 'units: on Controls the switch redraws in place (no reload)');
  await page.goto(base + 'boiler.html', { waitUntil: 'networkidle' });
  await page.click('.shell-share');
  await page.waitForTimeout(300);
  const ulink = await page.evaluate(() => navigator.clipboard.readText());
  check(/[?&]units=SI$/.test(ulink), 'units: the share link says units=SI');
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  page.on('pageerror', (e) => uerrs.push(e.message));
  await page.goto(ulink, { waitUntil: 'networkidle' });
  check(/kW$/.test(await tile()), `units: a fresh browser opens the shared link in SI (${await tile()})`);
  check(!/[?&]units=/.test(page.url()), 'units: the address bar is tidied');
  check(!uerrs.length, 'units: no page errors' + (uerrs.length ? ': ' + uerrs.join('; ') : ''));
  await ctx.close();

  // 7. (round 4) the first-model note must not eat the share button's click (it rewrote innerHTML until r4: nothing copied)
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  page = await ctx.newPage();
  await page.goto(base + 'index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.clipboard.writeText('nothing'));
  await page.click('.shell-share');
  await page.waitForTimeout(300);
  check(/[?&]set=/.test(await page.evaluate(() => navigator.clipboard.readText())), 'share: the Plant (first model) page copies its link too');
  await ctx.close();

  // 8. (round 5) one busy line: Campus's full-chain year shows the shell's status line above the year with the chart
  //    aria-busy, and both go when the year lands; Scenarios' first run leaves nothing busy behind.
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  await page.goto(base + 'campus.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const during = await page.evaluate(() => {
    const sc = document.getElementById('year-scatter'), line = sc.previousElementSibling;
    return { full: document.body.dataset.yearFull, busy: sc.getAttribute('aria-busy'), line: !!(line && line.classList.contains('shell-busy') && line.getAttribute('role') === 'status') };
  });
  if (during.full === '1') check(true, 'busy: Campus year landed before we looked (nothing to see while it ran)');
  else {
    check(during.busy === 'true' && during.line, 'busy: while the full-chain year runs, the year is aria-busy with one status line above it');
    await page.waitForSelector('body[data-year-full="1"]', { timeout: 120000 }).catch(() => {});
    const after = await page.evaluate(() => ({ busy: document.getElementById('year-scatter').getAttribute('aria-busy'), lines: document.querySelectorAll('.shell-busy').length, n: document.body.dataset.busy }));
    check(after.busy === null && after.lines === 0 && after.n === '0', `busy: when the year lands the line and aria-busy go (${JSON.stringify(after)})`);
  }
  await page.goto(base + 'scenarios.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body[data-ready="1"]', { timeout: 120000 });
  const sAfter = await page.evaluate(() => ({ busy: document.getElementById('cmp').getAttribute('aria-busy'), n: document.body.dataset.busy || '0', lines: document.querySelectorAll('.shell-busy').length }));
  check(sAfter.busy === null && sAfter.n === '0' && sAfter.lines === 0, `busy: Scenarios' run leaves nothing busy (${JSON.stringify(sAfter)})`);
  await ctx.close();

  // 9. (round 6) the last fixed units: why.html's prose numbers and Campus's CO₂ tiles follow the switch; and the glossary
  //    marks a term (the full glossary walk is tools/glossary-check.js)
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  await page.goto(base + 'why.html', { waitUntil: 'networkidle' });
  check(await page.$eval('[data-units][data-both]', (e) => e.textContent) === '130 °F (54 °C)', 'prose: Why reads "130 °F (54 °C)" in IP');
  await page.goto(base + 'why.html?units=SI', { waitUntil: 'networkidle' });
  const proseSI = await page.$$eval('[data-units]', (xs) => xs.map((x) => x.textContent));
  check(proseSI[0] === '54 °C (130 °F)' && proseSI.every((t) => /°C/.test(t) && !/^\d+ °F$/.test(t)), `prose: Why reads every marked number in °C in SI (${proseSI.join(' | ')})`);
  await page.goto(base + 'campus.html?units=SI', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const co2 = await page.evaluate(() => document.body.innerText.match(/CO₂\s*\n?\s*[\d,.]+ (kg\/h|lb\/h)/));
  check(!!co2 && co2[1] === 'kg/h', 'CO₂: Campus shows kg/h in SI' + (co2 ? ` ("${co2[0].replace(/\s+/g, ' ')}")` : ' (tile not found)'));
  await page.waitForTimeout(1500);
  check(await page.$$eval('abbr[data-gloss]', (xs) => xs.length) > 0, 'glossary: Campus marks at least one term');
  await page.evaluate(() => localStorage.setItem('plant-sim.units', 'IP'));
  await ctx.close();

  // 10. (round 7) keyboard paths axe asked for: "Terms on this screen" opens from the keyboard and lists each mark's meaning;
  //     a skip link resolves by its href (Meters' <h1> has its own id); a phone table that scrolls sideways gets a Tab stop
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  await page.goto(base + 'chiller.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  check(await page.$eval('.shell-terms', (d) => !d.hidden), 'terms: Chiller plant shows "Terms on this screen"');
  await page.keyboard.press('Tab'); // the skip link (flow 1), then Enter puts focus on the <h1>, as a keyboard reader would
  await page.keyboard.press('Enter');
  let found = false;
  for (let i = 0; i < 12 && !found; i++) { await page.keyboard.press('Tab'); found = await page.evaluate(() => !!document.activeElement.closest('.shell-terms')); }
  check(found, 'terms: reached by Tab within 12 stops of the <h1>');
  if (found) await page.keyboard.press('Enter'); else await page.focus('.shell-terms > summary').then(() => page.keyboard.press('Enter')); // a miss must not press Enter on a link
  await page.waitForFunction(() => document.querySelector('.shell-terms dt'), null, { timeout: 3000 }).catch(() => {}); // filled on the toggle event (async)
  const terms = await page.evaluate(() => ({ open: document.querySelector('.shell-terms').open,
    dt: [...document.querySelectorAll('.shell-terms dt')].map((x) => x.textContent), dd: [...document.querySelectorAll('.shell-terms dd')].map((x) => x.textContent),
    marks: [...document.querySelectorAll('abbr[data-gloss]')].map((a) => [a.dataset.gloss, a.title]) }));
  check(terms.open && terms.dt.length === terms.marks.length && terms.marks.every(([t, m], i) => terms.dt[i] === t && terms.dd[i] === m),
    `terms: Enter opens it, one meaning per mark (${terms.dt.join(', ')})`);
  await page.goto(base + 'meters.html', { waitUntil: 'networkidle' });
  check(await page.$eval('.shell-skip', (a) => !!document.querySelector(a.getAttribute('href'))), 'skip: Meters\' skip link points at an element that exists');
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page = await ctx.newPage();
  await page.goto(base + 'controls.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const box = await page.evaluate(() => [...document.querySelectorAll('[data-scrollbox]')].map((e) => e.tabIndex === 0 && e.scrollWidth > e.clientWidth));
  check(box.length > 0 && box.every(Boolean), `scroll boxes: on a phone, Controls' sideways tables are Tab stops (${box.length})`);
  await ctx.close();

  await browser.close();
  srv.close();
  console.log(fails ? `${fails} flow(s) failed` : 'all flows pass');
  process.exit(fails ? 1 : 0);
});
