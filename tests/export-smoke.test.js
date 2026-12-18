// Headless smoke: every screen has Export CSV buttons, and clicking each one downloads a CSV with a unit-bearing header and rows.
// Needs Playwright (not a dependency of this repo): PLAYWRIGHT=/path/to/node_modules/playwright; CHROMIUM=/path/to/chrome-headless-shell
// (found in the Playwright cache if unset). Skips with a message when either is missing.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache).filter((x) => x.startsWith('chromium_headless_shell-')).sort().reverse()) {
      for (const p of [path.join(cache, d, 'chrome-linux', 'headless_shell'), path.join(cache, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell')]) if (fs.existsSync(p)) return p;
    }
  }
  for (const c of ['chromium', 'chromium-browser', 'google-chrome']) { try { return execFileSync('which', [c]).toString().trim(); } catch { /* next */ } }
  return null;
}
const T = require('../src/engine/trends.js');
const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PAGES = (process.env.EXPORT_PAGES ? process.env.EXPORT_PAGES.split(',') : null) || ['campus', 'weather', 'buildings', 'chiller', 'heatpump', 'boiler', 'ground', 'ahu', 'meters', 'controls', 'index', 'dashboard'];
const SLOW = { campus: 120000 };

test('every screen: each Export button downloads a CSV (header with units, at least one row)', async (t) => {
  let pw;
  try { pw = require(process.env.PLAYWRIGHT || 'playwright'); } catch { t.skip('Playwright not found (set PLAYWRIGHT=)'); return; }
  const chrome = findChromium();
  if (!chrome) { t.skip('no Chromium found (set CHROMIUM=)'); return; }
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await pw.chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const seen = {};
  try {
    for (const name of PAGES) {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(base + (name === 'index' ? 'index.html' : name + '.html'));
      await page.waitForSelector('.export-bar button.export-csv', { timeout: 20000 });
      const n = await page.locator('.export-bar button.export-csv').count();
      assert.ok(n >= 1, `${name}: an Export CSV button`);
      assert.equal(await page.locator('.export-bar button.export-csv').first().innerText(), 'Export CSV', `${name}: first button reads "Export CSV"`);
      seen[name] = [];
      for (let i = 0; i < n; i++) {
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: SLOW[name] || 30000 }), page.locator('.export-bar button.export-csv').nth(i).click()]);
        const file = await dl.path();
        const lines = fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
        const head = T.parseCSV(lines[0] + '\r\n')[0];
        assert.match(dl.suggestedFilename(), /^santulana-[a-z]+(-[a-z-]+)?-\d{4}-\d\d-\d\d\.csv$/, `${name}: file name ${dl.suggestedFilename()}`);
        assert.ok(lines.length >= 2, `${name} #${i}: header and at least one row`);
        assert.ok(head.length >= 2 && head.slice(1).every((h) => /\[.+\]$/.test(h)), `${name} #${i}: every header cell after the first has a [unit]: ${lines[0].slice(0, 200)}`);
        assert.ok(lines.slice(1).every((l) => !/NaN|undefined|Infinity/.test(l)), `${name} #${i}: no NaN/undefined`);
        seen[name].push({ file: dl.suggestedFilename(), rows: lines.length - 1 });
      }
      assert.deepEqual(errs, [], `${name}: no page errors`);
      await ctx.close();
    }
    const camp = seen.campus && seen.campus.find((x) => /year/.test(x.file));
    assert.ok(!seen.campus || (camp && camp.rows === 8760), `campus "Download all": 8760 hourly rows, got ${camp && camp.rows}`);
    if (process.env.EXPORT_SMOKE_LOG) console.log(JSON.stringify(seen));
  } finally { await browser.close(); server.close(); }
});
