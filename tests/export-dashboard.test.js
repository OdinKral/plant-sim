// Dashboard export (engine/export-dashboard.js): the played week at 5-minute steps, and the building ranking.
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const S = require('../src/sim.js');
require('../src/engine/export-dashboard.js');

test('dashboard export: 2016 steps, gauges and per-building columns, cumulative ranking number grows', () => {
  const p = S.defaultParams(), res = S.run(p);
  const f = checkExport('dashboard', 'build', { res, p }, { rows: 2016, minCols: 20 });
  const iMade = f.header.indexOf('Heat the plant is making [MBH]');
  const i = 700, made = (res.rec.hp[0][i] + res.rec.hp[1][i] + res.rec.boiler[0][i] + res.rec.boiler[1][i]) / 1000;
  assert.ok(Math.abs(+f.body[i][iMade] - made) < 1e-2);
  const iCum = f.header.findIndex((h) => /Alder Hall heat used so far/.test(h));
  assert.ok(+f.body[2015][iCum] > +f.body[100][iCum], 'cumulative heat per area grows');
  assert.ok(f.header.includes('Spending on heat [$/h]'));
});

test('dashboard ranking: one row per building, least heat per floor area first, matches the run', () => {
  const p = S.defaultParams(), res = S.run(p);
  const f = checkExport('dashboard', 'sweep', { res, p }, { rows: res.buildings.length, part: 'ranking' });
  const per = f.body.map((r) => +r[3]);
  assert.deepEqual(per, per.slice().sort((a, b) => a - b));
  const b0 = res.buildings[0], used = res.rec.zoneHeat[0].reduce((t, v) => t + v, 0) * res.dtH;
  const row = f.body.find((r) => r[0] === b0.name);
  assert.ok(Math.abs(+row[3] - used / 1000 / b0.areaSf) < 1e-4);
});
