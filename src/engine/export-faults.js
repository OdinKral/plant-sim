/* engine/export-faults.js: the Troubleshooting screen's CSV (rules: engine/exports.js). build(opts): one row a minute of the
 * points the person has put on the trend, like a trend export from a real BAS. opts: { run (engine/faults.js run), ids (point ids;
 * default every point), units: 'IP' | 'SI' }. Values are what the BAS READ (a lying sensor lies in the file too). Invented data.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const Fz = node ? require('./faults.js') : root.Engine.faults;
  factory(X, Fz);
})(typeof self !== 'undefined' ? self : this, function (X, Fz) {
  'use strict';
  // kind -> [SI unit, IP unit, SI → IP]
  const UNITS = {
    t: ['degC', 'degF', (c) => c * 1.8 + 32], dt: ['K', 'delta degF', (k) => k * 1.8], pct: ['%', '%', (v) => v], bin: ['0/1', '0/1', (v) => v],
    kw: ['kW', 'kW', (v) => v], pa: ['Pa', 'in. w.c.', (p) => p / 249.0889], kpa: ['kPa', 'psi', (p) => p * 0.1450377],
    flowA: ['m3/s', 'cfm', (v) => v * 2118.88], flowW: ['kg/s', 'gpm', (v) => v * 15.88], mode: ['code', 'code', (v) => v], n: ['count', 'count', (v) => v],
  };
  X.register('faults', {
    build(o) {
      const r = o.run, ip = (o.units || 'IP') !== 'SI';
      const pts = (o.ids || Fz.POINTS.map((p) => p.id)).map((id) => Fz.POINTS[Fz.PIDX[id]]).filter(Boolean);
      const head = ['Timestamp'].concat(pts.map((p) => `${p.id} ${p.label} [${UNITS[p.kind][ip ? 1 : 0]}]`));
      const rows = [head];
      for (let i = 0; i < r.n; i++) {
        const row = [X.stamp((r.t0 + i) / 60)];
        for (const p of pts) { const v = r.data[Fz.PIDX[p.id]][i], u = UNITS[p.kind]; row.push(X.num(Math.round((ip ? u[2](v) : v) * 100) / 100)); }
        rows.push(row);
      }
      return { rows, part: 'trend' };
    },
  });
  return { UNITS };
});
