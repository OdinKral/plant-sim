// tools/polish-sheet.js: the before/after sheet for a polish round in one command (polish r3 2026-12-19).
// Round 2 built its sheet by hand; this serves two checkouts side by side, takes the same shots of each and lays them out
// in pairs on one PNG.
// usage:  PLAYWRIGHT=... CHROMIUM=... node tools/polish-sheet.js BEFORE_DIR AFTER_DIR OUTDIR
//   BEFORE_DIR / AFTER_DIR: two checkouts of this repo (e.g. a detached worktree of the release tip, and your branch)
//   OUTDIR gets before-*.png, after-*.png and before-after-sheet.png.
// Edit SHOTS for the round: each is { name, page, width, height, media?, afterQuery? (r4: e.g. '?units=SI' on the after side only), ctx? (r6: extra context options, e.g. a phone), act?(page) }; act runs before the shot.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const [beforeDir, afterDir, out] = process.argv.slice(2);
if (!beforeDir || !afterDir || !out) { console.error('usage: node tools/polish-sheet.js BEFORE_DIR AFTER_DIR OUTDIR'); process.exit(2); }

// Round 7: the keyboard glossary ("Terms on this screen", opened), "off" in grey ink instead of opacity (Heat pump controls,
// Campus unit rows), and a phone scroll box with keyboard focus. Round 6's shots are in git history.
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const SHOTS = [
  { name: 'chiller-terms', page: 'src/chiller.html', width: 1440, height: 900, note: 'Chiller plant: "Terms on this screen" opened from the keyboard (before: no such list)',
    act: async (p) => { await p.waitForTimeout(1200); await p.focus('.shell-terms > summary'); await p.keyboard.press('Enter'); } },
  { name: 'heatpump-off', page: 'src/heatpump.html', width: 1440, height: 900, note: 'Heat pump, heating: the cooling-only control in grey ink (before: faded to ~2:1)', ready: true,
    act: async (p) => { await p.$eval('#c-chwC-row', (e) => e.scrollIntoView({ block: 'center' })); } },
  { name: 'campus-off-rows', page: 'src/campus.html', width: 1440, height: 900, note: 'Campus: units that are off, in grey ink (before: faded)', ready: true,
    act: async (p) => { await p.$eval('tr.off', (e) => e.scrollIntoView({ block: 'center' })); } },
  { name: 'controls-phone-scrollbox', page: 'src/controls.html', width: 390, height: 844, ctx: PHONE, note: 'Phone, Controls: a table that scrolls sideways takes keyboard focus (before: no Tab stop)',
    act: async (p) => { await p.waitForTimeout(1500); await p.$eval('[data-scrollbox]', (e) => { e.scrollIntoView({ block: 'center' }); e.focus(); }); } },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.md': 'text/markdown' };
function serve(root) {
  const srv = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  for (const [tag, dir] of [['before', path.resolve(beforeDir)], ['after', path.resolve(afterDir)]]) {
    const srv = await serve(dir);
    const base = `http://127.0.0.1:${srv.address().port}/`;
    for (const s of SHOTS) {
      const ctx = await browser.newContext(Object.assign({ viewport: { width: s.width, height: s.height }, reducedMotion: 'reduce' }, s.ctx || {})); // ctx (r6): a phone
      const page = await ctx.newPage();
      page.on('pageerror', () => {});
      await page.goto(base + s.page + (tag === 'after' && s.afterQuery ? s.afterQuery : ''), { waitUntil: 'networkidle' });
      if (s.ready) await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(800);
      if (s.media) await page.emulateMedia({ media: s.media });
      if (s.act) await s.act(page).catch((e) => console.log(`${tag} ${s.name}: ${e.message.slice(0, 80)}`));
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, `${tag}-${s.name}.png`) });
      await ctx.close();
    }
    srv.close();
  }
  // the sheet: one row per shot, before | after, scaled to 700 px wide each
  const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(out, f)).toString('base64');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px;font:14px system-ui;background:#fff}
    h1{font-size:18px;margin:0 0 10px}.r{display:grid;grid-template-columns:700px 700px;gap:12px;margin-bottom:18px}
    .r img{width:700px;border:1px solid #ccc}.n{grid-column:1/3;font-weight:600}.t{color:#666;font-size:12px}</style>
    <h1>plant-sim polish: before (left) and after (right)</h1>` +
    SHOTS.map((s) => `<div class="r"><div class="n">${s.note}</div><div><div class="t">before</div><img src="${img('before-' + s.name + '.png')}"></div><div><div class="t">after</div><img src="${img('after-' + s.name + '.png')}"></div></div>`).join('');
  const ctx = await browser.newContext({ viewport: { width: 1450, height: 900 } });
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(out, 'before-after-sheet.png'), fullPage: true });
  await browser.close();
  console.log('sheet: ' + path.join(out, 'before-after-sheet.png'));
})();
