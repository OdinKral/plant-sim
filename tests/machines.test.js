// Machine drawings (src/machines.js): the value -> picture mapping, and each drawing fed by its real engine.
// What is pinned: no flow = no moving dashes; more flow = faster dashes; colour follows temperature; machines that are off
// do not turn; the well field draws only its headers and U-loops ("no extra pipes"); reduced motion stops everything.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
global.window = global; // the engines register on window in a page; in Node they also export
const K = require('../src/engine/contract.js');
require('../src/engine/psychro.js');
const Ch = require('../src/engine/chiller.js');
const B = require('../src/engine/boiler.js');
const H = require('../src/engine/heatpump.js');
const G = require('../src/ground-sim.js');
const C = require('../src/engine/campus.js');
const W = require('../src/engine/weather.js');
const M = require('../src/machines.js');

const count = (s, needle) => s.split(needle).length - 1;
const durs = (s) => [...s.matchAll(/class="flow"[^>]*animation-duration:([\d.]+)s/g)].map((m) => +m[1]);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

test('flow -> dash speed: none when still, the AHU pace at design, faster with more flow, held to 0.3-8 s', () => {
  for (const f of [0, -1, NaN, undefined, 0.01]) assert.equal(M.flowDur(f), 0, `no dashes at ${f}`);
  assert.equal(M.flowDur(1), M.DESIGN_S);
  assert.equal(M.DESIGN_S, 1.2, 'same pace as the Air handlers drawing (ahu.html .flow 1.2s)');
  assert.equal(M.flowDur(2), 0.6);
  let last = Infinity;
  for (let f = 0.05; f <= 3; f += 0.05) { const d = M.flowDur(f); assert.ok(d <= last, 'monotone'); last = d; }
  assert.equal(M.flowDur(0.05), 8);
  assert.equal(M.flowDur(100), 0.3);
});

test('speed -> turning: fans, compressors and pumps stop at zero and turn faster with speed', () => {
  assert.equal(M.spinDur(0), 0);
  assert.equal(M.spinDur(NaN), 0);
  assert.equal(M.spinDur(1), 1.5);
  assert.ok(M.spinDur(0.5) > M.spinDur(1));
});

test('temperature -> colour: blue at 32 °F, red at 180 °F, warmer is redder, out of range held', () => {
  assert.equal(M.tempColor(0), '#257de0');
  assert.equal(M.tempColor(82), '#ec4647');
  assert.equal(M.tempColor(-20), M.tempColor(0));
  assert.equal(M.tempColor(150), M.tempColor(82));
  assert.equal(M.tempColor(NaN), '#888888');
  let prev = -Infinity;
  for (let t = 0; t <= 82; t += 2) { const [r, , b] = rgb(M.tempColor(t)); assert.ok(r - b >= prev, `redder at ${t} °C`); prev = r - b; }
});

test('burner and valve: no flame when off or between cycles, a visible floor at low fire; valves clamp to 0..1', () => {
  assert.equal(M.flameScale(0, 1), 0);
  assert.equal(M.flameScale(0.5, 0), 0);
  assert.equal(M.flameScale(0.05, 0.3), 0.15);
  assert.equal(M.flameScale(1, 1), 1);
  assert.equal(M.valveOpen(-1), 0);
  assert.equal(M.valveOpen(2), 1);
  assert.equal(M.valveOpen(0.4), 0.4);
});

test('chiller: running plant turns and flows; an idle plant is still; more load moves water faster', () => {
  const r = Ch.plantHour({});
  const s = M.chiller(r);
  assert.match(s, /^<svg class="machine"/);
  assert.ok(r.n > 0 && s.includes('class="comp on"'), 'compressor turns');
  assert.ok(s.includes(`${r.n} of ${r.N} chillers running`));
  assert.ok(s.includes('Cooling tower'), 'water-cooled default has a tower');
  const idle = M.chiller(Ch.plantHour({ loadTons: 0 }));
  assert.ok(!idle.includes('class="comp on"') && !idle.includes('class="fan on"'), 'nothing turns at zero load');
  assert.equal(count(idle, 'class="flow"'), 0, 'no water moves at zero load');
  const lo = durs(M.chiller(Ch.plantHour({ loadTons: 300 })));
  const hi = durs(M.chiller(Ch.plantHour({ loadTons: 1200 })));
  assert.ok(Math.min(...hi) < Math.min(...lo), 'more load, faster secondary flow');
  // the supply temperature on the drawing is the engine's
  assert.ok(s.includes(`${Math.round(K.U.F(r.tSupply))} °F supply`));
});

test('chiller: low ΔT on load-only staging shows the decoupler running backwards; air-cooled has no tower', () => {
  const r = Ch.plantHour({ coilDTK: 2.5, staging: 'load' });
  assert.ok(r.deficit > 0);
  assert.ok(M.chiller(r).includes('backwards'));
  const a = M.chiller(Ch.plantHour({ type: 'aircooled' }));
  assert.ok(!a.includes('Cooling tower') && a.includes('Air-cooled condenser'));
});

