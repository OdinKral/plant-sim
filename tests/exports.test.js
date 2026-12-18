// Shared exporter helpers (engine/exports.js): the pieces every screen's builder uses.
const test = require('node:test');
const assert = require('node:assert');
const X = require('../src/engine/exports.js');

test('exports.table: Timestamp from hour index, units in header, IP conversion, SI on request', () => {
  const cols = [X.col('Outdoor air', 'degC', (h) => h.t, 'degF', (c) => c * 1.8 + 32), X.col('Humidity', '%', (h) => h.rh)];
  const hours = [{ t: 0, rh: 50 }, { t: 100, rh: 60 }];
  const ip = X.table(hours, cols);
  assert.deepEqual(ip[0], ['Timestamp', 'Outdoor air [degF]', 'Humidity [%]']);
  assert.deepEqual(ip[1], ['2029-01-01T00:00:00', '32', '50']);
  assert.deepEqual(ip[2], ['2029-01-01T01:00:00', '212', '60']);
  const si = X.table(hours, cols, { units: 'SI' });
  assert.equal(si[0][1], 'Outdoor air [degC]'); assert.equal(si[2][1], '100');
  assert.equal(X.table(hours, cols, { hour0: 24 })[1][0], '2029-01-02T00:00:00');
});
test('exports: file name, CSV quoting round trip, unknown screen and empty export refuse', () => {
  assert.equal(X.fileName('chiller', '', '2026-12-18'), 'santulana-chiller-2026-12-18.csv');
  assert.equal(X.fileName('ground', 'sweep', '2026-12-18'), 'santulana-ground-sweep-2026-12-18.csv');
  const rows = [['a, b', 'c [x]'], ['he said "hi"', '1']];
  assert.deepEqual(X.parse(X.text(rows)), rows);
  assert.throws(() => X.make('nope', 'build', {}), /no build export/);
  X.register('_empty', { build: () => ({ rows: [['Timestamp']] }) });
  assert.throws(() => X.make('_empty', 'build', {}), /nothing to export/);
});
