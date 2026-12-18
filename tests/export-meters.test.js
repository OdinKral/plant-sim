const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const M = require('../src/engine/meters.js');
const CFG = require('../src/config.js');
require('../src/engine/export-meters.js');
const model = M.run(M.fromCampusConfig(CFG));

test('meters export: every node hourly for the year, kW match the model', () => {
  const x = checkExport('meters', 'build', { model }, { rows: 8760, minCols: 40 });
  assert.equal(x.header[1], 'Campus main (main) [kW]'.replace('Campus main', model.tree.byId.main.name));
  const h = 4000, k = model.kw('main')[h];
  assert.ok(Math.abs(+x.body[h][1] - k) <= 1e-6 * Math.abs(k) + 1e-6);
  assert.equal(x.body[8759][0], '2029-12-31T23:00:00');
});
test('meters export: monthly bill table, 12 rows, total equals billYear', () => {
  const x = checkExport('meters', 'sweep', { model }, { rows: 12, part: 'bill', minCols: 10 });
  const total = x.body.reduce((s, r) => s + +r[x.header.indexOf('Bill [USD]')], 0);
  assert.ok(Math.abs(total - M.billYear(model).total) < 0.05 * 12, `${total}`);
});
