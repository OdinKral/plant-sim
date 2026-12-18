/* engine/export-ground.js: CSV for the Ground loop screen (Engine.exports 'ground').
 *   build = the long run the screen draws: one row per month of the field's life (years, borehole wall, peak-hour water temperatures),
 *   sweep = the flow-per-bore sweep behind the best-flow mark: heat moved, water temperatures, resistances, Reynolds number, power (one row per flow).
 * opts = { p, res } = the page's settings and its GroundSim.run result (SI); default = GroundSim.defaultParams(). IP as displayed, SI with opts.units. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('../ground-sim.js') : root.GroundSim;
  const X = node ? require('./exports.js') : root.Engine.exports;
  factory(S, X);
})(typeof self !== 'undefined' ? self : this, function (S, X) {
  'use strict';
  const U = S.U;
  const runOf = (o) => (o && o.res) || S.run(Object.assign(S.defaultParams(), (o && o.p) || {}));
  const T = (name, get) => X.col(name, 'degC', get, 'degF', U.F);
  const kw = (name, get) => X.col(name, 'kW', get);

  function build(o) {
    const r = runOf(o), p = r.p;
    const cols = [
      T('Undisturbed ground', () => p.tgC), T('Borehole wall (month average)', (m) => m.tb),
      X.col('Heat to the ground, per bore length', 'W/m', (m) => m.q, 'Btu/h/ft', U.btuhFt),
      T('Coldest water, heating peak', (m) => (m.heat ? m.heat.lwt : NaN)), T('Water back to heat pump, heating peak', (m) => (m.heat ? m.heat.ewt : NaN)),
      T('Hottest water, cooling peak', (m) => (m.cool ? m.cool.lwt : NaN)), T('Water back to heat pump, cooling peak', (m) => (m.cool ? m.cool.ewt : NaN)),
    ];
    return { rows: X.table(r.months, cols, Object.assign({}, o, { first: { name: 'Years into the run [year]', get: (m) => X.num(Math.round(m.yr * 12) / 12) } })) };
  }

  function sweep(o) {
    const r = runOf(o), sw = r.sweep, heat = r.p.mode === 'heating', sign = heat ? 1 : -1;
    const cols = [
      kw('Heat moved at the design inlet temperature', (s) => (sign * s.QA) / 1000), T('Water back to heat pump', (s) => s.ewtB), T(heat ? 'Water into field (coldest)' : 'Water into field (hottest)', (s) => s.lwtB),
      X.col('Borehole resistance R_b', 'm.K/W', (s) => s.Rb, 'h.ft.degF/Btu', U.rIP), X.col('Borehole resistance R_b* (with leg-to-leg leak)', 'm.K/W', (s) => s.RbStar, 'h.ft.degF/Btu', U.rIP),
      X.col('Reynolds number', 'Re', (s) => s.Re), X.col('Flow regime', 'text', (s) => s.regime),
      kw('Total power (heat pump + pump)', (s) => s.totalB / 1000), kw('Compressor power', (s) => s.compB / 1000), kw('Pump power', (s) => s.pumpB / 1000),
      X.col('Heat moved per watt of pumping', 'W/W', (s) => s.perPumpW), X.col('Lowest total power', 'flag', (s) => (s === r.best ? 1 : 0)),
    ];
    const sys = o && o.units === 'SI';
    return { part: 'sweep', rows: X.table(sw, cols, Object.assign({}, o, { first: { name: `Flow per bore [${sys ? 'L/s' : 'gpm'}]`, get: (s) => X.num(sys ? s.gpm / 15.85032 : s.gpm) } })) };
  }

  X.register('ground', { build, sweep });
});
