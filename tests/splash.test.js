// The landing page's splash picture: present, small, has alt text and a receipt.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('landing splash image is wired, light, described and has a receipt', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const m = html.match(/<img src="(img\/splash-landing\.webp)"[^>]*alt="([^"]{40,})"/);
  assert.ok(m, 'index.html needs the splash <img> with alt text of 40+ characters');
  const f = path.join(root, m[1]);
  assert.ok(fs.statSync(f).size < 200 * 1024, 'splash must stay under 200 KB');
  assert.ok(fs.existsSync(path.join(root, 'img/splash-landing.receipt.md')), 'receipt file is missing');
  assert.ok(html.includes('data-splash="landing"'));
});
