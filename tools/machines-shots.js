// tools/machines-shots.js: before/after pictures of the machine screens (chiller, boiler, heat pump, ground loop, campus)
// at desktop and phone width, a close-up of each machine drawing (svg.machine) when the page has one, and a page-error check.
// Playwright is NOT a dependency here. Serve the repo's PARENT folder so the pages sit under /plant-sim/ (as on Pages), then:
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/machines-shots.js http://127.0.0.1:PORT/plant-sim/ OUTDIR [--reduced]
// --reduced emulates prefers-reduced-motion: reduce and checks that no machine drawing animates.
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT);
const args = process.argv.slice(2);
const reduced = args.includes('--reduced');
const [base, out] = args.filter((a) => !a.startsWith('--'));
const PAGES = [
  ['chiller', 'src/chiller.html?reset'],
  ['boiler', 'src/boiler.html?reset'],
  ['heatpump', 'src/heatpump.html?reset'],
  ['ground', 'src/ground.html?reset'],
  ['campus', 'src/campus.html?day=heating&hour=8'],
  ['campus-cool', 'src/campus.html?day=cooling&hour=15'],
];
const SIZES = [['desk', 1440, 900, 1], ['phone', 390, 844, 2]];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  let bad = 0;
  for (const [name, url] of PAGES) {
    for (const [tag, width, height, dpr] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion: reduced ? 'reduce' : 'no-preference' });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
      await page.goto(base + url, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.body.dataset.ready === '1' || !!document.querySelector('#site svg'), null, { timeout: 30000 }).catch(() => errs.push('page never ready (30 s)'));
      await page.waitForTimeout(400);
      const info = await page.evaluate(() => {
        const svgs = [...document.querySelectorAll('svg.machine')];
        const moving = svgs.reduce((n, s) => n + [...s.querySelectorAll('*')].filter((e) => getComputedStyle(e).animationName !== 'none' && getComputedStyle(e).animationPlayState === 'running').length, 0);
        return { n: svgs.length, moving, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      if (reduced && info.moving) errs.push(`${info.moving} elements still animate under reduced motion`);
      if (info.overflow > 0) errs.push(`page scrolls sideways by ${info.overflow} px`);
      const stem = `${name}-${tag}${reduced ? '-reduced' : ''}`;
      await page.screenshot({ path: path.join(out, stem + '.png') });
      const els = await page.$$('.machine-card'); // the whole card: on a phone, what shows before swiping sideways
      for (let i = 0; i < els.length; i++) {
        await els[i].scrollIntoViewIfNeeded();
        await els[i].screenshot({ path: path.join(out, `${stem}-machine${els.length > 1 ? i + 1 : ''}.png`) });
      }
      console.log(`${errs.length ? 'FAIL' : 'ok  '} ${stem}  drawings ${info.n}  animating ${info.moving}  sideways ${info.overflow} px`);
      for (const e of errs) console.log('     ' + e);
      bad += errs.length;
      await ctx.close();
    }
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
