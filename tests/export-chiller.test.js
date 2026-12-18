// Chiller screen export: the operating hour (one row) and the sweeps, header + row count + round trip + one value equal to the engine's own.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const C = require('../src/engine/chiller.js');
const U = require('../src/engine/contract.js').U;
require('../src/engine/export-chiller.js');

test('chiller: this hour is one row with the plant numbers in IP', () => {
  const r = checkExport('chiller', 'build', {}, { rows: 1, minCols: 15 });
  const h = C.plantHour(C.DEFAULTS), at = (name) => +r.body[0][r.header.findIndex((x) => x.startsWith(name + ' ['))];
  assert.ok(Math.abs(at('Plant power') - h.totalKW) < 1e-3 * h.totalKW);
  assert.ok(Math.abs(at('Load asked') - U.tons(h.loadKW)) < 1e-3 * U.tons(h.loadKW));
  assert.ok(Math.abs(at('Plant efficiency') - h.plantKwPerTon) < 1e-5);
  const si = checkExport('chiller', 'build', { units: 'SI' }, { rows: 1 });
  assert.ok(/Load asked \[kW\]/.test(si.header.join('|')));
});
test('chiller: load sweep has 40 rows, curves, wet-bulb and lift tables parse back', () => {
  const s = checkExport('chiller', 'sweep', {}, { rows: 40, part: 'sweep' });
  assert.equal(s.header[0], 'Campus load [ton]');
  assert.ok(+s.body[39][0] > +s.body[0][0]);
  checkExport('chiller', 'curves', {}, { minRows: 30, part: 'curves' });
  checkExport('chiller', 'wetbulb', {}, { rows: 27, part: 'wetbulb' });
  checkExport('chiller', 'lift', {}, { minRows: 10, part: 'lift' });
});
