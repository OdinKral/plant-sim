/* engine/export-chiller.js: CSV for the Chiller plant screen (Engine.exports 'chiller'). The screen shows ONE operating hour, so
 *   build  = that hour: one row with every tile's number (plus a "Point" first column),
 *   sweep  = the plant's power split and kW/ton against campus load (the charts' load sweep, 40 rows),
 *   curves = one chiller's kW/ton against its load at several condenser temperatures,
 *   wetbulb = plant kW/ton against outdoor wet bulb at this load, lift = COP against refrigerant lift (real and Carnot).
 * opts.cfg = the screen's settings (what it passes to plantHour); default = Engine.chiller.DEFAULTS. IP as displayed, SI with opts.units. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { chiller: require('./chiller.js'), contract: require('./contract.js'), exports: require('./exports.js') } : root.Engine;
  factory(E);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const C = E.chiller, U = E.contract.U, X = E.exports;
  const cfgOf = (o) => Object.assign({}, C.DEFAULTS, (o && o.cfg) || {});
  const T = (name, get) => X.col(name, 'degC', get, 'degF', U.F), D = (name, get) => X.col(name, 'ddegC', get, 'ddegF', U.dF);
  const kw = (name, get) => X.col(name, 'kW', get), ton = (name, get) => X.col(name, 'kW', get, 'ton', U.tons);

  function build(o) {
    const r = C.plantHour(cfgOf(o)), u = r.unit;
    const cols = [
      ton('Load asked', (q) => q.loadKW), ton('Load delivered', (q) => q.delivered), ton('Load not met', (q) => q.unmetKW),
      X.col('Chillers running', 'count', (q) => q.n), X.col('Chillers needed for load', 'count', (q) => q.nLoad), X.col('Chillers needed for flow', 'count', (q) => q.nFlow),
      kw('Plant power', (q) => q.totalKW), kw('Chiller power', (q) => q.chillerKW), kw('Tower fan power', (q) => q.fansKW), kw('Pump power', (q) => q.pumpsKW),
      X.col('Plant efficiency', 'kW/ton', (q) => q.plantKwPerTon), X.col('Chiller efficiency', 'kW/ton', (q) => q.chillerKwPerTon),
      X.col('Chiller COP', 'COP', (q) => (u ? u.efficiency : NaN)),
      X.col('Load on each chiller', '%', (q) => (u ? 100 * u.plr : NaN)),
      T('Condenser entering temperature', (q) => q.ecwt), T('Supply to buildings', (q) => q.tSupply), T('Return from buildings', (q) => q.tRet),
      D('Chiller delta T', (q) => q.tEnt - q.cfg.chwsC),
      D('Refrigerant lift', (q) => (u ? u.liftK : NaN)),
      ton('Free cooling', (q) => q.econ.kw),
    ];
    return { rows: X.table([r], cols, Object.assign({}, o, { first: { name: 'Point', get: () => 'this hour' } })) };
  }

  function sweep(o) {
    const c = cfgOf(o), s = C.loadSweep(c);
    const cols = [
      kw('Total power', (q) => q.totalKW), kw('Chiller power', (q) => q.chillerKW), kw('Tower fan power', (q) => q.fansKW), kw('Pump power', (q) => q.pumpsKW),
      X.col('Plant efficiency', 'kW/ton', (q) => q.plantKwPerTon), X.col('Chiller efficiency', 'kW/ton', (q) => q.chillerKwPerTon), X.col('Chillers running', 'count', (q) => q.n),
    ];
    const sys = o && o.units === 'SI';
    return { part: 'sweep', rows: X.table(s.rs, cols, Object.assign({}, o, { first: { name: sys ? 'Campus load [kW]' : 'Campus load [ton]', get: (q, i) => (sys ? s.x[i] * 3.516853 : s.x[i]) } })) };
  }

  function curves(o) {
    const c = cfgOf(o), air = C.SETS[c.type] && C.SETS[c.type].condenser !== 'water';
    const condF = air ? [55, 65, 80, 95] : [65, 75, 85];
    const cs = C.curveSweep(c, condF.map(U.C));
    const cols = cs.series.map((sr, k) => X.col(`${condF[k]} F ${air ? 'air' : 'condenser water'}`, 'kW/ton', (f, i) => sr.data[i]));
    return { part: 'curves', rows: X.table(cs.x, cols, Object.assign({}, o, { first: { name: 'Load on the chiller [%]', get: (f) => X.num(100 * f) } })) };
  }

  function wetbulb(o) {
    const c = cfgOf(o), w = C.wbSweep(c), sys = o && o.units === 'SI';
    const cols = [X.col('Plant efficiency', 'kW/ton', (q) => q.plantKwPerTon), kw('Plant power', (q) => q.totalKW), kw('Chiller power', (q) => q.chillerKW),
      kw('Tower fan power', (q) => q.fansKW), kw('Pump power', (q) => q.pumpsKW), T('Condenser entering temperature', (q) => q.ecwt)];
    return { part: 'wetbulb', rows: X.table(w.rs, cols, Object.assign({}, o, { first: { name: sys ? 'Outdoor wet bulb [degC]' : 'Outdoor wet bulb [degF]', get: (q, i) => X.num(sys ? (w.x[i] - 32) / 1.8 : w.x[i]) } })) };
  }

  function lift(o) {
    const c = cfgOf(o), l = C.liftSweep(c), sys = o && o.units === 'SI';
    const cols = [X.col('COP at full load', 'COP', (q, i) => l.full[i].efficiency), X.col('Carnot COP at full load', 'COP', (q, i) => l.full[i].copCarnot),
      X.col('COP at half load', 'COP', (q, i) => l.half[i].efficiency), X.col('Carnot COP at half load', 'COP', (q, i) => l.half[i].copCarnot)];
    return { part: 'lift', rows: X.table(l.full, cols, Object.assign({}, o, { first: { name: sys ? 'Refrigerant lift [ddegC]' : 'Refrigerant lift [ddegF]', get: (q) => X.num(sys ? q.liftK : U.dF(q.liftK)) } })) };
  }

  X.register('chiller', { build, sweep, curves, wetbulb, lift });
});
