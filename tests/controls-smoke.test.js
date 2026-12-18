// Smoke test: the controls screen loads headless, draws its week grid, runs the before/after week and shows its menu entry.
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

test('controls.html loads, draws the schedule, runs before/after and lists the side-menu entry', async (t) => {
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
    const dom = await load(base + 'controls.html');
    assert.match(dom, /data-ready="1"/, 'the before/after week ran');
    assert.match(dom, /aria-current="page"[^>]*>Controls/, 'side menu highlights Controls');
    assert.equal((dom.match(/class="lane"/g) || []).length, 7, 'a week grid of seven days');
    assert.match(dom, /Heating delivered/, 'KPI table drawn');
    assert.match(dom, /Santulana College|id="campusName">[^<]+</, 'campus name from config.js');
    const loop = await load(base + 'controls.html#loop:0');
    assert.match(loop, /class="verdict stable"/, 'the shipped DAT loop is stable');
    const reset = await load(base + 'controls.html#reset:hw');
    assert.match(reset, /data-h="1"/, 'reset graph has draggable ends');
  } finally {
    server.close();
  }
});
