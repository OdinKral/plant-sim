// Smoke test: the trend screen loads headless, logs a weather year on first load, and builds a CSV.
// Needs a Chromium (CHROMIUM=/path, else Playwright's cached headless shell, else chromium on PATH).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, execFile } = require('node:child_process');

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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const root = path.join(__dirname, '..', 'src');

test('trends.html loads, logs a year of outdoor air, lists the side-menu entry and can build a CSV', async (t) => {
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
  const load = (url) => new Promise((resolve, reject) => {
    execFile(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--virtual-time-budget=8000', '--dump-dom', url],
      { timeout: 60000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  try {
    const dom = await load(base + 'trends.html');
    assert.match(dom, /data-ready="1"/, 'trends-app.js finished its first run');
    assert.match(dom, /Logged 8,760 samples/, 'a weather year was logged');
    assert.match(dom, /aria-current="page"[^>]*>Trend logs/, 'side menu highlights Trend logs');
    assert.equal((dom.match(/data-oa="/g) || []).length, 5, 'five outdoor-air buttons');
    assert.match(dom, /class="export-csv"/, 'export button present');
    assert.match(dom, /CAMPUS\/WEATHER\/OAT/, 'outdoor air temperature is a default point');
    assert.doesNotMatch(dom, /The run failed/, 'no failure message');
  } finally {
    server.close();
  }
});
