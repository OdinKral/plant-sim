/* engine/thermostat.js: one room, one cooling unit, one thermostat, minute by minute ("the thermostat placebo").
 *
 * Question it answers: does setting the thermostat to 60 °F cool a hot room to 72 °F faster than setting it to 72 °F?
 * For single-stage equipment, no: the unit is on or off, and "on" is the same capacity at any setpoint below the room.
 * A lower setpoint only keeps it on longer (the room goes past 72, the meter keeps counting).
 * Honest exceptions are modelled too: a two-stage unit runs its high stage only while the room is well above the setpoint,
 * and a variable-speed unit turns down as the room nears the setpoint, so for THOSE a far-away setpoint can hold full
 * capacity a little longer near the end. Neither is ever faster than full capacity.
 *
 * Room: one lumped node, capacity C (air + furnishings + the inner skin of the walls that swings within an hour),
 *   conductance UA to outdoors (envelope + infiltration), steady internal + solar gain G. Outdoors holds still.
 *     C · dT/dt = UA · (Tout − T) + G − Q_cool
 *   Stepped each minute with the exact exponential solution for the step (stable at any step), Q held over the step.
 * Equipment (sensible capacity Q_max, electric input from a COP plus the blower):
 *   single:    on at full capacity when T > sp + diff/2, off when T < sp − diff/2 (a classic thermostat differential).
 *   twostage:  low stage (lowFrac of Q_max) while on; high stage while T − sp > stage2K (thermostat stage-2 offset).
 *   variable:  capacity fraction from a PI loop on the room error, clamp(gain · (T − sp) + I, minFrac, 1), with
 *              anti-windup; below minFrac it cycles at minFrac like single-stage. (P alone settles short of the setpoint.)
 *              Part-load COP rises as speed falls: COP = COP_rated · (1 + plBoost · (1 − frac)) (a plain stand-in
 *              for an inverter's part-load curve; documented as such, not a maker's curve).
 *   Capacity does not change with room temperature here. In real coils sensible capacity drops a little as the return air
 *   gets colder, which makes a 60 °F setpoint slightly WORSE, never better; leaving it out favours the placebo.
 * Everything is invented: no real house, unit or maker's data. Units SI inside, °F only at the edge (U.F / U.C).
 * Browser: window.Engine.thermostat. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const K = node ? require('./contract.js') : root.Engine.contract;
  const api = factory(K);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.thermostat = api; }
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';
  const U = K.U;

  // A made-up 2,000 ft² house on a hot afternoon, with a 3-ton (10.5 kW) unit. All values invented.
  const DEFAULTS = {
    room: { capKJperK: 4000, uaWperK: 250, gainKW: 1.0 },
    outdoorC: U.C(92),
    startC: U.C(82),
    minutes: 240,
    stepS: 60,
    equip: {
      capKW: 10.5, copRated: 3.5, blowerKW: 0.4,
      diffK: 1.0 / 1.8, // 1 °F thermostat differential (on at sp + 0.5 °F, off at sp − 0.5 °F)
      lowFrac: 0.65, stage2K: 2 / 1.8, // two-stage: low ≈ 65 % (Carrier's table); stage 2 above 2 °F of error
      minFrac: 0.3, gainPerK: 0.5, plBoost: 0.3, // variable speed: 30-100 % (Carrier's table), 50 %/K of error
      intPerKs: 0.5 / 1800, // variable speed integral: another 50 %/K of error every 30 minutes (removes droop)
    },
  };

  const KINDS = ['single', 'twostage', 'variable'];

  function merge(a, b) {
    const o = Object.assign({}, a);
    for (const k of Object.keys(b || {})) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] || {}, b[k]) : b[k];
    return o;
  }

  // Capacity fraction the unit runs at for this minute, given room T, setpoint, whether it ran last minute, and (variable
  // speed only) the integral term I carried between minutes. Returns { frac, I }.
  function demand(kind, e, T, sp, wasOn, I, dtS) {
    const err = T - sp;
    const half = e.diffK / 2;
    const onOff = wasOn ? err > -half : err > half; // the differential: same rule for every kind's "is it on at all"
    if (kind === 'single') return { frac: onOff ? 1 : 0, I: 0 };
    if (kind === 'twostage') return { frac: onOff ? (err > e.stage2K ? 1 : e.lowFrac) : 0, I: 0 };
    if (kind === 'variable') {
      // PI: proportional on the error plus an integral that removes the offset a P-only loop leaves (droop).
      // Anti-windup: the integral only moves while the output is not pinned against a limit it pushes into.
      const p = e.gainPerK * err;
      const raw = p + (I || 0);
      let nextI = I || 0;
      const pinnedHigh = raw >= 1 && err > 0, pinnedLow = raw <= 0 && err < 0;
      if (!pinnedHigh && !pinnedLow) nextI = Math.min(1, Math.max(0, nextI + e.intPerKs * err * dtS));
      const want = Math.min(1, Math.max(0, p + nextI));
      if (want >= e.minFrac) return { frac: want, I: nextI };
      return { frac: onOff ? e.minFrac : 0, I: nextI }; // below minimum speed it cycles at minimum
    }
    throw new Error(`unknown equipment kind: ${kind}`);
  }

  function electricKW(kind, e, frac) {
    if (frac <= 0) return 0;
    const cop = kind === 'variable' ? e.copRated * (1 + e.plBoost * (1 - frac)) : e.copRated;
    return (e.capKW * frac) / cop + e.blowerKW * (kind === 'variable' ? frac : 1);
  }

  /** Run one room. opts: { kind, setpointF, room, outdoorC, startC, minutes, stepS, equip }.
   *  Returns { kind, setpointF, series: [{ min, tF, frac, kW }], summary }. */
  function run(opts) {
    const o = merge(DEFAULTS, opts || {});
    const kind = o.kind || 'single';
    if (!KINDS.includes(kind)) throw new Error(`unknown equipment kind: ${kind}`);
    const sp = U.C(o.setpointF);
    const e = o.equip, r = o.room;
    const C = r.capKJperK * 1000, UA = r.uaWperK, G = r.gainKW * 1000;
    const dt = o.stepS, steps = Math.round((o.minutes * 60) / dt);
    const decay = Math.exp((-UA * dt) / C);
    let T = o.startC, wasOn = false, I = 0, kWh = 0, runMin = 0, reachedMin = null;
    const target = U.C(72); // the comfort line everyone actually wants
    const series = [{ min: 0, tF: U.F(T), frac: 0, kW: 0 }];
    let minF = U.F(T);
    for (let i = 1; i <= steps; i++) {
      const d = demand(kind, e, T, sp, wasOn, I, dt);
      const frac = d.frac;
      I = d.I;
      wasOn = frac > 0;
      const Q = e.capKW * 1000 * frac;
      const Teq = o.outdoorC + (G - Q) / UA; // where the room would settle if this minute lasted forever
      T = Teq + (T - Teq) * decay;
      const kW = electricKW(kind, e, frac);
      kWh += (kW * dt) / 3600;
      if (frac > 0) runMin += dt / 60;
      const min = (i * dt) / 60;
      const tF = U.F(T);
      if (reachedMin === null && T <= target + 1e-9) reachedMin = min;
      if (tF < minF) minF = tF;
      series.push({ min, tF, frac, kW });
    }
    return {
      kind, setpointF: o.setpointF, series,
      summary: { minutesTo72: reachedMin, kWh, runMinutes: runMin, lowestF: minF, endF: U.F(T) },
    };
  }

  /** Two (or more) identical rooms, same start, different setpoints. Returns runs in the order given. */
  function race(opts) {
    const o = opts || {};
    return (o.setpointsF || [72, 60]).map((s) => run(Object.assign({}, o, { setpointF: s })));
  }

  return { DEFAULTS, KINDS, run, race, demand, electricKW };
});
