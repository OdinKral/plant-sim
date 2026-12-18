const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/engine/trends.js');
const TP = require('../src/engine/trends-points.js');
const contract = require('../src/engine/contract.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);

test('stand-in weather year: 8760 contract-shaped hours, repeatable, plausible', () => {
  const y = TP.standInYear();
  assert.equal(y.length, 8760);
  for (const k of [0, 100, 4000, 8759]) assert.deepEqual(contract.checkWeather(y[k]), [], `hour ${k}`);
  let bad = 0;
  for (const r of y) if (contract.checkWeather(r).length) bad++;
  assert.equal(bad, 0);
  assert.equal(y[0].dow, 0); // Monday
  assert.equal(y[24 * 31].month, 2);
  assert.equal(y[8759].month, 12);
  assert.deepEqual(TP.standInYear()[1234], y[1234]); // same seed, same hour
  const jan = y.slice(0, 744).reduce((s, r) => s + r.tdb, 0) / 744;
  const jul = y.slice(24 * 181, 24 * 212).reduce((s, r) => s + r.tdb, 0) / (24 * 31);
  assert.ok(jan < 0 && jul > 15 && jul - jan > 15, `jan ${jan} jul ${jul}`);
  assert.ok(y.every((r) => r.twb <= r.tdb + 1e-9));
  // the sun: zero at night, positive at noon in summer
  assert.equal(y[3].solar.H, 0);
  assert.ok(y[24 * 180 + 12].solar.H > 300);
});

test('weather source logs a whole year hourly into every outdoor-air point, derived points agree with psychrometrics', async () => {
  const reg = T.createRegistry();
  TP.registerOutdoorAir(reg);
  const rec = T.createRecorder(reg);
  const t0 = Date.now();
  const info = await TP.weatherSource.run({ startDay: 0, days: 365 }, rec, async () => {});
  assert.ok(Date.now() - t0 < 5000, 'a year should log in seconds');
  assert.equal(info.samples, 8760);
  assert.equal(rec.store.n, 8760);
  for (const id of TP.OA_IDS) assert.ok(rec.store.has(id), id);
  const i = 4321, y = TP.standInYear()[i];
  near(rec.store.col('CAMPUS/WEATHER/OAT')[i], y.tdb, 1e-12);
  near(rec.store.col('CAMPUS/WEATHER/RH')[i], 100 * y.rh, 1e-9);
  near(rec.store.col('CAMPUS/WEATHER/DEWPT')[i], T.psychro.dewPoint(y.tdb, y.rh), 1e-9);
  assert.ok(rec.store.col('CAMPUS/WEATHER/DEWPT')[i] <= y.tdb + 1e-9);
  near(rec.store.col('CAMPUS/WEATHER/ENTH')[i], T.psychro.enthalpy(y.tdb, y.w), 1e-9);
  // daily min <= avg <= max and the CSV of a week is 168 rows + header
  const ids = ['CAMPUS/WEATHER/OAT'];
  const mn = T.resample(rec.store, ids, { intervalMin: 1440, agg: 'min' }).cols[ids[0]];
  const av = T.resample(rec.store, ids, { intervalMin: 1440, agg: 'avg' }).cols[ids[0]];
  const mx = T.resample(rec.store, ids, { intervalMin: 1440, agg: 'max' }).cols[ids[0]];
  assert.equal(av.length, 365);
  av.forEach((v, d) => assert.ok(mn[d] <= v + 1e-9 && v <= mx[d] + 1e-9));
  const week = T.toCSV(T.resample(rec.store, TP.OA_IDS, { intervalMin: 60, from: 0, to: 7 * 1440 }), TP.OA_IDS, { registry: reg, units: 'IP' });
  assert.equal(week.trim().split('\r\n').length, 169);
  assert.ok(week.startsWith('Timestamp,CAMPUS/WEATHER/OAT [degF],CAMPUS/WEATHER/RH [%],CAMPUS/WEATHER/WETBULB [degF],CAMPUS/WEATHER/DEWPT [degF],CAMPUS/WEATHER/ENTH [Btu/lb]'));
});

test('weather source honours a start day inside the year and clips at year end', async () => {
  const reg = T.createRegistry();
  TP.registerOutdoorAir(reg);
  const rec = T.createRecorder(reg);
  const info = await TP.weatherSource.run({ startDay: 363, days: 30 }, rec);
  assert.equal(info.samples, 2 * 24);
  assert.equal(rec.store.times[0], 363 * 1440);
});

test('plant source: a week at 5-minute steps, SI units, loop and rooms agree with sim.js', async () => {
  const PS = require('../src/sim.js');
  const reg = T.createRegistry();
  TP.registerOutdoorAir(reg);
  TP.registerPlantSim(reg);
  const rec = T.createRecorder(reg);
  const info = await TP.plantSource.run({ startDay: 10, days: 7, preset: 'winter' }, rec);
  assert.equal(info.samples, 7 * 288);
  assert.equal(rec.store.times[0], 7 * 1440); // start day snaps to a Monday
  const res = PS.run({ days: 7, preset: 'winter', meanF: PS.PRESETS.winter.meanF, swingF: PS.PRESETS.winter.swingF });
  const k = 500;
  near(rec.store.col('PLANT/HHW/SUP_T')[k], (res.rec.supply[k] - 32) / 1.8, 1e-9);
  near(rec.store.col('CAMPUS/WEATHER/OAT')[k], (res.rec.oat[k] - 32) / 1.8, 1e-9);
  near(rec.store.col('CAMPUS/ALDER/ZONE_T')[k], (res.rec.zone[0][k] - 32) / 1.8, 1e-9);
  near(rec.store.col('PLANT/HHW/LOAD')[k], res.rec.load[k] / 3412.142, 1e-6);
  // heat pump electric kW times COP = heat output kW whenever it runs
  let checked = 0;
  for (let i = 0; i < res.nSteps; i++) {
    const heat = rec.store.col('PLANT/HP-1/HEAT')[i], elec = rec.store.col('PLANT/HP-1/ELEC')[i], cop = rec.store.col('PLANT/HP/COP')[i];
    if (heat > 1) { near(elec * cop, heat, heat * 1e-6 + 1e-6, `step ${i}`); checked++; }
  }
  assert.ok(checked > 50, 'the heat pump should have run');
  // binary and daily roll-up
  assert.ok([...rec.store.col('PLANT/HP/RUN')].every((v) => v === 0 || v === 1));
  const day = T.resample(rec.store, ['CAMPUS/ALDER/ZONE_T', 'CAMPUS/ALDER/OCC'], { intervalMin: 1440, registry: reg });
  assert.equal(day.times.length, 7);
  // plant points are all present and every unit pair converts
  for (const d of reg.list()) assert.doesNotThrow(() => T.convert(d, 1, 'IP'), d.id);
  assert.ok(reg.size >= 8 + 8 + 4 * 5 + 6);
});

test('install: registers every point once on a fresh registry and publishes two sources', () => {
  const reg = T.createRegistry();
  const sources = [];
  TP.install(reg, sources);
  assert.deepEqual(sources.map((s) => s.id), ['weather-year', 'plant-sim']);
  assert.ok(sources[1].points.includes('PLANT/HP/COP') && sources[1].points.includes('CAMPUS/WEATHER/OAT'));
  for (const s of sources) for (const id of s.points) assert.ok(reg.has(id), id);
  for (const d of reg.list()) assert.ok(/^[A-Z0-9_\/-]+$/.test(d.id));
  assert.equal(new Set(reg.list().map((d) => d.id)).size, reg.size);
});
