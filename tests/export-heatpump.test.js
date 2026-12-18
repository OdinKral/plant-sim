// Heat pump screen export: the design day (24 hourly rows), the COP sweep and the balance-point table.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const H = require('../src/engine/heatpump.js');
require('../src/engine/export-heatpump.js');

test('heatpump: the design day is 24 hourly rows with the engine\'s own numbers', () => {
  const r = checkExport('heatpump', 'build', {}, { rows: 24, minCols: 9 });
  assert.equal(r.body[0][0], '2029-01-01T00:00:00');
  assert.equal(r.body[23][0], '2029-01-01T23:00:00');
  const spec = H.defaultSpec('air'); spec.nominalKW = 100; spec.minSpeed = 0.3; spec.maxLwtC = 60;
  const d = H.day(spec, { minC: -15, maxC: -5, rh: 0.8, building: { designKW: 150, designOatC: -23, balanceC: 16, sourceC: 10 },
    reset: { on: true, hotC: 45, mildC: 32, coldOatC: -23, warmOatC: 16 }, sourceC: 10 });
  const col = r.header.findIndex((x) => x.startsWith('Building heat needed'));
  assert.ok(Math.abs(+r.body[5][col] - d[5].loadKW) < 1e-4 * d[5].loadKW);
  assert.match(r.header.join('|'), /Outdoor air \[degF\]/);
});
test('heatpump: COP sweep and balance table', () => {
  const s = checkExport('heatpump', 'sweep', {}, { rows: 86, part: 'sweep' });
  assert.match(s.header[0], /Outdoor air \[degF\]/);
  const b = checkExport('heatpump', 'balance', {}, { rows: 96, part: 'balance' });
  assert.ok(b.body.some((row) => +row[4] > 0), 'backup carries something in the cold rows');
  checkExport('heatpump', 'sweep', { units: 'SI' }, { rows: 86, part: 'sweep' });
});
