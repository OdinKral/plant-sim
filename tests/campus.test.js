// Campus-level energy balance (engine/campus.js): buildings -> AHUs -> loops -> plants -> meters.
// Every hour of both design days and the whole made-up year must close within 1 %:
//   heating: buildings' heat = heat pumps + boilers + unmet;  cooling: buildings' cooling = chillers + unmet;
//   electric: the campus meter = the sum of its end uses (lights, plugs, fans, heat pumps, chillers, towers, pumps).
// Each machine result also passes the contract's own checker.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/engine/campus.js');
const W = require('../src/engine/weather.js');
const K = require('../src/engine/contract.js');
const L = require('../src/engine/loads.js');

const campus = C.build();

function checkHours(hours, label) {
  let worst = 0, worstAt = null;
  for (const h of hours) {
    const heat = C.sumB(h, 'heatKW'), cool = C.sumB(h, 'coolKW');
    const p = h.plant;
    const parts = Object.values(h.meter.elecParts).reduce((s, v) => s + v, 0);
    const bld = h.buildings.reduce((s, b) => s + b.elec.totalKW, 0);
    const f = Math.max(
      Math.abs(heat - (p.hp.outputKW + p.boilers.outputKW + p.heatUnmet)) / Math.max(1, heat),
      Math.abs(cool - (p.chillers.outputKW + p.coolUnmet)) / Math.max(1, cool),
      Math.abs(h.meter.elecKW - parts) / Math.max(1, h.meter.elecKW),
      Math.abs(h.meter.elecKW - (bld + p.hp.inputKW.elec + p.chillers.inputKW.elec + p.towerKW + h.meter.elecParts.pumps)) / Math.max(1, h.meter.elecKW));
    if (f > worst) { worst = f; worstAt = h.hour; }
    // the loop load is the sum of the coils, and nothing is negative
    assert.ok(Math.abs(h.hw.loadKW - heat) < 1e-6 && Math.abs(h.chw.loadKW - cool) < 1e-6, `${label} h${h.hour}: loop load = coil loads`);
    for (const v of [p.heatUnmet, p.coolUnmet, h.meter.elecKW, h.meter.gasKW, h.groundKW]) assert.ok(v >= -1e-9, `${label} h${h.hour}: no negative flows`);
  }
  assert.ok(worst < 0.01, `${label}: worst hour ${worstAt} off by ${(100 * worst).toFixed(4)} % (limit 1 %)`);
  return worst;
}

test('campus energy balance closes every hour of the heating and cooling design days', () => {
  for (const kind of ['heating', 'cooling']) {
    const r = C.run(campus, W.designDay(kind), { cycles: 10 });
    assert.equal(r.hours.length, 24);
    checkHours(r.hours, kind);
    assert.ok(r.totals.maxResidFrac < 0.01);
  }
});

test('campus energy balance closes every hour of the made-up year, and the year sums agree', () => {
  const yr = W.year();
  const r = C.run(campus, yr, { warm: yr.slice(-336) });
  assert.equal(r.hours.length, 8760);
  checkHours(r.hours, 'year');
  const t = r.totals;
  const close = (a, b) => Math.abs(a - b) <= 0.01 * Math.max(1, Math.abs(a));
  assert.ok(close(t.heatKWh, t.hpKWh + t.boilerKWh + t.unmetHeatKWh), 'year heat closes');
  assert.ok(close(t.coolKWh, t.chillerKWh + t.unmetCoolKWh), 'year cooling closes');
  assert.ok(close(t.elecKWh, Object.values(t.elecParts).reduce((s, v) => s + v, 0)), 'year electric closes');
  // plausibility, not exact values: unmet load is a small share, the heat pumps carry most of the heat
  assert.ok(t.unmetHeatKWh < 0.01 * t.heatKWh && t.unmetCoolKWh < 0.01 * t.coolKWh, 'unmet under 1 % of the year');
  assert.ok(t.hpKWh > 0.5 * (t.hpKWh + t.boilerKWh), 'heat pumps lead');
  assert.ok(t.demandKW > 0 && t.therms > 0 && t.cost > 0 && t.co2Lb > 0, 'meters filled');
});

test('every running machine result passes the contract checker, and the buildings are the contract kind', () => {
  const hours = C.run(campus, W.designDay('heating'), { cycles: 4 }).hours.concat(C.run(campus, W.designDay('cooling'), { cycles: 4 }).hours);
  let n = 0;
  for (const h of hours) {
    for (const b of h.buildings) assert.deepEqual(K.checkBuildingHour(b.r), [], `building ${b.id}`);
    for (const [grp, mode] of [['hp', 'heat'], ['boilers', 'heat'], ['chillers', 'cool']]) {
      for (const u of h.plant[grp].units) {
        if (u.off) continue;
        const input = { mode, loadKW: u.outputKW + u.unmetKW, enteringWaterC: mode === 'heat' ? h.hw.returnC : h.chw.returnC };
        assert.deepEqual(K.checkEquipmentResult(input, u), [], `${u.id} h${h.hour}`);
        n++;
      }
    }
  }
  assert.ok(n > 20, `checked ${n} unit-hours`);
});

