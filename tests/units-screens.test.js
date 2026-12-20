// tests/units-screens.test.js: the units switch reaches every screen (polish r4 2026-12-19).
// Each screen is opened headless twice, with ?units=IP and ?units=SI (the share-link form, which shell.js writes before the
// screen's script runs), and the PRIMARY numbers on it must change system. "Primary" is what each row's patterns catch: the
// big tile values, a slider's readout, a table cell; the smaller "(other units)" beside them are allowed either way.
// A new screen on units.js: add a row. Needs a Chromium (CHROMIUM=/path, else Playwright's cached headless shell).
const test = require('node:test');
const assert = require('node:assert/strict');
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

// page, budget (virtual ms), and per check: a regex whose group 1 is the unit symbol of a primary number, and the symbols
// expected in IP and in SI. Every match must be in the expected system; at least `min` matches (default 1) must be found.
const NUM = '[\\u2212\\-]?[\\d,]+(?:\\.\\d+)?';
const ROWS = [
  { page: 'boiler.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|MBH|kW)`, 'g'), ip: ['°F', 'MBH'], si: ['°C', 'kW'], min: 4 },
    { what: 'outdoor-air slider', re: new RegExp(`id="c-oatC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'boiler size slider', re: new RegExp(`id="c-inputKW-o">${NUM} (MBH|kW)`, 'g'), ip: ['MBH'], si: ['kW'] },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (°F|°C) supply`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },
  // rows: chiller, heatpump
  { page: 'chiller.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|K|tons)`, 'g'), ip: ['°F', 'tons'], si: ['°C', 'K'], min: 4 },
    { what: 'chilled-water setpoint slider', re: new RegExp(`id="c-chwsC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'chiller size slider', re: new RegExp(`id="c-tonsEach-o">${NUM} (tons|kW)`, 'g'), ip: ['tons'], si: ['kW'] },
    { what: 'pump head slider', re: new RegExp(`id="c-cwHeadM-o">${NUM} (ft|kPa)`, 'g'), ip: ['ft'], si: ['kPa'] },
    { what: 'rated efficiency slider', re: new RegExp(`id="c-flKwPerTon-o">${NUM} (kW/ton|kW/kW)`, 'g'), ip: ['kW/ton'], si: ['kW/kW'] },
    { what: 'verdict sentence', re: new RegExp(`<b>${NUM} (°F|°C)</b> wet bulb`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (°F|°C) supply`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },
  { page: 'heatpump.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'], min: 3 },
    { what: 'outdoor-air slider', re: new RegExp(`id="c-oatC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'hot-water slider', re: new RegExp(`id="c-lwtC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'balance sentence', re: new RegExp(`<b>${NUM} (°F|°C) \\(`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (°F|°C) condensing`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },

  // rows: ground, ahu
  { page: 'ground.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|K|Btu/h·ft|W/m)<small>`, 'g'), ip: ['°F', 'Btu/h·ft'], si: ['°C', 'K', 'W/m'], min: 4 },
    { what: 'ground temp slider', re: new RegExp(`id="c-tgC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'depth slider', re: new RegExp(`id="c-depthM-o">${NUM} (ft|m) `, 'g'), ip: ['ft'], si: ['m'] },
    { what: 'flow slider (stored in gpm)', re: new RegExp(`id="c-flowGpm-o">${NUM} (gpm|L/s)`, 'g'), ip: ['gpm'], si: ['L/s'] },
    { what: 'best-flow sentence', re: new RegExp(`lowest total power is at <b>${NUM} (gpm|L/s) per bore`, 'g'), ip: ['gpm'], si: ['L/s'] },
    { what: 'cross-section labels', re: new RegExp(`(?:in|out|wall): ${NUM} (°F|°C)<`, 'g'), ip: ['°F'], si: ['°C'], min: 3 },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (°F|°C) (?:to the field|back from it)`, 'g'), ip: ['°F'], si: ['°C'], min: 2 },
  ] },
  { page: 'ahu.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|tons|MBH|gpm|L/s|cfm|m³/s)<`, 'g'), ip: ['°F', 'tons', 'MBH', 'gpm', 'cfm'], si: ['°C', 'L/s', 'm³/s'], min: 4 },
    { what: 'supply air slider', re: new RegExp(`id="c-satLowC-o">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'static pressure slider', re: new RegExp(`id="c-spDesignPa-o">${NUM} (in\\. w\\.c\\.|Pa) `, 'g'), ip: ['in. w.c.'], si: ['Pa'] },
    { what: 'zone table head', re: />Discharge (°F|°C)</g, ip: ['°F'], si: ['°C'] },
    { what: 'hand-off sentence', re: new RegExp(`Chilled-water plant: <b>${NUM} (tons|kW)</b> at <b>${NUM} (?:gpm|L/s)`, 'g'), ip: ['tons'], si: ['kW'] },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (°F|°C)<`, 'g'), ip: ['°F'], si: ['°C'], min: 4 },
  ] },

  // rows: buildings, weather, campus
  { page: 'buildings.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|MBH|kW|tons|cfm|m³/s|kBtu/ft²|kWh/m²)<`, 'g'), ip: ['°F', 'MBH', 'tons', 'cfm', 'kBtu/ft²'], si: ['°C', 'kW', 'm³/s', 'kWh/m²'], min: 5 },
    { what: 'floor area slider', re: new RegExp(`for="c-ft2"><span>Floor area</span><output>${NUM} (ft²|m²)`, 'g'), ip: ['ft²'], si: ['m²'] },
    { what: 'heating setpoint slider', re: new RegExp(`for="c-heatF"><span>Heating setpoint</span><output>${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'window U slider', re: new RegExp(`for="c-winU"><span>Window U</span><output>${NUM} (Btu/h·ft²·°F|W/m²·K)`, 'g'), ip: ['Btu/h·ft²·°F'], si: ['W/m²·K'] },
    { what: 'lead sentence', re: new RegExp(`a made-up [^,<]*, ${NUM} (ft²|m²) on`, 'g'), ip: ['ft²'], si: ['m²'] },
    { what: 'design-day note', re: new RegExp(`Cooling: ${NUM} (°F|°C) peak`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },
  { page: 'weather.html', checks: [
    { what: 'tile values', re: new RegExp(`class="v">${NUM} (°F|°C|gr/lb|g/kg|Btu/lb|kJ/kg|Btu/h·ft²|W/m²|mph|m/s)<`, 'g'), ip: ['°F', 'gr/lb', 'Btu/lb', 'Btu/h·ft²', 'mph'], si: ['°C', 'g/kg', 'kJ/kg', 'W/m²', 'm/s'], min: 10 },
    { what: 'average slider', re: new RegExp(`for="c-meanF"><span>Year-round average</span><output>${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'swing slider', re: new RegExp(`for="c-seasonF"><span>[^<]*</span><output>${NUM} (°F|K)`, 'g'), ip: ['°F'], si: ['K'] },
    { what: 'design-day note', re: new RegExp(`Heating: ${NUM} (°F|°C) held`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'psychrometric chart axis', re: /rotate\(-90\)" text-anchor="middle">(grains \/ lb dry air|g water \/ kg dry air)</g, ip: ['grains / lb dry air'], si: ['g water / kg dry air'] },
  ] },
  // Campus runs its year in a worker: a larger virtual budget, and the checks are on what the day draws when ready
  { page: 'campus.html', budget: 20000, checks: [
    { what: 'temperature tile', re: new RegExp(`data-k="oat"><div class="k">Outdoor air</div><div class="v">${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'heating tile', re: new RegExp(`data-k="heat"><div class="k">Heating load</div><div class="v">${NUM} (MBH|kW)`, 'g'), ip: ['MBH'], si: ['kW'] },
    { what: 'year heating tile', re: new RegExp(`data-k="y-heat"><div class="k">Heating, year</div><div class="v">${NUM} (MMBtu|MWh)`, 'g'), ip: ['MMBtu'], si: ['MWh'] },
    { what: 'held-at slider', re: new RegExp(`for="c-holdF"><span>Held at</span><output>${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'shift slider', re: new RegExp(`for="c-shiftF"><span>[^<]*</span><output>${NUM} (°F|K)`, 'g'), ip: ['°F'], si: ['K'] },
    { what: 'table cells', re: new RegExp(`class="n">${NUM} (°F|°C|gpm|L/s|cfm|m³/s)<`, 'g'), ip: ['°F', 'gpm', 'cfm'], si: ['°C', 'L/s', 'm³/s'], min: 10 },
    { what: 'drawing labels', re: new RegExp(`class="val"[^>]*>${NUM} (MBH|kW|tons)<`, 'g'), ip: ['MBH', 'tons'], si: ['kW'], min: 2 },
  ] },

  // rows: meters, controls, trends
  { page: 'meters.html', checks: [
    { what: 'year-per-area tile', re: new RegExp(`kWh = ${NUM} kWh per (ft²|m²) on ${NUM} (?:ft²|m²)`, 'g'), ip: ['ft²'], si: ['m²'] },
  ] },
  { page: 'controls.html', checks: [ // its own IP/SI buttons are the same pick as the shell's switch
    { what: 'panel buttons', re: /id="u(IP|SI)" type="button" aria-pressed="true"/g, ip: ['IP'], si: ['SI'] },
    { what: 'temperatures', re: new RegExp(`${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },
  { page: 'trends.html', checks: [
    { what: 'panel buttons', re: /id="u(IP|SI)" type="button" aria-pressed="true"/g, ip: ['IP'], si: ['SI'] },
    { what: 'point values', re: new RegExp(`${NUM} (°F|°C)`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },

  // rows (polish r5): why
  { page: 'why.html', checks: [ // sliders have no ids: the label text, then the <input>, then the <output>
    { what: 'temperature sliders', re: new RegExp(`(?:Return water|Outdoor air|Base temperature|Wet bulb) <input[^>]*><output>${NUM} (°F|°C)<`, 'g'), ip: ['°F'], si: ['°C'], min: 4 },
    { what: 'chiller sensitivity slider', re: /Extra chiller sensitivity <input[^>]*><output>[\d.]+ (%\/°F|%\/K)</g, ip: ['%/°F'], si: ['%/K'] },
    { what: 'answer sentences', re: new RegExp(`(?:Return water at|At|Wet bulb|The rule aims at) <b>${NUM} (°F|°C)</b>`, 'g'), ip: ['°F'], si: ['°C'], min: 3 },
    { what: 'degree-day slopes', re: /kWh(?:<\/b>)? per (?:heating |cooling )?(°F|K)-day/g, ip: ['°F'], si: ['K'], min: 3 },
  ] },
  // rows (polish r5): faults
  { page: 'faults.html', query: 'seed=1234&level=medium', checks: [ // `query`: the page's own link, kept beside ?units=
    { what: 'outdoor-air sentence', re: new RegExp(`Outdoor air on the BAS: ${NUM} (°F|°C)\\.`, 'g'), ip: ['°F'], si: ['°C'] },
  ] },
  // rows (polish r5): plant (index.html), dashboard
  // The first model keeps its params in °F (saved settings, ?set= links); its readouts have no space before the symbol.
  { page: 'index.html', checks: [
    { what: 'temperature slider readouts', re: new RegExp(`id="c-(?:meanF|swtMaxF|swtMinF|hpChangeoverF|boilerLockoutF|occSetF|unoccSetF)-o">${NUM}(°F|°C)<`, 'g'), ip: ['°F'], si: ['°C'], min: 7 },
    { what: 'swing slider readout', re: new RegExp(`id="c-swingF-o">${NUM}(°F|K)<`, 'g'), ip: ['°F'], si: ['K'] },
    { what: 'equipment headings', re: new RegExp(`<h2>(?:Heat pumps|Boilers) \\(2 × ${NUM} (MBH|kW)\\)`, 'g'), ip: ['MBH'], si: ['kW'], min: 2 },
    { what: 'reset slider labels', re: new RegExp(`Supply temp when ${NUM} (°F|°C) out`, 'g'), ip: ['°F'], si: ['°C'], min: 2 },
    { what: 'CO₂ tile', re: new RegExp(`class="v">${NUM} (short tons|tons|t)</div><div class="k">CO₂`, 'g'), ip: ['short tons'], si: ['t'] }, // r6: never bare "tons" (cooling)
    { what: 'cold-hours tile label', re: new RegExp(`Cold occupied hours \\(&gt; ${NUM} (°F|K) under\\)`, 'g'), ip: ['°F'], si: ['K'] },
  ] },
  { page: 'dashboard.html', checks: [
    { what: 'gauges', re: new RegExp(`id="g-(?:out|oat)-v">${NUM} (°F|°C|MBH|kW)<`, 'g'), ip: ['°F', 'MBH'], si: ['°C', 'kW'], min: 2 },
    { what: 'story sentence', re: new RegExp(`It is ${NUM} (°F|°C) outside`, 'g'), ip: ['°F'], si: ['°C'] },
    { what: 'building orbs', re: new RegExp(`id="orbs-\\d">${NUM} (°F|°C) inside · \\w+ · ${NUM} (?:MBH|kW)<`, 'g'), ip: ['°F'], si: ['°C'], min: 4 },
    { what: 'ranking', re: new RegExp(`<span>${NUM} (kBtu/sq ft|kWh/m²)</span>`, 'g'), ip: ['kBtu/sq ft'], si: ['kWh/m²'], min: 4 },
    { what: 'one small thing', re: /<b>(1 °F|about 0\.6 K \(1 °F\)) cooler<\/b>/g, ip: ['1 °F'], si: ['about 0.6 K (1 °F)'] },
  ] },
];

const TYPES ={ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const root = path.join(__dirname, '..', 'src');

test('units switch: every screen on units.js draws its primary numbers in the picked system', async (t) => {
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
  const load = (url, budget) => new Promise((resolve, reject) => {
    execFile(chrome, ['--headless', '--no-sandbox', '--disable-gpu', `--virtual-time-budget=${budget || 8000}`, '--dump-dom', url],
      // the glossary's <abbr data-gloss> wrappers (shell.js, r6) are unwrapped so the patterns read the text as written
      { timeout: 120000, maxBuffer: 40 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out.replace(/<abbr data-gloss="[^"]*" title="[^"]*">([^<]*)<\/abbr>/g, '$1'))));
  });
  try {
    const only = process.env.UNITS_ONLY ? process.env.UNITS_ONLY.split(',') : null; // e.g. UNITS_ONLY=boiler,meters while working
    for (const row of ROWS) {
      if (only && !only.some((o) => row.page.startsWith(o))) continue;
      for (const sys of ['IP', 'SI']) {
        const dom = await load(`${base}${row.page}?${row.query ? row.query + '&' : ''}units=${sys}`, row.budget);
        assert.doesNotMatch(dom, /data-fault="1"/, `${row.page} ${sys}: the fault line showed`);
        assert.match(dom, new RegExp(`class="shell-units"[^]*?data-u="${sys}"[^>]*aria-pressed="true"`), `${row.page} ${sys}: the switch shows ${sys} pressed`);
        for (const c of row.checks) {
          const got = [...dom.matchAll(c.re)].map((m) => m[1]);
          const want = sys === 'IP' ? c.ip : c.si;
          assert.ok(got.length >= (c.min || 1), `${row.page} ${sys} ${c.what}: found ${got.length}, want >= ${c.min || 1}`);
          const wrong = got.filter((s) => !want.includes(s));
          assert.deepEqual(wrong, [], `${row.page} ${sys} ${c.what}: ${wrong.length} of ${got.length} in the other system`);
        }
      }
    }
  } finally { server.close(); }
});

test('units switch: the switch, the link parameter and the shared key are one thing', () => {
  const shell = fs.readFileSync(path.join(root, 'shell.js'), 'utf8');
  const units = fs.readFileSync(path.join(root, 'units.js'), 'utf8');
  assert.match(shell, /'plant-sim\.units'/);
  assert.match(units, /'plant-sim\.units'/);
  assert.match(shell, /searchParams\.set\('units'/, 'share links carry the units');
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.html'))) {
    const h = fs.readFileSync(path.join(root, f), 'utf8');
    if (!h.includes('src="shell.js"')) continue;
    assert.ok(h.indexOf('src="units.js"') > -1 && h.indexOf('src="units.js"') < h.indexOf('src="shell.js"'), `${f}: units.js loads before shell.js`);
  }
  const flagged = [...shell.matchAll(/href: '([a-z]+\.html)'[^\n]*units: true/g)].map((m) => m[1]);
  for (const p of flagged) assert.ok(ROWS.some((r) => r.page === p), `${p}: says units: true but has no row here`);
  for (const r of ROWS) assert.match(shell, new RegExp(`href: '${r.page}'[^\\n]*units: true`), `${r.page}: SCREENS row says units: true`);
});
