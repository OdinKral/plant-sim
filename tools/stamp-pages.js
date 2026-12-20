// tools/stamp-pages.js: the boring-but-useful parts of every page, written from ONE list (polish 2026-12-18).
//   node tools/stamp-pages.js          rewrite every page in place (idempotent)
//   node tools/stamp-pages.js --check  exit 1 if any page is out of date (tests/pages.test.js runs this)
// Per page: <title>, meta description, Open Graph + Twitter card tags, the svg favicon, a <noscript> line, and the
// standard footer line with the licence and the version from VERSION. Also writes robots.txt and sitemap.xml.
// A new page: add a row to PAGES. The campus name in titles is "%s", filled from config.js by shell.js at run time.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://odinkral.github.io/plant-sim/'; // where GitHub Pages serves the repo
const REPO = 'https://github.com/OdinKral/plant-sim'; // the public source
const CAMPUS = 'Santulana College'; // the fallback name written into titles; config.js may replace it in the browser
// og:image: a placeholder card until the splash images land; the splash agent swaps the file, the URL stays.
const OG_IMAGE = 'img/og-card.png';

// [file, title ("%s" = campus name), description]. Order = sitemap order.
const PAGES = [
  ['index.html', 'plant-sim: a made-up campus\u2019s heating and cooling, to play with', 'A made-up college campus you can run in your browser: buildings, air handlers, heat pumps, boilers and chillers, hour by hour over a year. For learning; all data invented.'],
  ['src/campus.html', '%s: the whole campus, hour by hour \u00b7 plant-sim', 'Five made-up buildings, their air handlers, the hot- and chilled-water loops and one central plant, with the energy balance checked every hour.'],
  ['src/scenarios.html', 'Scenarios: compare settings side by side \u00b7 plant-sim', 'Change setpoints, resets, machines or prices on a made-up campus and compare the bill, carbon and comfort side by side.'],
  ['src/controls.html', 'Controls: schedules, setpoints, resets and loops \u00b7 plant-sim', 'Every schedule, setpoint, reset and control loop of a made-up campus in one place, with a week preview.'],
  ['src/meters.html', 'Electric meters: demand and the monthly bill \u00b7 plant-sim', 'A made-up campus main meter, building meters and submeters, the 15-minute demand window and the bill, with the arithmetic shown.'],
  ['src/weather.html', 'Weather: the outdoor air, hour by hour \u00b7 plant-sim', 'A made-up town\u2019s weather year, its design days and a psychrometric chart, with every number explained.'],
  ['src/faults.html', 'Troubleshooting: find the fault \u00b7 plant-sim', 'A made-up building runs with one hidden fault. Read the work order, the alarms and the trends, take readings, make the call; the debrief shows where the clues were.'],
  ['src/trends.html', 'Trend logs: any point, any range, CSV out \u00b7 plant-sim', 'Log any point of a made-up campus over a day, week or year, read it like a building automation trend and export a CSV.'],
  ['src/buildings.html', 'Buildings: where the load comes from \u00b7 plant-sim', 'Walls, windows, people and outdoor air: where each made-up building\u2019s heating and cooling load comes from, hour by hour.'],
  ['src/ahu.html', 'Air handlers: ventilation, coils and fans \u00b7 plant-sim', 'Mixing, economizer, heat recovery, coils, fans and VAV reheat on a made-up campus, with a psychrometric chart and the fan curve.'],
  ['src/heatpump.html', 'Heat pump: lifting heat uphill \u00b7 plant-sim', 'A made-up heat pump, ideal against real: COP, defrost, part load and the balance point, with every formula shown.'],
  ['src/boiler.html', 'Boiler: why return water temperature matters \u00b7 plant-sim', 'Combustion, condensing, cycling and staging of made-up boilers, and where the fuel goes.'],
  ['src/chiller.html', 'Chiller plant: chillers, towers, pumps and lift \u00b7 plant-sim', 'A made-up chiller plant: chillers, cooling towers, pumps, staging and the waterside economizer, and what each costs.'],
  ['src/ground.html', 'Ground loop: how water picks up the earth\u2019s heat \u00b7 plant-sim', 'A made-up vertical well field: flow, heat transfer and the ground\u2019s long-run response, with every formula opened.'],
  ['src/why.html', 'Why: six lessons from the books \u00b7 plant-sim', 'Six plain-words lessons with charts to play with: pumps and the cube law, condensing boilers, radiant floors, energy signatures and condenser water, each checked against a cited book page.'],
  ['src/index.html', 'Plant, the first model (one week) \u00b7 plant-sim', 'The first, simpler model: 2 heat pumps and 2 condensing boilers, 4 buildings, one week. Move a slider and the week re-runs.'],
  ['src/dashboard.html', 'Dashboard, the first model (one week) \u00b7 plant-sim', 'The first model\u2019s week played like a live feed: gauges, building orbs and plain sentences.'],
  ['src/assumptions.html', 'How the first model works \u00b7 plant-sim', 'Every formula and number behind the first, one-week model, in plain words.'],
  ['src/help.html', 'Help \u00b7 plant-sim', 'Help for every screen of plant-sim, a made-up campus energy simulator, and a four-step tour.'],
  ['src/soon.html', 'Coming soon \u00b7 plant-sim', 'A placeholder for a screen that is not built yet.', { noindex: true }],
  ['404.html', 'Page not found \u00b7 plant-sim', 'That page is not here. plant-sim is a made-up campus energy simulator.', { noindex: true }],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const version = () => {
  const [v, d] = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim().split(/\s+/);
  return { v, d };
};

function stamp(file, title, desc, opt, ver) {
  const abs = path.join(ROOT, file);
  let s = fs.readFileSync(abs, 'utf8');
  const up = file === '404.html' ? '/plant-sim/' : file.startsWith('src/') ? '../' : ''; // 404 is served at any depth
  const url = SITE + (file === 'index.html' ? '' : file);
  const plain = title.replace('%s', CAMPUS);
  // title: keep the config-driven form where the page names the campus
  const t = title.includes('%s') ? `<title data-campus-title="${esc(title)}">${esc(plain)}</title>` : `<title>${esc(plain)}</title>`;
  s = s.replace(/<title[^>]*>[\s\S]*?<\/title>/, t);
  // head block, after the title
  const head = [
    '<!-- stamp:head (tools/stamp-pages.js; edit PAGES there, not here) -->',
    `<meta name="description" content="${esc(desc)}">`,
    opt.noindex ? '<meta name="robots" content="noindex">' : null,
    `<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="plant-sim">`,
    `<meta property="og:title" content="${esc(plain)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${SITE}${OG_IMAGE}">`,
    `<meta property="og:image:alt" content="A simple drawing of a made-up campus: buildings joined to a central plant by hot- and chilled-water pipes.">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    '<!-- /stamp:head -->',
  ].filter(Boolean).join('\n');
  s = s.replace(/<!-- stamp:head[\s\S]*?<!-- \/stamp:head -->\n?/, '');
  s = s.replace(/<link rel="icon" href="data:,">\n?/, '');
  s = s.replace(/(<title[^>]*>[\s\S]*?<\/title>\n)/, `$1${head}\n`);
  // noscript, right after <body>
  const ns = '<noscript><p class="noscript">This page draws and runs its simulation with JavaScript, which is turned off. The text and help pages still read fine; turn JavaScript on to play with the numbers.</p></noscript>';
  s = s.replace(/<noscript><p class="noscript">[\s\S]*?<\/noscript>\n?/, '');
  s = s.replace(/<body([^>]*)>\n/, `<body$1>\n${ns}\n`);
  // the standard footer line
  const foot = `<footer class="muted site-foot">Made-up data, for learning. Not affiliated with any institution. ` +
    `Code: <a href="${up}LICENSE">MIT</a>; text and pictures: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. ` +
    `Version ${ver.v}, ${ver.d} (<a href="${REPO}/blob/main/CHANGELOG.md">what changed</a>). <a href="${up}index.html">All pages and credits</a>.</footer>`;
  s = s.replace(/<footer class="muted( site-foot)?">Made-up data, for learning\.[\s\S]*?<\/footer>/, foot);
  return { abs, s };
}

function sitemap(ver) {
  const urls = PAGES.filter((p) => !(p[3] && p[3].noindex)).map((p) => `  <url><loc>${SITE}${p[0] === 'index.html' ? '' : p[0]}</loc><lastmod>${ver.d}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
const robots = () => `# plant-sim: a made-up campus energy simulator. Everything is invented; crawl freely.\nUser-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`;

// The glossary (polish r6 2026-12-19): ONE source each. Abbreviations and words are the tables in docs/help/glossary.md; units are
// src/units.js NAMES. This writes the units table into the help page (after its marker) and src/glossary.js, the list shell.js
// marks screens from: every abbreviation, plus the unit symbols in units.js GLOSS_MARK.
const GLOSS_MD = path.join(ROOT, 'docs/help/glossary.md');
const UNITS_MARK = '<!-- units table: stamped by tools/stamp-pages.js from src/units.js NAMES -->';
function tableAfter(md, heading) { // rows of the first table under "## heading" -> [[term, meaning]]
  const at = md.indexOf('\n## ' + heading + '\n');
  if (at < 0) throw new Error('glossary.md: no "## ' + heading + '" section');
  const rows = [];
  for (const l of md.slice(at).split('\n').slice(2)) {
    if (/^## /.test(l)) break;
    if (!/^\|/.test(l) || /^\|[\s:|-]+\|?\s*$/.test(l)) continue;
    const c = l.replace(/^\||\|\s*$/g, '').split('|').map((x) => x.trim());
    if (c[0] !== 'Term') rows.push([c[0], c[1]]);
  }
  return rows;
}
function glossary() {
  delete require.cache[require.resolve('../src/units.js')];
  const U = require('../src/units.js');
  let md = fs.readFileSync(GLOSS_MD, 'utf8');
  const at = md.indexOf(UNITS_MARK);
  if (at < 0) throw new Error('glossary.md: the units marker line is missing');
  const cell = (s) => s.replace(/\|/g, '/');
  const units = Object.entries(U.NAMES).map(([s, n]) => `| ${cell(s)} | ${cell(n)} |`);
  md = md.slice(0, at + UNITS_MARK.length) + '\n\n| Unit | Meaning |\n|---|---|\n' + units.join('\n') + '\n';
  const abbr = tableAfter(md, 'Abbreviations');
  const marks = abbr.concat(U.GLOSS_MARK.map((s) => [s, U.NAMES[s]]));
  for (const [t, d] of marks) if (!t || !d) throw new Error('glossary: a term without a meaning: ' + t);
  const js = '/* glossary.js: STAMPED by tools/stamp-pages.js from docs/help/glossary.md (abbreviations) and src/units.js NAMES\n' +
    ' * (units in GLOSS_MARK). Do not edit: change those two and run node tools/stamp-pages.js. shell.js marks each term\'s first use. */\n' +
    'window.PlantGlossary = ' + JSON.stringify({ page: 'help.html?s=glossary', marks }, null, 0).replace(/\],\[/g, '],\n  [') + ';\n';
  return [{ abs: GLOSS_MD, s: md }, { abs: path.join(ROOT, 'src/glossary.js'), s: js }];
}

function main() {
  const check = process.argv.includes('--check');
  const ver = version();
  const out = PAGES.map(([f, t, d, o]) => stamp(f, t, d, o || {}, ver));
  out.push({ abs: path.join(ROOT, 'sitemap.xml'), s: sitemap(ver) }, { abs: path.join(ROOT, 'robots.txt'), s: robots() });
  out.push(...glossary());
  // every page must be listed: a new src/*.html without a row fails the check
  const listed = new Set(PAGES.map((p) => p[0]));
  const missing = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.html') && !listed.has('src/' + f));
  let stale = missing.map((f) => 'not in PAGES: src/' + f);
  for (const o of out) {
    const now = fs.existsSync(o.abs) ? fs.readFileSync(o.abs, 'utf8') : '';
    if (now === o.s) continue;
    if (check) stale.push('out of date: ' + path.relative(ROOT, o.abs));
    else fs.writeFileSync(o.abs, o.s);
  }
  // a page whose footer the regex could not find is not stamped: say so
  for (const o of out) if (o.abs.endsWith('.html') && !o.s.includes('site-foot')) stale.push('no standard footer: ' + path.relative(ROOT, o.abs));
  if (stale.length) { console.log(stale.join('\n')); process.exit(1); }
  console.log(check ? 'all pages stamped and current' : 'stamped ' + PAGES.length + ' pages, sitemap.xml, robots.txt');
}
if (require.main === module) main();
module.exports = { PAGES, SITE, tableAfter };
