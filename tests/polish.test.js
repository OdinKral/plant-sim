// tests/polish.test.js: polish round 2 (2026-12-19) stays true. The browser-side numbers (focus, contrast, sideways
// scroll) are counted by tools/ui-audit.js; these are the cheap guards that run with every test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { packSettings, unpackSettings, clean, sortOrder } = require(path.join(ROOT, 'src/shell.js'));

test('shared-settings link: round trip of params and custom ranges', () => {
  const store = { 'boiler-params': JSON.stringify({ oatC: -12.5, count: 3, mode: 'lead-lag', on: true }), 'boiler-ranges': JSON.stringify({ oatC: { min: -30, max: 20 } }) };
  const code = packSettings(['boiler-params', 'boiler-ranges'], (k) => store[k] ?? null);
  assert.match(code, /^[A-Za-z0-9_-]+$/, 'URL-safe');
  const back = unpackSettings(code, ['boiler-params', 'boiler-ranges']);
  assert.deepEqual(JSON.parse(back['boiler-params']), JSON.parse(store['boiler-params']));
  assert.deepEqual(JSON.parse(back['boiler-ranges']), JSON.parse(store['boiler-ranges']));
  assert.equal(packSettings(['nothing-saved'], () => null), '', 'no saved settings, no code');
});

test('shared-settings link: only the screen\'s own keys are written', () => {
  const store = { 'ahu-params': '{"x":1}', 'campus-shell-collapsed': '"1"' };
  const code = packSettings(['ahu-params', 'campus-shell-collapsed'], (k) => store[k]);
  assert.deepEqual(Object.keys(unpackSettings(code, ['ahu-params'])), ['ahu-params']);
});

test('shared-settings link: a crafted link cannot carry markup, odd keys or junk', () => {
  const evil = { 'ahu-params': { name: '<img src=x onerror=alert(1)>', ok: 2, __proto__x: 1, 'a"b': 1, deep: { a: { b: { c: { d: { e: 1 } } } } }, list: [1, 'two', '<b>'] } };
  const code = Buffer.from(JSON.stringify(evil)).toString('base64url');
  const got = JSON.parse(unpackSettings(code, ['ahu-params'])['ahu-params']);
  assert.equal(got.name, undefined, 'markup dropped');
  assert.equal(got.ok, 2);
  assert.equal(got['a"b'], undefined);
  assert.equal(clean(Infinity, 0), undefined, 'Infinity dropped');
  assert.deepEqual(got.list, [1, 'two']);
  assert.deepEqual(got.deep, { a: { b: {} } }, 'depth capped');
  assert.deepEqual(unpackSettings('%%%not-base64', ['ahu-params']), {});
  assert.deepEqual(unpackSettings(Buffer.from('[1,2]').toString('base64url'), ['ahu-params']), {});
  assert.deepEqual(unpackSettings('A'.repeat(9000), ['ahu-params']), {}, 'size cap');
  assert.equal(clean('°F', 0), undefined, 'only plain words: a unit sign is rebuilt by the screen, never read from a link');
});

test('every key a menu row shares is a key its screen really saves', () => {
  const shell = read('src/shell.js');
  const rows = [...shell.matchAll(/href: '([a-z]+)\.html'[^}]*keys: \[([^\]]+)\]/g)];
  assert.ok(rows.length >= 8, 'eight screens share their settings');
  const appOf = { index: 'src/app.js' };
  for (const [, page, list] of rows) {
    const app = read(appOf[page] || `src/${page}-app.js`);
    for (const k of list.match(/'([^']+)'/g).map((s) => s.slice(1, -1))) assert.ok(app.includes(`'${k}'`), `${page}: saves '${k}'`);
  }
});

test('white text sits only on the AA fill colour, and nothing removes the focus ring', () => {
  const files = ['index.html', ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => /\.(html|css)$/.test(f)).map((f) => 'src/' + f)];
  for (const f of files) {
    const s = read(f);
    assert.ok(!/background:\s*var\(--(s1|link)[^)]*\);\s*color:\s*#fff/.test(s), `${f}: white on the chart/link blue is under 4.5:1; use var(--fill)`);
    assert.ok(!/:focus[^{]*\{[^}]*outline:\s*none/.test(s.replace(/svg\.machine[^{]*\{[^}]*\}/g, '')), `${f}: a :focus rule removes the outline`);
  }
  const css = read('src/style.css');
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /--fill: #1a66c2/);
});

test('the menu: a skip link first, and a closed phone drawer is hidden from Tab', () => {
  const js = read('src/shell.js');
  const css = read('src/shell.css');
  assert.match(js, /Skip to the screen/);
  assert.match(js, /aria-expanded/);
  assert.match(css, /translateX\(-105%\); visibility: hidden/);
  assert.match(css, /body\.shell-drawer \.shell-nav \{[^}]*visibility: visible/);
});

// polish round 3 (2026-12-19)
test('table helper: numbers sort as numbers, blanks last, ties keep their order', () => {
  const cells = ['1,240 kW', '–', '98 kW', 'off', '−3.5 °F', '98 kW'];
  assert.deepEqual(sortOrder(cells, 1), [4, 2, 5, 0, 1, 3]);
  assert.deepEqual(sortOrder(cells, -1), [0, 2, 5, 4, 1, 3], 'blanks stay last when reversed');
  assert.deepEqual(sortOrder(['Oak', 'alder', 'Birch 10', 'Birch 9'], 1), [1, 3, 2, 0], 'text: case-blind, 9 before 10');
});

test('table helper: only tables of like rows opt in, never a step-by-step sheet', () => {
  const src = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => /\.(js|html)$/.test(f)).map((f) => read('src/' + f)).join('\n');
  const names = [...src.matchAll(/data-sort="([\w-]+)"/g)].map((m) => m[1]);
  assert.ok(names.length >= 7, 'the long tables opt in');
  assert.equal(new Set(names).size, names.length, 'each sortable table has its own name');
  assert.ok(!/<table[^>]*data-sort[^>]*>\s*<thead><tr><th>Step</.test(src), 'calculation sheets keep their order');
});

test('print: the numbers (tiles) and sortable headers are not hidden by the print sheet', () => {
  const css = read('src/style.css');
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /button:not\(\.tile\):not\(\.shell-sort\)/);
  assert.ok(!/[ ,]button,/.test(print.slice(0, print.indexOf('}'))), 'a bare `button` in the print hide list hides every tile');
});

test('one fault line: uncaught errors and failed promises show on the page', () => {
  const js = read('src/shell.js');
  assert.match(js, /addEventListener\('error'/);
  assert.match(js, /addEventListener\('unhandledrejection'/);
  assert.match(js, /role', 'alert'/);
});
