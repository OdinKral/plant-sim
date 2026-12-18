/* engine/export-plant.js: the Plant screen's CSV (index.html, the heat-pump + boiler plant simulator in sim.js).
 *   build: every 5-minute step of the run on screen: temperatures, what each unit puts out, electric and gas in, COP, boiler efficiency,
 *          loop load and unmet heat, and each building's room temperature and setpoint. Rows start Monday 2029-01-01 00:00 (sim time).
 *   sweep: the run's totals (the numbers in the tiles) as one row: heat, energy, cost, CO2, seasonal COP, comfort hours missed.
 * opts: { res } the run (PlantSim.run result), { units }. With none it runs the screen's default week, so Node tests need no page.
 * sim.js works in degF and Btu/h; the SI columns are converted from that. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { exports: require('./exports.js') } : root.Engine;
  const S = node ? require('../sim.js') : root.PlantSim;
  factory(E, S);
})(typeof self !== 'undefined' ? self : this, function (E, S) {
  'use strict';
  const X = E.exports, C = X.col;
  const KW_PER_BTUH = 1 / 3412.14;
  const toC = (f) => (f - 32) / 1.8, toF = (c) => c * 1.8 + 32;
  // native sim value (degF, Btu/h) in; the column's SI value out, and back again for IP
  const tF = (get) => C('', 'degC', (i) => toC(get(i)), 'degF', toF);
  const named = (name, c) => Object.assign(c, { name });
  const temp = (name, get) => named(name, tF(get));
  const heat = (name, get) => named(name, C('', 'kW', (i) => get(i) * KW_PER_BTUH, 'MBH', (kw) => kw / KW_PER_BTUH / 1000));

  function columns(res) {
    const r = res.rec, B = res.buildings;
    const cols = [
      temp('Outdoor air', (i) => r.oat[i]),
      temp('Loop supply setpoint', (i) => r.swtSp[i]),
      temp('Loop supply', (i) => r.supply[i]),
      temp('Leaving heat pumps', (i) => r.hpLwt[i]),
      temp('Loop return', (i) => r.ret[i]),
      heat('Heat pump 1 heat', (i) => r.hp[0][i]), heat('Heat pump 2 heat', (i) => r.hp[1][i]),
      heat('Boiler 1 heat', (i) => r.boiler[0][i]), heat('Boiler 2 heat', (i) => r.boiler[1][i]),
      C('Heat pump 1 electric', 'kW', (i) => r.hpKw[0][i]), C('Heat pump 2 electric', 'kW', (i) => r.hpKw[1][i]),
      heat('Boiler 1 gas', (i) => r.boilerGas[0][i]), heat('Boiler 2 gas', (i) => r.boilerGas[1][i]),
      C('Heat pump COP (blank when off)', 'COP', (i) => (r.hpCop[i] > 0 ? r.hpCop[i] : '')),
      C('Boiler efficiency (blank when off)', '%', (i) => (r.boilerEff[i] > 0 ? 100 * r.boilerEff[i] : '')),
      heat('Building heat demand', (i) => r.load[i]), heat('Unmet heat', (i) => r.unmetPlant[i]),
    ];
    B.forEach((b, j) => {
      cols.push(temp(`${b.name} room`, (i) => r.zone[j][i]), temp(`${b.name} setpoint`, (i) => r.zoneSp[j][i]));
      cols.push(C(`${b.name} occupied`, 'on/off', (i) => (r.zoneOcc[j][i] ? 1 : 0)));
    });
    return cols;
  }

  const runOf = (opts) => (opts && opts.res) || S.run(S.defaultParams());

  function build(opts) {
    const res = runOf(opts);
    const items = Array.from({ length: res.nSteps }, (_, i) => i);
    return { rows: X.table(items, columns(res), Object.assign({}, opts, { hourOf: (i) => res.rec.tH[i] })) };
  }

  function sweep(opts) {
    const res = runOf(opts), s = S.summarize(res), si = opts && opts.units === 'SI';
    const MMBTU_KWH = 1e6 / S.BTU_PER_KWH; // MMBtu -> kWh
    const cols = [
      C('Heat delivered', 'kWh', (o) => o.heatMMBtu * MMBTU_KWH, 'MMBtu', (v) => v / MMBTU_KWH),
      C('Heat from heat pumps', 'kWh', (o) => o.hpHeatMMBtu * MMBTU_KWH, 'MMBtu', (v) => v / MMBTU_KWH),
      C('Heat from boilers', 'kWh', (o) => o.boilerHeatMMBtu * MMBTU_KWH, 'MMBtu', (v) => v / MMBTU_KWH),
      C('Heat pump share', '%', (o) => o.hpSharePct),
      C('Electricity', 'kWh', (o) => o.kWh),
      C('Gas', 'kWh', (o) => o.therms * S.BTU_PER_THERM / S.BTU_PER_KWH, 'therms', (v) => v * S.BTU_PER_KWH / S.BTU_PER_THERM),
      C('Gas cost', '$', (o) => o.gasCost), C('Electricity cost', '$', (o) => o.elecCost), C('Total cost', '$', (o) => o.cost),
      C('CO2', 'kg', (o) => o.co2Lb * 0.45359237, 'lb', (v) => v / 0.45359237),
      C('Heat pump seasonal COP', 'COP', (o) => o.seasonalCop),
      C('Boiler seasonal efficiency', '%', (o) => 100 * o.boilerSeasonalEff),
      C('Coldest outdoor air', 'degC', (o) => toC(o.minOutF), 'degF', toF),
      C('Occupied hours more than 1 degF too cold', 'h', (o) => o.unmetH),
    ];
    const item = Object.assign({}, s, { minOutF: s.minOatF });
    const label = (res.params && res.params.preset) || 'run';
    return { rows: X.table([item], cols, { units: si ? 'SI' : 'IP', first: { name: 'Run', get: () => `${label}, ${Math.round(res.nSteps * res.dtH / 24)} days` } }), part: 'summary' };
  }

  X.register('plant', { build, sweep });
});
