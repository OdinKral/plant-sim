// Campus screen exports (engine/export-campus.js): the day on screen, and "Download all (year, hourly)".
const test = require('node:test');
const assert = require('node:assert');
const { checkExport } = require('./export-check.js');
const C = require('../src/engine/campus.js');
const W = require('../src/engine/weather.js');
const M = require('../src/engine/meters.js');
const T = require('../src/engine/trends.js');
const U = require('../src/engine/contract.js').U;
const CFG = require('../src/config.js');
require('../src/engine/export-campus.js');

const campus = C.build();
test('campus day export: 24 hourly rows, units in the header, values equal the engine', () => {
  const run = C.run(campus, W.designDay('heating'), { cycles: 3 });
  const r = checkExport('campus', 'build', { hours: run.hours, doy: 21 }, { rows: 24, minCols: 20 });
  assert.equal(r.body[0][0], '2029-01-21T00:00:00');
  assert.equal(r.header[1], 'Outdoor air [degF]');
  assert.equal(+r.body[5][1], +T.fmtNum(U.F(run.hours[5].oatC)));
  const si = checkExport('campus', 'build', { hours: run.hours, doy: 21, units: 'SI' }, { rows: 24 });
  assert.equal(si.header[1], 'Outdoor air [degC]');
  assert.throws(() => require('../src/engine/exports.js').make('campus', 'build', { hours: [] }), /nothing to export/);
});

test('campus "download all": every registered point, one row per hour, the Trend logs reader parses it back', () => {
  const yr = W.year();
  const slice = yr.slice(0, 24 * 14); // two weeks keep the test quick; the page runs the whole 8760
  const run = C.run(campus, slice, { warm: yr.slice(-24 * 14) });
  const meters = M.run(M.fromCampusConfig(CFG));
  const r = checkExport('campus', 'year', { hours: run.hours, meters }, { rows: 336, minCols: 40, part: 'year-hourly' });
  assert.equal(r.header[0], 'Timestamp');
  assert.ok(r.header.includes('CAMPUS/WEATHER/OAT [degF]') && r.header.includes('CAMPUS/METER/ELEC [kW]') && r.header.some((h) => /^CAMPUS\/METERS\/MAIN\/KW/.test(h)), 'weather, campus meter and the meter tree are in');
  const back = T.parseTrendCSV(r.text);
  assert.equal(back.times.length, 336);
  assert.equal(back.ids.length, r.header.length - 1);
  assert.ok(Math.abs(back.cols['CAMPUS/WEATHER/OAT'][3] - U.F(run.hours[3].oatC)) < 1e-3);
});
