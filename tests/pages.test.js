// tests/pages.test.js: the boring-but-useful parts stay true (polish 2026-12-18).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

test('every page is stamped and current (tools/stamp-pages.js --check)', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools/stamp-pages.js'), '--check'], { encoding: 'utf8' });
  assert.match(out, /all pages stamped and current/);
});

test('every screen in the menu has a help file, and every help file renders', () => {
  global.window = {};
  const src = fs.readFileSync(path.join(ROOT, 'src/shell.js'), 'utf8');
  const ids = [...src.matchAll(/help: '([a-z0-9-]+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= 15);
  require(path.join(ROOT, 'src/help.js'));
  for (const id of new Set(ids.concat('start'))) {
    const f = path.join(ROOT, 'docs/help', id + '.md');
    assert.ok(fs.existsSync(f), 'help file for ' + id);
    const html = global.window.HelpPage.render(fs.readFileSync(f, 'utf8'));
    assert.match(html, /<h2>/, id + ' has a heading');
  }
});

test('the help renderer never passes HTML or script links through', () => {
  const r = global.window.HelpPage.render;
  assert.ok(!r('<img src=x onerror=alert(1)> **b**').includes('<img'));
  assert.match(r('<b>x</b>'), /&lt;b&gt;/);
  assert.ok(!r('[x](javascript:alert(1))').includes('href'));
  assert.match(r('[Campus](campus.html)'), /<a href="campus.html">Campus<\/a>/);
  assert.match(r('| a | b |\n|---|---|\n| 1 | 2 |'), /<td>1<\/td><td>2<\/td>/);
});

test('page weight: no published file over 500 KB', () => {
  const files = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const big = files.filter((f) => fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).size > 500 * 1024);
  assert.deepEqual(big, []);
});
