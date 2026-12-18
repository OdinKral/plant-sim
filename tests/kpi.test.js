const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/engine/kpi.js');
const Cm = require('../src/engine/campus.js');
const Ct = require('../src/engine/controls.js');
const S = require('../src/engine/scenarios.js');
const CFG = require('../src/config.js');

// one winter week, the same weather and warm-up the scenarios screen uses
const week = S.PERIODS.week.recs();
const runWith = (paths) => {
  const campus = Cm.build({ config: Ct.apply(CFG, paths || {}) });
  const res = Cm.run(campus, week.recs, { warm: week.warm, cycles: week.cycles });
  return { campus, res, k: K.of(campus, res.hours) };
};
const base = runWith();

test('zoneDev: inside the band is zero, outside counts kelvin', () => {
  assert.equal(K.zoneDev(22, true, K.BAND), 0);
  assert.equal(K.zoneDev(20, true, K.BAND), 1);
  assert.equal(K.zoneDev(25.5, true, K.BAND), 1.5);
  assert.equal(K.zoneDev(16, false, K.BAND), 0); // unoccupied band is wide
  assert.equal(K.zoneDev(14, false, K.BAND), 1);
});

test('the five KPIs are finite, non-negative, and normalised by floor area', () => {
  for (const def of K.KPIS) {
    const v = base.k[def.key];
    assert.ok(Number.isFinite(v) && v >= 0, `${def.key}=${v}`);
  }
  assert.ok(base.k.areaM2 > 1000, 'a campus has thousands of m²');
  // energy and cost agree with the campus totals divided by area
  const t = base.res.totals;
  assert.ok(Math.abs(base.k.ener_tot * base.k.areaM2 - (t.elecKWh + t.gasKWh)) < 1e-6 * (t.elecKWh + t.gasKWh));
  assert.ok(Math.abs(base.k.cost_tot * base.k.areaM2 - t.cost) < 1e-6 * t.cost);
  assert.ok(Math.abs(base.k.pele_tot * base.k.areaM2 - t.demandKW) < 1e-9 * t.demandKW);
  assert.equal(base.k.zones, base.campus.buildings.length);
});

test('tdis_tot is the mean of the per-zone sums (BOPTEST normalises by the zone count)', () => {
  const zs = Object.values(base.k.tdis_zones);
  assert.ok(Math.abs(base.k.tdis_tot - zs.reduce((s, v) => s + v, 0) / zs.length) < 1e-12);
});

test('a colder occupied heating setpoint saves energy and costs comfort', () => {
  const cold = runWith({ 'controls.setpoints.occHeatC': 18 });
  const c = K.compare(base.k, cold.k);
  assert.equal(c.ener_tot.verdict, 'better', JSON.stringify(c.ener_tot));
  assert.equal(c.tdis_tot.verdict, 'worse', JSON.stringify(c.tdis_tot));
  assert.ok(cold.k.tdis_tot > base.k.tdis_tot + 1, 'about 3 K below the band for occupied hours is real discomfort');
});

test('compare: same run is "same" everywhere; table has one row per KPI', () => {
  const c = K.compare(base.k, base.k);
  for (const def of K.KPIS) assert.equal(c[def.key].verdict, 'same');
  const rows = K.table(c);
  assert.equal(rows.length, K.KPIS.length);
  assert.equal(rows[0][0], 'Thermal discomfort');
});

// The base campus is the "good operator" reference (2026-12-18, plant-sim-r2). The first KPI run found 53 K·h/zone in a
// winter week: Dunmore heated to 19 °C while occupied, and Elm (and smaller, Alder, Birch, Dunmore) had people in the
// building while the schedule said standby or unoccupied. Threshold: under 0.5 K·h per zone for the week and under 1 K·h
// in any one zone (BOPTEST's own baseline house scores about 3 K·h in a winter week; ours steps the room air to its
// setpoint each hour, so a sound base should be close to zero).
const L = require('../src/engine/loads.js');
const summer = (() => {
  const sel = S.PERIODS.summerWeek.recs();
  const campus = Cm.build({ config: CFG });
  const res = Cm.run(campus, sel.recs, { warm: sel.warm, cycles: sel.cycles });
  return K.of(campus, res.hours);
})();
for (const [name, k] of [['winter week', () => base.k], ['summer week', () => summer]]) {
  test(`the base campus is comfortable in a ${name}: tdis_tot < 0.5 K·h/zone, every zone < 1`, () => {
    const kk = k();
    assert.ok(kk.tdis_tot < 0.5, `tdis_tot ${kk.tdis_tot.toFixed(2)} K·h/zone; per zone ${JSON.stringify(kk.tdis_zones)}`);
    for (const [id, v] of Object.entries(kk.tdis_zones)) assert.ok(v < 1, `${id}: ${v.toFixed(2)} K·h`);
  });
}

