#!/usr/bin/env node
/* tools/thermostat-demo.js: run "the thermostat placebo" (src/engine/thermostat.js) and write charts + data for a post.
 *
 *   node tools/thermostat-demo.js OUTDIR [--w 1000 --h 420]
 *
 * Writes OUTDIR/placebo.svg (single-stage, 72 vs 60 °F), OUTDIR/exception.svg (variable speed, 72 vs 60 °F),
 * OUTDIR/thermostat-race.csv (every minute, every run) and OUTDIR/summary.json. Plain SVG, no scripts, ink-wash palette
 * (paper, ink, rust) so it drops into a Citra scene with svg_import. All data made up (DEFAULTS in the engine).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('../src/engine/thermostat.js');

const PAPER = '#f1f0e6', INK = '#1d1a16', WASH = '#98948a', SEPIA = '#7d7262', RUST = '#995333';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function chart(runs, o) {
  const W = o.w, H = o.h, m = { l: 62, r: 20, t: o.title ? 46 : 16, b: 46 };
  const x0 = 0, x1 = runs[0].series.at(-1).min, y0 = 56, y1 = 84;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${PAPER}"/>`);
  if (o.title) out.push(`<text x="${m.l}" y="28" font-family="Oswald" font-size="${o.fs + 4}" fill="${INK}">${esc(o.title)}</text>`);
  for (let v = 60; v <= 84; v += 4) {
    out.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${WASH}" stroke-width="0.6" stroke-dasharray="2 4"/>`);
    out.push(`<text x="${m.l - 8}" y="${Y(v) + 5}" text-anchor="end" font-family="Oswald" font-size="${o.fs}" fill="${SEPIA}">${v}°F</text>`);
  }
  for (let v = 0; v <= x1; v += 60) out.push(`<text x="${X(v)}" y="${H - m.b + 22}" text-anchor="middle" font-family="Oswald" font-size="${o.fs}" fill="${SEPIA}">${v / 60} h</text>`);
  out.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="${INK}" stroke-width="1.2"/>`);
  // the comfort line
  out.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(72)}" y2="${Y(72)}" stroke="${INK}" stroke-width="1" stroke-dasharray="6 5"/>`);
  out.push(`<text x="${W - m.r}" y="${Y(73.9)}" text-anchor="end" font-family="Oswald" font-size="${o.fs}" fill="${INK}">what you wanted: 72°F</text>`);
  const style = [{ c: INK, w: 3.2, dash: '' }, { c: RUST, w: 3.2, dash: '9 5' }];
  runs.forEach((r, i) => {
    const d = r.series.map((p, j) => `${j ? 'L' : 'M'}${X(p.min).toFixed(1)} ${Y(p.tF).toFixed(1)}`).join(' ');
    out.push(`<path d="${d}" fill="none" stroke="${style[i].c}" stroke-width="${style[i].w}" stroke-linejoin="round" stroke-linecap="round"${style[i].dash ? ` stroke-dasharray="${style[i].dash}"` : ''}/>`);
  });
  for (const a of o.notes || []) {
    out.push(`<text x="${X(a.min)}" y="${Y(a.f)}" font-family="${a.font || 'Noto Serif'}" font-style="${a.italic ? 'italic' : 'normal'}" font-size="${a.fs || o.fs}" fill="${a.c || INK}"${a.anchor ? ` text-anchor="${a.anchor}"` : ''}>${esc(a.t)}</text>`);
  }
  out.push('</svg>');
  return out.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const dir = args[0];
  if (!dir) { console.error('usage: node tools/thermostat-demo.js OUTDIR [--w 1000 --h 420]'); process.exit(2); }
  const opt = (k, d) => { const i = args.indexOf(k); return i > 0 ? Number(args[i + 1]) : d; };
  fs.mkdirSync(dir, { recursive: true });
  const single = T.race({ kind: 'single', setpointsF: [72, 60] });
  const variable = T.race({ kind: 'variable', setpointsF: [72, 60] });
  const twostage = T.race({ kind: 'twostage', setpointsF: [72, 60] });
  const [s72, s60] = single;
  const pct = Math.round((100 * (s60.summary.kWh - s72.summary.kWh)) / s72.summary.kWh);
  const W = opt('--w', 1000), H = opt('--h', 420), FS = opt('--fs', 15), k = FS / 15;
  const name = (() => { const i = args.indexOf('--name'); return i > 0 ? args[i + 1] : 'placebo'; })();
  fs.writeFileSync(path.join(dir, `${name}.svg`), chart(single, {
    w: W, h: H, fs: FS, title: args.includes('--no-title') ? '' : 'Two identical rooms, 82°F, one ordinary on/off AC. Thermostat at 72 vs 60.',
    notes: [
      { min: 22, f: 80.6, t: 'one line? two lines. same line.', italic: true, fs: 17 * k },
      { min: s72.summary.minutesTo72 + 4, f: 74, t: `both hit 72°F at minute ${s72.summary.minutesTo72}` },
      { min: 150, f: 69.5, t: '72 room: done, cycling', c: INK, font: 'Oswald' },
      { min: 140, f: 66.2, t: '60 room: still going. sweater weather.', c: RUST, font: 'Oswald' },
      { min: 140, f: 63.9, t: `+${pct}% electricity in 4 hours`, c: RUST, font: 'Oswald', fs: 17 * k },
    ],
  }));
  const [v72, v60] = variable;
  fs.writeFileSync(path.join(dir, 'exception.svg'), chart(variable, {
    w: opt('--ew', 520), h: opt('--eh', 260), fs: 12,
    notes: [
      { min: 70, f: 80.5, t: `variable speed: 60 reaches 72 at min ${v60.summary.minutesTo72}, 72 at min ${v72.summary.minutesTo72}`, fs: 12 },
      { min: 70, f: 78.4, t: `full speed is still full speed (on/off: min ${s60.summary.minutesTo72})`, fs: 12, italic: true },
    ],
  }));
  const rows = ['kind,setpoint_F,minute,room_F,capacity_frac,electric_kW'];
  for (const r of [...single, ...twostage, ...variable]) for (const p of r.series) rows.push(`${r.kind},${r.setpointF},${p.min},${p.tF.toFixed(3)},${p.frac.toFixed(3)},${p.kW.toFixed(3)}`);
  fs.writeFileSync(path.join(dir, 'thermostat-race.csv'), rows.join('\n') + '\n');
  const summary = {
    note: 'Made-up house and unit; src/engine/thermostat.js DEFAULTS. Minutes from an 82 °F start, 92 °F outdoors, 4 hours.',
    defaults: T.DEFAULTS,
    runs: [...single, ...twostage, ...variable].map((r) => ({ kind: r.kind, setpointF: r.setpointF, ...r.summary })),
    singleExtraKWhPct: pct,
  };
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  for (const r of summary.runs) console.log(`${r.kind.padEnd(9)} ${r.setpointF}°F  to72=${r.minutesTo72}  kWh=${r.kWh.toFixed(2)}  lowest=${r.lowestF.toFixed(1)}°F`);
}

main();
