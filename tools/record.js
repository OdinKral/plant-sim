// Screenshots + a ~20 s screen recording of the page, for showing people.
// Playwright is NOT a dependency of this repo: point PLAYWRIGHT at an existing install, e.g.
//   PLAYWRIGHT=/path/to/node_modules/playwright \
//   CHROMIUM=/path/to/chrome-headless-shell \
//   node tools/record.js http://127.0.0.1:8797/src/index.html OUTDIR
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

(async () => {
  const [url = 'http://127.0.0.1:8797/src/index.html', out = 'out'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  // CHROMIUM= a browser binary, when the Playwright version and its cached browser differ
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } } });
  const page = await ctx.newPage();
  const pause = (ms) => page.waitForTimeout(ms);
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.screenshot({ path: path.join(out, '01-winter-week.png'), fullPage: true });
  await pause(1500);

  // sweep the hover line across the temperature chart
  const box = await page.locator('canvas').first().boundingBox();
  for (let k = 0; k <= 40; k++) { await page.mouse.move(box.x + 50 + (k / 40) * (box.width - 60), box.y + box.height / 2); await pause(60); }
  await page.screenshot({ path: path.join(out, '02-hover.png') });

  // slide the heat-pump changeover from 20 to 35 °F, one notch at a time
  const slide = async (sel, steps, key) => { await page.focus(sel); for (let i = 0; i < steps; i++) { await page.keyboard.press(key); await pause(90); } await page.$eval(sel, (e) => e.dispatchEvent(new Event('change'))); };
  await slide('#c-hpChangeoverF', 15, 'ArrowRight');
  await pause(1800);
  await page.screenshot({ path: path.join(out, '03-changeover-up.png') });
  // and back down to 5 °F
  await slide('#c-hpChangeoverF', 30, 'ArrowLeft');
  await pause(1800);
  await page.screenshot({ path: path.join(out, '04-changeover-down.png') });

  // lower the hot-water reset at the cold end: 160 -> 140 °F
  await slide('#c-swtMaxF', 20, 'ArrowLeft');
  await pause(1800);
  await page.screenshot({ path: path.join(out, '05-cooler-water.png'), fullPage: true });

  // a cold snap
  await page.selectOption('#c-preset', 'coldSnap');
  await page.$eval('#c-preset', (e) => e.dispatchEvent(new Event('change')));
  await pause(2000);
  await page.screenshot({ path: path.join(out, '06-cold-snap.png'), fullPage: true });
  await page.mouse.wheel(0, 700);
  await pause(1500);

  // the campus dashboard, playing (fed by the same settings)
  await page.selectOption('#c-preset', 'winter');
  await page.$eval('#c-preset', (e) => e.dispatchEvent(new Event('input')));
  await pause(300);
  await page.goto(url.replace(/\/?$/, '/') + 'dashboard.html');
  await page.waitForSelector('body[data-ready="1"]');
  await pause(5000);
  await page.screenshot({ path: path.join(out, '08-dashboard-playing.png') });

  await page.goto(url.replace(/\/?$/, '/') + 'assumptions.html');
  await page.screenshot({ path: path.join(out, '07-assumptions.png'), fullPage: true });
  await pause(1200);
  const video = page.video();
  await ctx.close();
  await browser.close();
  console.log('video:', await video.path());
})();
