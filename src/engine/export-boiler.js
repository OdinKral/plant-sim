/* engine/export-boiler.js: CSV for the Boiler screen (Engine.exports 'boiler').
 *   build  = the day the screen draws: 24 hourly rows of the plant (outdoor air, load, supply setpoint, boilers on, heat out, gas in, efficiency, ...),
 *   sweep  = boiler efficiency (% HHV) against the water entering the boiler at min, 25 %, 50 % and full fire (the "why" chart),
 *   season = the supply-reset schedules compared over a year (gas, therms, cost, CO2, seasonal efficiency, hours condensing),
 *   supply = seasonal efficiency against hot-water supply temperature, for both pipings.
 * opts = { S, P, oatC, day, season } = what the page holds (S boiler spec, P plant, SI); each defaults to the engine's own defaults. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { boiler: require('./boiler.js'), contract: require('./contract.js'), weather: require('./weather.js'), exports: require('./exports.js') } : root.Engine;
  factory(E);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const B = E.boiler, U = E.contract.U, X = E.exports;
  const planOf = (o) => (o && o.P) || Object.assign({}, B.DEFAULTS.plant);
  const specOf = (o, P) => (o && o.S) || B.spec(P.boilerType);
  const kw = (name, get) => X.col(name, 'kW', get);
  const T = (name, get) => X.col(name, 'degC', get, 'degF', U.F);
  const mbh = (name, get) => X.col(name, 'kW', get, 'MBH', U.mbh);

  function dayOf(o, P, S) {
    if (o && o.day) return o.day;
    const oat0 = o && o.oatC !== undefined ? o.oatC : U.C(30);
    return Array.from({ length: 24 }, (_, h) => ({ h, r: B.plantHour(P, { oatC: oat0 - U.dC(9) * Math.cos((2 * Math.PI * (h - 5)) / 24) / 2 }, S) }));
  }

  function build(o) {
    const P = planOf(o), S = specOf(o, P), day = dayOf(o, P, S);
    const cols = [
      T('Outdoor air', (d) => d.r.oatC), mbh('Building heat needed', (d) => d.r.loadKW), T('Supply setpoint', (d) => d.r.setpointC), X.col('Boilers on', 'count', (d) => d.r.boilersOn),
      mbh('Heat delivered', (d) => d.r.outputKW), mbh('Heat not met', (d) => d.r.unmetKW), kw('Gas input', (d) => d.r.gasKW), X.col('Efficiency (HHV)', '%', (d) => 100 * d.r.efficiency),
      X.col('Firing rate', '%', (d) => 100 * d.r.firing), X.col('Condensing', 'on/off', (d) => !!d.r.condensing), X.col('Gas', 'therm/h', (d) => d.r.gasThermsH),
      X.col('Carbon dioxide', 'kg/h', (d) => d.r.co2KgH), X.col('Burner cycles', '1/h', (d) => d.r.cyclesPerHour),
    ];
    return { rows: X.table(day, cols, Object.assign({}, o, { hourOf: (d) => d.h })) };
  }

  function sweep(o) {
    const P = planOf(o), S = specOf(o, P), sys = o && o.units === 'SI', airC = B.DEFAULTS.airC;
    const xs = []; for (let f = 60; f <= 200; f += 2) xs.push(f);
    const FIRES = [[0, 'min fire'], [0.25, '25 % fire'], [0.5, '50 % fire'], [1, 'full fire']];
    const effAt = (fire, ewtC) => {
      const fr = Math.max(fire, 1 / S.turndown), ce = B.combustionEff(S, fr, ewtC);
      return 100 * (ce.eff - B.jacketKW(S, ewtC + 5, airC) / (S.ratedInputKW * fr));
    };
    const cols = FIRES.map(([f, name]) => X.col(`Efficiency at ${name}`, '%', (x) => effAt(f, U.C(x))));
    return { part: 'sweep', rows: X.table(xs, cols, Object.assign({}, o, { first: { name: `Water into the boiler [${sys ? 'degC' : 'degF'}]`, get: (x) => X.num(sys ? U.C(x) : x) } })) };
  }

  function seasonOf(o, P, S) {
    if (o && o.season) return o.season;
    const oats = E.weather.year().map((r) => r.tdb), m = new Map();
    for (const t of oats) { const b = Math.round(U.F(t) / 2) * 2; m.set(b, (m.get(b) || 0) + 1); }
    const yb = [...m.entries()].sort((a, b) => a[0] - b[0]).map(([f, n]) => ({ oatC: U.C(f), hours: n }));
    const hi = P.reset.hwsHiC;
    const rows = [{ name: `No reset: ${Math.round(U.F(hi))} F all year`, reset: { hwsLoC: hi } }, { name: 'As set', reset: {} }]
      .map((s) => Object.assign({ totals: B.seasonRun(Object.assign({}, P, { reset: Object.assign({}, P.reset, s.reset) }), yb, S).totals }, s));
    const xs = []; for (let f = 90; f <= U.F(hi) + 0.1; f += 10) xs.push(f);
    const sweep = ['primary-secondary', 'variable-primary'].map((pip) => xs.map((f) => B.seasonRun(Object.assign({}, P, { piping: pip, reset: Object.assign({}, P.reset, { hwsLoC: U.C(f) }) }), yb, S).totals));
    return { rows, xs, sweep };
  }

  function seasonTable(o) {
    const P = planOf(o), S = specOf(o, P), s = seasonOf(o, P, S);
    const cols = [
      X.col('Heat delivered', 'kWh', (r) => r.totals.outKWh, 'MMBtu', (v) => v * 3.412142 / 1000), X.col('Gas', 'therm', (r) => r.totals.therms), X.col('Cost', '$', (r) => r.totals.cost),
      X.col('Carbon dioxide', 'kg', (r) => r.totals.co2Kg, 'lb', (v) => v * 2.204623), X.col('Seasonal efficiency (HHV)', '%', (r) => 100 * r.totals.seasonalEff),
      X.col('Hours running', 'h', (r) => r.totals.hoursOn), X.col('Hours condensing', 'h', (r) => r.totals.hoursCondensing), X.col('Heat not met', 'kWh', (r) => r.totals.unmetKWh, 'MMBtu', (v) => v * 3.412142 / 1000),
    ];
    return { s, cols };
  }
  function season(o) { const { s, cols } = seasonTable(o); return { part: 'season', rows: X.table(s.rows, cols, Object.assign({}, o, { first: { name: 'Reset schedule', get: (r) => r.name } })) }; }

  function supply(o) {
    const { s } = seasonTable(o), sys = o && o.units === 'SI';
    const cols = ['primary-secondary', 'variable-primary'].map((pip, k) => X.col(`Seasonal efficiency, ${pip}`, '%', (x, i) => 100 * s.sweep[k][i].seasonalEff));
    cols.push(...['primary-secondary', 'variable-primary'].map((pip, k) => X.col(`Gas, ${pip}`, 'therm', (x, i) => s.sweep[k][i].therms)));
    return { part: 'supply', rows: X.table(s.xs, cols, Object.assign({}, o, { first: { name: `Supply at the mild end [${sys ? 'degC' : 'degF'}]`, get: (x) => X.num(sys ? U.C(x) : x) } })) };
  }

  X.register('boiler', { build, sweep, season, supply });
});
