// Screenshots of the campus screens (weather, buildings, the shell on a phone), and a page-error check.
// Serves src/ itself on a random 127.0.0.1 port (never the :8797 server). Playwright is NOT a dependency here:
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/campus-shots.js OUTDIR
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
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^\/+$/, 'index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const errors = [];
  const visit = async (file, size, shots) => {
    const page = await browser.newPage({ viewport: size });
    page.on('pageerror', (e) => errors.push(`${file}: ${e}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${file}: ${m.text()}`); });
    await page.goto(base + file);
    await page.evaluate(() => localStorage.clear());
    await page.goto(base + file);
    await page.waitForTimeout(600);
    for (const [name, act] of shots) {
      if (act) await act(page);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, name), fullPage: name.includes('full') });
    }
    await page.close();
  };
  const desk = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };
  const click = (sel) => async (p) => { await p.locator(sel).first().click(); };
  const scrollTo = (sel) => async (p) => { await p.locator(sel).first().scrollIntoViewIfNeeded(); };
  const setRange = (id, v) => async (p) => { await p.$eval('#c-' + id, (e, val) => { e.value = val; e.dispatchEvent(new Event('input')); }, String(v)); };
  const setSelect = (id, v) => async (p) => { await p.selectOption('#c-' + id, v); };

  await visit('weather.html', desk, [
    ['weather-1-top.png'], ['weather-2-psych.png', scrollTo('#psych')], ['weather-3-year-view.png', async (p) => { await click('#views button[data-v="year"]')(p); await scrollTo('#trend')(p); }],
    ['weather-4-design.png', scrollTo('#design')], ['weather-5-july-afternoon.png', async (p) => { await setRange('doy', 200)(p); await click('#views button[data-v="week"]')(p); await p.evaluate(() => window.scrollTo(0, 0)); }],
    ['weather-full.png'],
  ]);
  await visit('buildings.html', desk, [
    ['buildings-1-top.png'], ['buildings-2-day-stack.png', scrollTo('#day')], ['buildings-3-design.png', scrollTo('#design')],
    ['buildings-4-load-line.png', scrollTo('#scatter')], ['buildings-5-lab.png', async (p) => { await setSelect('bldg', 'ELM')(p); await p.evaluate(() => window.scrollTo(0, 0)); }],
    ['buildings-full.png'],
  ]);
  await visit('index.html', desk, [['shell-plant-page.png']]);
  await visit('soon.html?s=chiller', desk, [['shell-soon-chiller.png']]);
  await visit('buildings.html', phone, [['phone-1-buildings.png'], ['phone-2-drawer.png', click('.shell-open')]]);
  await visit('weather.html', phone, [['phone-3-weather.png']]);
  await browser.close();
  server.close();
  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  process.exit(errors.length ? 1 : 0);
})();
