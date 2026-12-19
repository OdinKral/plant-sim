// Screenshots of the Why screen (why.html): the top, then each lesson panel, light and phone. Fails on any page error.
// Playwright is NOT a dependency of this repo (same as tools/meters-shots.js):
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/why-shots.js OUTDIR [dark]
// It serves src/ itself on 127.0.0.1 with a random port (never :8797).
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

(async () => {
  const [out = 'out', scheme = 'light'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/why.html`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const errors = [];
  for (const [tag, vp] of [['desktop', { width: 1360, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport: vp, colorScheme: scheme });
    page.on('pageerror', (e) => errors.push(`${tag}: ${e}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag}: ${m.text()}`); });
    await page.goto(base);
    await page.waitForSelector('body[data-ready="1"]', { timeout: 120000 });
    await page.waitForTimeout(400);
    if (tag === 'phone') { await page.locator('#l1').screenshot({ path: path.join(out, `${scheme}-phone-l1.png`) }); await page.close(); continue; }
    await page.screenshot({ path: path.join(out, `${scheme}-00-top.png`) });
    for (let i = 1; i <= 6; i++) await page.locator(`#l${i}`).screenshot({ path: path.join(out, `${scheme}-l${i}.png`) });
    // every answer line must have numbers in it (no NaN, no dashes for missing values)
    for (let i = 1; i <= 6; i++) {
      const t = await page.locator(`#a${i}`).innerText();
      if (/NaN|undefined|–/.test(t) || !/\d/.test(t)) errors.push(`lesson ${i} answer looks wrong: ${t.slice(0, 120)}`);
    }
    await page.close();
  }
  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('why-shots: ok ->', out);
})();
