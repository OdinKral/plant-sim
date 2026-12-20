// tools/axe-check.js: axe-core as a second opinion beside tools/ui-audit.js (polish r7, 2026-12-19).
// ui-audit counts what we thought to count; axe-core (Deque, MPL-2.0) knows ARIA roles, landmarks, names, list and
// table structure and more. It walks every page that ui-audit walks, at desktop light, desktop dark and phone, after
// the page is ready (data-ready) and the glossary has marked its terms, and runs the WCAG 2.x A/AA and best-practice rules.
// axe-core is a DEV tool, never a page dependency: it is injected into the headless page only, and lives outside the repo.
//   install once (pinned, install scripts off):  npm install --prefix ~/.cache/plant-sim-tools --ignore-scripts --save-exact axe-core@4.14.1
// usage:  PLAYWRIGHT=... CHROMIUM=... AXE=~/.cache/plant-sim-tools/node_modules/axe-core/axe.min.js \
//         node tools/axe-check.js OUTDIR [--only campus,meters] [--compare OLD/axe.json]
// Writes OUTDIR/axe.json (every violation: rule, impact, page, view, target) and prints one line per page plus totals.
// --compare exits 1 if the violation count, or any rule's count, got worse (the ratchet only turns one way).
// `incomplete` (axe "needs review", e.g. contrast over a gradient) is recorded but never fails: ui-audit measures contrast itself.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = path.join(__dirname, '..');
const AXE = process.env.AXE || path.join(os.homedir(), '.cache/plant-sim-tools/node_modules/axe-core/axe.min.js');
if (!fs.existsSync(AXE)) { console.error(`axe-core not found at ${AXE}: install it as in this file's header`); process.exit(2); }
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const out = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || 'axe-out';
const only = opt('--only') ? new Set(opt('--only').split(',')) : null;
const compare = opt('--compare');

const SRC = path.join(ROOT, 'src');
const pages = ['index.html'].concat(fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).sort().map((f) => 'src/' + f), ['404.html'])
  .filter((p) => !only || only.has(path.basename(p, '.html')) || (p === 'index.html' && only.has('landing')));
const readyScripts = new Set(fs.readdirSync(SRC).filter((f) => f.endsWith('.js') && /dataset\.ready|data-ready/.test(fs.readFileSync(path.join(SRC, f), 'utf8'))));
const readyPages = new Set(pages.filter((p) => p.startsWith('src/') && [...fs.readFileSync(path.join(ROOT, p), 'utf8').matchAll(/src="([^"]+\.js)"/g)].some((m) => readyScripts.has(m[1]))));
const VIEWS = [
  { id: 'desk', width: 1440, height: 900, scheme: 'light' },
  { id: 'dark', width: 1440, height: 900, scheme: 'dark' },
  { id: 'phone', width: 390, height: 844, scheme: 'light', mobile: true },
];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.json': 'application/json', '.md': 'text/markdown', '.csv': 'text/csv', '.txt': 'text/plain', '.xml': 'application/xml' };

function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!u.startsWith('/plant-sim/')) { res.writeHead(404); return res.end(); }
    let f = path.join(ROOT, u.slice('/plant-sim/'.length));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(path.join(ROOT, '404.html'))); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const axeSrc = fs.readFileSync(AXE, 'utf8');
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/plant-sim/`;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const res = [];
  let version = null;
  for (const p of pages) {
    for (const v of VIEWS) {
      const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, colorScheme: v.scheme, isMobile: !!v.mobile, hasTouch: !!v.mobile, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      const row = { page: p, view: v.id, violations: [], incomplete: 0, error: null };
      try {
        await page.goto(base + p, { waitUntil: 'networkidle' });
        if (readyPages.has(p)) await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 45000 });
        await page.waitForTimeout(1200); // the glossary marks after a redraw (throttled 0.8 s)
        await page.addScriptTag({ content: axeSrc });
        const r = await page.evaluate(async (tags) => {
          const x = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
          return { version: x.testEngine.version, incomplete: x.incomplete.reduce((s, i) => s + i.nodes.length, 0),
            violations: x.violations.map((i) => ({ rule: i.id, impact: i.impact, help: i.help, nodes: i.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 160) })) })) };
        }, TAGS);
        version = r.version;
        row.violations = r.violations;
        row.incomplete = r.incomplete;
      } catch (e) { row.error = e.message.slice(0, 200); }
      res.push(row);
      await ctx.close();
    }
    const rows = res.filter((x) => x.page === p);
    const n = rows.reduce((s, x) => s + x.violations.reduce((t, i) => t + i.nodes.length, 0) + (x.error ? 1 : 0), 0);
    const rules = [...new Set(rows.flatMap((x) => x.violations.map((i) => i.rule)))];
    console.log(`${n ? '!!' : 'ok'} ${p.padEnd(22)} violations ${n}${rules.length ? '  ' + rules.join(', ') : ''}${rows.some((x) => x.error) ? '  ERROR ' + rows.find((x) => x.error).error : ''}`);
  }
  await browser.close();
  srv.close();
  const byRule = {};
  for (const x of res) for (const i of x.violations) byRule[i.rule] = (byRule[i.rule] || 0) + i.nodes.length;
  const tot = {
    axe: version, pages: pages.length,
    pagesClean: pages.filter((p) => res.filter((x) => x.page === p).every((x) => !x.violations.length && !x.error)).length,
    violations: Object.values(byRule).reduce((s, k) => s + k, 0),
    errors: res.filter((x) => x.error).length,
    incomplete: res.reduce((s, x) => s + x.incomplete, 0),
    byRule,
  };
  fs.writeFileSync(path.join(out, 'axe.json'), JSON.stringify({ when: new Date().toISOString(), totals: tot, results: res }, null, 1));
  console.log(`\naxe ${version}: pages clean ${tot.pagesClean}/${tot.pages} | violations ${tot.violations} (nodes) | run errors ${tot.errors} | needs review ${tot.incomplete} (not counted)`);
  for (const [k, c] of Object.entries(byRule).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${c}`);
  let worse = tot.errors > 0;
  if (compare) {
    const old = JSON.parse(fs.readFileSync(compare, 'utf8')).totals;
    console.log(`compare: violations ${old.violations} -> ${tot.violations}; pages clean ${old.pagesClean}/${old.pages} -> ${tot.pagesClean}/${tot.pages}`);
    if (tot.violations > old.violations) worse = true;
    for (const [k, c] of Object.entries(byRule)) if (c > (old.byRule[k] || 0)) { worse = true; console.log(`  worse: ${k} ${old.byRule[k] || 0} -> ${c}`); }
  }
  process.exit(worse ? 1 : 0);
})();
