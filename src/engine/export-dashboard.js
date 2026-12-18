/* engine/export-dashboard.js: the Dashboard screen's CSV (dashboard.html, the played week).
 *   build: every 5-minute step of the week the dashboard plays: the four gauges (heat made, heat-pump share, outdoor air, spend on heat),
 *          each building's heat, what is usual for that time of day, room temperature, and the ranking number (heat used so far per floor area).
 *   sweep: the ranking at the end of the week, one row per building.
 * opts: { res, p } the run and its settings (dashboard.js holds both), { units }. With none it runs the default week.
 * Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { exports: require('./exports.js') } : root.Engine;
  const S = node ? require('../sim.js') : root.PlantSim;
  factory(E, S);
})(typeof self !== 'undefined' ? self : this, function (E, S) {
  'use strict';
  const X = E.exports, C = X.col;
  const KW_PER_BTUH = 1 / 3412.14, SF_PER_M2 = 10.7639;
  const KWH_M2_PER_KBTU_SF = (1000 / 3412.14) * SF_PER_M2; // kBtu/ft2 -> kWh/m2
  const toC = (f) => (f - 32) / 1.8, toF = (c) => c * 1.8 + 32;
  const temp = (name, get) => Object.assign(C('', 'degC', (i) => toC(get(i)), 'degF', toF), { name });
  const heat = (name, get) => Object.assign(C('', 'kW', (i) => get(i) * KW_PER_BTUH, 'MBH', (kw) => kw / KW_PER_BTUH / 1000), { name });

  const stateOf = (opts) => {
    if (opts && opts.res) return { res: opts.res, p: opts.p || opts.res.params };
    const p = S.defaultParams();
    return { res: S.run(p), p };
  };

  function build(opts) {
    const { res, p } = stateOf(opts), r = res.rec, B = res.buildings, N = res.nSteps, perDay = Math.round(24 / res.dtH);
    const made = (i) => r.hp[0][i] + r.hp[1][i] + r.boiler[0][i] + r.boiler[1][i];
    // "usual" = the average of this time of day over the week, like the dashboard's building cards
    const typical = B.map((b, j) => { const t = new Float64Array(perDay), days = N / perDay; for (let i = 0; i < N; i++) t[i % perDay] += r.zoneHeat[j][i] / days; return t; });
    const cum = B.map((b, j) => { let s = 0; return Array.from(r.zoneHeat[j], (v) => (s += v * res.dtH)); });
    const cols = [
      heat('Heat the plant is making', made),
      C('Share from heat pumps', '%', (i) => (made(i) > 0 ? 100 * (r.hp[0][i] + r.hp[1][i]) / made(i) : 0)),
      temp('Outdoor air', (i) => r.oat[i]),
      C('Spending on heat', '$/h', (i) => ((r.boilerGas[0][i] + r.boilerGas[1][i]) / S.BTU_PER_THERM) * p.gasPerTherm + (r.hpKw[0][i] + r.hpKw[1][i]) * p.elecPerKWh),
    ];
    B.forEach((b, j) => {
      cols.push(heat(`${b.name} heat now`, (i) => r.zoneHeat[j][i]), heat(`${b.name} heat usual for this time`, (i) => typical[j][i % perDay]));
      cols.push(temp(`${b.name} room`, (i) => r.zone[j][i]));
      cols.push(C(`${b.name} heat used so far per floor area`, 'kWh/m2', (i) => cum[j][i] / 1000 / b.areaSf * KWH_M2_PER_KBTU_SF, 'kBtu/ft2', (v) => v / KWH_M2_PER_KBTU_SF));
    });
    const items = Array.from({ length: N }, (_, i) => i);
    return { rows: X.table(items, cols, Object.assign({}, opts, { hourOf: (i) => i * res.dtH })) };
  }

  function sweep(opts) {
    const { res } = stateOf(opts), B = res.buildings, s = S.summarize(res);
    const used = B.map((b, j) => res.rec.zoneHeat[j].reduce((t, v) => t + v, 0) * res.dtH);
    const cols = [
      C('Floor area', 'm2', (b) => b.areaSf / SF_PER_M2, 'ft2', (v) => v * SF_PER_M2),
      C('Heat used this week', 'kWh', (b) => b.used / 3412.14, 'MMBtu', (v) => v * 3412.14 / 1e6),
      C('Heat used per floor area', 'kWh/m2', (b) => b.used / 1000 / b.areaSf * KWH_M2_PER_KBTU_SF, 'kBtu/ft2', (v) => v / KWH_M2_PER_KBTU_SF),
      C('Occupied hours more than 1 degF too cold', 'h', (b) => b.unmet),
    ];
    const items = B.map((b, j) => ({ areaSf: b.areaSf, name: b.name, used: used[j], unmet: s.unmetByBuilding[j] }))
      .sort((a, b) => a.used / a.areaSf - b.used / b.areaSf); // the dashboard ranks least heat per area first
    return { rows: X.table(items, cols, { units: opts && opts.units, first: { name: 'Building', get: (b) => b.name } }), part: 'ranking' };
  }

  X.register('dashboard', { build, sweep });
});