test('every base building holds its occupied setpoints inside the comfort band', () => {
  for (const b of CFG.buildings) {
    const sp = Ct.setpointsFor(Ct.buildingCtl(CFG.controls, b.id).setpoints, 'occ');
    assert.ok(sp.heatC >= K.BAND.occ[0] && sp.coolC <= K.BAND.occ[1], `${b.id}: occupied ${sp.heatC}–${sp.coolC} °C, band ${K.BAND.occ.join('–')}`);
  }
});

test('the base schedules cover every hour people are in the building (occupancy over 5 %)', () => {
  const miss = [];
  for (const c of CFG.buildings) {
    const b = L.building(c.type, c.over);
    const bc = Ct.buildingCtl(CFG.controls, c.id);
    for (let day = 8; day <= 14; day++) { // January 8-14, 2029: Monday to Sunday, no holiday
      const dow = day - 8;
      for (let hr = 0; hr < 24; hr++) {
        const occ = (dow >= 5 ? b.occ.we : b.occ.wd)[hr];
        if (!(b.always || occ > 0.05)) continue;
        const m = Ct.modeAt(bc, CFG.controls.holidays, 1, day, hr + 0.5).mode;
        if (m !== 'occ') miss.push(`${c.id} ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dow]} ${hr}:00 ${m} (people ${occ})`);
      }
    }
  }
  assert.deepEqual(miss, []);
});

// The year run found the rest (2026-12-18): about 500 K·h/zone a year, nearly all on the ten campus holidays. The schedules
// closed the buildings, but the people profiles knew only weekday and weekend, so the KPI saw people in setback buildings.
// A campus holiday now closes the building (nobody in), unless it ignores holidays (Cedar House, the residence).
const Wx = require('../src/engine/weather.js');
test('a campus holiday closes the building: nobody in, no discomfort (Dec 24-26, a cold stretch)', () => {
  const yr = Wx.year();
  const recs = yr.slice(357 * 24, 360 * 24); // December 24, 25, 26: all campus holidays
  const campus = Cm.build({ config: CFG });
  const res = Cm.run(campus, recs, { warm: yr.slice(343 * 24, 357 * 24) });
  const k = K.of(campus, res.hours);
  assert.ok(k.tdis_tot < 0.5, `tdis_tot ${k.tdis_tot.toFixed(2)}; per zone ${JSON.stringify(k.tdis_zones)}`);
  const occ = (id) => Math.max(...res.hours.map((h) => h.buildings.find((x) => x.id === id).r.occ));
  assert.equal(occ('ALDER'), 0, 'the office is closed');
  assert.ok(occ('CEDAR') > 0.5, 'the residence ignores holidays: students are in');
});

test('discomfortOf: one building\u2019s hours (the Buildings screen line) sum K·h and count hours outside the band', () => {
  const hours = [{ tZoneC: 22, occ: 0.5 }, { tZoneC: 19, occ: 0.5 }, { tZoneC: 25, occ: 0.9 }, { tZoneC: 14, occ: 0 }, { tZoneC: 19, occ: 0 }];
  const d = K.discomfortOf(hours);
  assert.equal(d.tdis, 2 + 1 + 1);
  assert.equal(d.hoursOut, 3);
  assert.equal(d.occHours, 3);
  assert.equal(d.coldKh, 2 + 1);
  assert.equal(d.hotKh, 1);
  // a setpoint typed as 69.8 °F is 20.99999 °C: a hair under the band is not an hour "outside" (found on the r2 walk)
  assert.equal(K.discomfortOf([{ tZoneC: 21 - 1e-9, occ: 0.5 }]).hoursOut, 0);
});

test('the scenarios run carries the standard scores, the same numbers kpi.of gives', () => {
  const r = S.runOne(S.baseSettings(), { period: 'day', withPoints: false });
  assert.ok(r.boptest, 'runOne returns boptest');
  for (const def of K.KPIS) assert.ok(Number.isFinite(r.boptest[def.key]), def.key);
  const csv = S.comparisonCSV([{ id: 'base', name: 'Base', diff: {} }], [Object.assign({ id: 'base', name: 'Base' }, r)], S.baseSettings());
  assert.match(csv, /tdis_tot/);
  assert.match(csv, /BOPTEST/);
});

test('a narrower band can only raise discomfort', () => {
  const tight = K.of(base.campus, base.res.hours, { band: { occ: [22, 23], unocc: [18, 26] } });
  assert.ok(tight.tdis_tot >= base.k.tdis_tot);
});
