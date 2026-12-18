// Air-handler engine (src/engine/ahu.js): textbook psychrometric processes against ASHRAE's worked examples,
// energy and water balances, fan affinity laws, economizer switching, 62.1 ventilation, coils, boxes, point names.
// ASHRAE examples: Fundamentals 2001 (SI) ch. 6 Psychrometrics, Examples 2-5 (the same examples are in ch. 1 of later
// editions); their answers were read off the chart and tables, so the tolerances are chart-sized.
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/engine/ahu.js');
const P = require('../src/engine/psychro.js');
const W = require('../src/engine/weather.js');
const K = require('../src/engine/contract.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);
const p0 = P.P_STD;

test('ASHRAE Example 2: heating saturated 2 °C air at 10 m³/s to 40 °C takes 492 kW', () => {
  const s1 = A.st(2, P.satW(2, p0), p0);
  const m = 10 / s1.v; // ASHRAE: 12.76 kg/s
  near(m, 12.76, 0.06, 'dry-air mass flow');
  near(A.heat(s1, m, 40, p0).kW, 492, 492 * 0.01, 'heat added');
});

test('ASHRAE Example 3: cooling 30 °C 50 % air at 5 m³/s to saturated 10 °C takes 197 kW', () => {
  const s1 = A.st(30, P.wFromRH(30, 0.5, p0), p0);
  const s2 = A.st(10, P.satW(10, p0), p0);
  const m = 5 / s1.v; // ASHRAE: 5.70 kg/s
  near(m, 5.70, 0.03, 'dry-air mass flow');
  const q = A.coolTo(s1, m, s2);
  near(q.kW, 197, 197 * 0.015, 'refrigeration');
  near(q.condKgS, m * (s1.w - s2.w), 1e-12, 'condensate = ṁ·ΔW');
});

test('ASHRAE Example 4: mixing 2 m³/s outdoor (4 °C, 2 °C wb) with 6.25 m³/s return (25 °C, 50 %) gives 19.5 °C, 14.6 °C wb', () => {
  const s1 = A.st(4, P.wFromTwb(4, 2, p0), p0);
  const s2 = A.st(25, P.wFromRH(25, 0.5, p0), p0);
  const m1 = 2 / s1.v, m2 = 6.25 / s2.v; // ASHRAE: 2.535 and 7.284 kg/s
  near(m1, 2.535, 0.015, 'outdoor dry-air flow');
  near(m2, 7.284, 0.04, 'return dry-air flow');
  const s3 = A.mix(s1, m1, s2, m2, p0);
  near(s3.t, 19.5, 0.2, 'mixed dry bulb');
  near(s3.twb, 14.6, 0.2, 'mixed wet bulb');
});

test('ASHRAE Example 5: steam at 2691 kJ/kg to a 13 °C dew point: 21 °C and 15 g/s', () => {
  const s1 = A.st(20, P.wFromTwb(20, 8, p0), p0);
  const w2 = P.satW(13, p0);
  const mSteam = 2 * (w2 - s1.w);
  near(mSteam * 1000, 15.0, 0.5, 'steam g/s');
  const s2 = A.steam(s1, 2, mSteam, 2691, p0);
  near(s2.t, 21, 0.4, 'final dry bulb');
  near(s2.tdp, 13, 0.05, 'final dew point');
});

// every unit, design days and four dates in the made-up year
const year = W.year();
const runs = [];
for (const spec of A.units()) {
  runs.push([spec, 'cooling design', A.designDay(spec, W.designDay('cooling'))]);
  runs.push([spec, 'heating design', A.designDay(spec, W.designDay('heating'))]);
  for (const d of [14, 109, 190, 290]) runs.push([spec, `day ${d + 1}`, A.day(spec, year, 24 * d)]);
}

test('energy and water balances close around every unit, every hour', () => {
  let n = 0;
  for (const [spec, label, hrs] of runs) {
    for (const r of hrs) {
      if (!r.on) continue;
      n++;
      assert.ok(Math.abs(r.balance.energyErr) < 1e-6, `${spec.building} ${label} h${r.hour % 24}: energy off by ${r.balance.energyKW} kW`);
      assert.ok(Math.abs(r.balance.waterErr) < 1e-6, `${spec.building} ${label} h${r.hour % 24}: water off by ${r.balance.waterKgS} kg/s`);
    }
  }
  assert.ok(n > 100, `checked ${n} running hours`);
});

test('water side agrees with the air side: Q = ṁ·cp·ΔT on chilled and hot water', () => {
  for (const [spec, label, hrs] of runs) {
    for (const r of hrs) {
      const c = r.coils;
      if (c.coolKW > 1) near(c.chw.flowKgS * K.CP_WATER * (c.chw.lwt - c.chw.ewt), c.coolKW, c.coolKW * 0.01, `${spec.building} ${label} chilled water`);
      if (c.hwKW > 1) near(c.hw.flowKgS * K.CP_WATER * (c.hw.ewt - c.hw.lwt), c.hwKW, c.hwKW * 0.01, `${spec.building} ${label} hot water`);
      if (c.coolKW > 1) assert.ok(c.chw.lwt < (r.states.hc || r.states.ma).t, `${spec.building} ${label}: water leaves colder than the air enters`);
    }
  }
});

test('VAV boxes: each zone gets exactly its load (unless unmet); reheat only warms', () => {
  for (const [spec, label, hrs] of runs) {
    if (spec.kind === 'cv') continue;
    for (const r of hrs) {
      if (!r.on) continue;
      for (const z of r.zones) {
        assert.ok(z.reheatKW >= -1e-9, `${spec.building} ${label} ${z.name}: negative reheat`);
        if (z.unmetKW > 1e-9 || r.satSpC > r.tZoneC) continue;
        const delivered = K.RHO_AIR_STD * K.CP_AIR * z.m3s * (r.tZoneC - z.dischargeC);
        near(delivered, z.loadKW, 1e-6 + Math.abs(z.loadKW) * 1e-9, `${spec.building} ${label} ${z.name} zone balance`);
      }
    }
  }
});

test('fan affinity laws on a system curve through zero: Q ∝ N, Δp ∝ N², power ∝ N³', () => {
  const fan = A.makeFan(20, 1000, 0.68);
  const sys = { sp: 0, k: 1000 / 400 };
  const a = A.fanPoint(fan, sys, 18, 1), b = A.fanPoint(fan, sys, 9, 1);
  near(b.N / a.N, 0.5, 1e-9, 'speed ratio');
  near(b.dp / a.dp, 0.25, 1e-9, 'pressure ratio');
  near(b.shaftKW / a.shaftKW, 0.125, 1e-9, 'power ratio (same point on the fan curve, same efficiency)');
  // the operating point sits on both curves
  near(A.fanCurve(fan, a.Q, a.N), A.sysCurve(sys, a.Q), 1e-6, 'fan curve meets system curve');
});

test('static pressure reset saves fan power against a fixed setpoint', () => {
  const spec = A.units().find((s) => s.building === 'ALDER');
  const fixed = A.units({ spReset: false }).find((s) => s.building === 'ALDER');
  // a mild April day: boxes mostly part open, so the reset can drop the setpoint (at the peak hour it cannot: no change)
  const kwh = (s) => A.day(s, year, 24 * 109).reduce((t, r) => t + r.fans.supply.elecKW, 0);
  const a = kwh(spec), b = kwh(fixed);
  assert.ok(a < 0.9 * b, `reset ${a.toFixed(1)} kWh < 90 % of fixed ${b.toFixed(1)} kWh`);
});

// one synthetic hour: a room that needs cooling, at a chosen outdoor state
function econHour(spec, tdb, rh) {
  const p = P.pAlt(300);
  const w = P.wFromRH(tdb, rh, p);
  const wx = { hour: 12, hourOfDay: 12, dow: 2, tdb, rh, w, twb: P.wetBulb(tdb, w, p), p, solar: { N: 50, E: 50, S: 200, W: 50, H: 300 } };
  const room = { tZoneC: 24, occupied: true, occ: 1, envKW: 20, solarKW: 30, internalKW: 150, latPeopleKW: 10, faceShare: { N: 0.25, E: 0.25, S: 0.25, W: 0.25 }, sensKW: 200, roomQKW: -200 };
  return A.hour(spec, wx, room);
}

test('dry-bulb economizer: on below the 70 °F high limit, off above it', () => {
  const spec = A.units().find((s) => s.building === 'ALDER');
  const cool = econHour(spec, 15, 0.5);
  assert.equal(cool.econ.enabled, true, cool.econ.reason);
  assert.ok(cool.oaFrac > cool.minOaM3s / cool.supplyM3s + 0.05, 'economizer opens past the minimum');
  const warm = econHour(spec, 23, 0.5);
  assert.equal(warm.econ.enabled, false, warm.econ.reason);
  near(warm.oaM3s, warm.minOaM3s, warm.minOaM3s * 0.02, 'back to minimum outdoor air');
  const cold = econHour(spec, 2, 0.5);
  assert.ok(cold.econ.enabled && cold.oaFrac < 1, 'cold outdoor air: economizer modulates below 100 %');
  near(cold.states.ma.t, cold.satSpC - cold.fans.dtSf, 0.05, 'mixed air held at the coil target');
});

test('enthalpy economizer: humid 20 °C is locked out, dry 22 °C is used', () => {
  const spec = A.units().find((s) => s.building === 'BIRCH');
  const humid = econHour(spec, 20, 0.95);
  const dry = econHour(spec, 22, 0.2);
  assert.ok(humid.states.oa.h > humid.states.ra.h, 'humid outdoor air carries more enthalpy than return');
  assert.equal(humid.econ.enabled, false, humid.econ.reason);
  assert.equal(dry.econ.enabled, true, dry.econ.reason);
  const db = econHour(A.units().find((s) => s.building === 'ALDER'), 22, 0.2);
  assert.equal(db.econ.enabled, false, 'the dry-bulb unit is over its 70 °F limit at 22 °C');
});

test('62.1 Ventilation Rate Procedure: Ev table, Vot = Vou/Ev, single zone = ΣVoz', () => {
  assert.equal(A.evFromZp(0.1).ev, 1.0);
  assert.equal(A.evFromZp(0.32).ev, 0.8);
  assert.equal(A.evFromZp(0.5).ev, 0.6);
  assert.equal(A.evFromZp(0.7).ok, false);
  for (const spec of A.units()) {
    const v = spec.vrpDesign;
    if (v.single) near(v.Vot, v.zones.reduce((s, z) => s + z.Voz, 0), 1e-12, `${spec.building} single path`);
    else {
      near(v.Vot, v.Vou / v.Ev, 1e-12, `${spec.building} Vot`);
      assert.ok(v.evOk, `${spec.building}: max Zpz ${v.zpMax} is inside the table`);
      // a multiple-zone system needs more outdoor air at the unit than the plain sum Rp·P + Ra·A
      assert.ok(v.Vot > spec.d.oa621M3s * spec.D, `${spec.building} Vot above D·ΣRp·Pz + ΣRa·Az`);
    }
  }
});

test('cooling coil: wet below the dew point, dry above it, capacity-limited with warm water', () => {
  const p = p0;
  const s = A.st(27, P.wFromRH(27, 0.5, p), p);
  const water = { ewt: 6.7, UAw: 400, flowMax: 30 };
  const wet = A.coolingCoil(s, 20, 13, water, 0.08, p);
  assert.ok(wet.wet && wet.out.w < s.w && wet.latKW > 0, 'condenses');
  near(wet.out.t, 13, 1e-6, 'meets the target');
  const dryIn = A.st(27, P.wFromRH(27, 0.15, p), p);
  const dry = A.coolingCoil(dryIn, 20, 13, water, 0.08, p);
  assert.ok(!dry.wet && Math.abs(dry.out.w - dryIn.w) < 1e-12 && dry.latKW < 1e-9, 'dry coil keeps W');
  const lim = A.coolingCoil(s, 20, 13, { ewt: 12, UAw: 400, flowMax: 30 }, 0.08, p);
  assert.ok(lim.limited && lim.out.t > 13, '12 °C water cannot make 13 °C air with this coil');
  assert.ok(lim.adp >= 12, 'surface never colder than the water');
});

test('heating coil (ε-NTU): delivers the setpoint, the water side matches, a weak coil says so', () => {
  const p = p0;
  const s = A.st(5, P.wFromRH(5, 0.5, p), p);
  const r = A.heatingCoil(s, 10, 15, 60, { UA: 15, flowMax: 5 }, p);
  near(r.out.t, 15, 1e-6, 'leaving air');
  near(r.flowKgS * K.CP_WATER * (r.ewt - r.lwt), r.kW, 1e-6, 'water gives what air gets');
  assert.ok(r.eps > 0 && r.eps < 1);
  const weak = A.heatingCoil(s, 10, 35, 45, { UA: 2, flowMax: 0.5 }, p);
  assert.ok(weak.limited && weak.out.t < 35);
  near(A.effCF(A.ntuCF(0.6, 0.4), 0.4), 0.6, 1e-12, 'ε-NTU inverse');
});

test('energy recovery: frost preheat keeps the exhaust above its threshold', () => {
  for (const [spec, , hrs] of runs) {
    if (!spec.erv) continue;
    for (const r of hrs) {
      if (r.erv && r.erv.on && r.erv.mode === 'heat') assert.ok(r.states.ex.t >= spec.erv.frostC - 0.05, `${spec.building}: exhaust ${r.states.ex.t} °C`);
    }
  }
});

test('trend point ids follow docs/POINTS.md; hand-off numbers are finite', () => {
  for (const spec of A.units()) {
    for (const [, id] of A.points(spec)) assert.deepEqual(K.checkPointId(id), [], id);
  }
  for (const [, , hrs] of runs) for (const r of hrs) {
    const h = A.handoff(r);
    for (const v of [h.fanElecKW, h.chw.loadKW, h.chw.flowKgS, h.hw.loadKW, h.hw.flowKgS]) assert.ok(Number.isFinite(v));
  }
});

test('every running hour has a math sheet with a formula for each number', () => {
  const [spec, , hrs] = runs[0];
  const r = hrs.find((x) => x.on);
  const sheet = A.calcSheet(spec, r);
  assert.ok(sheet.length >= 15);
  for (const s of sheet) assert.ok(s.formula && s.value && s.meaning, s.id);
  assert.equal(sheet.find((s) => s.id === 'bal').value, 'closes');
});
