/* engine/export-controls.js: the Controls screen's CSV (rules: engine/exports.js).
 * build(opts): the one-week before/after preview the screen shows, hourly (168 rows): outdoor and room temperature, setpoints, heat and cool
 *   delivered, and the control mode, before (config.js) and after (the working copy). opts: { before, after (loads.run hours), units }.
 *   Without hours it runs the same preview itself: { building id, month, day, base (controls), work (controls) }.
 * sweep(opts): every control setting as a table: path, as served in config.js, as in the working copy, changed yes/no. opts: { base, work }.
 * Pure, no DOM. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const C = node ? require('./controls.js') : root.Engine.controls;
  const L = node ? require('./loads.js') : root.Engine.loads;
  const W = node ? require('./weather.js') : root.Engine.weather;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const U = (node ? require('./contract.js') : root.Engine.contract).U;
  factory(X, C, L, W, CFG, U);
})(typeof self !== 'undefined' ? self : this, function (X, C, L, W, CFG, U) {
  'use strict';
  const F = (c) => U.F(c), mbh = (kw) => U.mbh(kw);

  /** the preview exactly as the screen runs it: warm-up days, one week, the building's own time constant */
  function preview(o) {
    const id = o.building || CFG.buildings[0].id, b = L.campus().find((x) => x.id === id);
    const start = (C.doyOf(o.month || 1, o.day || 15) - 1) * 24, warm = Math.min(start, 24 * 14);
    const recs = W.year().slice(start - warm, Math.min(8760, start + 24 * 7));
    const tau = { [id]: L.derive(b).tauH };
    const go = (ctl) => L.run(b, recs, { ctl: C.loadsHook(ctl, tau), tm0: b.heatC, cycles: 1 }).hours.slice(warm);
    return { before: go(o.base || CFG.controls), after: go(o.work || o.base || CFG.controls) };
  }

  function flatten(obj, prefix, out) {
    for (const k of Object.keys(obj)) {
      const v = obj[k], p = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, p, out); else out[p] = v;
    }
    return out;
  }
  const show = (v) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  X.register('controls', {
    build(o) {
      o = o || {};
      const pv = o.before && o.after ? o : preview(o), before = pv.before, after = pv.after;
      const rows = before.map((b, i) => ({ b, a: after[i] }));
      const cols = [X.col('Outdoor air', 'degC', (r) => r.b.tOutC, 'degF', F),
        X.col('Room, before', 'degC', (r) => r.b.tZoneC, 'degF', F), X.col('Room, after', 'degC', (r) => r.a.tZoneC, 'degF', F),
        X.col('Heating setpoint, before', 'degC', (r) => r.b.heatSetC, 'degF', F), X.col('Heating setpoint, after', 'degC', (r) => r.a.heatSetC, 'degF', F),
        X.col('Cooling setpoint, before', 'degC', (r) => r.b.coolSetC, 'degF', F), X.col('Cooling setpoint, after', 'degC', (r) => r.a.coolSetC, 'degF', F),
        X.col('Heating delivered, before', 'kW', (r) => r.b.heatKW, 'MBH', mbh), X.col('Heating delivered, after', 'kW', (r) => r.a.heatKW, 'MBH', mbh),
        X.col('Cooling delivered, before', 'kW', (r) => r.b.coolKW, 'ton', (k) => U.tons(k)), X.col('Cooling delivered, after', 'kW', (r) => r.a.coolKW, 'ton', (k) => U.tons(k)),
        X.col('Mode, before', 'mode', (r) => r.b.mode), X.col('Mode, after', 'mode', (r) => r.a.mode)];
      return { rows: X.table(rows, cols, { units: o.units, hourOf: (r) => r.b.hour }) };
    },
    sweep(o) {
      o = o || {};
      const base = flatten(o.base || CFG.controls, '', {}), work = flatten(o.work || o.base || CFG.controls, '', {});
      const paths = Object.keys(base).concat(Object.keys(work).filter((k) => !(k in base)));
      const cols = [X.col('As served in config.js', 'as stored, SI', (p) => show(base[p])), X.col('Working copy', 'as stored, SI', (p) => show(work[p])),
        X.col('Changed', 'yes/no', (p) => (show(base[p]) !== show(work[p]) ? 'yes' : 'no'))];
      return { part: 'settings', rows: X.table(paths, cols, { units: o.units, first: { name: 'Setting', get: (p) => p } }) };
    },
  });
});
