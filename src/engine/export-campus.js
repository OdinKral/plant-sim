/* engine/export-campus.js: the Campus screen's CSV files (engine/exports.js has the rules).
 *   build({ hours, doy })  the day on screen, 24 hourly rows: outdoor air, the loops, each plant, the meter, each building's loads.
 *   year({ hours, meters }) "Download all (year, hourly)": every trend point the campus run can fill, one row per hour of the run,
 *                           header cells "<point id> [unit]" exactly like the Trend logs export (so that screen's CSV reader reads it).
 * `hours` is Engine.campus.run(...).hours. Points come from Engine.scenarios.registry() (outdoor air + campus loads, plants and meter) and,
 * when `meters` (an Engine.meters.run model) is given, from every node of the electric-meter tree. The plant simulator's own points
 * (CAMPUS/<BUILDING>/ZONE_T from sim.js, 5-minute) belong to another simulation and are not mixed into this year.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const X = node ? require('./exports.js') : root.Engine.exports;
  const T = node ? require('./trends.js') : root.Engine.trends;
  const K = node ? require('./contract.js') : root.Engine.contract;
  const S = node ? require('./scenarios.js') : root.Engine.scenarios;
  const M = node ? require('./meters.js') : root.Engine.meters;
  const api = factory(X, T, K, S, M);
  if (node) module.exports = api;
})(typeof self !== 'undefined' ? self : this, function (X, T, K, S, M) {
  'use strict';
  const U = K.U, col = X.col;
  const sumB = (h, k) => h.buildings.reduce((s, b) => s + b.r[k], 0);
  
  function build(o) {
    const hours = o.hours;
    if (!hours || !hours.length) throw new Error('nothing to export yet: the day has not run');
    const cols = [
      col('Outdoor air', 'degC', (h) => h.oatC, 'degF', U.F),
      col('Heating load', 'kW', (h) => sumB(h, 'heatKW'), 'MBH', U.mbh),
      col('Cooling load', 'kW', (h) => sumB(h, 'coolKW'), 'ton', U.tons),
      col('Hot water supply', 'degC', (h) => h.hw.supplyC, 'degF', U.F),
      col('Chilled water supply', 'degC', (h) => h.chw.supplyC, 'degF', U.F),
      col('Ground loop water', 'degC', (h) => h.groundC, 'degF', U.F),
      col('Heat pumps heat out', 'kW', (h) => h.plant.hp.outputKW, 'MBH', U.mbh),
      col('Heat pumps electric in', 'kW', (h) => h.plant.hp.inputKW.elec),
      col('Boilers heat out', 'kW', (h) => h.plant.boilers.outputKW, 'MBH', U.mbh),
      col('Boilers gas in', 'kW', (h) => h.plant.boilers.inputKW.gas, 'MBH', U.mbh),
      col('Chillers cooling out', 'kW', (h) => h.plant.chillers.outputKW, 'ton', U.tons),
      col('Chillers electric in', 'kW', (h) => h.plant.chillers.inputKW.elec),
      col('Heat not met', 'kW', (h) => h.plant.heatUnmet, 'MBH', U.mbh),
      col('Cooling not met', 'kW', (h) => h.plant.coolUnmet, 'ton', U.tons),
      col('Electric meter', 'kW', (h) => h.meter.elecKW),
      col('Gas meter', 'kW', (h) => h.meter.gasKW, 'therm/h', U.therms),
      col('Energy cost rate', '$/h', (h) => h.meter.cost),
      col('CO2 rate', 'lb/h', (h) => h.meter.co2Lb),
    ];
    for (const b of hours[0].buildings) {
      const i = hours[0].buildings.indexOf(b);
      cols.push(col(`${b.name} heating`, 'kW', (h) => h.buildings[i].coil.heatKW, 'MBH', U.mbh));
      cols.push(col(`${b.name} cooling`, 'kW', (h) => h.buildings[i].coil.coolKW, 'ton', U.tons));
      cols.push(col(`${b.name} room temperature`, 'degC', (h) => h.buildings[i].r.tZoneC, 'degF', U.F));
    }
    return { rows: X.table(hours, cols, { hourOf: (h) => (o.doy ? (o.doy - 1) * 24 + h.wx.hourOfDay : h.hour), units: o.units }) };
  }

  /** a registry holding the definitions (no read functions) of every point in `ids` from the given registries */
  function mergedRegistry(parts) {
    const reg = T.createRegistry();
    for (const p of parts) for (const d of p.list()) if (d.read && !reg.has(d.id)) reg.add(Object.assign({}, d, { read: null }));
    return reg;
  }

  function year(o) {
    const hours = o.hours;
    if (!hours || !hours.length) throw new Error('nothing to export yet: the year has not run');
    const sreg = S.registry();
    const parts = [sreg];
    const sids = S.pointList().map((d) => d.id);
    const rec = T.createRecorder(sreg, { ids: sids });
    const h0 = hours[0].hour || 0;
    hours.forEach((h, i) => rec.sample((h.hour !== undefined ? h.hour : i) * 60, Object.assign({ weather: h.wx }, h)));
    let ids = sids.slice();
    const cols = {};
    for (const id of sids) cols[id] = rec.store.col(id);
    if (o.meters) {
      const mreg = T.createRegistry();
      M.registerTrends(mreg, o.meters, 'meters');
      parts.push(mreg);
      const mids = mreg.list().map((d) => d.id);
      const mrec = T.createRecorder(mreg, { ids: mids });
      hours.forEach((h, i) => mrec.sample((h.hour !== undefined ? h.hour : i) * 60, { hour: h.hour !== undefined ? h.hour : i }));
      for (const id of mids) cols[id] = mrec.store.col(id);
      ids = ids.concat(mids);
    }
    const reg = mergedRegistry(parts);
    const times = Array.from(rec.store.times);
    const csv = T.toCSV({ times, cols }, ids, { registry: reg, units: o.units === 'SI' ? 'SI' : 'IP' });
    return { text: csv, rows: o.noRows ? null : T.parseCSV(csv), part: 'year-hourly', pointCount: ids.length, hours: hours.length };
  }

  X.register('campus', { build, year });
  return { build, year };
});
