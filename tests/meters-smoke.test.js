// Smoke test for meters.html: headless Chromium loads it, the roll-ups close in the page, and no hard-coded host or port is in the shipped files.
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
const root = path.join(__dirname, '..', 'src');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

test('meters.html loads, runs the year, closes the roll-ups, draws every section', async (t) => {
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
      { timeout: 60000, maxBuffer: 30 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  try {
    const dom = await load(base + 'meters.html');
    assert.match(dom, /data-ready="1"/, 'meters-app.js finished');
    assert.match(dom, /data-closed="1"/, 'every roll-up closes in the page');
    assert.ok(+(dom.match(/data-kwh="(\d+)"/) || [])[1] > 2e6, 'a year of energy');
    assert.ok(+(dom.match(/data-bill="(\d+)"/) || [])[1] > 1e5, 'a year of bills');
    assert.equal((dom.match(/class="mrow/g) || []).length >= 7, true, 'tree rows drawn');
    assert.match(dom, /The arithmetic/, 'bill math table drawn');
    assert.match(dom, /Electric meters/, 'side menu entry present');
    const rolling = await load(base + 'meters.html?type=rolling&shave=40&node=plant&month=7');
    assert.match(rolling, /data-ready="1"/); assert.match(rolling, /rolling/);
  } finally { server.close(); }
});

// 2026-12-18 polish: the stamped footer (tools/stamp-pages.js) links the CC BY licence and the public changelog; both allowed.
test('no hard-coded host or port in the screen files (relative URLs only; the sources cited as links are the only https)', () => {
  for (const f of ['meters.html', 'meters-app.js', 'engine/meters.js']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/127\.0\.0\.1|localhost|:\d{4}\b(?!\))/.test(s.replace(/\d{1,2}:\d\d/g, '')), `${f} has no host:port`);
    for (const m of s.matchAll(/(?:src|href)="(?!https:\/\/(?:www\.eia\.gov|eta-publications\.lbl\.gov|feds\.pnnl\.gov|creativecommons\.org\/licenses|github\.com\/OdinKral\/plant-sim)\/)(\/|[a-z]+:\/\/)/g)) assert.fail(`${f}: non-relative URL ${m[0]}`);
  }
});
