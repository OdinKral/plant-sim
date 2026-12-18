// Shared checks for the per-screen export tests (not a test file itself: node --test tests/*.test.js skips it).
const assert = require('node:assert');
const X = require('../src/engine/exports.js');

/** Build screen `id` and check the file: header with units, expected row count, ISO timestamps (if first column is Timestamp),
 *  the CSV text parses back to exactly the rows, no NaN/undefined cells. Returns { rows, text, filename, header, body }. */
function checkExport(id, kind, opts, expect) {
  const r = X.make(id, kind, opts, '2026-12-18');
  const parsed = X.parse(r.text);
  const header = parsed[0], body = parsed.slice(1);
  assert.equal(r.filename, `${X.instanceId()}-${id}${expect.part ? '-' + expect.part : ''}-2026-12-18.csv`, 'file name');
  assert.ok(header.length >= (expect.minCols || 2), `${id}: at least ${expect.minCols || 2} columns`);
  for (const h of header.slice(1)) assert.match(h, /^.+ \[.+\]$/, `${id}: header cell "${h}" has a unit in brackets`);
  if (expect.rows !== undefined) assert.equal(body.length, expect.rows, `${id}: row count`);
  if (expect.minRows !== undefined) assert.ok(body.length >= expect.minRows, `${id}: at least ${expect.minRows} rows, got ${body.length}`);
  if (header[0] === 'Timestamp') for (const row of body.slice(0, 50)) assert.match(row[0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/, `${id}: ISO timestamp`);
  assert.deepEqual(parsed, r.rows.map((row) => row.map(String)), `${id}: text round-trips to the rows`);
  for (const row of body) { assert.equal(row.length, header.length, `${id}: every row has ${header.length} cells`); for (const c of row) assert.ok(!/NaN|undefined|Infinity/.test(c), `${id}: no NaN/undefined cell ("${c}")`); }
  return { rows: r.rows, text: r.text, filename: r.filename, header, body };
}
module.exports = { checkExport };
