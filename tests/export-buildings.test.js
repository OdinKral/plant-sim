const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const L = require('../src/engine/loads.js');
const W = require('../src/engine/weather.js');
const U = require('../src/engine/contract.js').U;
require('../src/engine/export-buildings.js');

test('buildings export: the picked building, a whole year hourly, units in headers, numbers match loads.run', () => {
  const b = L.campus()[1], r = L.run(b, W.year());
  const x = checkExport('buildings', 'build', { building: b, result: r }, { rows: 8760, minCols: 15 });
  assert.equal(x.header[1], 'Outdoor air [degF]');
  assert.ok(x.header.includes('Coil heating [MBH]'));
  const h = 5 * 24 + 7, c = x.header.indexOf('Coil heating [MBH]');
  assert.ok(Math.abs(+x.body[h][c] - U.mbh(r.hours[h].heatKW)) < 1e-3 * Math.max(1, U.mbh(r.hours[h].heatKW)));
  const oc = x.header.indexOf('Occupied [on/off]');
  assert.ok(x.body.some((row) => row[oc] === '1') && x.body.some((row) => row[oc] === '0'));
});
test('buildings export: design-day table has 24 rows by hour of day', () => {
  const x = checkExport('buildings', 'sweep', {}, { rows: 24, part: 'design-days', minCols: 7 });
  assert.equal(x.header[0], 'Hour of day [h]');
  assert.equal(x.body[23][0], '23');
});
