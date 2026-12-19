// The Why screen's six lessons (src/why.html): each pins the physics to the number its book gives, with the tolerance stated.
// Books are cited by title, edition and page only (docs/help/why.md); the equations are written in our own words.
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/engine/pump.js');
const B = require('../src/engine/boiler.js');
const Ch = require('../src/engine/chiller.js');
const S = require('../src/engine/signature.js');
const K = require('../src/engine/contract.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

// ---------- lesson 1: pump savings vs the cube law ----------
test('lesson 1: system curve through zero = cube law, 80 % flow → about half the power (Honeywell manual 2003, p. 344), ±1 %', () => {
  const r = P.point(0.8, { dpFloorFrac: 0, curves: false });
  near(r.wireFrac, 0.512, 0.01, '80 % flow, f = 0');
  near(P.point(0.5, { dpFloorFrac: 0, curves: false }).wireFrac, 0.125, 0.001, '50 % flow, f = 0 (12.5 %)');
});
test('lesson 1: with a 35 % DP floor, half flow costs ~26 % of design power, not 12.5 % (ASHRAE S&E 2012, p. 44.9: follows the system curve), ±0.5 %', () => {
  const r = P.point(0.5, { dpFloorFrac: 0.35, curves: false });
  near(r.wireFrac, 0.25625, 0.005, 'half flow, f = 0.35');
  // the same number engine/chiller.js loopHead gives, so the two engines agree
  near(0.5 * Ch.loopHead(1, 0.5, 0.35), r.wireFrac, 1e-9, 'chiller.loopHead');
});
test('lesson 1: campus distribution pumps now ride the system curve (half flow is far less than half power)', () => {
  const kgs = 100, H = 25;
  const half = P.wireKW(kgs / 2, kgs, H, { dpFloorFrac: 0.35 }), full = P.wireKW(kgs, kgs, H, { dpFloorFrac: 0.35 });
  assert.ok(half / full < 0.32 && half / full > 0.256, `half-flow share ${half / full}`);
  // design point unchanged from the old constant 0.65 wire-to-water (within 0.1 %)
  near(full, (kgs * 9.80665 * H) / 1000 / 0.65, 0.001 * full, 'design kW');
});

// ---------- lesson 2: pump efficiency moves with the operating point ----------
test('lesson 2: on a system curve through zero the pump stays at its best point at every speed (affinity laws)', () => {
  for (const q of [0.2, 0.5, 0.8, 1]) near(P.point(q, { dpFloorFrac: 0 }).etaPump, P.DEFAULTS.etaPeak, 1e-9, `q ${q}`);
});
test('lesson 2: with a DP floor the pump slides off its best point and wire-to-water falls as flow falls', () => {
  let prev = Infinity;
  for (const q of [1, 0.8, 0.6, 0.4, 0.2]) {
    const r = P.point(q);
    assert.ok(r.etaWire < prev + 1e-12, `η_wire not falling at q ${q}`);
    prev = r.etaWire;
  }
  near(P.point(1).etaWire, 0.65, 0.002, 'design wire-to-water');
  assert.ok(P.point(0.5).wireFrac > P.point(0.5, { curves: false }).wireFrac, 'curves cost more than constant η at half flow');
  // motor: our own typical shape, 93 % at full load, still above 85 % at a quarter load
  near(P.lossEff(1, P.DEFAULTS.motor), 0.93, 1e-9, 'motor full load');
  assert.ok(P.lossEff(0.25, P.DEFAULTS.motor) > 0.85 && P.lossEff(0.25, P.DEFAULTS.motor) < 0.93, 'motor at 25 %');
  // power keeps falling with flow (finite shut-off power, no rise at low flow)
  const sw = P.sweep();
  for (let i = 1; i < sw.x.length; i++) assert.ok(sw.wire[i] > sw.wire[i - 1], `wire power not rising with flow at ${sw.x[i]}`);
});

// ---------- lesson 3: condensing boiler knee ----------
test('lesson 3: flue dew point of natural gas at the boiler\'s excess air is ~130 °F / 54 °C (Siegenthaler 3e, Fig. 3-11, p. 60), ±2.5 K', () => {
  const s = B.spec('condensing');
  for (const fire of [0.3, 0.5, 1]) near(B.combustionEff(s, fire, 60).comb.dewPointC, K.U.C(130), 2.5, `dew point at fire ${fire}`);
});
test('lesson 3: the efficiency knee sits where the flue reaches the dew point; below it efficiency climbs ≥ 5× faster', () => {
  const s = B.spec('condensing'), fire = 0.5;
  const eff = (t) => B.combustionEff(s, fire, t).eff;
  const ce = B.combustionEff(s, fire, 60);
  const kneeWater = ce.comb.dewPointC - ce.op.approachK; // return water at which the flue gas leaves at its dew point
  near(kneeWater, K.U.C(130) - ce.op.approachK, 2.5, 'knee return temperature');
  const below = (eff(kneeWater - 10) - eff(kneeWater - 1)) / 9, above = (eff(kneeWater + 1) - eff(kneeWater + 10)) / 9;
  assert.ok(below > 5 * above, `slope below ${below} vs above ${above}`);
  assert.ok(B.combustionEff(s, fire, kneeWater + 1).condensedFrac === 0, 'nothing condenses above the knee');
  assert.ok(B.combustionEff(s, fire, kneeWater - 3).condensedFrac > 0, 'condensing below the knee');
});
test('lesson 3: the rated efficiency (80 °F in, AHRI 1500) is not what a 140 °F return gets (ASHRAE S&E 2012, p. 32.6): ≥ 5 points lower', () => {
  const s = B.spec('condensing');
  const rated = B.ratedPoint(s).efficiency;
  const real = B.simulate(s, { mode: 'heat', loadKW: 0.5 * s.ratedInputKW, enteringWaterC: K.U.C(140), leavingSetpointC: K.U.C(170) }).efficiency;
  assert.ok(rated - real >= 0.05, `rated ${rated} vs 140 °F return ${real}`);
});

// ---------- lesson 4: emitter choice feeds the reset line ----------
test('lesson 4: emitter exponents are radiators 1.3 and underfloor ~1.1 (Cold Climate HVAC 2018, PDF p. 689), exact', () => {
  assert.strictEqual(B.EMITTERS.radiator.n, 1.3);
  assert.strictEqual(B.EMITTERS.underfloor.n, 1.1);
});
test('lesson 4: emitterSupplyC matches the emitter law solved by emitterAtFlow, within 0.1 %', () => {
  for (const k of ['radiator', 'underfloor']) {
    const e = B.EMITTERS[k];
    const mD = 1 / (K.CP_WATER * (e.designSupplyC - e.designReturnC));
    for (const L of [0.2, 0.5, 0.8, 1]) near(B.emitterAtFlow(e, 1, B.emitterSupplyC(e, L).supplyC, mD).qKW, L, 0.001 * L, `${k} at ${L}`);
  }
});
test('lesson 4: radiant floor keeps the return under the 130 °F dew point all season; radiators do not on the design day', () => {
  const dOat = K.U.C(0), bal = K.U.C(60);
  for (let f = 0; f <= 60; f += 5) assert.ok(B.emitterReset(B.EMITTERS.underfloor, K.U.C(f), dOat, bal).returnC < K.U.C(130), `floor at ${f} °F`);
  assert.ok(B.emitterReset(B.EMITTERS.radiator, dOat, dOat, bal).returnC > K.U.C(130), 'radiators at design');
  near(B.emitterReset(B.EMITTERS.radiator, dOat, dOat, bal).supplyC, K.U.C(180), 0.01, 'radiator design supply');
});

// ---------- lesson 5: energy signature ----------
test('lesson 5: the fit recovers a known line exactly, and weather-blind waste lifts only the baseload (24 kWh/day per kW)', () => {
  // a made-up building: 400 kWh/day of gas baseload + 90 kWh per heating degree-day (base 15 °C)
  const days = [];
  for (let i = 0; i < 365; i++) { const t = 10 - 15 * Math.cos((2 * Math.PI * (i - 15)) / 365); days.push({ oatC: t, gasKWh: 400 + 90 * Math.max(0, 15 - t), elecKWh: 1000 }); }
  // monthly mean of max(0, base − T) is not linear when a month crosses the base, so compare against a cold-only set
  const cold = days.map((d) => Object.assign({}, d, { oatC: d.oatC - 20, gasKWh: 400 + 90 * (15 - (d.oatC - 20)) }));
  const s = S.signature(cold, 15);
  near(s.gas.b, 90, 1e-6, 'slope'); near(s.gas.a, 400, 1e-6, 'baseload'); near(s.gas.r2, 1, 1e-9, 'R²');
  const w = S.signature(cold, 15, { gasKW: 10 });
  near(w.gas.a - s.gas.a, 240, 1e-6, '10 kW of waste'); near(w.gas.b, s.gas.b, 1e-9, 'slope unchanged');
  assert.ok(S.signature(days, 15).gas.r2 > 0.9, 'mixed months still fit well');
});
test('lesson 5: the campus year has a clear signature; electricity is a V (heat pumps + chillers) whose best base is a balance point', { timeout: 120000 }, () => {
  const C = require('../src/engine/campus.js'), W = require('../src/engine/weather.js');
  const cp = C.build({ ahu: false }), y = W.year();
  const days = S.daysFromHours(C.run(cp, y, { warm: y.slice(-24 * 14) }).hours);
  const scan = S.baseScan(days, -10, 22, 0.5, 'elec');
  assert.ok(scan.best.r2 > 0.9, `elec R² ${scan.best.r2}`);
  assert.ok(scan.best.baseC > 5 && scan.best.baseC < 18, `elec balance point ${scan.best.baseC} °C`);
  const s = S.signature(days, scan.best.baseC);
  assert.ok(s.elec.bH > 0 && s.elec.bC > 0, 'both arms of the V slope upward');
});

// ---------- lesson 6: condenser water trade-off ----------
test('lesson 6: the chillers\' condenser water floor is 65 °F and the sweep never goes under it (ASHRAE Applications 2011, p. 47.5: floats between limits), ±0.01 K', () => {
  near(Ch.DEFAULTS.minEcwtC, Ch.F2C(65), 0.01, 'floor');
  const o = Ch.cwOptimum({ twbC: Ch.F2C(45) });
  for (const r of o.rs) assert.ok(r.sp >= Ch.F2C(65) - 1e-9, `setpoint ${r.sp}`);
});
test('lesson 6: colder water saves chiller kW and costs fan kW; the cheapest total is never worse than the reset, and moves colder as the chiller cares more', () => {
  for (const wb of [60, 75]) {
    const o = Ch.cwOptimum({ twbC: Ch.F2C(wb) });
    const ok = o.rs.filter((r) => r.reach);
    assert.ok(ok[0].fanKW > ok[ok.length - 1].fanKW, 'fans cost more for colder water');
    assert.ok(ok[0].chillerKW < ok[ok.length - 1].chillerKW, 'chillers cost less with colder water');
    assert.ok(o.best.sumKW <= o.reset.sumKW + 1e-6, `optimum ${o.best.sumKW} vs reset ${o.reset.sumKW}`);
    const o2 = Ch.cwOptimum({ twbC: Ch.F2C(wb) }, 0.02);
    assert.ok(o2.best.sp < o.best.sp, `more sensitive chiller: ${o2.best.sp} should be colder than ${o.best.sp}`);
  }
});
