// Chiller plant engine: numeric checks against published values, and energy balances that must close.
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/engine/contract.js');
const C = require('../src/engine/chiller.js');

const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b} (±${rel * 100} %)`);
const F = C.F2C;

test('90.1 curve sets equal 1 at their rated point (Addendum bd, Table J-3: 7 °C / 30 °C water, 35 °C air)', () => {
  for (const t of ['centrifugal', 'screw', 'aircooled']) {
    const s = C.makeSpec({ type: t });
    const cv = C.curves(s, 7, s.set.ref[1]);
    near(cv.capft, 1, 0.01, `${t} CAP-f-T`);
    near(cv.eirft, 1, 0.01, `${t} EIR-f-T`);
    near(C.eirfplr(s, 1), 1, 0.01, `${t} EIR-f-PLR(1)`);
  }
});

test('full load and IPLV reproduce 90.1-2019 Table 6.8.1-3 Path A (AHRI 550/590 rating method)', () => {
  // Published: centrifugal 300-400 tons 0.560 FL / 0.520 IPLV kW/ton; positive displacement 300-600 tons 0.610 / 0.520;
  // air-cooled >= 150 tons 10.1 EER FL / 14.0 EER IPLV.
  const cen = C.iplv(C.makeSpec({ type: 'centrifugal' }));
  near(cen.points[0], 0.560, 0.01, 'centrifugal full load kW/ton');
  near(cen.kwPerTon, 0.520, 0.015, 'centrifugal IPLV kW/ton');
  const scr = C.iplv(C.makeSpec({ type: 'screw' }));
  near(scr.points[0], 0.610, 0.01, 'screw full load kW/ton');
  near(scr.kwPerTon, 0.520, 0.015, 'screw IPLV kW/ton');
  const air = C.iplv(C.makeSpec({ type: 'aircooled' }));
  near(12 / air.points[0], 10.1, 0.01, 'air-cooled full load EER');
  near(air.eer, 14.0, 0.015, 'air-cooled IPLV EER');
});

test('saturated air (shared psychro.js) within 0.6 % of ASHRAE Fundamentals 2017 ch. 1 Table 2 (no enhancement factor: about -0.4 %)', () => {
  for (const [t, w, h] of [[0, 0.003789, 9.475], [10, 0.007661, 29.344], [20, 0.014758, 57.556], [30, 0.027329, 100.004]]) {
    near(C.wSat(t), w, 0.006, `W_s at ${t} °C`);
    near(C.hSat(t), h, 0.006, `h_s at ${t} °C`);
  }
});

test('Carnot: hand value, and the real chiller never beats it', () => {
  // COP_Carnot = T_evap / (T_cond − T_evap), kelvin. 5 °C evaporating, 35 °C condensing: 278.15 / 30 = 9.27.
  near((5 + 273.15) / 30, 9.2717, 1e-4, 'hand Carnot');
  for (const t of ['centrifugal', 'screw', 'aircooled']) {
    const sw = C.liftSweep({ type: t });
    for (const r of sw.full.concat(sw.half)) assert.ok(r.efficiency < r.copCarnot, `${t}: COP ${r.efficiency} < Carnot ${r.copCarnot}`);
  }
  // at AHRI full load a good water-cooled machine reaches roughly half to two-thirds of Carnot
  const s = C.makeSpec({ type: 'centrifugal' });
  const r = C.simulate(s, { mode: 'cool', loadKW: s.capRefKW, enteringWaterC: F(54), leavingSetpointC: F(44), ecwtC: F(85) });
  assert.ok(r.secondLaw > 0.45 && r.secondLaw < 0.75, `second-law efficiency ${r.secondLaw}`);
});

test('every chiller result passes the shared contract checker, and the condenser gets load + work', () => {
  const s = C.makeSpec({});
  for (const load of [0, 50, 200, 600, 1200, 2000]) for (const ecwt of [F(60), F(75), F(90)]) {
    const input = { mode: 'cool', loadKW: load, enteringWaterC: F(56), leavingSetpointC: F(44), ecwtC: ecwt, oatC: 30, owbC: 22 };
    const r = C.simulate(s, input);
    assert.deepEqual(K.checkEquipmentResult(input, r), [], `load ${load}, ecwt ${ecwt}`);
    near(r.rejectKW, r.outputKW + r.inputKW, 1e-9, 'condenser heat = evaporator heat + compressor work');
    if (r.outputKW > 0) near(r.lcwtC - r.tcondIn, r.rejectKW / (r.condFlowKgS * K.CP_WATER), 1e-9, 'condenser water rise');
  }
  // too little ΔT at the evaporator: the chiller reaches setpoint before it reaches the load
  const r = C.simulate(s, { mode: 'cool', loadKW: 900, enteringWaterC: F(48), leavingSetpointC: F(44), ecwtC: F(80) });
  assert.ok(r.unmetKW > 0 && Math.abs(r.leavingWaterC - F(44)) < 1e-9, 'held at setpoint, rest unmet');
});

test('cooling tower: Merkel solve, energy balance, approach falls with fan speed and rises in cold weather', () => {
  const s = C.makeSpec({});
  const t = C.makeTower({}, 1, s);
  // CTI design point: 95 → 85 °F at 78 °F wet bulb, full fan, design water flow
  const Qd = t.cellWaterKgS * K.CP_WATER * (F(95) - F(85));
  const d = C.towerOut(t, Qd, t.cellWaterKgS, F(78), 1);
  near(d.tOut, F(85), 0.002, 'design leaving water');
  near(C.merkel(d.tOut + d.range, d.tOut, F(78), d.LG), d.need, 1e-6, 'Merkel number = tower characteristic');
  // air side gets exactly what the water lost (enthalpy line) and never passes saturation at the hot-water temperature
  near(d.airKgS * (d.hAirOut - C.hSat(F(78))), Qd, 1e-9, 'air enthalpy gain = water heat');
  assert.ok(d.hAirOut < C.hSat(F(95)), 'leaving air below saturation at the entering water temperature');
  let prev = Infinity;
  for (const sp of [0.3, 0.5, 0.7, 1]) { const r = C.towerOut(t, Qd, t.cellWaterKgS, F(78), sp); assert.ok(r.approach < prev, `approach falls with speed ${sp}`); prev = r.approach; }
  const warm = C.towerOut(t, Qd, t.cellWaterKgS, F(78), 1), cold = C.towerOut(t, Qd, t.cellWaterKgS, F(50), 1);
  assert.ok(cold.approach > warm.approach, `approach is larger at low wet bulb (${cold.approach} > ${warm.approach}): cold air holds less water`);
});

test('pumps: water horsepower (gpm·ft/3960) and the cube law only without a pressure floor', () => {
  const hp = C.pumpKW(K.U.kgs(100), 50 * 0.3048, 1) / 0.7457;
  near(hp, (100 * 50) / 3960, 0.003, 'water hp');
  near(C.loopHead(30, 0.5, 0), 30 * 0.25, 1e-12, 'no floor: head ∝ flow²');
  near(C.loopHead(30, 0.5, 0) * 0.5 / 30, 0.125, 1e-12, 'so power ∝ flow³');
  assert.ok(C.loopHead(30, 0.5, 0.35) * 0.5 / 30 > 0.125 * 2, 'with a DP setpoint, half flow costs well over 1/8 power');
});

test('plant: load is met or reported, power adds up, and the lessons show', () => {
  const base = C.plantHour({});
  near(base.delivered + base.unmetKW, base.loadKW, 1e-9, 'delivered + unmet = load');
  near(base.totalKW, base.chillerKW + base.fansKW + base.pumpsKW, 1e-9, 'plant kW = chillers + fans + pumps');
  assert.equal(base.unmetKW, 0);
  // low-ΔT syndrome: same load, half the coil ΔT -> more chillers for flow, more plant power
  const low = C.plantHour({ coilDTK: 5 / 1.8 });
  assert.ok(low.n > base.n && low.nLoad === base.nLoad, `low ΔT runs ${low.n} chillers, load alone needs ${low.nLoad}`);
  assert.ok(low.totalKW > base.totalKW, 'low ΔT costs power');
  // stage on load only with low ΔT: the decoupler runs backwards and supply water warms up
  const lo2 = C.plantHour({ coilDTK: 5 / 1.8, staging: 'load' });
  assert.ok(lo2.deficit > 0 && lo2.tSupply > lo2.cfg.chwsC + 0.1 && lo2.unmetKW > 0, 'deficit flow warms the supply');
  // condenser water reset helps when the wet bulb is low
  const r1 = C.plantHour({ twbC: F(55), tdbC: F(65) }), r0 = C.plantHour({ twbC: F(55), tdbC: F(65), cwReset: false });
  assert.ok(r1.ecwt < r0.ecwt && r1.chillerKW < r0.chillerKW, 'reset: colder condenser water, less chiller power');
  // waterside economizer on a cold day takes load off the chillers
  const e = C.plantHour({ econ: true, twbC: F(35), tdbC: F(40), loadTons: 200 });
  assert.ok(e.econ.on && e.econ.kw > 0.5 * e.loadKW, `free cooling ${e.econ.kw} of ${e.loadKW} kW`);
  near(e.econ.kw + e.chLoad, e.loadKW, 1e-6, 'economizer + chillers = load');
  // 'best' staging is never worse than the rule when both meet the load
  for (const L of [150, 400, 700, 950]) {
    const b = C.plantHour({ loadTons: L, staging: 'best' }), r = C.plantHour({ loadTons: L });
    if (r.unmetKW < 1 && b.unmetKW < 1) assert.ok(b.totalKW <= r.totalKW + 1e-6, `best ${b.totalKW} <= rule ${r.totalKW} at ${L} tons`);
  }
  // air-cooled: no tower, no condenser pumps; worse kW/ton than water-cooled
  const a = C.plantHour({ type: 'aircooled' });
  assert.equal(a.fansKW, 0); assert.equal(a.cwKW, 0);
  assert.ok(a.plantKwPerTon > base.plantKwPerTon);
});

test('instance config: chillers in config.equipment and chilled water in config.loads set the defaults', () => {
  const cfg = require('../src/config.js');
  const ch = cfg.equipment.filter((e) => e.kind === 'chiller');
  assert.equal(C.DEFAULTS.count, ch.length);
  assert.equal(C.DEFAULTS.tonsEach, ch[0].spec.tons);
  assert.equal(C.DEFAULTS.chwsC, cfg.loads.chwC);
  assert.deepEqual(C.fromConfig({ equipment: [{ id: 'X', kind: 'boiler', spec: {} }] }), {}, 'other kinds ignored');
});
