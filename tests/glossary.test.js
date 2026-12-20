// tests/glossary.test.js: the one glossary and the units in a page's prose (polish r6 2026-12-19). The browser side (marks
// appear, the text is the same with and without them, a tap opens the meaning) is tools/glossary-check.js; these are the
// cheap guards that run with every test. `node tools/stamp-pages.js --check` (tests/pages.test.js) keeps src/glossary.js current.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const Units = require(path.join(ROOT, 'src/units.js'));
const { tableAfter } = require(path.join(ROOT, 'tools/stamp-pages.js'));
const MD = read('docs/help/glossary.md');

test('every unit symbol a kind can show has a plain name (units.js NAMES)', () => {
  const missing = [];
  for (const [kind, k] of Object.entries(Units.KINDS)) for (const s of [k.ip, k.si]) if (!Units.NAMES[s]) missing.push(`${kind}: ${s}`);
  assert.deepEqual(missing, [], 'add these to NAMES in src/units.js');
  for (const s of Units.GLOSS_MARK) assert.ok(Units.NAMES[s], 'GLOSS_MARK names a symbol without a name: ' + s);
  assert.equal(Units.sym('tonne', 'IP'), 'short tons', 'a CO\u2082 ton is never a bare "tons" (that is cooling)');
});

test('glossary.md: two tables of term and meaning, no term twice, every abbreviation in use somewhere', () => {
  const abbr = tableAfter(MD, 'Abbreviations');
  const words = tableAfter(MD, 'Words');
  assert.ok(abbr.length >= 25 && words.length >= 5, `${abbr.length} abbreviations, ${words.length} words`);
  const all = abbr.concat(words).map((r) => r[0]);
  assert.equal(new Set(all).size, all.length, 'a term is listed twice');
  for (const [t, d] of abbr.concat(words)) assert.ok(d && d.length > 8 && !/\|/.test(d), 'a thin meaning: ' + t);
  // built and used: an abbreviation nobody writes is dead weight (screens, their scripts, the help pages but this one)
  const src = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => /\.(html|js)$/.test(f) && f !== 'glossary.js').map((f) => read('src/' + f)).join('\n') +
    fs.readdirSync(path.join(ROOT, 'docs/help')).filter((f) => f !== 'glossary.md').map((f) => read('docs/help/' + f)).join('\n');
  const unused = abbr.map((r) => r[0]).filter((t) => !new RegExp('(^|[^\\w/])' + t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '(?![\\w/])').test(src));
  assert.deepEqual(unused, [], 'listed but never written on a screen or help page');
});

test('glossary.js marks every abbreviation and the GLOSS_MARK units, each with its meaning', () => {
  const s = read('src/glossary.js');
  const marks = new Map(JSON.parse(s.slice(s.indexOf('window.PlantGlossary = ') + 23, s.lastIndexOf(';'))).marks); // stamped JSON
  for (const [t, d] of tableAfter(MD, 'Abbreviations')) assert.equal(marks.get(t), d, t);
  for (const s of Units.GLOSS_MARK) assert.equal(marks.get(s), Units.NAMES[s], s);
});

test('shell.js: the glossary never splits a first-child text node, and skips controls, links and drawings', () => {
  const s = read('src/shell.js');
  assert.match(s, /p\.firstChild === n && p\.childNodes\.length > 1/, 'the firstChild.textContent trap guard is gone');
  for (const sel of ['button', 'a', 'svg', 'input', 'select', 'output', '.shell-nav', '.site-foot']) assert.ok(new RegExp(`GLOSS_SKIP = '[^']*(^|,|')${sel.replace('.', '\\.')}(,|')`).test(s), 'GLOSS_SKIP lost ' + sel);
});

test('prose numbers: every data-si in a page reads, in IP, exactly as the words written there', () => {
  let n = 0;
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((x) => x.endsWith('.html'))) {
    const re = /<span data-units="(\w+)" data-si="([-\d.]+)"( data-digits="(\d+)")?( data-both)?>([^<]*)<\/span>/g;
    for (const m of read('src/' + f).matchAll(re)) {
      n++;
      const [, kind, si, , dg, both, shown] = m;
      const d = Number(dg) || 0;
      const want = both ? Units.qq(kind, Number(si), d, 'IP') : Units.q(kind, Number(si), d, 'IP');
      assert.equal(shown, want, `${f}: data-si="${si}" says "${shown}" but IP reads "${want}"`);
    }
  }
  assert.ok(n >= 6, 'why.html marks its lesson numbers (' + n + ')');
});

test('Units.prose rewrites marked spans in the reader\u2019s units', () => {
  const els = [
    { a: { 'data-units': 'T', 'data-si': '54.444' }, textContent: '130 °F' },
    { a: { 'data-units': 'T', 'data-si': '54.444', 'data-both': '' }, textContent: '130 °F (54 °C)' },
    { a: { 'data-units': 'nope', 'data-si': '1' }, textContent: 'left alone' },
  ].map((e) => Object.assign(e, { getAttribute: (k) => (k in e.a ? e.a[k] : null), hasAttribute: (k) => k in e.a }));
  const doc = { querySelectorAll: () => els };
  assert.equal(Units.prose(doc, 'SI'), 2);
  assert.deepEqual(els.map((e) => e.textContent), ['54 °C', '54 °C (130 °F)', 'left alone']);
  Units.prose(doc, 'IP');
  assert.deepEqual(els.map((e) => e.textContent), ['130 °F', '130 °F (54 °C)', 'left alone']);
});
