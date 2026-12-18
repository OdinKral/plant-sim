// Heat pump engine: published values, energy balance, the shared contract. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const H = require('../src/engine/heatpump.js');
const C = require('../src/engine/contract.js');

const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b} (±${100 * rel} %)`);
const air = H.defaultSpec('air');
const wat = H.defaultSpec('water');
const heatIn = (spec, o, lwt, load, extra) => Object.assign({ mode: 'heat', loadKW: load == null ? 1e6 : load, oatC: o, rh: 0.8,
  enteringWaterC: lwt - 5, leavingSetpointC: lwt }, extra || {});

test('saturation pressure of water vapour: ASHRAE Fundamentals (2017) ch. 1, table 3', () => {
  // °C -> Pa (below 0 °C over ice)
  for (const [t, pa] of [[-20, 103.26], [-10, 259.90], [0, 611.21], [20, 2339.3], [40, 7384.9]]) near(H.satPa(t), pa, 0.003, `p_ws(${t} °C)`);
});

test('saturated humidity ratio: ASHRAE Fundamentals (2017) ch. 1, table 2 (W_s)', () => {
  near(H.humRatio(0, 1), 0.003789, 0.005, 'W_s(0 °C)');
  near(H.humRatio(20, 1), 0.014758, 0.005, 'W_s(20 °C)');
});

test('R-410A-like saturation line vs the Lemmon (2003) reference equation of state (bubble point)', () => {
  // Values read 2026-12-18 from greencalculus.com/data/r-410a-pt-chart/ (CoolProp 8.0.0, Lemmon 2003), psig at °F,
  // bubble column; cross-checked at 20 °C against the Chemours Suva 410A SI table (1443.6 kPa).
  // The fit is a two-point Clausius-Clapeyron line, so these rows are independent checks of its shape.
  const kPa = (psig) => (psig + 14.696) * 6.894757;
  for (const [f, psig] of [[-4, 43.4], [32, 101.4], [68, 195.2], [99, 314.0]]) near(H.psatKPa((f - 32) / 1.8), kPa(psig), 0.02, `p_sat(${f} °F)`);
  near(H.psatKPa(20), 1443.6, 0.01, 'Chemours SI table, 20 °C');
});

test('Carnot: COP_HP,rev = 1/(1 − T_L/T_H) (Çengel & Boles, Thermodynamics, ch. 6), and COP_heat = COP_cool + 1', () => {
  near(H.carnot('heat', 21, -5), 294.15 / 26, 1e-12, 'house at 21 °C, outdoors −5 °C');
  near(H.carnot('cool', 35, 5), 278.15 / 30, 1e-12, 'refrigerator-style cooling Carnot');
  for (const [th, tc] of [[40, 0], [55, -10], [30, 20]]) near(H.carnot('heat', th, tc), H.carnot('cool', th, tc) + 1, 1e-12, 'heat = cool + 1');
});

test('frost band: AHRI 210/240 triangle 17-45 °F, 35 °F point = 0.90 × capacity, 0.985 × power at the test air', () => {
  const F = (f) => (f - 32) / 1.8;
  // at the 35 °F frost test air (35 °F db / 33 °F wb ≈ 82 % RH) the humidity scale is 1 by construction
  const d35 = H.defrost(air, F(35), 0.82);
  near(d35.capMult, 0.9, 1e-9, 'capacity at 35 °F');
  near(d35.powMult, 0.985, 1e-9, 'power at 35 °F');
  for (const f of [17, 45, 50, 10]) assert.ok(!H.defrost(air, F(f), 0.82).active, `no frost penalty at ${f} °F`);
  near(H.frostTri(F(26)), 0.5, 1e-9, 'half-way up the cold side');
  near(H.frostTri(F(40)), 0.5, 1e-9, 'half-way down the warm side');
  // the coil humidity drop, by hand: T_coil = 0.82·T − 8.589 °C, W = 0.621945·pw/(p − pw)
  const t = F(30), pw = 0.9 * H.satPa(t), wOut = (0.621945 * pw) / (101325 - pw);
  const ps = H.satPa(0.82 * t - 8.589), wSat = (0.621945 * ps) / (101325 - ps);
  near(H.defrost(air, t, 0.9).dW, wOut - wSat, 1e-9, 'ΔW');
  // drier air frosts less; water-source never defrosts
  assert.ok(H.defrost(air, F(35), 0.5).capMult > H.defrost(air, F(35), 0.95).capMult, 'dry air frosts less');
  assert.ok(!H.defrost(wat, F(35), 0.9).active, 'water-source never defrosts');
});

test('cycling: AHRI 210/240 default C_D = 0.25, PLF = 1 − C_D·(1 − runFraction)', () => {
  const lo = H.simulate(air, heatIn(air, 7, 35));
  const minQ = H.pointAt(air, { mode: 'heat', lwtC: 35, sourceC: 7, rh: 0.8 }, air.minSpeed).qNet;
  const r = H.simulate(air, heatIn(air, 7, 35, minQ * 0.5, { enteringWaterC: 35 - (minQ * 0.5) / (100 / 5) }));
  assert.ok(r.detail.cycling, 'below min speed it cycles');
  near(r.detail.plf, 0.875, 0.01, 'PLF at half run');
  assert.ok(lo.efficiency > 0);
});

test('rating point gives nominal capacity; typical published bands (EN 14511-2 rating points)', () => {
  // normalised frost-free; A7 (44.6 °F) sits just inside the AHRI frost band (ends 45 °F), so a sliver of penalty applies
  near(H.capacityKW(air, heatIn(air, 7, 35)), 100 * H.defrost(air, 7, 0.8).capMult, 1e-6, 'A7/W35 = nominal × frost');
  near(H.capacityKW(wat, heatIn(wat, 99, 35, null, { sourceEnteringC: 0 })), 100, 1e-6, 'B0/W35 = nominal');
  const cop = (o, l) => H.simulate(air, heatIn(air, o, l, 1e6)).efficiency;
  // Typical air-to-water catalogue ranges (generic, not one maker): A7/W35 3.5-5, A7/W55 2.3-3.3, A-7/W35 2.2-3.2
  for (const [o, l, lo, hi] of [[7, 35, 3.5, 5], [7, 55, 2.3, 3.3], [-7, 35, 2.2, 3.2]]) {
    const v = cop(o, l); assert.ok(v > lo && v < hi, `A${o}/W${l} COP ${v.toFixed(2)} in ${lo}-${hi}`);
  }
  // shapes: colder air -> less capacity; hotter water -> lower COP
  const cap = (o) => H.capacityKW(air, heatIn(air, o, 35));
  assert.ok(cap(12) > cap(7) && cap(7) > cap(-7) && cap(-7) > cap(-15), 'capacity falls in the cold');
  assert.ok(cop(7, 35) > cop(7, 45) && cop(7, 45) > cop(7, 55), 'COP falls as the water gets hotter');
});

test('no capacity spike at the envelope edge: capacity never rises as it gets colder (outside the frost band)', () => {
  // 2026-12-18: when work was derived as W = Qe/(COP − 1), Q blew up to 6× nominal as COP → 1 near the envelope.
  // Fixed by a displacement-based compressor power (work falls with suction pressure, Stoecker & Jones). Pin it.
  for (const prMax of [10, 12]) {
    const spec = Object.assign({}, air, { prMax, minOatC: -35 });
    for (const lwt of [35, 45, 55]) {
      let prev = Infinity;
      for (let t = -10; t >= -34; t -= 0.25) { // below the 17 °F frost band
        const c = H.capacityKW(spec, heatIn(spec, t, lwt));
        assert.ok(c <= prev + 1e-9, `W${lwt} prMax ${prMax}: capacity rose from ${prev} (lowest so far) to ${c} at ${t} °C`);
        assert.ok(c < 1.3 * spec.nominalKW, 'no spike');
        prev = Math.min(prev, c);
      }
    }
  }
});

test('real COP sits below Carnot at the water temperatures, and below Carnot at the refrigerant temperatures', () => {
  for (const [o, l] of [[10, 35], [0, 45], [-10, 50]]) {
    const r = H.simulate(air, heatIn(air, o, l, 40));
    assert.ok(r.efficiency < r.detail.at.copCarnotRef && r.detail.at.copCarnotRef < r.detail.carnotWater, `A${o}/W${l}`);
    assert.ok(r.detail.secondLaw > 0.15 && r.detail.secondLaw < 0.7, `second-law efficiency ${r.detail.secondLaw}`);
  }
});

test('energy balance: condenser = evaporator + compressor; water-source side closes with ṁ·cp·ΔT', () => {
  for (const spec of [air, wat]) {
    for (const mode of ['heat', 'cool']) {
      const c = H.cycleAt(spec, { mode, lwtC: mode === 'heat' ? 45 : 7, sourceC: mode === 'heat' ? 3 : 25, rh: 0.8 }, 0.7, H.normalise(spec));
      const hot = mode === 'heat' ? c.qOut : c.qSrc, cold = mode === 'heat' ? c.qSrc : c.qOut;
      near(hot, cold + c.w, 1e-12, `${spec.source} ${mode}: Q_hot = Q_cold + W`);
      if (spec.source === 'water') {
        const src = mode === 'heat' ? 3 : 25;
        near(Math.abs(src - c.srcOutC) * c.mSrc * H.CP_WATER, c.qSrc, 1e-5, `${mode}: source ṁ·cp·ΔT = source heat`);
      }
    }
  }
});

test('contract: every result passes checkEquipmentResult (both sources, both modes, part and over load)', () => {
  let n = 0;
  for (const spec of [air, wat]) {
    for (const load of [0, 5, 25, 60, 100, 300]) {
      for (const o of [-20, -7, 2, 7, 15, 35]) {
        const inputs = [
          heatIn(spec, o, 45, load, { sourceEnteringC: 2 }),
          { mode: 'cool', loadKW: load, oatC: o + 10, enteringWaterC: 12, leavingSetpointC: 7, sourceEnteringC: 20 },
          heatIn(spec, o, 50, load, { flowKgS: 3, enteringWaterC: 42 }),
        ];
        for (const inp of inputs) {
          const r = H.simulate(spec, inp);
          assert.deepStrictEqual(C.checkEquipmentResult(inp, r), [], JSON.stringify(inp));
          n++;
        }
      }
    }
  }
  assert.ok(n > 200);
  // and it runs inside the shared plant hook
  const units = [{ id: 'HP-1', model: H.model, spec: air }, { id: 'HP-2', model: H.model, spec: air }];
  const plant = C.runPlant(units, heatIn(air, 0, 45, 130));
  assert.ok(plant.units.every((u) => u.off || u.outputKW > 0));
  near(plant.outputKW + plant.unmetKW, 130, 1e-9, 'plant output + unmet = load');
});

test('cooling: heat rejected = cooling + compressor work', () => {
  const inp = { mode: 'cool', loadKW: 60, oatC: 35, enteringWaterC: 12, leavingSetpointC: 7 };
  const r = H.simulate(air, inp);
  near(r.rejectKW, r.outputKW + r.inputKW, 1e-12, 'reject');
  assert.ok(H.capacityKW(air, Object.assign({}, inp, { oatC: 25 })) > H.capacityKW(air, Object.assign({}, inp, { oatC: 45 })), 'hotter air, less cooling');
});

test('heat recovery: heat = cool + work, and total COP = 2·COP − 1', () => {
  const r = H.heatRecovery(air, { heatKW: 60, coolKW: 40, hwLwtC: 45, chwEntC: 12 });
  near(r.heatKW, r.coolKW + r.inputKW, 1e-9, 'balance');
  near(r.copTotal, 2 * r.cop - 1, 1e-9, 'total COP');
  near(r.leftoverHeatKW + r.heatKW, 60, 1e-9, 'heat accounted');
});

test('balance point: capacity meets the load line there; day: heat pump + backup = load every hour', () => {
  const b = { designKW: 120, designOatC: -15, balanceC: 16 };
  const reset = { on: true, hotC: 50, mildC: 35, coldOatC: -15, warmOatC: 15 };
  const bp = H.balancePoint(air, b, reset, 0.8);
  assert.ok(bp.oatC > -15 && bp.oatC < 16, `balance point ${bp.oatC}`);
  const lwt = H.resetLwt(bp.oatC, reset);
  near(H.capacityKW(air, { mode: 'heat', oatC: bp.oatC, rh: 0.8, leavingSetpointC: lwt, enteringWaterC: lwt - 5 }), H.loadLine(bp.oatC, b), 1e-4, 'cap = load');
  const d = H.day(air, { minC: -12, maxC: -2, rh: 0.8, building: b, reset });
  assert.equal(d.length, 24);
  for (const h of d) near(h.hpKW + h.backupKW, h.loadKW, 1e-9, `hour ${h.hour}`);
  const t = H.dayTemps(-10, 0);
  near(Math.min(...t), -10, 1e-9, 'low'); near(Math.max(...t), 0, 1e-9, 'high');
  assert.equal(t.indexOf(Math.min(...t)), 5); assert.equal(t.indexOf(Math.max(...t)), 15);
});

test('limits: locked out below the minimum outdoor temperature and above the maximum water temperature', () => {
  assert.equal(H.capacityKW(air, heatIn(air, -30, 35)), 0);
  assert.equal(H.capacityKW(air, heatIn(air, 7, 65)), 0);
  const r = H.simulate(air, heatIn(air, -30, 35, 50));
  assert.equal(r.unmetKW, 50);
  assert.match(r.notes.join(' '), /locked out/);
});

test('plant simulator (sim.js) now runs on this engine: nominal MBH means capacity at 47 °F out / 120 °F water', () => {
  const S = require('../src/sim.js');
  near(S.hpCapacity(47, 120, 500), 500000, 1e-9, '500 MBH unit at 47/120');
  assert.ok(S.hpCapacity(10, 120, 500) < S.hpCapacity(30, 120, 500), 'less capacity in the cold');
  const c = S.hpCop(44.6, 95);
  assert.ok(c > 3.3 && c < 4.6, `A7/W35 through sim.js: ${c}`);
  assert.equal(S.hpCop(-40, 140), 1, 'outside the envelope COP reads 1 (capacity is 0), never NaN');
});
