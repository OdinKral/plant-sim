/* engine/exports.js: what every screen's "Export CSV" button writes. Pure functions, no DOM; browser (window.Engine.exports) and Node.
 *
 * One rule for every screen (2026-12-18: the export was only on two screens): a CSV of what the screen shows over its current period.
 *   - first row = header; first column "Timestamp" (ISO, simulated local time, like the trend export); then one column per quantity
 *     with its unit in the header cell: "Outdoor air [degF]". Units are IP as the screens show them unless opts.units === 'SI'.
 *   - one row per hour of the period (a design day = 24 rows; a year = 8760). Non-hourly tables (a sweep, a list) use their own
 *     first column instead of Timestamp, still with units in the header.
 *   - file name: <instance id>-<screen>[-<part>]-<date>.csv, the date the file was made (YYYY-MM-DD).
 *
 * Each screen has its own builder file, engine/export-<screen>.js, that registers { build(opts), sweep(opts)? } here and
 * returns { rows, part? }. The page passes in what it already holds (its state, its run); builders never read the DOM.
 * Text is written by engine/trends.js writeCSV (RFC 4180), so Export.button and these tests share one writer and one parser.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const T = node ? require('./trends.js') : root.Engine.trends;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const api = factory(T, CFG);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.exports = Object.assign(root.Engine.exports || {}, api); }
})(typeof self !== 'undefined' ? self : this, function (T, CFG) {
  'use strict';
  const screens = {};
  const register = (id, impl) => { screens[id] = impl; return impl; };

  /** "Outdoor air [degF]" */
  const head = (name, unit) => (unit ? `${name} [${unit}]` : name);
  /** ISO local simulated time of hour index h (hour 0 = 2029-01-01 00:00, a Monday) */
  const stamp = (h) => T.isoOf(Math.round(h * 60));
  const num = (v) => (typeof v === 'number' ? T.fmtNum(v) : v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 1 : 0) : String(v));
  const sys = (o) => (o && o.units === 'SI' ? 'SI' : 'IP');

  /** A column: { name, si: 'degC', ip?: 'degF', f?: (siValue) => ipValue, get: (item, i) => siValue }.
   *  Without ip/f the unit is the same in both systems. */
  const col = (name, si, get, ip, f) => ({ name, si, ip: ip || si, f: f || ((v) => v), get });
  const colHead = (c, system) => head(c.name, system === 'SI' ? c.si : c.ip);
  const colVal = (c, item, i, system) => { const v = c.get(item, i); return system === 'SI' || typeof v !== 'number' ? num(v) : num(c.f(v)); };

  /** Rows for a list of items (hours, steps, array entries). first = { name, get: (item, i) => cell } (default: Timestamp from hour index i). */
  function table(items, columns, o) {
    const system = sys(o), first = (o && o.first) || { name: 'Timestamp', get: (it, i) => stamp((o && o.hourOf ? o.hourOf(it, i) : i) + ((o && o.hour0) || 0)) };
    const rows = [[first.name].concat(columns.map((c) => colHead(c, system)))];
    items.forEach((it, i) => rows.push([first.get(it, i)].concat(columns.map((c) => colVal(c, it, i, system)))));
    return rows;
  }

  const instanceId = () => ((CFG && CFG.instance && CFG.instance.id) || 'campus').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const isoDate = (d) => { d = d || new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  /** santulana-chiller-2026-12-18.csv, or santulana-chiller-curves-2026-12-18.csv for a part */
  const fileName = (screen, part, date) => `${instanceId()}-${screen}${part ? '-' + part : ''}-${date || isoDate()}.csv`;
  const text = (rows) => T.writeCSV(rows);
  const parse = (txt) => T.parseCSV(txt);

  /** what the button calls: builds screen `id` (kind 'build' or 'sweep') -> { filename, text, rows } */
  function make(id, kind, opts, date) {
    const s = screens[id];
    if (!s || typeof s[kind] !== 'function') throw new Error(`no ${kind} export for screen "${id}"`);
    const r = s[kind](opts || {});
    if (!r || (!r.text && (!r.rows || r.rows.length < 2))) throw new Error('nothing to export yet');
    return { rows: r.rows, text: r.text || text(r.rows), filename: fileName(id, r.part || (kind === 'sweep' ? 'sweep' : ''), date) };
  }

  return { screens, register, head, stamp, num, col, table, fileName, isoDate, text, parse, make, instanceId };
});
