// Plant simulator export (engine/export-plant.js): 5-minute steps of the run on screen, and the run totals.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const S = require('../src/sim.js');
require('../src/engine/export-plant.js');

test('plant export: one row per 5-minute step (2016 for a week), units in header, values are the run\'s', () => {
  const res = S.run(S.defaultParams());
  const f = checkExport('plant', 'build', { res }, { rows: res.nSteps, minCols: 25 });
  assert.equal(res.nSteps, 2016);
  assert.equal(f.body[0][0], '2029-01-01T00:00:00');
  assert.equal(f.body[2015][0], '2029-01-07T23:55:00');
  const i = 500, iOat = f.header.indexOf('Outdoor air [degF]'), iHp = f.header.indexOf('Heat pump 1 heat [MBH]');
  assert.ok(Math.abs(+f.body[i][iOat] - res.rec.oat[i]) < 1e-3);
  assert.ok(Math.abs(+f.body[i][iHp] - res.rec.hp[0][i] / 1000) < 1e-2);
  const si = checkExport('plant', 'build', { res, units: 'SI' }, { rows: res.nSteps });
  assert.ok(Math.abs(+si.body[i][si.header.indexOf('Outdoor air [degC]')] - (res.rec.oat[i] - 32) / 1.8) < 1e-3);
});

test('plant summary: one row with the run totals the tiles show', () => {
  const res = S.run(S.defaultParams()), s = S.summarize(res);
  const f = checkExport('plant', 'sweep', { res }, { rows: 1, part: 'summary', minCols: 10 });
  assert.ok(Math.abs(+f.body[0][f.header.indexOf('Total cost [$]')] - s.cost) < 0.01);
  assert.ok(Math.abs(+f.body[0][f.header.indexOf('Heat delivered [MMBtu]')] - s.heatMMBtu) < 1e-3);
});