test('boiler: the flame follows firing, condensate shows when condensing, a warm day is cold and still', () => {
  const p = B.DEFAULTS.plant;
  const cold = B.plantHour(p, { oatC: -5 });
  const s = M.boiler(cold, p.count);
  assert.ok(cold.boilersOn > 0 && s.includes('class="flame'), 'flame on');
  assert.ok(s.includes(`${cold.boilersOn} of ${p.count} boilers firing`));
  if (cold.units[0].condensedFrac > 0) assert.ok(s.includes('condensate'));
  const sc = s.match(/scale\(1 ([\d.]+)\)/);
  assert.equal(+sc[1], M.flameScale(cold.units[0].firing, cold.units[0].onFraction));
  const wh = B.plantHour(p, { oatC: 25 });
  const warm = M.boiler(wh, p.count);
  assert.ok(!warm.includes('class="flame'), 'no flame with no load');
  // the secondary pump keeps its minimum flow (two-way valves), so only that water moves: through the common pipe, not a boiler
  assert.equal(wh.boilersOn, 0);
  assert.ok(warm.includes(`0 of ${p.count} boilers firing`) && warm.includes('burner off'));
});

test('heat pump: heating puts the condenser on the building side; cooling flips it and the refrigerant direction', () => {
  const spec = H.defaultSpec('water');
  const flow = spec.nominalKW / (4.186 * spec.designDeltaT);
  const mk = (mode) => {
    const heat = mode === 'heat', load = spec.nominalKW * 0.6, set = heat ? 45 : 7;
    const inp = { mode, loadKW: load, oatC: heat ? 0 : 30, rh: 0.6, flowKgS: flow, leavingSetpointC: set,
      enteringWaterC: set + (heat ? -1 : 1) * load / (flow * 4.186), sourceEnteringC: heat ? 10 : 25 };
    return { r: H.simulate(spec, inp), inp, mode, source: 'water', srcC: inp.sourceEnteringC, oatC: inp.oatC };
  };
  const h = M.heatpump(mk('heat')), c = M.heatpump(mk('cool'));
  // first box label after the building is the load-side exchanger
  assert.match(h, /Building \(hot water\)[\s\S]*?>condenser</);
  assert.match(c, /Building \(chilled water\)[\s\S]*?>evaporator</);
  assert.ok(h.includes('M400 40 H225') && c.includes('M450 40 H625'), 'hot gas goes to the load side heating, to the source side cooling');
  assert.ok(h.includes('class="comp on"'));
});

test('well field: only two headers and one U per bore (two for a double U); no flow, no dashes', () => {
  const p = Object.assign(G.defaultParams(), { rows: 2, cols: 3 });
  const res = G.run(p);
  const s = M.wellField(res, p);
  assert.equal(count(s, 'class="bore"'), 6);
  assert.equal(count(s, 'class="pipe"'), 2 + 6, 'headers + one U per bore');
  const big = Object.assign(G.defaultParams(), { rows: 4, cols: 5, uType: 'double' });
  const sb = M.wellField(G.run(big), big);
  assert.equal(count(sb, 'class="bore"'), 8, 'at most 8 bores drawn');
  assert.equal(count(sb, 'class="pipe"'), 2 + 16, 'double U: two loops per bore');
  assert.ok(sb.includes('8 of the 20 bores drawn'));
  const still = Object.assign(G.defaultParams(), { flowGpm: 0 });
  assert.equal(count(M.wellField(G.run(Object.assign({}, still, { flowGpm: 6 })), still), 'class="flow"'), 0);
});

test('campus plant: machine counts and loop temperatures come from the campus hour', () => {
  const campus = C.build();
  const r = C.run(campus, W.designDay('heating'), { cycles: 4 });
  const h = r.hours[8];
  const s = M.campusPlant(h, campus);
  assert.ok(s.includes(`of ${campus.plant.heatpumps.length} on`));
  assert.ok(s.includes(`${Math.round(K.U.F(h.hw.plantSupplyC))} °F supply`));
  assert.ok(count(s, 'class="flow"') > 0, 'heating water moves on the design day');
  const rc = C.run(campus, W.designDay('cooling'), { cycles: 4 });
  const sc = M.campusPlant(rc.hours[15], campus);
  assert.ok(sc.includes('Chillers: ') && /class="comp on"/.test(sc), 'chillers run on the cooling design afternoon');
});

test('drawings escape their text, and reduced motion stops every moving part (style.css)', () => {
  const r = Ch.plantHour({});
  assert.ok(!/<script/i.test(M.chiller(r)));
  const css = fs.readFileSync(path.join(__dirname, '../src/style.css'), 'utf8');
  const rule = css.match(/@media \(prefers-reduced-motion: reduce\) \{ svg\.machine[^}]*\}/);
  assert.ok(rule, 'reduced-motion rule for machine drawings');
  for (const k of ['.flow', '.spin', '.flame']) assert.ok(rule[0].includes(k), `${k} stops`);
});
