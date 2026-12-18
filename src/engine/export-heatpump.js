/* engine/export-heatpump.js: CSV for the Heat pump screen (Engine.exports 'heatpump').
 *   build   = the design day the screen draws: 24 hourly rows (outdoor air, hot-water supply, building load, heat pump and backup heat, electric, COP, defrost),
 *   sweep   = COP against outdoor air (air source) or source water (water source) at half load and three water temperatures, with both Carnot limits,
 *   balance = heat pump capacity against the building's load across outdoor air, and who carries it (the balance-point picture).
 * opts = { p, spec, dayRows, srcC, srcHeat } = what the page holds (p = its settings in SI); every part defaults to the screen's own defaults. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const E = node ? { heatpump: require('./heatpump.js'), contract: require('./contract.js'), exports: require('./exports.js') } : root.Engine;
  factory(E);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const H = E.heatpump, U = E.contract.U, X = E.exports, CP = H.CP_WATER;
  const DEFAULT_P = { source: 'air', mode: 'heat', climate: 'standard', nominalKW: 100, minSpeed: 0.3, maxLwtC: 60, oatC: 0, rh: 0.8, lwtC: 45, chwC: 7, srcC: 10, loadKW: 60,
    designKW: 150, designOatC: -23, balanceC: 16, resetOn: 'on', hotC: 45, mildC: 32, dayMinC: -15, dayMaxC: -5 };
  const pOf = (o) => Object.assign({}, DEFAULT_P, (o && o.p) || {});
  function specOf(o, p) {
    if (o && o.spec) return o.spec;
    const s = H.defaultSpec(p.source === 'air' ? 'air' : 'water');
    s.nominalKW = p.nominalKW; s.minSpeed = p.minSpeed; s.maxLwtC = p.maxLwtC;
    if (p.climate === 'cold') { s.boost = 1.3; s.minOatC = -30; s.prMax = 12; }
    return s;
  }
  const resetCfg = (p) => ({ on: p.resetOn === 'on', hotC: p.hotC, mildC: p.mildC, coldOatC: p.designOatC, warmOatC: p.balanceC });
  const building = (p, srcC) => ({ designKW: p.designKW, designOatC: p.designOatC, balanceC: p.balanceC, sourceC: srcC });
  const srcHeatOf = (o, p) => (o && o.srcHeat !== undefined ? o.srcHeat : p.srcC);
  const T = (name, get) => X.col(name, 'degC', get, 'degF', U.F);
  const kw = (name, get) => X.col(name, 'kW', get);
  const range = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

  function build(o) {
    const p = pOf(o), spec = specOf(o, p);
    const rows = (o && o.dayRows) || H.day(spec, { minC: p.dayMinC, maxC: p.dayMaxC, rh: p.rh, building: building(p, srcHeatOf(o, p)), reset: resetCfg(p), sourceC: srcHeatOf(o, p) });
    const cols = [
      T('Outdoor air', (r) => r.oatC), T('Hot-water supply', (r) => r.lwtC), kw('Building heat needed', (r) => r.loadKW), kw('Heat pump heat', (r) => r.hpKW),
      kw('Backup heat', (r) => r.backupKW), kw('Heat pump electric', (r) => r.elecKW), X.col('Heat pump COP', 'COP', (r) => r.cop),
      X.col('System COP (backup at 1)', 'COP', (r) => (r.loadKW > 0 ? r.loadKW / (r.elecKW + r.backupKW) : NaN)), X.col('Defrost', 'on/off', (r) => !!r.defrost),
    ];
    // the design day is not a calendar day: hour 0 of the contract year stands in (the trend export does the same)
    return { rows: X.table(rows, cols, Object.assign({}, o, { hourOf: (r) => r.hour })) };
  }

  function sweep(o) {
    const p = pOf(o), spec = specOf(o, p), heat = p.mode === 'heat', air = spec.source === 'air', sys = o && o.units === 'SI';
    const flow = spec.nominalKW / (CP * spec.designDeltaT), half = spec.nominalKW * 0.5;
    const xsF = air ? (heat ? range(-20, 65, 86) : range(60, 115, 56)) : range(20, 90, 71);
    const at = (srcC, lwtC) => H.simulate(spec, heat
      ? { mode: 'heat', loadKW: half, oatC: srcC, rh: p.rh, flowKgS: flow, leavingSetpointC: lwtC, enteringWaterC: lwtC - spec.designDeltaT, sourceEnteringC: srcC }
      : { mode: 'cool', loadKW: half, oatC: srcC, rh: p.rh, flowKgS: flow, leavingSetpointC: lwtC, enteringWaterC: lwtC + spec.designDeltaT, sourceEnteringC: srcC });
    const lwtsF = heat ? [35, 45, 55] : [41, 45, 50];
    const curLwt = heat ? p.lwtC : p.chwC;
    const runs = lwtsF.map((f) => xsF.map((x) => at(U.C(x), U.C(f))));
    const now = xsF.map((x) => at(U.C(x), curLwt));
    const cols = lwtsF.map((f, k) => X.col(`COP at half load, water ${f} F`, 'COP', (x, i) => (runs[k][i].outputKW > 0 ? runs[k][i].efficiency : NaN)));
    cols.push(X.col('Carnot COP, water temperatures', 'COP', (x, i) => (now[i].outputKW > 0 ? now[i].detail.carnotWater : NaN)));
    cols.push(X.col('Carnot COP, refrigerant temperatures', 'COP', (x, i) => (now[i].detail.at ? now[i].detail.at.copCarnotRef : NaN)));
    cols.push(X.col('Real COP at the current water temperature, half load', 'COP', (x, i) => (now[i].outputKW > 0 ? now[i].efficiency : NaN)));
    const label = air ? 'Outdoor air' : 'Source water entering';
    return { part: 'sweep', rows: X.table(xsF, cols, Object.assign({}, o, { first: { name: `${label} [${sys ? 'degC' : 'degF'}]`, get: (x) => X.num(sys ? (x - 32) / 1.8 : x) } })) };
  }

  function balance(o) {
    const p = pOf(o), spec = specOf(o, p), sys = o && o.units === 'SI', rc = resetCfg(p), src = srcHeatOf(o, p);
    const fx = range(-25, 70, 96), cx = fx.map(U.C);
    const cap = cx.map((t) => { const l = H.resetLwt(t, rc); return H.capacityKW(spec, { mode: 'heat', oatC: t, rh: p.rh, leavingSetpointC: l, enteringWaterC: l - spec.designDeltaT, sourceEnteringC: src }); });
    const load = cx.map((t) => H.loadLine(t, building(p, src)));
    const cols = [kw('Heat pump can give', (x, i) => cap[i]), kw('Building needs', (x, i) => load[i]), kw('Heat pump carries', (x, i) => Math.min(cap[i], load[i])),
      kw('Backup carries', (x, i) => Math.max(0, load[i] - cap[i]))];
    return { part: 'balance', rows: X.table(fx, cols, Object.assign({}, o, { first: { name: `Outdoor air [${sys ? 'degC' : 'degF'}]`, get: (x) => X.num(sys ? (x - 32) / 1.8 : x) } })) };
  }

  X.register('heatpump', { build, sweep, balance });
});
