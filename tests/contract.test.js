// The engine contract: one pure-function test per interface (weather, building hour, equipment, plant).
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/engine/contract.js');

// A toy unit that follows the contract exactly: constant efficiency, capacity fixed, design ΔT 10 K.
const toyBoiler = {
  kind: 'boiler',
  capacityKW: (spec) => spec.capKW,
  simulate(spec, input) {
    const out = Math.min(input.loadKW, spec.capKW);
    const flow = input.flowKgS || spec.capKW / (K.CP_WATER * 10);
    return { outputKW: out, inputKW: out / spec.eff, fuel: 'gas', efficiency: spec.eff, kwPerTon: null,
      leavingWaterC: input.enteringWaterC + out / (flow * K.CP_WATER), flowKgS: flow, staging: out > 0 ? 1 : 0,
      unmetKW: input.loadKW - out, notes: [] };
  },
};

test('units round-trip and match standard factors', () => {
  assert.equal(K.U.F(100), 212);
  assert.ok(Math.abs(K.U.C(K.U.F(21.3)) - 21.3) < 1e-12);
  assert.ok(Math.abs(K.U.tons(3.516853) - 1) < 1e-9, '1 ton = 3.516853 kW');
  assert.ok(Math.abs(K.U.btuh(1) - 3412.142) < 1e-6);
  assert.ok(Math.abs(K.U.uIP(5.678263) - 1) < 1e-9, '1 Btu/h·ft²·°F = 5.678263 W/m²·K');
  assert.ok(Math.abs(K.U.gpm(K.U.kgs(100)) - 100) < 1e-9);
});

test('weather record checker: good record passes, bad ones say why', () => {
  const good = { hour: 0, month: 1, day: 1, hourOfDay: 0, dow: 0, tdb: -10, rh: 0.7, twb: -11, w: 0.0013,
    solar: { N: 0, E: 0, S: 0, W: 0, H: 0 } };
  assert.deepEqual(K.checkWeather(good), []);
  assert.match(K.checkWeather({ ...good, twb: -5 }).join(), /never above dry bulb/);
  assert.match(K.checkWeather({ ...good, rh: 70 }).join(), /fraction/);
  assert.match(K.checkWeather({ ...good, solar: { N: 0 } }).join(), /W\/m²/);
});

test('building hour checker: cool = sens + lat, water temps ordered', () => {
  const good = { hour: 5, heatKW: 120, coolSensKW: 0, coolLatKW: 0, coolKW: 0, hwSupplyC: 60, hwReturnC: 45,
    chwSupplyC: 7, chwReturnC: 13, airflowM3s: 4, oaFrac: 0.2, tZoneC: 21, components: { conduction: -80, people: 10 } };
  assert.deepEqual(K.checkBuildingHour(good), []);
  assert.match(K.checkBuildingHour({ ...good, coolSensKW: 5 }).join(), /coolKW = coolSensKW \+ coolLatKW/);
  assert.match(K.checkBuildingHour({ ...good, hwReturnC: 70 }).join(), /supply must be warmer/);
});

test('equipment result checker: toy boiler passes; a broken leaving temp is caught', () => {
  const input = { mode: 'heat', loadKW: 300, enteringWaterC: 45, leavingSetpointC: 60, oatC: -5 };
  const r = toyBoiler.simulate({ capKW: 500, eff: 0.92 }, input);
  assert.deepEqual(K.checkEquipmentResult(input, r), []);
  assert.match(K.checkEquipmentResult(input, { ...r, leavingWaterC: r.leavingWaterC + 3 }).join(), /m·cp·ΔT/);
  assert.match(K.checkEquipmentResult(input, { ...r, unmetKW: 50 }).join(), /≠ load/);
});

test('plant: lead/lag stages in order, shares by capacity, conserves energy', () => {
  const units = [
    { id: 'B1', model: toyBoiler, spec: { capKW: 500, eff: 0.92 } },
    { id: 'B2', model: toyBoiler, spec: { capKW: 300, eff: 0.88 } },
  ];
  const base = { mode: 'heat', enteringWaterC: 45, leavingSetpointC: 60, oatC: -5 };
  const low = K.runPlant(units, { ...base, loadKW: 400 });
  assert.ok(low.units[1].off, 'lag stays off while the lead covers the load');
  assert.ok(Math.abs(low.outputKW - 400) < 1e-9);

  const mid = K.runPlant(units, { ...base, loadKW: 640 });
  assert.ok(!mid.units[1].off, 'lag comes on above the lead capacity');
  assert.ok(Math.abs(mid.units[0].outputKW / 500 - mid.units[1].outputKW / 300) < 1e-12, 'equal fraction of capacity');
  const fuel = mid.units.reduce((s, u) => s + u.inputKW, 0);
  assert.ok(Math.abs(mid.inputKW.gas - fuel) < 1e-9);
  // mixed leaving water carries exactly the heat added
  assert.ok(Math.abs(mid.flowKgS * K.CP_WATER * (mid.leavingWaterC - 45) - mid.outputKW) < 1e-6);

  const over = K.runPlant(units, { ...base, loadKW: 1000 });
  assert.ok(Math.abs(over.outputKW - 800) < 1e-9 && Math.abs(over.unmetKW - 200) < 1e-9, 'unmet = load − total capacity');
});

test('point names: the adopted CAMPUS/PLANT scheme, and every mapped weather and building field has a valid id', () => {
  for (const ok of ['CAMPUS/WEATHER/OAT', 'CAMPUS/ALDER/AHU-1/SAT', 'PLANT/CH-1/KW_PER_TON']) assert.deepEqual(K.checkPointId(ok), []);
  for (const bad of ['campus/weather/oat', 'SITE/X/Y', 'CAMPUS', 'PLANT/CH 1/KW']) assert.equal(K.checkPointId(bad).length, 1, bad);
  for (const id of Object.values(K.WEATHER_POINTS)) assert.deepEqual(K.checkPointId(id), []);
  for (const p of Object.values(K.BUILDING_POINTS)) assert.deepEqual(K.checkPointId('CAMPUS/ALDER/' + p), []);
});
