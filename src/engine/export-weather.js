/* engine/export-weather.js: the Weather screen's CSV (see engine/exports.js for the rules every screen follows).
 * build(opts): hourly rows of the window the screen shows. opts: { year (array of weather records; default the made-up year),
 * from, to (hour indexes; default the design-picked day, January 21), units }. Pure, no DOM. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const W = node ? require('./weather.js') : root.Engine.weather;
  const U = (node ? require('./contract.js') : root.Engine.contract).U;
  factory(X, W, U);
})(typeof self !== 'undefined' ? self : this, function (X, W, U) {
  'use strict';
  const F = (c) => U.F(c);
  const cols = [
    X.col('Outdoor air dry bulb', 'degC', (r) => r.tdb, 'degF', F),
    X.col('Wet bulb', 'degC', (r) => r.twb, 'degF', F),
    X.col('Dew point', 'degC', (r) => r.tdp, 'degF', F),
    X.col('Relative humidity', '%', (r) => r.rh * 100),
    X.col('Humidity ratio', 'kg/kg', (r) => r.w, 'gr/lb', (w) => U.grains(w)),
    X.col('Enthalpy', 'kJ/kg', (r) => r.h, 'Btu/lb', (h) => 0.42992 * h + 7.686),
    X.col('Sun on horizontal', 'W/m2', (r) => r.solar.H, 'Btu/h.ft2', (v) => v * 0.317),
    X.col('Sun on south wall', 'W/m2', (r) => r.solar.S, 'Btu/h.ft2', (v) => v * 0.317),
    X.col('Wind', 'm/s', (r) => r.wind, 'mph', (v) => v * 2.23694),
  ];
  X.register('weather', {
    build(o) {
      o = o || {};
      const y = o.year || W.year();
      const from = o.from !== undefined ? o.from : 20 * 24, to = o.to !== undefined ? o.to : from + 24;
      return { rows: X.table(y.slice(from, to), cols, { units: o.units, hourOf: (r) => r.hour }) };
    },
  });
});