test('the outdoor-air override moves the load the right way and keeps the air physical', () => {
  const day = W.designDay('heating');
  const base = C.run(campus, day, { cycles: 6 }).totals.heatKWh;
  const warmer = C.run(campus, day, { cycles: 6, oat: { shiftK: 10 } }).totals.heatKWh;
  assert.ok(warmer < base, 'a warmer day needs less heat');
  const held = C.overrideOAT(day[0], { fixedC: 30 });
  assert.equal(held.tdb, 30);
  assert.ok(held.twb <= held.tdb && held.rh <= 1 && held.w <= day[0].w + 1e-12, 'wet bulb under dry bulb, moisture kept');
  assert.deepEqual(K.checkWeather(held), []);
});

test('the campus plant comes from config: named units, real engines where they exist, adapters named', () => {
  const ids = [].concat(campus.plant.heatpumps, campus.plant.boilers, campus.plant.chillers).map((u) => u.id);
  for (const id of ['GHP-1', 'GHP-2', 'B-1', 'B-2', 'B-3', 'CH-1', 'CH-2', 'CH-3']) assert.ok(ids.includes(id), `${id} in the campus plant`);
  assert.ok([].concat(campus.plant.heatpumps, campus.plant.boilers, campus.plant.chillers).every((u) => u.real), 'every machine is its real engine');
  assert.equal(campus.buildings.length, L.campus().length);
  assert.ok(campus.adapters.length >= 1 && campus.adapters.every((a) => typeof a === 'string'));
  // the stand-ins still speak the contract
  for (const kind of ['heatpump', 'boiler', 'chiller']) {
    const u = C.makeUnit('X', kind, 500);
    const m = C.standIn(kind), mode = kind === 'chiller' ? 'cool' : 'heat';
    const input = { mode, loadKW: 300, enteringWaterC: mode === 'heat' ? 40 : 12, leavingSetpointC: mode === 'heat' ? 50 : 7, oatC: 0 };
    assert.deepEqual(K.checkEquipmentResult(input, m.simulate({ capKW: 500 }, input)), [], `${kind} stand-in`);
    assert.ok(u.model.simulate);
  }
});

// The two hooks the scenarios screen needs (chilled-water reset, demand limit), both through the real chiller and the meter.
test('chilled-water reset (controls.resets.chw) raises the loop supply on mild days and saves chiller power', () => {
  const day = W.designDay('cooling');
  const withReset = C.run(campus, day, { cycles: 6, oat: { shiftK: -8 } });
  const cfg = JSON.parse(JSON.stringify(require('../src/config.js')));
  cfg.controls.resets.chw = { x1: 15.5, y1: 6.7, x2: 29.5, y2: 6.7, input: 'OAT' }; // flat: no reset
  const flat = C.run(C.build({ config: cfg }), day, { cycles: 6, oat: { shiftK: -8 } });
  const sup = (r) => Math.max(...r.hours.filter((h) => h.chw.loadKW > 0).map((h) => h.chw.supplyC));
  assert.ok(sup(withReset) > sup(flat) + 0.5, `reset lifts the supply (${sup(withReset).toFixed(2)} vs ${sup(flat).toFixed(2)} °C)`);
  assert.ok(withReset.totals.elecParts.chillers < flat.totals.elecParts.chillers, 'warmer chilled water, less chiller power');
  assert.ok(withReset.totals.maxResidFrac < 0.01 && flat.totals.maxResidFrac < 0.01);
});

test('a demand limit holds the meter under the limit by shedding cooling, and the balance still closes', () => {
  const day = W.designDay('cooling');
  const free = C.run(campus, day, { cycles: 6 });
  const limit = Math.round(free.totals.demandKW * 0.92);
  const held = C.run(campus, day, { cycles: 6, demandLimitKW: limit });
  for (const h of held.hours) {
    const floor = h.meter.elecKW - h.meter.elecParts.chillers - h.meter.elecParts.towers - h.plant.cwPumpKW; // what shedding cannot touch
    assert.ok(h.meter.elecKW <= limit + 0.5 || floor > limit - 0.5, `h${h.hour}: ${h.meter.elecKW.toFixed(1)} kW under ${limit}`);
  }
  assert.ok(held.totals.demandKW < free.totals.demandKW, 'peak lowered');
  assert.ok(held.totals.unmetCoolKWh > free.totals.unmetCoolKWh, 'paid for in unmet cooling');
  assert.ok(held.totals.maxResidFrac < 0.01, 'balance closes with shedding');
});
