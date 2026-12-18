// Ground loop screen export: the long run (monthly) and the best-flow sweep.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const S = require('../src/ground-sim.js');
require('../src/engine/export-ground.js');

test('ground: the long run has one row per month, the sweep one row per flow with the best flagged', () => {
  const res = S.run(S.defaultParams());
  const r = checkExport('ground', 'build', {}, { rows: res.months.length, minCols: 7 });
  assert.equal(r.header[0], 'Years into the run [year]');
  const sw = checkExport('ground', 'sweep', {}, { rows: res.sweep.length, part: 'sweep' });
  const flag = sw.header.findIndex((x) => x.startsWith('Lowest total power'));
  const flagged = sw.body.filter((row) => row[flag] === '1');
  assert.equal(flagged.length, 1);
  assert.ok(Math.abs(+flagged[0][0] - res.best.gpm) < 1e-5);
  const tot = sw.header.findIndex((x) => x.startsWith('Total power'));
  assert.ok(Math.abs(+flagged[0][tot] - res.best.totalB / 1000) < 1e-4);
});
