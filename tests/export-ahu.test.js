// Air handlers export (engine/export-ahu.js): the picked unit's day, and the fan curves.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const A = require('../src/engine/ahu.js'), W = require('../src/engine/weather.js'), CFG = require('../src/config.js'), U = require('../src/engine/contract.js').U;
require('../src/engine/export-ahu.js');

test('ahu export: 24 hourly rows on the design date, units in header, values are the engine\'s', () => {
  const spec = A.makeSpec(CFG.ahus[0]), hours = A.designDay(spec, W.designDay('cooling'));
  const f = checkExport('ahu', 'build', { hours, spec }, { rows: 24, minCols: 15 });
  assert.equal(f.body[0][0], '2029-07-21T00:00:00');
  assert.equal(f.body[23][0], '2029-07-21T23:00:00');
  const iOat = f.header.indexOf('Outdoor air [degF]'), iCfm = f.header.indexOf('Supply airflow [cfm]');
  assert.ok(iOat > 0 && iCfm > 0);
  assert.ok(Math.abs(+f.body[14][iOat] - U.F(hours[14].oatC)) < 1e-3);
  assert.ok(Math.abs(+f.body[14][iCfm] - U.cfm(hours[14].supplyM3s)) < 0.5);
  const si = checkExport('ahu', 'build', { hours, spec, units: 'SI' }, { rows: 24 });
  assert.ok(si.header.includes('Outdoor air [degC]'));
  assert.ok(Math.abs(+si.body[14][si.header.indexOf('Outdoor air [degC]')] - hours[14].oatC) < 1e-4);
});

test('ahu export: a year day lands on its own date; default (no opts) still works', () => {
  const spec = A.makeSpec(CFG.ahus[1] || CFG.ahus[0]), year = W.year();
  const hours = A.day(spec, year, 24 * 100);
  const f = checkExport('ahu', 'build', { hours, spec }, { rows: 24 });
  assert.match(f.body[0][0], /^2029-04-1\dT00:00:00$/);
  checkExport('ahu', 'build', {}, { rows: 24 });
});

test('ahu fan-curve sweep: 61 flow points, fan curves fall with flow, system curve rises', () => {
  const f = checkExport('ahu', 'sweep', {}, { rows: 61, minCols: 7, part: 'fan-curves' });
  assert.equal(f.header[0], 'Airflow [cfm]');
  const full = f.body.map((r) => +r[1]), sys = f.body.map((r) => +r[6]);
  assert.ok(full[0] > full[30] && full[30] > 0, 'fan curve falls');
  assert.ok(sys[60] > sys[0], 'system curve rises');
});
