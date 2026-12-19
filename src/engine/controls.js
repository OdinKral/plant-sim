/* engine/controls.js: the operator's side of the campus sim. Schedules, setpoints, resets, PI loops and a priority array,
 * all as pure functions over the `controls` block of src/config.js. Everything here is invented and "typical", not any
 * real site's sequence.
 *
 * Schedules (BAS style): each building has a week (Mon..Sun) of blocks [startH, endH, mode], mode 'occ' | 'standby';
 *   anything not covered is 'unocc'. Campus holidays (month/day) replace the day with unoccupied unless the building
 *   ignores holidays; a building exception for a date replaces that day's blocks. Hours are decimal (7.5 = 07:30).
 * Setpoints: heat/cool per mode (occupied, standby, unoccupied = night setback / setup), with a minimum dead band.
 * Optimal start: first-order recovery. With full heat the zone heads for T_eq = T_out + f·(T_design_in − T_design_out)
 *   (f = plant oversize), so the time to climb from T0 to the setpoint is t = τ·ln((T_eq − T0)/(T_eq − T_sp)).
 *   τ starts from the building's own time constant (engine/loads.js derive().tauH) and is learned after each recovery:
 *   τ_obs = t_actual / ln(...), τ ← τ + α(τ_obs − τ). This is the simple exponential form; adaptive optimal start in
 *   practice (e.g. Seem, Armstrong & Hancock, ASHRAE Trans. 1989) fits a few more terms. Cooling is the mirror image.
 * Resets: two-point lines, flat outside the points (OAT → hot water supply; OAT → chilled water supply). Discharge-air
 *   temperature and duct static pressure use trim and respond, ASHRAE Guideline 36 style (typical defaults, not copied
 *   from any site): each period, R = requests − ignored; R ≤ 0 → trim; R > 0 → respond by R·res, capped at resMax.
 * Loops: PI with output clamp and anti-windup (conditional integration), run against a first-order-plus-dead-time
 *   process so a step response shows stable vs hunting. Suggested gains: SIMC rule (Skogestad, J. Process Control 2003):
 *   Kc = τ / (K(τc + θ)), Ti = min(τ, 4(τc + θ)), τc = θ.
 * Priority: a 16-level array like BACnet's (1 = highest). The schedule writes at 16, an operator override at 8; the
 *   lowest occupied slot wins; empty → relinquish default. "Who is in control" names the winner.
 * Units SI (°C, Pa, s, h). Browser: window.Engine.controls. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const api = factory(CFG);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.controls = api; }
})(typeof self !== 'undefined' ? self : this, function (CFG) {
  'use strict';
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MODES = ['occ', 'standby', 'unocc'];
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const PRIORITY_NAMES = { 1: 'manual life safety', 2: 'automatic life safety', 5: 'critical equipment', 6: 'minimum on/off',
    8: 'manual operator', 10: 'demand limiting', 16: 'schedule' };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const doyOf = (month, day) => { let d = day; for (let m = 0; m < month - 1; m++) d += MONTH_DAYS[m]; return d; };
  // Year 2029 like the trend clock: Jan 1 is a Monday, so dow = (doy − 1) mod 7 with 0 = Monday.
  const dowOf = (month, day) => (doyOf(month, day) - 1) % 7;
  const dateOf = (doy) => { let d = ((doy - 1) % 365 + 365) % 365 + 1; for (let m = 0; m < 12; m++) { if (d <= MONTH_DAYS[m]) return { month: m + 1, day: d }; d -= MONTH_DAYS[m]; } return { month: 12, day: 31 }; };
  const hhmm = (h) => { const m = Math.round(h * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

  // ------------------------------------------------------------ config access
  /** The controls block, a building's merged view (defaults + its own), and the list of building ids. */
  function cfgOf(cfg) { return (cfg || CFG).controls; }
  function buildingCtl(ctl, id) {
    const own = (ctl.buildings && ctl.buildings[id]) || {};
    return {
      id,
      week: own.week || ctl.defaultWeek,
      exceptions: own.exceptions || [],
      ignoreHolidays: !!own.ignoreHolidays,
      setpoints: Object.assign({}, ctl.setpoints, own.setpoints || {}),
      optimalStart: Object.assign({}, ctl.optimalStart, own.optimalStart || {}),
      overrides: own.overrides || [],
    };
  }

  // ------------------------------------------------------------ schedules
  /** Blocks for one calendar day and why: building exception > campus holiday > the week. */
  function dayBlocks(bc, holidays, month, day) {
    const ex = bc.exceptions.find((e) => e.month === month && e.day === day);
    if (ex) return { blocks: ex.blocks || [], source: 'exception: ' + (ex.name || 'one day') };
    if (!bc.ignoreHolidays) {
      const hol = (holidays || []).find((x) => x.month === month && x.day === day);
      if (hol) return { blocks: hol.blocks || [], source: 'holiday: ' + hol.name };
    }
    return { blocks: bc.week[dowOf(month, day)] || [], source: 'week: ' + DAYS[dowOf(month, day)] };
  }
  /** Mode at decimal hour h (0-24) of a date. Later blocks win where blocks overlap. */
  function modeAt(bc, holidays, month, day, h) {
    const { blocks, source } = dayBlocks(bc, holidays, month, day);
    let mode = 'unocc';
    for (const [s, e, m] of blocks) if (h >= s && h < e) mode = m;
    return { mode, source };
  }
  /** Hours until the next 'occ' start, searching forward up to `within` hours in 15-minute steps (null if none). */
  function hoursToOccupied(bc, holidays, month, day, h, within) {
    let doy = doyOf(month, day);
    for (let t = 0; t <= within; t += 0.25) {
      let hh = h + t, d = doy;
      while (hh >= 24) { hh -= 24; d += 1; }
      const dt = dateOf(d);
      if (modeAt(bc, holidays, dt.month, dt.day, hh).mode === 'occ') return t;
    }
    return null;
  }
  /** Sanity of a week: blocks inside 0-24, start < end, a known mode. Returns a list of problems. */
  function checkWeek(week) {
    const out = [];
    if (!Array.isArray(week) || week.length !== 7) return ['a week needs 7 days'];
    week.forEach((day, i) => (day || []).forEach(([s, e, m], j) => {
      if (!(s >= 0 && e <= 24 && s < e)) out.push(`${DAYS[i]} block ${j + 1}: ${s}-${e} is not inside 0-24 with start before end`);
      if (!MODES.includes(m)) out.push(`${DAYS[i]} block ${j + 1}: unknown mode ${m}`);
    }));
    return out;
  }

  // ------------------------------------------------------------ setpoints
  /** Heat and cool setpoints for a mode, with the dead band forced open (cool pushed up if needed). */
  function setpointsFor(sp, mode) {
    const key = mode === 'occ' ? 'occ' : mode === 'standby' ? 'stby' : 'unocc';
    const heat = sp[key + 'HeatC'];
    let cool = sp[key + 'CoolC'];
    const db = sp.deadbandMinK || 0;
    const fixed = cool - heat < db;
    if (fixed) cool = heat + db;
    return { heatC: heat, coolC: cool, deadbandFixed: fixed };
  }
  function checkSetpoints(sp) {
    const out = [];
    for (const k of ['occ', 'stby', 'unocc']) {
      if (sp[k + 'CoolC'] - sp[k + 'HeatC'] < (sp.deadbandMinK || 0)) out.push(`${k}: cooling ${sp[k + 'CoolC']} is less than ${sp.deadbandMinK} K above heating ${sp[k + 'HeatC']}`);
    }
    if (sp.unoccHeatC > sp.occHeatC) out.push('night setback heating is above occupied heating');
    if (sp.unoccCoolC < sp.occCoolC) out.push('night setup cooling is below occupied cooling');
    return out;
  }

  // ------------------------------------------------------------ priority array
  /** entries: [{ level 1-16, value, who }]. Lowest level wins; none → relinquish default. */
  function priority(entries, relinquish) {
    const live = (entries || []).filter((e) => e && e.value !== null && e.value !== undefined && e.level >= 1 && e.level <= 16);
    if (!live.length) return { value: relinquish, level: null, who: 'relinquish default' };
    const w = live.reduce((a, b) => (b.level < a.level ? b : a));
    return { value: w.value, level: w.level, who: w.who || PRIORITY_NAMES[w.level] || 'priority ' + w.level };
  }
  /** The 16 slots as a table (null where empty), for display. */
  function priorityTable(entries) {
    const t = new Array(16).fill(null);
    for (const e of entries || []) if (e && e.level >= 1 && e.level <= 16) t[e.level - 1] = e;
    return t;
  }

  // ------------------------------------------------------------ optimal start
  /** Hours of full heating (or cooling) to bring the zone from t0C to tSpC. null when it can never get there. */
  function recoveryHours(o) {
    const reach = o.oversize * (o.designInC - o.designOutC); // K the plant can hold above outdoors at full output
    const heating = o.mode ? o.mode === 'heat' : o.tSpC > o.t0C;
    const teq = heating ? o.tOutC + reach : o.tOutC - reach * (o.coolFactor || 0.6);
    if (heating ? o.t0C >= o.tSpC : o.t0C <= o.tSpC) return 0;
    if (heating ? teq <= o.tSpC : teq >= o.tSpC) return null; // full output cannot hold the setpoint: never arrives
    const num = teq - o.t0C, den = teq - o.tSpC;
    return o.tauH * Math.log(num / den);
  }
  /** Learn τ from an observed recovery that took actualH hours. */
  function learnTau(tauH, o, actualH, alpha) {
    const reach = o.oversize * (o.designInC - o.designOutC);
    const heating = o.mode ? o.mode === 'heat' : o.tSpC > o.t0C;
    const teq = heating ? o.tOutC + reach : o.tOutC - reach * (o.coolFactor || 0.6);
    const l = Math.log((teq - o.t0C) / (teq - o.tSpC));
    if (!(l > 0) || !(actualH > 0)) return tauH;
    const obs = actualH / l;
    return tauH + (alpha === undefined ? 0.3 : alpha) * (obs - tauH);
  }

  // ------------------------------------------------------------ resets
  /** Two-point line { x1, y1, x2, y2 }, flat outside [min x, max x]. */
  function line(r, x) {
    if (r.x1 === r.x2) return r.y1;
    const f = clamp((x - r.x1) / (r.x2 - r.x1), 0, 1);
    return r.y1 + f * (r.y2 - r.y1);
  }
  /** One trim-and-respond period. p = { spMin, spMax, trim, res, resMax, ignore }; trim and res carry their own signs. */
  function trimRespond(sp, requests, p) {
    const R = requests - p.ignore;
    let d;
    if (R <= 0) d = p.trim;
    else { d = R * p.res; if (Math.abs(d) > Math.abs(p.resMax)) d = p.resMax; }
    return { sp: clamp(sp + d, Math.min(p.spMin, p.spMax), Math.max(p.spMin, p.spMax)), delta: d, R };
  }
  function trimRespondSeries(p, requestsList) {
    let sp = p.init;
    const out = [];
    for (const r of requestsList) { const s = trimRespond(sp, r, p); sp = s.sp; out.push({ requests: r, sp, delta: s.delta }); }
    return out;
  }

  // ------------------------------------------------------------ PI loops
  /** Step response of a PI loop on a first-order-plus-dead-time process.
   *  loop = { kp (%/unit), tiS, process: { K (unit/%), tauS, deadS }, outMin, outMax, bias }
   *  opts = { stepSize, seconds, dt, disturbAtS, disturb, antiWindup (default true), stuckS (the valve holds at the bias for this long, then frees) } → { t[], pv[], sp[], out[], metrics }
   *  Windup (Åström & Hägglund, Advanced PID Control, ISA 2006, §3.5 p. 76): when the actuator is at its limit the error
   *  keeps feeding the integral; once the process catches up the integral must unwind before the output leaves the limit,
   *  so the loop overshoots. Conditional integration (the default) stops integrating while pinned and pushing further. */
  function stepResponse(loop, opts) {
    const o = Object.assign({ stepSize: 1, seconds: 900, dt: 1 }, opts || {});
    const P = loop.process, n = Math.round(o.seconds / o.dt);
    const lo = loop.outMin === undefined ? 0 : loop.outMin, hi = loop.outMax === undefined ? 100 : loop.outMax;
    const bias = loop.bias === undefined ? 50 : loop.bias;
    const delay = Math.max(0, Math.round(P.deadS / o.dt));
    const buf = new Array(delay + 1).fill(bias); // output history for the dead time
    let y = P.K * bias, integ = 0; // start at steady state with the output at its bias
    const y0 = y, sp = y0 + o.stepSize;
    const a = Math.exp(-o.dt / P.tauS);
    const T = [], PV = [], SP = [], OUT = [];
    for (let i = 0; i <= n; i++) {
      const t = i * o.dt;
      const e = sp - y;
      let u = bias + loop.kp * e + integ;
      const sat = u > hi || u < lo;
      u = clamp(u, lo, hi);
      // conditional integration: stop integrating when the output is pinned and the error would push it further
      // o.antiWindup === false: integrate always, so a pinned output winds the integral up (improvement 7, the demo)
      if (o.antiWindup === false || !(sat && Math.sign(e) === Math.sign(u - bias))) integ += loop.tiS > 0 ? loop.kp * e * o.dt / loop.tiS : 0;
      buf.push(o.stuckS > 0 && t < o.stuckS ? bias : u); // a stuck valve holds where it was; the controller cannot see it
      const uDelayed = buf.shift();
      const dist = o.disturbAtS !== undefined && t >= o.disturbAtS ? (o.disturb || 0) : 0;
      y = a * y + (1 - a) * (P.K * uDelayed + dist);
      T.push(t); PV.push(y); SP.push(sp); OUT.push(u);
    }
    return { t: T, pv: PV, sp: SP, out: OUT, y0, metrics: stepMetrics(T, PV, sp, y0, OUT, lo, hi) };
  }
  /** Overshoot, settling (±5 % of the step), crossings of the setpoint, peak decay ratio, verdict. */
  function stepMetrics(T, PV, sp, y0, OUT, lo, hi) {
    const step = sp - y0, band = Math.abs(step) * 0.05;
    let peak = -Infinity, crossings = 0, settle = null;
    const err = PV.map((y) => (y - sp) * Math.sign(step || 1));
    for (let i = 0; i < PV.length; i++) peak = Math.max(peak, err[i]);
    for (let i = 1; i < err.length; i++) if ((err[i - 1] < 0) !== (err[i] < 0)) crossings++;
    for (let i = PV.length - 1; i >= 0; i--) if (Math.abs(PV[i] - sp) > band) { settle = i + 1 < T.length ? T[i + 1] : null; break; }
    if (settle === null && Math.abs(PV[0] - sp) <= band) settle = 0;
    // peaks of the error above the setpoint, for the decay ratio (second overshoot / first)
    const peaks = [];
    for (let i = 1; i < err.length - 1; i++) if (err[i] > 0 && err[i] >= err[i - 1] && err[i] > err[i + 1]) peaks.push(err[i]);
    const decay = peaks.length >= 2 ? peaks[1] / peaks[0] : 0;
    const tail = OUT.slice(Math.floor(OUT.length * 0.75));
    const outSwing = Math.max(...tail) - Math.min(...tail);
    const lastQuarter = err.slice(Math.floor(err.length * 0.75)).map(Math.abs);
    const tailErr = Math.max(...lastQuarter) / Math.abs(step || 1);
    let verdict;
    if (tailErr > 0.05 && (decay >= 0.6 || outSwing > 0.2 * (hi - lo))) verdict = 'hunting';
    else if (settle === null) verdict = 'not settled';
    else if (peak / Math.abs(step || 1) > 0.25 || crossings > 4) verdict = 'oscillatory but settles';
    else verdict = 'stable';
    return { overshootPct: Math.max(0, peak / Math.abs(step || 1) * 100), settleS: settle, crossings, decayRatio: decay,
      outSwingPct: outSwing, verdict };
  }
  /** The windup test: a setpoint step worth 60 % of the headroom above the bias (reachable once the valve moves), with the
   *  valve stuck for 3·(τ + θ) so the controller output rides to its limit while the process cannot answer.
   *  Returns stepResponse opts { stepSize, stuckS }. */
  function windupTest(loop) {
    const hi = loop.outMax === undefined ? 100 : loop.outMax, bias = loop.bias === undefined ? 50 : loop.bias;
    return { stepSize: 0.6 * (hi - bias) * loop.process.K, stuckS: 3 * (loop.process.tauS + loop.process.deadS) };
  }
  /** SIMC suggested PI gains for the loop's process (τc = θ by default). */
  function simc(process, tauC) {
    const tc = tauC === undefined ? Math.max(process.deadS, 1) : tauC;
    return { kp: process.tauS / (process.K * (tc + process.deadS)), tiS: Math.min(process.tauS, 4 * (tc + process.deadS)) };
  }

  // ------------------------------------------------------------ one hour for one building
  /** What the controls say for one building in one hour: mode, who is in control, setpoints, water resets.
   *  ctx = { tZoneC (now, for optimal start), tauH (building time constant, h) }. */
  function hourControl(ctl, id, wx, ctx) {
    const bc = buildingCtl(ctl, id);
    const c = ctx || {};
    const h = wx.hourOfDay + 0.5;
    const sched = modeAt(bc, ctl.holidays, wx.month, wx.day, h);
    let mode = sched.mode, warmup = false, startH = null;
    if (mode !== 'occ' && bc.optimalStart.on) {
      const to = hoursToOccupied(bc, ctl.holidays, wx.month, wx.day, wx.hourOfDay, bc.optimalStart.maxH);
      if (to !== null) {
        const occ = setpointsFor(bc.setpoints, 'occ');
        const t0 = c.tZoneC === undefined ? occ.heatC : c.tZoneC;
        const target = t0 < occ.heatC ? occ.heatC : t0 > occ.coolC ? occ.coolC : null;
        if (target !== null) {
          const need = recoveryHours({ mode: target === occ.heatC ? 'heat' : 'cool', t0C: t0, tSpC: target, tOutC: wx.tdb, tauH: c.tauH || bc.optimalStart.tauH,
            oversize: bc.optimalStart.oversize, designInC: bc.optimalStart.designInC, designOutC: bc.optimalStart.designOutC });
          startH = need === null ? bc.optimalStart.maxH : Math.min(bc.optimalStart.maxH, need);
          if (to < startH) warmup = true;
        }
      }
    }
    const entries = [{ level: 16, value: warmup ? 'warmup' : mode, who: 'schedule (' + sched.source + ')' }].concat(
      bc.overrides.filter((x) => x.point === 'mode').map((x) => ({ level: x.level, value: x.value, who: x.who || PRIORITY_NAMES[x.level] })));
    const win = priority(entries, 'unocc');
    const m = win.value === 'warmup' ? 'occ' : win.value;
    const sp = setpointsFor(bc.setpoints, m);
    for (const k of ['heatC', 'coolC']) {
      const ov = bc.overrides.find((x) => x.point === k);
      if (ov && ov.level < 16) sp[k] = ov.value;
    }
    return {
      mode: win.value, occupied: win.value === 'occ', heatSetC: sp.heatC, coolSetC: sp.coolC,
      hwSupplyC: line(ctl.resets.hw, wx.tdb), chwSupplyC: line(ctl.resets.chw, wx.tdb),
      who: win.who, level: win.level, source: sched.source, startH,
    };
  }

  /** An opts.ctl function for engine/loads.js step/run: the building's mode and setpoints from the controls block. */
  function loadsHook(ctl, tauH) {
    return (b, wx, state) => hourControl(ctl, b.id, wx, { tZoneC: state && state.tm, tauH: tauH && tauH[b.id] });
  }

  // ------------------------------------------------------------ editing: overlay, diff, config text
  /** Flat diff of two plain objects: { 'a.b.0': newValue } for every leaf that differs (arrays compared whole). */
  function diff(base, next, prefix) {
    const out = {};
    const p = prefix ? prefix + '.' : '';
    const keys = new Set(Object.keys(base || {}).concat(Object.keys(next || {})));
    for (const k of keys) {
      const a = base ? base[k] : undefined, b = next ? next[k] : undefined;
      const bothObj = a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b);
      if (bothObj) Object.assign(out, diff(a, b, p + k));
      else if (JSON.stringify(a) !== JSON.stringify(b)) out[p + k] = b === undefined ? null : clone(b);
    }
    return out;
  }
  function apply(base, d) {
    const o = clone(base);
    for (const path in d) {
      const ks = path.split('.');
      let t = o;
      for (let i = 0; i < ks.length - 1; i++) { if (typeof t[ks[i]] !== 'object' || t[ks[i]] === null) t[ks[i]] = {}; t = t[ks[i]]; }
      if (d[path] === null) delete t[ks[ks.length - 1]]; else t[ks[ks.length - 1]] = clone(d[path]);
    }
    return o;
  }
  /** A scenario record other screens can read: { name, created, diff } with diff paths from the config root. */
  function scenario(name, baseCtl, editedCtl, when) {
    return { name, created: when || new Date().toISOString(), from: 'controls', diff: diff({ controls: baseCtl }, { controls: editedCtl }) };
  }

  return { DAYS, MODES, PRIORITY_NAMES, doyOf, dowOf, dateOf, hhmm, cfgOf, buildingCtl, dayBlocks, modeAt, hoursToOccupied,
    checkWeek, setpointsFor, checkSetpoints, priority, priorityTable, recoveryHours, learnTau, line, trimRespond,
    trimRespondSeries, stepResponse, stepMetrics, simc, windupTest, hourControl, loadsHook, diff, apply, scenario, clone };
});
