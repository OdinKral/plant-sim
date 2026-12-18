// Smoke test: the air-handler screen loads headless, draws the unit, opens no error, highlights its menu entry.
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

test('ahu.html loads, draws the schematic and charts, and reads the campus name from config', async (t) => {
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
    execFile(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--virtual-time-budget=5000', '--dump-dom', url],
      { timeout: 60000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  const campus = require('../src/config.js').instance.campus;
  try {
    const dom = await load(base + 'ahu.html?reset');
    assert.match(dom, /data-ready="1"/, 'ahu-app.js finished its first run');
    assert.match(dom, /aria-current="page"[^>]*>Air handlers/, 'side menu highlights Air handlers');
    assert.match(dom, /class="val"[^>]*data-calc="sat"/, 'schematic has a clickable supply air value');
    assert.ok((dom.match(/class="tile/g) || []).length >= 8, 'tiles drawn');
    assert.match(dom, /CAMPUS\/ALDER\/AHU-1\/SAT/, 'trend point ids listed');
    assert.ok(dom.includes(campus), 'campus name comes from config.js');
    assert.match(dom, /Mechanical cooling|Free/, 'cooling design day at 2 pm is cooling');
  } finally {
    server.close();
  }
});
