// Smoke test: serve src/ on 127.0.0.1, load the page in headless Chromium, check it ran the week.
// Needs a Chromium: set CHROMIUM=/path, else it tries Playwright's cached headless shell, then chromium on PATH.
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
    const shells = fs.readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const d of shells) {
      const p = path.join(cache, d, 'chrome-linux', 'headless_shell');
      if (fs.existsSync(p)) return p;
      const p2 = path.join(cache, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(p2)) return p2;
    }
  }
  for (const c of ['chromium', 'chromium-browser', 'google-chrome']) {
    try { return execFileSync('which', [c]).toString().trim(); } catch { /* next */ }
  }
  return null;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const root = path.join(__dirname, '..', 'src');

test('page loads headless and runs a week', async (t) => {
  const chrome = findChromium();
  if (!chrome) { t.skip('no Chromium found (set CHROMIUM=)'); return; }
  const server = http.createServer((req, res) => {
    const f = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^\/+$/, 'index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const { execFile } = require('node:child_process');
  const load = (url) => new Promise((resolve, reject) => {
    execFile(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--virtual-time-budget=5000', '--dump-dom', url],
      // the glossary's <abbr data-gloss> wrappers (shell.js, r6) are unwrapped so these checks read the text as written
      { timeout: 60000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out.replace(/<abbr data-gloss="[^"]*" title="[^"]*">([^<]*)<\/abbr>/g, '$1'))));
  });
  try {
    const dom = await load(base + 'index.html');
    assert.match(dom, /data-ready="1"/, 'app.js finished a run');
    const cost = +(dom.match(/data-cost="([\d.]+)"/) || [])[1];
    assert.ok(cost > 0, `week cost shown (${cost})`);
    assert.equal((dom.match(/class="chart"/g) || []).length, 5, 'five charts drawn');
    assert.match(dom, /Heat from heat pumps/);

    const dash = await load(base + 'dashboard.html?still');
    assert.match(dash, /data-ready="1"/, 'dashboard.js finished');
    assert.equal((dash.match(/class="bcard"/g) || []).length, 4, 'four building cards');
    assert.match(dash, /°F outside/, 'plain-language sentence written');
    assert.match(dash, /cost <b>\$[\d,]+<\/b> less/, 'one-small-thing card filled');

    const ground = await load(base + 'ground.html?reset');
    assert.match(ground, /data-ready="1"/, 'ground-app.js finished');
    assert.ok(Number.isFinite(+(ground.match(/data-ewt="(-?[\d.]+)"/) || [])[1]), 'design EWT computed');
    assert.equal((ground.match(/class="chart"/g) || []).length, 9 + 2, 'six sweep charts, depth, g, long run + two pictures');
    assert.ok((ground.match(/<tr data-calc=/g) || []).length > 20, 'calculation sheet filled');
    assert.match(ground, /lowest total power is at <b>[\d.]+ gpm per bore<\/b>/, 'best-flow verdict written');
    assert.equal((ground.match(/class="rb"/g) || []).length, 2 * (ground.match(/type="range"/g) || []).length, 'every slider has a min and a max field');
    assert.match(ground, /id="reset-ranges"/, 'reset ranges link present');
    assert.match(ground, /<svg[^>]*aria-label="Cross-section of one bore"/, 'cross-section drawn');

    const boiler = await load(base + 'boiler.html?reset');
    assert.match(boiler, /data-ready="1"/, 'boiler-app.js finished');
    assert.equal((boiler.match(/class="chart"/g) || []).length, 2 + 1 + 1 + 4 + 2, 'why ×2, cycling, losses, day ×4, season ×2');
    assert.ok((boiler.match(/<tr data-calc=/g) || []).length >= 15, 'calculation sheet filled');
    assert.equal((boiler.match(/class="rb"/g) || []).length, 2 * (boiler.match(/type="range"/g) || []).length, 'every slider has a min and a max field');
    assert.match(boiler, /% efficient\./, 'hour sentence written');
    assert.match(boiler, /aria-current="page"[^>]*>Boiler</, 'side menu shows Boiler as the current screen');
    assert.doesNotMatch(boiler, /NaN/, 'no NaN on the page');
    // campus screens (2026-12-18): the shared side menu on every page, weather, buildings, the placeholder
    for (const [name, dom] of [['index', await load(base + 'index.html')], ['dashboard', dash], ['ground', ground], ['assumptions', await load(base + 'assumptions.html')]]) {
      assert.match(dom, /<nav class="shell-nav"/, `${name}: side menu drawn`);
      assert.match(dom, /href="buildings.html"/, `${name}: menu lists Buildings`);
    }
    const weather = await load(base + 'weather.html?reset');
    assert.match(weather, /data-ready="1"/, 'weather-app.js finished');
    assert.ok(Number.isFinite(+(weather.match(/data-oat="(-?[\d.]+)"/) || [])[1]), 'weather hour computed');
    assert.equal((weather.match(/<button type="button" class="tile/g) || []).length, 8 + 5, 'eight hour tiles + five year tiles');
    assert.match(weather, /aria-label="Psychrometric chart"/, 'psychrometric chart drawn');
    assert.match(weather, /aria-label="Cooling design day"/, 'design days drawn');
    assert.match(weather, /aria-current="page"[^>]*>Weather/, 'menu marks Weather as current');

    const bldg = await load(base + 'buildings.html?reset');
    assert.match(bldg, /data-ready="1"/, 'buildings-app.js finished');
    const heat = +(bldg.match(/data-heat-kw="([\d.]+)"/) || [])[1], hand = +(bldg.match(/data-hand-kw="([\d.]+)"/) || [])[1];
    assert.ok(heat > 0 && Math.abs(heat - hand) / hand < 0.01, `page design heating ${heat} kW matches its hand calc ${hand} kW`);
    assert.match(bldg, /aria-label="Heat in and out, hour by hour"/, 'day stack drawn');
    assert.match(bldg, /aria-label="Every other hour of the year"/, 'load-line scatter drawn');
    assert.ok((bldg.match(/<option /g) || []).length >= 5, 'campus buildings listed from config');

    // the placeholder, shown with whichever screen is still unbuilt (integration 2026-12-18: chiller landed, so read the list)
    const unbuilt = /\{ id: '([a-z]+)', label: '([^']+)'[^}]*built: false/.exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'shell.js'), 'utf8'));
    const soon = await load(base + 'soon.html?s=' + (unbuilt ? unbuilt[1] : 'nothing'));
    if (unbuilt) assert.ok(soon.includes(`${unbuilt[2]}: coming soon`), 'placeholder names its screen');
    else assert.match(soon, /coming soon/, 'placeholder still renders');
    const hp = await load(base + 'heatpump.html?reset');
    assert.match(hp, /data-ready="1"/, 'heatpump-app.js finished');
    const cop = +(hp.match(/data-cop="([\d.]+)"/) || [])[1];
    assert.ok(cop > 1 && cop < 8, `heat pump COP shown (${cop})`);
    assert.equal((hp.match(/class="chart"/g) || []).length, 10, 'perf (5), balance (2) and day (3) charts');
    assert.ok((hp.match(/<tr data-calc=/g) || []).length >= 15, 'calculation sheet filled');
    assert.equal((hp.match(/class="rb"/g) || []).length, 2 * (hp.match(/type="range"/g) || []).length, 'every slider has a min and a max field');
    assert.match(hp, /a perfect machine would get COP/, 'Carnot sentence written');
    assert.match(hp, /href="heatpump.html" aria-current="page"/, 'menu highlights the heat pump screen');

    // the Campus screen (integration 2026-12-18): drawn, a building per config entry, and the hour's and year's energy balance closes
    const campus = await load(base + 'campus.html?day=heating&hour=8');
    assert.match(campus, /data-ready="1"/, 'campus-app.js finished (day and year)');
    assert.match(campus, /aria-label="Site map of the made-up campus"/, 'site map drawn');
    const resid = +(campus.match(/data-resid-pct="([^"]+)"/) || [])[1], yresid = +(campus.match(/data-year-resid-pct="([^"]+)"/) || [])[1];
    assert.ok(resid < 1, `hour balance closes within 1 % (${resid})`);
    assert.ok(yresid < 1, `year balance closes within 1 % (${yresid})`);
    assert.ok((campus.match(/href="buildings.html\?bldg=/g) || []).length >= 2 * 5, 'every building links to its screen, from the map and the table');
    assert.match(campus, /href="boiler.html\?doy=21&amp;hour=8&amp;unit=B-1"/, 'machines link to their screen with the same hour');
    assert.match(campus, /aria-current="page"[^>]*>Campus/, 'menu marks Campus as current');
    assert.doesNotMatch(campus, /NaN/, 'no NaN on the page');
  } finally {
    server.close();
  }
});
