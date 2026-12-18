const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const C = require('../src/engine/controls.js');
const CFG = require('../src/config.js');
require('../src/engine/export-controls.js');

test('controls export: the week preview, 168 hourly rows, before and after side by side', () => {
  const x = checkExport('controls', 'build', {}, { rows: 168, minCols: 13 });
  assert.equal(x.header[1], 'Outdoor air [degF]');
  assert.equal(x.body[0][0], '2029-01-15T00:00:00');
  const b = x.header.indexOf('Heating delivered, before [MBH]'), a = x.header.indexOf('Heating delivered, after [MBH]');
  assert.ok(x.body.every((r) => r[b] === r[a]), 'no changes: before equals after');
});
test('controls export: a changed working copy shows in the after columns and in the settings table', () => {
  const base = CFG.controls, work = C.clone(CFG.controls);
  work.setpoints.occHeatC = 17; // a cold occupied heating setpoint, degC
  assert.ok(Object.keys(C.diff({ controls: base }, { controls: work })).length >= 1);
  const x = checkExport('controls', 'build', { base, work }, { rows: 168 });
  const rb = x.header.indexOf('Heating delivered, before [MBH]'), ra = x.header.indexOf('Heating delivered, after [MBH]');
  assert.ok(x.body.some((r) => +r[ra] < +r[rb] - 0.1), 'a colder setpoint heats less in some hour');
  const s = checkExport('controls', 'sweep', { base, work }, { minRows: 20, part: 'settings', minCols: 4 });
  assert.equal(s.header[0], 'Setting');
  const row = s.body.find((r) => r[0] === 'setpoints.occHeatC');
  assert.deepEqual(row.slice(1), ['21', '17', 'yes']);
});
