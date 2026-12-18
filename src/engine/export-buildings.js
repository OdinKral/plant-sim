/* engine/export-buildings.js: the Buildings screen's CSV (rules: engine/exports.js).
 * build(opts): the picked building over the year the screen runs, hourly (8760 rows): outdoor and room temperature, each heat
 *   path, what the coils deliver. opts: { building (spec), result (loads.run result), year, units }. Defaults: the first campus building.
 * sweep(opts): the design days the screen draws (cooling design day, heating design day), 24 rows, by hour of day.
 *   opts: { building, peaks (loads.designPeaks result), units }. Pure, no DOM. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const L = node ? require('./loads.js') : root.Engine.loads;
  const W = node ? require('./weather.js') : root.Engine.weather;
  const U = (node ? require('./contract.js') : root.Engine.contract).U;
  factory(X, L, W, U);
})(typeof self !== 'undefined' ? self : this, function (X, L, W, U) {
  'use strict';
  const F = (c) => U.F(c);
  const PARTS = [['conduction', 'Walls, roof, windows'], ['infiltration', 'Infiltration'], ['ventilation', 'Outdoor air'], ['solar', 'Sun through glass'],
    ['people', 'People'], ['lights', 'Lights'], ['equipment', 'Plug loads'], ['storage', 'Mass gives back (+) / soaks up (-)']];
  const mbh = (kw) => U.mbh(kw);
  const heatCols = () => [
    X.col('Outdoor air', 'degC', (h) => h.tOutC, 'degF', F),
    X.col('Room', 'degC', (h) => h.tZoneC, 'degF', F),
    X.col('Building mass', 'degC', (h) => h.tMassC, 'degF', F),
  ].concat(PARTS.map(([k, n]) => X.col(n, 'kW', (h) => h.components[k], 'MBH', mbh)),
    [X.col('Coil heating', 'kW', (h) => h.heatKW, 'MBH', mbh), X.col('Coil cooling, sensible', 'kW', (h) => h.coolSensKW, 'MBH', mbh),
      X.col('Coil cooling, latent', 'kW', (h) => h.coolLatKW, 'MBH', mbh), X.col('Coil cooling, total', 'kW', (h) => h.coolKW, 'ton', (k) => U.tons(k)),
      X.col('Economizer free cooling', 'kW', (h) => h.econKW, 'MBH', mbh), X.col('Economizer on', 'on/off', (h) => !!h.economizer),
      X.col('Occupied', 'on/off', (h) => !!h.occupied)]);

  X.register('buildings', {
    build(o) {
      o = o || {};
      const b = o.building || L.campus()[0];
      const r = o.result || L.run(b, o.year || W.year());
      return { rows: X.table(r.hours, heatCols(), { units: o.units, hourOf: (h) => h.hour }) };
    },
    sweep(o) {
      o = o || {};
      const b = o.building || L.campus()[0];
      const pk = o.peaks || L.designPeaks(b, W.designDay('heating'), W.designDay('cooling'));
      const cool = pk.coolHours, heat = pk.heatHours, system = o.units === 'SI' ? 'SI' : 'IP';
      const cols = [X.col('Cooling design day: outdoor air', 'degC', (i) => cool[i].tOutC, 'degF', F), X.col('Cooling design day: sensible load', 'kW', (i) => cool[i].coolSensKW, 'MBH', mbh),
        X.col('Cooling design day: latent load', 'kW', (i) => cool[i].coolLatKW, 'MBH', mbh), X.col('Cooling design day: total', 'kW', (i) => cool[i].coolKW, 'ton', (k) => U.tons(k)),
        X.col('Heating design day: outdoor air', 'degC', (i) => heat[i].tOutC, 'degF', F), X.col('Heating design day: heating load', 'kW', (i) => heat[i].heatKW, 'MBH', mbh)];
      return { part: 'design-days', rows: X.table(cool.map((_, i) => i), cols, { units: system, first: { name: 'Hour of day [h]', get: (i) => i } }) };
    },
  });
});
