/* engine/export-meters.js: the Electric meters screen's CSV (rules: engine/exports.js).
 * build(opts): every meter of the tree, hourly kW for the year the screen shows (8760 rows), plus the campus main's kVAR and power factor.
 *   opts: { model (meters.run result; default: the instance's own), units }. kW, kVAR and PF read the same in IP and SI.
 * sweep(opts): the monthly demand and bill table (peak, billed kW, ratchet, energy, dollars). opts: { model, tariff (the screen's edited tariff) }.
 * Pure, no DOM. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const M = node ? require('./meters.js') : root.Engine.meters;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  factory(X, M, CFG);
})(typeof self !== 'undefined' ? self : this, function (X, M, CFG) {
  'use strict';
  const modelOf = (o) => (o && o.model) || M.run(M.fromCampusConfig(CFG));
  X.register('meters', {
    build(o) {
      o = o || {};
      const m = modelOf(o), hours = Array.from({ length: M.HOURS }, (_, h) => h);
      const cols = m.tree.nodes.map((n) => { const k = m.kw(n.id); return X.col(`${n.name} (${n.id})`, 'kW', (h) => k[h]); });
      const kv = m.kvar('main');
      cols.push(X.col('Campus main (main) reactive power', 'kVAR', (h) => kv[h]), X.col('Campus main (main) power factor', 'ratio', (h) => m.pf('main', h)));
      return { rows: X.table(hours, cols, { units: o.units }) };
    },
    sweep(o) {
      o = o || {};
      const m = modelOf(o), bill = M.billYear(m, o.tariff);
      const cols = [X.col('Month', 'name', (r) => r.name), X.col('Energy', 'kWh', (r) => r.kWh), X.col('On-peak energy', 'kWh', (r) => r.onKWh), X.col('Off-peak energy', 'kWh', (r) => r.offKWh),
        X.col('Measured peak demand', 'kW', (r) => r.peakKW), X.col('Peak at', 'time', (r) => r.peakStamp), X.col('Adjusted demand', 'kW', (r) => r.adjKW), X.col('Ratchet floor', 'kW', (r) => r.ratchetKW),
        X.col('Billed demand', 'kW', (r) => r.billedKW), X.col('Ratchet set the bill', 'yes/no', (r) => (r.ratchetSet ? 'yes' : 'no')), X.col('Load factor', 'ratio', (r) => r.loadFactor),
        X.col('Bill', 'USD', (r) => r.total)];
      return { part: 'bill', rows: X.table(bill.months, cols, { units: o.units, first: { name: 'Month number [month]', get: (r) => r.month } }) };
    },
  });
});
