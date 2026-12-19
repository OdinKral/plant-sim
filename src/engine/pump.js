/* engine/pump.js: a variable-speed water pump on a system curve, wire to water.
 *
 *   flow q (share of design) ─► system curve h = f + (1 − f)·q²  (f = the share of design head the DP setpoint holds at no flow)
 *     ─► pump speed n from the pump's own curve h = r·n² − (r − 1)·q²   (r = shut-off head ÷ design head)
 *     ─► where the pump runs on its curve, x = q / n (1 = best efficiency point) ─► pump efficiency (a hill around x = 1)
 *     ─► shaft power ─► motor load ─► motor and drive efficiency (losses = a fixed part + a part that grows with load²)
 *     ─► electric power.
 *
 * What it teaches (docs/help/why.md, lesson 1 and 2):
 *   - with f = 0 (system curve through zero) power falls with the cube of flow, and the pump stays at its best point;
 *   - with a DP setpoint (f > 0) the head cannot fall to zero, so power falls much less than the cube law says,
 *     and the pump slides back on its curve, away from its best point, so its efficiency drops too;
 *   - motors and drives lose a fixed slice even when lightly loaded, so at low flow wire-to-water efficiency falls again.
 *
 * Sources, cited by title and page only (our own words, no book text): ASHRAE Handbook, HVAC Systems and Equipment 2012
 * (I-P), ch. 44 Centrifugal Pumps, p. 44.9 (with a variable-speed drive, the operating point follows the system curve; pump
 * efficiency curves); Honeywell, Engineering Manual of Automatic Control (2003), p. 344 (power falls with the cube of speed:
 * 80 % flow, about half the power). The motor and drive part-load shape is our own "typical" assumption, not from a book.
 *
 * Pure functions, no DOM, SI. Browser: window.Engine.pump. Node: module.exports. Everything is invented.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.pump = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const G = 9.80665;

  const DEFAULTS = {
    dpFloorFrac: 0.35, // share of design head the differential-pressure setpoint holds at no flow (as engine/chiller.js)
    shutoffRatio: 1.2, // pump curve: head at no flow ÷ design head
    etaPeak: 0.72, // pump (hydraulic) efficiency at its best point; with the motor and drive below, 0.65 wire to water at design
    etaWidth: 1.0, // efficiency hill η_peak·(1 − ((x − 1)/w)²); w = 1 is η_peak·x(2 − x): zero at no flow, yet shut-off power stays finite
    etaMin: 0.005,
    motor: { etaFull: 0.93, fixedShare: 0.35 }, // at full load 7 % lost; 35 % of that loss is iron + friction (does not fall with load)
    vfd: { etaFull: 0.97, fixedShare: 0.5 },
    curves: true, // false: constant efficiency (the old way: wire-to-water 0.65 everywhere)
    constEta: 0.65,
  };
  const opt = (o) => Object.assign({}, DEFAULTS, o || {});

  /** Head as a share of design head at flow share q, on a system curve held up by a DP setpoint f. */
  const systemHead = (q, f) => f + (1 - f) * q * q;
  /** Speed (share of full) at which a pump with shut-off ratio r makes head share h at flow share q. */
  const speedFor = (q, h, r) => Math.sqrt(Math.max(0, (h + (r - 1) * q * q) / r));
  /** Pump efficiency at flow share q and speed n: affinity laws move the best point to q = n. */
  function pumpEff(q, n, o) {
    const p = opt(o);
    const x = n > 0 ? q / n : 0;
    return Math.max(p.etaMin, p.etaPeak * (1 - Math.pow((x - 1) / p.etaWidth, 2)));
  }
  /** Motor or drive efficiency at load L (output ÷ rated output): losses = a + b·L², with a + b = 1/η_full − 1. */
  function lossEff(L, m) {
    if (!(L > 0)) return 0;
    const tot = 1 / m.etaFull - 1, a = m.fixedShare * tot, b = tot - a;
    return L / (L + a + b * L * L);
  }

  /**
   * One operating point in shares of design. Returns head, speed, every efficiency, and wire power as a share of the
   * design wire power (wireFrac), so P_wire = wireFrac × P_wire,design. With o.curves = false, efficiency is constant.
   */
  function point(q, o) {
    const p = opt(o);
    const f = p.dpFloorFrac;
    if (!(q > 0)) return { q: 0, h: f, n: 0, etaPump: 0, etaMotor: 0, etaVfd: 0, etaWire: 0, motorLoad: 0, hydFrac: 0, wireFrac: 0 };
    const h = systemHead(q, f), n = speedFor(q, h, p.shutoffRatio);
    const hydFrac = q * h; // hydraulic power ÷ design hydraulic power
    if (!p.curves) return { q, h, n, etaPump: p.constEta, etaMotor: 1, etaVfd: 1, etaWire: p.constEta, motorLoad: hydFrac, hydFrac, wireFrac: hydFrac };
    const etaPump = pumpEff(q, n, p);
    const motorLoad = hydFrac * p.etaPeak / etaPump; // shaft power ÷ design shaft power (the motor is sized to the design point)
    const etaMotor = lossEff(motorLoad, p.motor);
    const etaVfd = lossEff(motorLoad / etaMotor * p.motor.etaFull, p.vfd); // drive load ≈ motor input ÷ design motor input
    const etaWire = etaPump * etaMotor * etaVfd;
    const etaWireD = p.etaPeak * p.motor.etaFull * p.vfd.etaFull;
    return { q, h, n, etaPump, etaMotor, etaVfd, etaWire, motorLoad, hydFrac, wireFrac: hydFrac * etaWireD / etaWire };
  }
  /** Electric kW for a loop moving kgS, designed for designKgS at designHeadM. */
  function wireKW(kgS, designKgS, designHeadM, o) {
    if (!(kgS > 0) || !(designKgS > 0)) return 0;
    const p = opt(o);
    const r = point(kgS / designKgS, p);
    return (kgS * G * designHeadM * r.h) / 1000 / r.etaWire;
  }
  /** Design wire-to-water efficiency (pump × motor × drive at the design point). */
  const designEta = (o) => { const p = opt(o); return p.curves ? p.etaPeak * p.motor.etaFull * p.vfd.etaFull : p.constEta; };

  /** For the lesson chart: power share vs flow share for the cube law, the DP-floor system curve, and the full wire-to-water chain. */
  function sweep(o) {
    const p = opt(o);
    const x = [];
    for (let i = 0; i <= 40; i++) x.push(+(0.1 + 0.9 * i / 40).toFixed(4));
    const cube = x.map((q) => q * q * q);
    const floor = x.map((q) => point(q, Object.assign({}, p, { curves: false })).wireFrac);
    const pts = x.map((q) => point(q, p));
    return { x, cube, floor, wire: pts.map((r) => r.wireFrac), etaWire: pts.map((r) => r.etaWire), etaPump: pts.map((r) => r.etaPump), pts };
  }

  return { DEFAULTS, G, systemHead, speedFor, pumpEff, lossEff, point, wireKW, designEta, sweep };
});
