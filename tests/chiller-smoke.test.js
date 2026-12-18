// Headless smoke of chiller.html: it runs, draws every chart, fills every tile's maths, and the side menu lists it as built.
// Same Chromium lookup as smoke.test.js (CHROMIUM=, else Playwright's cached headless shell, else chromium on PATH).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, execFileSync } = require('node:child_process');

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

test('chiller.html loads headless, draws its charts and its calculation sheet', async (t) => {
  const chrome = findChromium();
  if (!chrome) { t.skip('no Chromium found (set CHROMIUM=)'); return; }
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/chiller.html?reset`;
  try {
    const dom = await new Promise((resolve, reject) => execFile(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--virtual-time-budget=8000', '--dump-dom', url],
      { timeout: 60000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out))));
    assert.match(dom, /data-ready="1"/, 'chiller-app.js finished');
    const kwt = +(dom.match(/data-kwt="([\d.]+)"/) || [])[1];
    assert.ok(kwt > 0.3 && kwt < 1.5, `plant kW/ton shown and sane (${kwt})`);
    assert.equal((dom.match(/class="chart"/g) || []).length, 9, 'nine charts');
    const tiles = [...dom.matchAll(/class="tile[^"]*" data-calc="(\w+)"/g)].map((m) => m[1]);
    const rows = new Set([...dom.matchAll(/<tr data-calc="(\w+)"/g)].map((m) => m[1]));
    assert.ok(tiles.length >= 10, `tiles drawn (${tiles.length})`);
    for (const id of tiles) assert.ok(rows.has(id), `tile ${id} opens a calculation-sheet row`);
    assert.ok(rows.size > 25, `calculation sheet filled (${rows.size} rows)`);
    assert.equal((dom.match(/class="rb"/g) || []).length, 2 * (dom.match(/type="range"/g) || []).length, 'every slider has a min and a max field');
    assert.match(dom, /<a href="chiller.html" aria-current="page">Chiller plant<\/a>/, 'side menu: built and current');
    assert.doesNotMatch(dom, /NaN|undefined/, 'no NaN or undefined on the page');
  } finally {
    server.close();
  }
});
