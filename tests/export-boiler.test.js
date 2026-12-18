// Boiler screen export: the day (24 rows), efficiency sweep, season table and supply sweep.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const B = require('../src/engine/boiler.js');
const U = require('../src/engine/contract.js').U;
require('../src/engine/export-boiler.js');

test('boiler: the day is 24 hourly rows and matches plantHour', () => {
  const r = checkExport('boiler', 'build', {}, { rows: 24, minCols: 10 });
  const P = Object.assign({}, B.DEFAULTS.plant), h = B.plantHour(P, { oatC: U.C(30) - U.dC(9) * Math.cos((2 * Math.PI * (7 - 5)) / 24) / 2 });
  const col = r.header.findIndex((x) => x.startsWith('Gas input'));
  assert.ok(Math.abs(+r.body[7][col] - h.gasKW) < 1e-3 * Math.max(1, h.gasKW));
});
test('boiler: sweep, season and supply tables', () => {
  const s = checkExport('boiler', 'sweep', {}, { rows: 71, part: 'sweep' });
  assert.ok(+s.body[0][4] < 100 && +s.body[0][1] > +s.body[0][4] - 1);
  const se = checkExport('boiler', 'season', {}, { rows: 2, part: 'season' });
  assert.equal(se.header[0], 'Reset schedule');
  checkExport('boiler', 'supply', {}, { minRows: 5, part: 'supply' });
});
