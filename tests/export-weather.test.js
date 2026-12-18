const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const W = require('../src/engine/weather.js');
const U = require('../src/engine/contract.js').U;
require('../src/engine/export-weather.js');

test('weather export: the picked day, 24 hourly rows, IP as shown, first-hour numbers match the engine', () => {
  const r = checkExport('weather', 'build', {}, { rows: 24, minCols: 10 });
  const rec = W.year()[20 * 24];
  assert.equal(r.header[1], 'Outdoor air dry bulb [degF]');
  assert.equal(r.body[0][0], '2029-01-21T00:00:00');
  assert.ok(Math.abs(+r.body[0][1] - U.F(rec.tdb)) < 1e-3);
  const hIP = 0.240 * U.F(rec.tdb) + rec.w * (1061 + 0.444 * U.F(rec.tdb)); // the page's own IP enthalpy
  assert.ok(Math.abs(+r.body[0][6] - hIP) < 0.15, `enthalpy ${r.body[0][6]} vs ${hIP}`);
});
test('weather export: a whole year is 8760 rows; SI on request', () => {
  const r = checkExport('weather', 'build', { from: 0, to: 8760 }, { rows: 8760 });
  assert.equal(r.body[8759][0], '2029-12-31T23:00:00');
  const si = checkExport('weather', 'build', { units: 'SI' }, { rows: 24 });
  assert.equal(si.header[1], 'Outdoor air dry bulb [degC]');
});
