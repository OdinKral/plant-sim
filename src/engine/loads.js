/* engine/loads.js: hourly heating and cooling loads for a made-up building (contract: Building hourly result).
 *
 * The building is ONE zone: a box of floor area A, stories n, square footprint, windows spread evenly on four faces.
 * Thermal model: two nodes, after the ISO 13790 / ISO 52016 simple-hourly method (5R1C cut to 4R1C):
 *   air node Ta (no capacity: settles each hour), mass node Tm (capacity Cm),
 *   windows + infiltration couple air ↔ outdoors directly (H_win, H_inf),
 *   opaque walls and roof couple outdoors ↔ mass (H_em) and mass ↔ air (H_ms = 9.1 W/m²K × 2.5·A),
 *   H_em is chosen so H_em in series with H_ms equals the opaque UA exactly, so steady state = the hand calc.
 *   Solar through windows and half of the internal gains land on the mass (radiant: this is the "lag" the
 *   radiant time series method handles with 24 factors; here it is one time constant). The other half hit the air.
 *   Mass step is implicit Euler, one hour; the air node is solved so the room sits at its setpoint if it can, or floats
 *   inside the dead band.
 * Air handler (single-zone VAV): outdoor air at the ASHRAE 62.1 rate Rp·people + Ra·area (Table 6.2.2.1 style rates,
 *   set per building type), optional energy recovery (sensible ε_s, latent ε_l), dry-bulb economizer
 *   (outdoor air below the room and below a 18.3 °C / 65 °F high limit), supply air 13 °C when cooling.
 *   The coil load is the NET of the room's need and the outdoor air's: a single zone needs no reheat, so heating and
 *   cooling never run in the same hour here (a real multi-zone VAV with reheat does both: a stepping stone).
 * Latent: people (ASHRAE Fundamentals ch. 18 Table 1, office work: 75 W sensible, 55 W latent), infiltration and
 *   outdoor air brought down to the room's design humidity (24 °C, 50 % RH); q_l = ρ·Q·h_fg·ΔW. Winter humidification
 *   is not modelled (latent load is never negative).
 * Everything is invented. Units SI. Browser: window.Engine.loads. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./psychro.js') : root.Engine.psychro;
  const K = node ? require('./contract.js') : root.Engine.contract;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const api = factory(P, K, CFG);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.loads = api; }
})(typeof self !== 'undefined' ? self : this, function (P, K, CFG) {
  'use strict';
  const U = K.U;
  const RHO = K.RHO_AIR_STD, CPA = K.CP_AIR * 1000; // J/kg·K
  const HFG = 2501e3; // J/kg, latent heat at 0 °C as in ASHRAE ch. 1 Eq. 30 (ch. 18 uses 3010 W per L/s per kg/kg ≈ 1.204·2501)
  const DT = 3600;
  const TSUP_COOL = 13;
  const ECON_HIGH = 18.3;
  const W_ROOM = P.wFromRH(24, 0.5);
  const lps = (cfm) => cfm * 0.4719474; // cfm -> L/s

  // Occupancy fraction by hour: base, then [from, to, fraction] blocks (to exclusive).
  function sched(base, blocks) {
    const a = new Array(24).fill(base);
    for (const [f, t, v] of blocks) for (let h = f; h < t; h++) a[h] = v;
    return a;
  }

  // Made-up building types, written in IP (how they are usually quoted) and converted once.
  const TYPES = {
    office: { label: 'Office', ft2: 50000, stories: 3, ftPerStory: 13, wallU: 0.064, roofU: 0.032, winU: 0.36, shgc: 0.38, wwr: 0.35, ach: 0.25,
      rpCfm: 5, raCfm: 0.06, per1000: 5, fullOA: false, lightsWft2: 0.6, plugWft2: 0.75, plugBase: 0.35, massKJ: 165, airCfmFt2: 1.0,
      economizer: true, erv: false, ervS: 0.7, ervL: 0.6,
      occ: { wd: sched(0, [[7, 8, 0.4], [8, 12, 0.95], [12, 13, 0.6], [13, 17, 0.95], [17, 18, 0.5], [18, 20, 0.1]]), we: sched(0, [[9, 14, 0.05]]) },
      note: '62.1 office space: 5 cfm/person + 0.06 cfm/ft², 5 people per 1000 ft².' },
    dorm: { label: 'Residence hall', ft2: 70000, stories: 4, ftPerStory: 10, wallU: 0.064, roofU: 0.032, winU: 0.36, shgc: 0.35, wwr: 0.25, ach: 0.35,
      rpCfm: 5, raCfm: 0.06, per1000: 4, fullOA: false, lightsWft2: 0.5, plugWft2: 0.6, plugBase: 0.4, massKJ: 260, airCfmFt2: 0.8,
      lit: sched(0.3, [[0, 7, 0.08], [7, 9, 0.5], [17, 24, 0.8]]),
      economizer: false, erv: true, ervS: 0.7, ervL: 0.6, always: true,
      occ: { wd: sched(0.9, [[8, 9, 0.6], [9, 16, 0.35], [16, 18, 0.55], [18, 23, 0.75]]), we: sched(0.9, [[9, 12, 0.7], [12, 18, 0.5], [18, 23, 0.7]]) },
      note: '62.1 dormitory sleeping area: 5 cfm/person + 0.06 cfm/ft²; 4 people per 1000 ft² gross (about 280 beds); lights and plugs follow an evening-heavy schedule.' },
    lab: { label: 'Teaching lab (100 % outdoor air)', ft2: 40000, stories: 3, ftPerStory: 15, wallU: 0.064, roofU: 0.032, winU: 0.36, shgc: 0.38, wwr: 0.30, ach: 0.2,
      rpCfm: 10, raCfm: 0.18, per1000: 25, fullOA: true, achOcc: 6, achUnocc: 4, lightsWft2: 0.9, plugWft2: 2.8, plugBase: 0.6, massKJ: 165, airCfmFt2: 1.5,
      economizer: false, erv: true, ervS: 0.55, ervL: 0,
      occ: { wd: sched(0, [[8, 12, 0.8], [12, 13, 0.4], [13, 18, 0.8], [18, 21, 0.2]]), we: sched(0, [[10, 16, 0.15]]) },
      note: '62.1 university/college lab: 10 cfm/person + 0.18 cfm/ft², 25 per 1000 ft²; all outdoor air, 6 air changes occupied, 4 empty (ANSI Z9.5-style); run-around coil (sensible only).' },
    gym: { label: 'Gymnasium', ft2: 45000, stories: 1, ftPerStory: 28, wallU: 0.064, roofU: 0.032, winU: 0.36, shgc: 0.38, wwr: 0.10, ach: 0.4,
      rpCfm: 20, raCfm: 0.06, per1000: 10, fullOA: false, lightsWft2: 0.8, plugWft2: 0.2, plugBase: 0.2, massKJ: 110, airCfmFt2: 1.0,
      economizer: true, erv: false, ervS: 0.7, ervL: 0.6,
      occ: { wd: sched(0, [[6, 9, 0.3], [9, 15, 0.35], [15, 21, 0.8], [21, 22, 0.3]]), we: sched(0, [[8, 18, 0.5]]) },
      note: '62.1 health club / weight room: 20 cfm/person + 0.06 cfm/ft², 10 per 1000 ft².' },
    library: { label: 'Library', ft2: 48000, stories: 3, ftPerStory: 14, wallU: 0.064, roofU: 0.032, winU: 0.36, shgc: 0.38, wwr: 0.40, ach: 0.25,
      rpCfm: 5, raCfm: 0.12, per1000: 10, fullOA: false, lightsWft2: 0.8, plugWft2: 0.6, plugBase: 0.3, massKJ: 260, airCfmFt2: 1.0,
      economizer: true, erv: false, ervS: 0.7, ervL: 0.6,
      occ: { wd: sched(0, [[8, 10, 0.4], [10, 17, 0.6], [17, 23, 0.45]]), we: sched(0, [[10, 20, 0.5]]) },
      note: '62.1 library: 5 cfm/person + 0.12 cfm/ft², 10 per 1000 ft².' },
  };
  const COMMON = Object.assign({}, CFG.loads); // setpoints and water temperatures: src/config.js

  // The campus from src/config.js: [{ id, name, ...spec }], ids used in point names CAMPUS/<ID>/...
  const campus = () => CFG.buildings.map((c) => Object.assign(building(c.type, c.over), { id: c.id, name: c.name }));

  // A full building spec (IP inputs as listed in TYPES + COMMON, any of them overridable).
  function building(type, over) { return Object.assign({ type }, COMMON, TYPES[type], over || {}); }

  // Geometry and conductances, SI. Everything the hourly step needs, computed once.
  function derive(b) {
    const A = U.m2(b.ft2), n = b.stories, hS = b.ftPerStory / 3.28084;
    const Af = A / n, L = Math.sqrt(Af), Hh = n * hS;
    const faceGross = L * Hh, winFace = b.wwr * faceGross;
    const opaque = 4 * (faceGross - winFace), roof = Af, win = 4 * winFace;
    const Vol = Af * Hh;
    const H_win = U.uSI(b.winU) * win;
    const H_wall = U.uSI(b.wallU) * opaque, H_roof = U.uSI(b.roofU) * roof;
    const H_op = H_wall + H_roof;
    const H_inf = RHO * CPA * b.ach * Vol / 3600;
    const Am = 2.5 * A, H_ms = 9.1 * Am;
    const H_em = 1 / (1 / H_op - 1 / H_ms);
    const Cm = b.massKJ * 1000 * A;
    const people = b.per1000 * U.ft2(A) / 1000;
    const oaAreaLs = lps(b.raCfm) * U.ft2(A);
    let oaLs = lps(b.rpCfm) * people + oaAreaLs;
    const oa621Ls = oaLs;
    let airLs = lps(b.airCfmFt2) * U.ft2(A);
    if (b.fullOA) { airLs = Math.max(airLs, b.achOcc * Vol / 3.6); oaLs = airLs; }
    return { A, Af, L, Hh, Vol, win, winFace, opaque, roof, H_win, H_wall, H_roof, H_op, H_inf, H_ms, H_em, Cm, people,
      oaM3s: oaLs / 1000, oaAreaM3s: b.fullOA ? oaLs / 1000 : oaAreaLs / 1000, oa621M3s: oa621Ls / 1000, airM3s: airLs / 1000,
      tauH: Cm / (H_op + H_win + H_inf) / 3600 };
  }

  function occAt(b, wx) {
    // a campus holiday closes the building: nobody in (b.holidays is set by engine/campus.js from the controls block,
    // empty when the building ignores holidays; 2026-12-18, the comfort KPI found people in closed buildings)
    if (b.holidays && b.holidays.some((x) => x.month === wx.month && x.day === wx.day)) return 0;
    const s = wx.dow >= 5 ? b.occ.we : b.occ.wd;
    return s[wx.hourOfDay];
  }
  function hwSupply(b, tOut) { // outdoor reset: design supply at the heating design temperature, mild supply at 15 °C
    const f = Math.min(1, Math.max(0, (15 - tOut) / (15 + 23)));
    return b.hwMildC + f * (b.hwDesignC - b.hwMildC);
  }

  // One hour. state = { tm } (mass temperature °C). opts.noGains: drop internal + solar (heating-design convention).
  function step(b, d, wx, state, opts) {
    const o = opts || {};
    const To = wx.tdb;
    const occ = occAt(b, wx);
    // o.ctl(b, wx, state) (engine/controls.js loadsHook) may set the mode, setpoints and water resets; else the type's schedule.
    const ctl = o.ctl ? o.ctl(b, wx, state) : null;
    const occupied = ctl ? ctl.occupied : b.always || occ > 0.05;
    const heatSet = ctl ? ctl.heatSetC : !b.setback || occupied ? b.heatC : b.heatSetbackC;
    const coolSet = ctl ? ctl.coolSetC : !b.setback || occupied ? b.coolC : b.coolSetbackC;
    const f = b.lit ? b.lit[wx.hourOfDay] : Math.min(1, occ / 0.3); // lights-on fraction
    const n = d.people * occ;
    const g = {
      people: n * b.peopleSensW,
      lights: b.lightsWft2 * U.ft2(d.A) * (b.lit ? f : 0.1 + 0.9 * f),
      equipment: b.plugWft2 * U.ft2(d.A) * (b.plugBase + (1 - b.plugBase) * f),
      solar: b.shgc * d.winFace * (wx.solar.N + wx.solar.E + wx.solar.S + wx.solar.W),
    };
    let latPeople = n * b.peopleLatW;
    if (o.noGains) { g.people = g.lights = g.equipment = g.solar = 0; latPeople = 0; }
    const internal = g.people + g.lights + g.equipment;
    const Gconv = 0.5 * internal, Grad = 0.5 * internal + g.solar;

    // minimum outdoor air: design rate when occupied; with demand control (dcv) the people part follows the head count.
    // It enters the room balance like infiltration (a conductance to outdoors), shrunk by heat recovery: the AHU
    // delivers it, but the coil only has to make up what the room's own surplus does not.
    const oaOcc = b.dcv ? d.oaAreaM3s + (d.oaM3s - d.oaAreaM3s) * Math.min(1, occ) : d.oaM3s;
    const oaMin = b.fullOA ? (occupied ? d.oaM3s : d.airM3s * b.achUnocc / b.achOcc) : occupied ? oaOcc : 0;
    const mOaMin = RHO * oaMin; // kg/s
    const ervOn = b.erv && mOaMin > 0;
    const H_vent = mOaMin * CPA * (ervOn ? 1 - b.ervS : 1);

    // air node solve (see header). Q = heat the coils must add, W (negative = cooling), at minimum outdoor air.
    const a = d.Cm / DT + d.H_ms + d.H_em;
    const bb = d.Cm / DT * state.tm + d.H_em * To + Grad;
    const Hwi = d.H_win + d.H_inf + H_vent;
    const k = Hwi + d.H_ms - d.H_ms * d.H_ms / a;
    const c = -Hwi * To - d.H_ms * bb / a - Gconv;
    const tFree = -c / k;
    const Ta = tFree < heatSet ? heatSet : tFree > coolSet ? coolSet : tFree;
    const Q = tFree < heatSet || tFree > coolSet ? k * Ta + c : 0;
    const tm1 = (bb + d.H_ms * Ta) / a;

    // economizer: when cooling and the outdoor air is cooler than the room (and under the high limit), bring in more of it,
    // up to the design airflow, instead of running the cooling coil. Heat recovery is bypassed while it does.
    let econW = 0;
    if (b.economizer && !b.fullOA && Q < 0 && To < Ta - 0.5 && To < ECON_HIGH) {
      const room = Math.max(0, RHO * d.airM3s * CPA * (Ta - To) - H_vent * (Ta - To));
      econW = Math.min(-Q, room);
    }
    const econ = econW > 0;
    const coolNeed = Math.max(0, -Q - econW);
    let airM3s = Math.max(b.fullOA ? oaMin : 0.3 * d.airM3s, oaMin);
    if (coolNeed > 0) airM3s = Math.max(airM3s, coolNeed / (RHO * CPA * (Ta - TSUP_COOL)));
    const mOa = mOaMin + (econ ? econW / (CPA * Math.max(0.5, Ta - To)) : 0);
    if (econ) airM3s = Math.max(airM3s, mOa / RHO);
    const vent = -H_vent * (Ta - To) - econW; // + = the outdoor air adds heat (a cooling load)

    const comp = {
      conduction: -(d.H_win * (Ta - To) + d.H_em * (tm1 - To)),
      solar: g.solar, people: g.people, lights: g.lights, equipment: g.equipment,
      infiltration: -d.H_inf * (Ta - To),
      ventilation: vent,
      storage: -d.Cm * (tm1 - state.tm) / DT,
    };
    const N = -Q - econW; // net sensible the coils must REMOVE (negative = add)

    const wOut = wx.w;
    const wIn = W_ROOM;
    const latInf = d.H_inf / CPA * HFG * (wOut - wIn);
    const latVent = mOa * HFG * (wOut - wIn) * (ervOn && !econ ? 1 - b.ervL : 1);
    const latent = { people: latPeople, infiltration: latInf, ventilation: latVent };
    const lat = Math.max(0, latPeople + latInf + latVent);

    const hwS = ctl && ctl.hwSupplyC !== undefined ? ctl.hwSupplyC : hwSupply(b, To);
    const chwS = ctl && ctl.chwSupplyC !== undefined ? ctl.chwSupplyC : b.chwC;
    const kW = (w) => w / 1000;
    const compKW = {};
    for (const key in comp) compKW[key] = kW(comp[key]);
    const latKW = {};
    for (const key in latent) latKW[key] = kW(latent[key]);
    const result = {
      hour: wx.hour, heatKW: kW(Math.max(0, -N)), coolSensKW: kW(Math.max(0, N)), coolLatKW: kW(lat), coolKW: kW(Math.max(0, N) + lat),
      hwSupplyC: hwS, hwReturnC: hwS - b.hwDT, chwSupplyC: chwS, chwReturnC: chwS + b.chwDT,
      airflowM3s: airM3s, oaFrac: airM3s > 0 ? Math.min(1, mOa / RHO / airM3s) : 0, tZoneC: Ta, tMassC: tm1,
      components: compKW, latentComponents: latKW, occupied, occ, mode: ctl ? ctl.mode : occupied ? 'occ' : 'unocc', heatSetC: heatSet, coolSetC: coolSet, economizer: econ, econKW: kW(econW), erv: ervOn && !econ,
      roomQKW: kW(Q), tOutC: To,
    };
    return { result, state: { tm: tm1 } };
  }

  // Run a list of weather records. opts.cycles > 1 repeats them (design days: periodic steady state), keeping the last pass.
  function run(b, recs, opts) {
    const o = opts || {};
    const d = derive(b);
    let state = { tm: o.tm0 !== undefined ? o.tm0 : b.heatC };
    const cycles = o.cycles || 1;
    if (!o.cycles && recs.length > 24 * 14) for (let i = 0; i < 24 * 14; i++) state = step(b, d, recs[i], state, o).state; // two-week warm-up
    let out = [];
    const start = state;
    for (let c = 0; c < cycles; c++) {
      out = [];
      if (c === cycles - 1) start.tm = state.tm;
      for (const wx of recs) { const s = step(b, d, wx, state, o); out.push(s.result); state = s.state; }
    }
    return { hours: out, derived: d, tm0: start.tm, tmEnd: state.tm };
  }

  // Design-day peaks (heating: no gains, no sun, occupied ventilation all day; cooling: weekday schedules, cycled to steady).
  function designPeaks(b, heatDay, coolDay) {
    const heatB = Object.assign({}, b, { always: true, setback: false, dcv: false }); // design: full ventilation
    const h = run(heatB, heatDay, { cycles: 15, noGains: true });
    const cl = run(b, coolDay, { cycles: 15 });
    const pk = (arr, key) => arr.reduce((m, r) => (r[key] > m[key] ? r : m), arr[0]);
    return { heat: pk(h.hours, 'heatKW'), cool: pk(cl.hours, 'coolKW'), coolSens: pk(cl.hours, 'coolSensKW'), heatHours: h.hours, coolHours: cl.hours, derived: h.derived };
  }

  // The hand calculation for heating design: steady state, so every path is a plain UA.
  function handHeatingKW(b, tOut) {
    const d = derive(b);
    const vent = RHO * d.oaM3s * CPA * (b.erv ? 1 - b.ervS : 1);
    const parts = { windows: d.H_win, walls: d.H_wall, roof: d.H_roof, infiltration: d.H_inf, ventilation: vent };
    const UA = Object.values(parts).reduce((s, v) => s + v, 0);
    return { kW: UA * (b.heatC - tOut) / 1000, UA, parts, dT: b.heatC - tOut };
  }

  // Balance point: the outdoor temperature where the occupied gains (no sun) just cover the losses.
  function balancePoint(b) {
    const d = derive(b);
    const gains = d.people * b.peopleSensW + b.lightsWft2 * U.ft2(d.A) + b.plugWft2 * U.ft2(d.A);
    const hand = handHeatingKW(b, 0);
    return { tC: b.heatC - gains / hand.UA, gainsW: gains, UA: hand.UA };
  }

  // Straight line through (OAT, heating kW) for hours that heat: the "load line".
  function loadLine(hours) {
    const pts = hours.filter((r) => r.heatKW > 0);
    const n = pts.length;
    if (n < 3) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const r of pts) { sx += r.tOutC; sy += r.heatKW; sxx += r.tOutC * r.tOutC; sxy += r.tOutC * r.heatKW; }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n;
    return { slope, icpt, zeroAtC: -icpt / slope, n };
  }

  return { campus, TYPES, COMMON, W_ROOM, TSUP_COOL, ECON_HIGH, building, derive, step, run, designPeaks, handHeatingKW, balancePoint, loadLine, hwSupply };
});
