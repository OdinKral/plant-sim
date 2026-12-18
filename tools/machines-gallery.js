// tools/machines-gallery.js: one HTML sheet of the machine drawings in their edge cases (air-cooled chiller, low ΔT running the
// decoupler backwards, heat pump cooling and on the ground loop, a double-U field, a cold-morning boiler, an idle plant), drawn
// from the real engines in Node. For checking the pictures by eye; it is not a page of the site.
//   node tools/machines-gallery.js OUT.html     (then open it, or screenshot it with Playwright)
const fs = require('node:fs');
const path = require('node:path');
global.window = global;
const src = path.join(__dirname, '../src');
require(path.join(src, 'engine/contract.js'));
require(path.join(src, 'engine/psychro.js'));
const Ch = require(path.join(src, 'engine/chiller.js'));
const B = require(path.join(src, 'engine/boiler.js'));
const H = require(path.join(src, 'engine/heatpump.js'));
const G = require(path.join(src, 'ground-sim.js'));
const M = require(path.join(src, 'machines.js'));

function hp(source, mode) {
  const spec = H.defaultSpec(source === 'air' ? 'air' : 'water'); // the page runs ground source as a water spec (heatpump-app specOf)
  const flow = spec.nominalKW / (4.186 * spec.designDeltaT);
  const heat = mode === 'heat', load = spec.nominalKW * 0.6, set = heat ? 45 : 7;
  const inp = { mode, loadKW: load, oatC: heat ? -2 : 32, rh: 0.7, flowKgS: flow, leavingSetpointC: set,
    enteringWaterC: set + (heat ? -1 : 1) * load / (flow * 4.186), sourceEnteringC: source === 'ground' ? (heat ? 6 : 24) : 15 };
  return M.heatpump({ r: H.simulate(spec, inp), inp, mode, source, srcC: inp.sourceEnteringC, oatC: inp.oatC, ground: source === 'ground' ? { N: 16 } : null });
}
const p = B.DEFAULTS.plant;
const g2 = Object.assign(G.defaultParams(), { rows: 3, cols: 3, uType: 'double', mode: 'cooling' });
const cases = [
  ['Chiller, air-cooled, 400 tons', M.chiller(Ch.plantHour({ type: 'aircooled', loadTons: 400 }))],
  ['Chiller, low ΔT (2.5 K), staged on load only: decoupler backwards', M.chiller(Ch.plantHour({ coilDTK: 2.5, staging: 'load' }))],
  ['Chiller, variable primary, light load (bypass valve)', M.chiller(Ch.plantHour({ pumping: 'vp', loadTons: 150 }))],
  ['Chiller plant idle (0 tons)', M.chiller(Ch.plantHour({ loadTons: 0 }))],
  ['Boiler, design day', M.boiler(B.plantHour(p, { oatC: p.designOatC }), p.count)],
  ['Boiler, mild day (cycling at low fire)', M.boiler(B.plantHour(p, { oatC: 15 }), p.count)],
  ['Heat pump, ground source, heating', hp('ground', 'heat')],
  ['Heat pump, water source, cooling', hp('water', 'cool')],
  ['Well field, 3×3 double U, cooling', M.wellField(G.run(g2), g2)],
];
const css = fs.readFileSync(path.join(src, 'style.css'), 'utf8');
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>machine drawings: edge cases</title><style>${css} body{padding:12px}</style></head><body>` +
  cases.map(([t, s]) => `<div class="machine-card"><h3>${t}</h3><div class="machine-wrap">${s}</div></div>`).join('') + '</body></html>';
fs.writeFileSync(process.argv[2] || 'machines-gallery.html', html);
console.log('wrote', cases.length, 'drawings');
