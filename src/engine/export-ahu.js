/* engine/export-ahu.js: the Air handlers screen's CSV (see engine/exports.js for the rules every screen follows).
 *   build: the picked unit's 24 hours (what the screen's day shows): outdoor air, mixed and supply air, airflow, coils, fans, mode.
 *   sweep: the fan curves the fan chart draws (pressure against airflow at several speeds) and the duct system curve.
 * opts: { hours } the day's hourly results (Engine.ahu.day / designDay), { spec } the unit, { r } the picked hour, { units }.
 * With no opts it makes the first campus unit's cooling design day, so Node tests need no page. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { exports: require('./exports.js'), ahu: require('./ahu.js'), weather: require('./weather.js'), contract: require('./contract.js') } : root.Engine;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  factory(E, CFG);
})(typeof self !== 'undefined' ? self : this, function (E, CFG) {
  'use strict';
  const X = E.exports, A = E.ahu, U = E.contract.U;
  const INWC = 249.0889; // Pa per in. w.c.
  const C = X.col;

  function defaults() {
    const spec = A.makeSpec(CFG.ahus[0]);
    return { spec, hours: A.designDay(spec, E.weather.designDay('cooling')), r: null };
  }

  const COLS = [
    C('Outdoor air', 'degC', (r) => r.oatC, 'degF', U.F),
    C('Mixed air', 'degC', (r) => r.matC, 'degF', U.F),
    C('Supply air setpoint', 'degC', (r) => r.satSpC, 'degF', U.F),
    C('Supply air', 'degC', (r) => r.satC, 'degF', U.F),
    C('Return air', 'degC', (r) => r.ratC, 'degF', U.F),
    C('Room', 'degC', (r) => r.tZoneC, 'degF', U.F),
    C('Outdoor air share', '%', (r) => 100 * r.oaFrac),
    C('Supply airflow', 'm3/s', (r) => r.supplyM3s, 'cfm', U.cfm),
    C('Outdoor airflow', 'm3/s', (r) => r.oaM3s, 'cfm', U.cfm),
    C('Cooling coil', 'kW', (r) => r.coils.coolKW, 'MBH', U.mbh),
    C('Heating coils (all hot water)', 'kW', (r) => r.coils.hwKW, 'MBH', U.mbh),
    C('Chilled water flow', 'kg/s', (r) => r.coils.chw.flowKgS, 'gpm', (v) => U.gpm(v)),
    C('Hot water flow', 'kg/s', (r) => r.coils.hw.flowKgS, 'gpm', (v) => U.gpm(v)),
    C('Fans, electric', 'kW', (r) => r.fanKW),
    C('Supply fan speed', '%', (r) => 100 * r.fans.supply.N),
    C('Duct static pressure', 'Pa', (r) => r.fans.sp, 'in. w.c.', (v) => v / INWC),
    C('Running', 'on/off', (r) => (r.on ? 1 : 0)),
    C('Mode', 'text', (r) => r.mode),
    C('Economizer open', 'on/off', (r) => (r.econ && r.econ.enabled ? 1 : 0)),
  ];

  function build(opts) {
    const d = opts && opts.hours ? opts : defaults();
    // each hour is stamped from its own weather record (month, day, hour of day), so a design day lands on its date
    const hourOf = (r) => (E.weather.dayOfYear(r.wx.month, r.wx.day) - 1) * 24 + r.wx.hourOfDay;
    const rows = X.table(d.hours, COLS, Object.assign({}, opts, { hourOf }));
    return { rows };
  }

  function sweep(opts) {
    const d = opts && opts.spec ? opts : defaults();
    const fan = d.spec.fan, qMax = 1.25 * fan.Qd, sys = { sp: d.r ? d.r.fans.sp : 0, k: d.spec.sysK };
    const speeds = [1, 0.8, 0.6, 0.4, 0.2];
    const pts = [];
    for (let i = 0; i <= 60; i++) pts.push(qMax * i / 60);
    const si = opts && opts.units === 'SI';
    const cols = [{ name: 'Airflow', si: 'm3/s', ip: 'cfm', f: U.cfm, get: (q) => q }]
      .concat(speeds.map((N) => ({ name: `Fan curve at ${Math.round(N * 100)}% speed`, si: 'Pa', ip: 'in. w.c.', f: (v) => v / INWC, get: (q) => { const dp = A.fanCurve(fan, q, N); return dp < 0 ? '' : dp; } })))
      .concat([{ name: 'Duct system curve', si: 'Pa', ip: 'in. w.c.', f: (v) => v / INWC, get: (q) => A.sysCurve(sys, q) }]);
    const first = cols[0];
    const rows = X.table(pts, cols.slice(1), { units: opts && opts.units, first: { name: X.head(first.name, si ? first.si : first.ip), get: (q) => X.num(si ? q : first.f(q)) } });
    return { rows, part: 'fan-curves' };
  }

  X.register('ahu', { build, sweep });
});
