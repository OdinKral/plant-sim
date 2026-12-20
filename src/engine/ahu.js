/* engine/ahu.js: air handlers for the made-up campus, one hour at a time (pure functions, SI inside).
 *
 * What one hour does, upstream to downstream (a "draw-through" unit: the supply fan sits after the coils):
 *   outdoor air -> [frost preheat] -> [energy recovery] -> mixing box (with return air) -> heating coil
 *   -> cooling coil -> [dehumidify reheat coil] -> [steam humidifier] -> supply fan -> VAV boxes (reheat) -> rooms
 *   rooms -> return fan -> return air (recirculated) + relief / exhaust (through the recovery device's other side)
 *
 * Methods and where they come from (nothing is copied from a vendor; the numbers are ours and invented):
 * - Moist-air properties: engine/psychro.js (ASHRAE Fundamentals ch. 1). Mixing, heating, cooling-with-condensate and
 *   steam injection follow the four textbook processes of ASHRAE Fundamentals (2001 SI ch. 6, Eqs. 42-46; same
 *   equations in ch. 1 of later editions): mass balances on dry air and water plus one energy balance. Tests check
 *   our functions against that chapter's Examples 2-5.
 * - Minimum outdoor air: ASHRAE 62.1 Ventilation Rate Procedure (2016 numbering): Vbz = Rp·Pz + Ra·Az (6.2.2.1),
 *   Voz = Vbz/Ez with Ez from Table 6.2.2.2 (1.0 cool air from the ceiling, 0.8 warm air ≥ 8 K above the room from
 *   the ceiling), single zone Vot = Voz, multiple zone: Zpz = Voz/Vpz, Vou = D·ΣRp·Pz + ΣRa·Az, Ev from Table 6.2.5.2
 *   by the largest Zpz, Vot = Vou/Ev. 100 % outdoor-air units: Vot = ΣVoz (6.2.4).
 * - Economizer high limits: ASHRAE 90.1 Table 6.5.1.1.3 style, quoted as "typical": fixed dry bulb 21 °C (70 °F) for
 *   a cold, humid climate like our town's; differential enthalpy plus a 24 °C (75 °F) fixed dry bulb.
 * - Energy recovery: effectiveness on equal flows (ASHRAE Systems & Equipment ch. 26): t2 = t1 + εs·(t_ra − t1),
 *   W2 = W1 + εl·(W_ra − W1). Frost control by preheating the outdoor air so the exhaust leaving stays above a
 *   typical frost threshold for that device.
 * - Cooling coil: apparatus dew point (ADP) and bypass factor BF: the leaving state lies on the straight line from
 *   the entering state to the saturated ADP, leaving = BF·entering + (1−BF)·ADP. Water side: the surface (ADP) talks
 *   to the mean water temperature through one conductance UA_w sized at the design hour, so at part load the water
 *   warms more (bigger ΔT), and the valve can only open to 120 % of design flow (capacity limit).
 * - Heating coils: effectiveness-NTU, counterflow (Incropera ch. 11), UA sized at the heating design hour; the valve
 *   finds the water flow that delivers the heat.
 * - Fans: a fan curve Δp = p0·N² − c·Q² (N = speed fraction), a system curve Δp = SP + k·Q² (SP = duct static
 *   setpoint, reset from the widest-open box), the operating point where they cross, fan efficiency peaked at the
 *   design point, motor × drive efficiency constant. On a system curve through zero the affinity laws hold:
 *   Q ∝ N, Δp ∝ N², power ∝ N³. Fan heat ends up in the air it moves.
 * - Supply air temperature reset by outdoor air; VAV boxes with minimum, maximum and a heating maximum ("dual max"),
 *   reheat discharge kept ≤ 8.3 K (15 °F) above the room so 62.1's Ez stays 0.8.
 *
 * Antecedents, credited: hvac-flow-sim (our Python: fan + AHU, hydronic coil,
 * ε-NTU coil and VAV box models) and hvac-toolbox (ADP picture). Re-written here, not imported.
 * Everything is invented: no real campus, building or unit. Browser: window.Engine.ahu. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./psychro.js') : root.Engine.psychro;
  const K = node ? require('./contract.js') : root.Engine.contract;
  const L = node ? require('./loads.js') : root.Engine.loads;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const X = node ? require('../units.js') : root.Units; // display words only (polish r4)
  const api = factory(P, K, L, CFG, X);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.ahu = api; }
})(typeof self !== 'undefined' ? self : this, function (P, K, L, CFG, X) {
  'use strict';
  const U = K.U;
  // Display words only (notes, the maths box) follow the reader's units (polish r4 2026-12-19); every number the engine
  // returns stays SI. Node and the workers have no stored pick, so they read IP, as before.

  const CPW = K.CP_WATER; // kJ/kg·K
  const HG_STEAM = 2676; // kJ/kg, saturated steam at 100 °C (IAPWS-IF97 tables)
  const lps = (cfm) => cfm * 0.4719474;

  // ---------- defaults (one block, per docs/ENGINE.md; the list of units lives in src/config.js `ahus`) ----------
  const DEFAULTS = {
    satLowC: 12.8, satHighC: 15.6, nightSatC: 32, // supply air reset: 55 °F at warm outdoor air, 60 °F at cool
    resetOatHiC: 21, resetOatLoC: 10, // outdoor air where the reset ends sit
    econDryBulbC: 21.1, // 70 °F fixed dry-bulb high limit (90.1 table, cold humid climate zone: "typical")
    econEnthDbC: 23.9, // 75 °F fixed dry bulb that rides with differential enthalpy
    spMinPa: 125, spDesignPa: 375, // duct static setpoint, 0.5 to 1.5 in. w.c.
    spReset: true,
    boxMinFrac: 0.3, heatMaxFrac: 0.5, reheatRiseK: 8.3, dischargeMaxC: 43,
    bypass: 0.08, // cooling coil bypass factor (about a 6-row coil)
    valveMaxFrac: 1.2, // a wide-open valve passes 120 % of design water flow
    fanPeakEff: 0.68, motorDriveEff: 0.88,
    returnPressFrac: 0.3, // return fan design pressure / supply fan design pressure
    offsetFrac: 0.1, // return-fan tracking offset (toilet exhaust + building pressure) as a share of design supply
    dehumMaxRH: 0.6, // dehumidify when the room would pass this (units with dehum: true)
    humMinRH: 0.3, // humidify to this at the room temperature (units with humidify: true)
    chwC: CFG.loads.chwC, chwDT: CFG.loads.chwDT, hwDT: CFG.loads.hwDT,
    erv: { // typical values per device: sensible, latent effectiveness, exhaust frost threshold °C
      wheel: { label: 'enthalpy wheel', epsS: 0.75, epsL: 0.65, frostC: -6 },
      plate: { label: 'fixed plate', epsS: 0.65, epsL: 0, frostC: -1 },
      runaround: { label: 'run-around glycol coils', epsS: 0.55, epsL: 0, frostC: -1 },
    },
    kinds: {
      vav: { label: 'VAV with reheat', designPa: 1000 },
      oa100: { label: '100 % outdoor air, energy recovery, VAV boxes with reheat', designPa: 1250 },
      cv: { label: 'Constant volume, single zone', designPa: 750 },
    },
  };
  const EV_TABLE = [[0.15, 1.0], [0.25, 0.9], [0.35, 0.8], [0.45, 0.7], [0.55, 0.6]]; // 62.1 Table 6.2.5.2 (max Zpz → Ev)

  // ---------- the four textbook processes (also what the tests pin to ASHRAE's examples) ----------
  const cpMoist = (w) => 1.006 + 1.86 * w; // kJ/kg dry air·K
  const tFromHW = (h, w) => (h - 2501 * w) / (1.006 + 1.86 * w);
  function st(t, w, p) { // a state for the chart and the tables
    const fog = w > P.satW(t, p) + 1e-6; // supersaturated: a mist (cold outdoor air meeting warm return air can do this)
    // rh, dew point and wet bulb are worked out the first time something reads them (same values; integration 2026-12-18:
    // the wet-bulb bisection on every state was ~90 % of a campus year's run time, and most states are never shown)
    const s = { t, w, h: P.enthalpy(t, w), v: P.volume(t, w, p), fog };
    const lazy = (k, f) => Object.defineProperty(s, k, { enumerable: true, configurable: true,
      get() { const v = f(); Object.defineProperty(s, k, { value: v, enumerable: true, writable: true, configurable: true }); return v; },
      set(v) { Object.defineProperty(s, k, { value: v, enumerable: true, writable: true, configurable: true }); } });
    lazy('rh', () => P.rhFromW(t, w, p));
    lazy('tdp', () => P.dewPoint(w, p));
    lazy('twb', () => P.wetBulb(t, w, p));
    return s;
  }
  // Adiabatic mixing (Eq. 45): mass flows of dry air m1, m2.
  function mix(s1, m1, s2, m2, p) {
    const m = m1 + m2;
    if (m <= 0) return st(s1.t, s1.w, p);
    const w = (m1 * s1.w + m2 * s2.w) / m, h = (m1 * s1.h + m2 * s2.h) / m;
    return st(tFromHW(h, w), w, p);
  }
  // Sensible heating to t (Eq. 42): returns { out, kW }.
  function heat(s, m, t, p) { const out = st(t, s.w, p); return { out, kW: m * (out.h - s.h) }; }
  // Cooling with condensate (Eq. 44): q = m[(h1 − h2) − (W1 − W2)·hw2].
  function coolTo(s1, m, s2) {
    const cond = Math.max(0, s1.w - s2.w), hw = CPW * s2.t;
    return { kW: m * ((s1.h - s2.h) - cond * hw), condKgS: m * cond, hw };
  }
  // Steam injection (Eq. 46): adds mSteam kg/s at enthalpy hg.
  function steam(s, m, mSteam, hg, p) {
    const w = s.w + mSteam / m, h = s.h + mSteam * hg / m;
    return st(tFromHW(h, w), w, p);
  }

  // ---------- coils ----------
  // Cooling coil, ADP + bypass factor. target = { t } leaving dry bulb wanted (≤ entering).
  // water = { ewt, UAw kW/K, flowMax kg/s }. Returns the leaving state, loads and water side.
  function coolingCoil(s1, m, tTarget, water, bf, p) {
    const at = (adp) => {
      const wAdp = P.satW(adp, p);
      const t2 = bf * s1.t + (1 - bf) * adp;
      const w2 = wAdp < s1.w ? bf * s1.w + (1 - bf) * wAdp : s1.w;
      const s2 = st(t2, w2, p);
      const q = coolTo(s1, m, s2);
      return { adp, s2, q, wet: wAdp < s1.w };
    };
    // the water must stay colder than the surface: ADP ≥ ewt + Q/UAw + Q/(2·cp·flowMax) (mean water, valve wide open)
    const need = (r) => water.ewt + r.q.kW / water.UAw + r.q.kW / (2 * CPW * water.flowMax);
    let adp = (tTarget - bf * s1.t) / (1 - bf);
    let r = at(adp), limited = false;
    if (r.q.kW > 0 && adp < need(r)) {
      limited = true;
      let lo = adp, hi = s1.t;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; const rr = at(mid); if (mid < need(rr)) lo = mid; else hi = mid; }
      adp = hi; r = at(adp);
    }
    const Q = Math.max(0, r.q.kW);
    const twm = adp - Q / water.UAw; // mean water temperature
    let lwt = Math.min(s1.t - 0.5, Math.max(water.ewt, 2 * twm - water.ewt)); // counterflow: water leaves no warmer than the air enters
    let flow = Q > 0 ? Q / (CPW * Math.max(0.05, lwt - water.ewt)) : 0;
    if (flow > water.flowMax) { flow = water.flowMax; lwt = water.ewt + Q / (CPW * flow); }
    const sens = m * cpMoist(s1.w) * (s1.t - r.s2.t);
    return { out: r.s2, kW: Q, sensKW: Math.min(Q, sens), latKW: Math.max(0, Q - sens), condKgS: r.q.condKgS, adp, bf, wet: r.wet,
      ewt: water.ewt, lwt, flowKgS: flow, limited, twm };
  }

  // Counterflow ε-NTU (Incropera Table 11.3/11.4).
  function effCF(ntu, cr) { if (Math.abs(1 - cr) < 1e-6) return ntu / (1 + ntu); const e = Math.exp(-ntu * (1 - cr)); return (1 - e) / (1 - cr * e); }
  function ntuCF(eps, cr) { if (Math.abs(1 - cr) < 1e-6) return eps / (1 - eps); return Math.log((eps - 1) / (eps * cr - 1)) / (cr - 1); }
  // Heating coil: find the water flow that brings air from s1 to tTarget. coil = { UA kW/K, flowMax }.
  function heatingCoil(s1, m, tTarget, ewt, coil, p) {
    const Ca = m * cpMoist(s1.w);
    const want = Math.max(0, Ca * (tTarget - s1.t));
    const q = (f) => { const Cw = f * CPW, Cmin = Math.min(Ca, Cw), Cmax = Math.max(Ca, Cw); return effCF(coil.UA / Cmin, Cmin / Cmax) * Cmin * Math.max(0, ewt - s1.t); };
    if (want <= 0 || ewt <= s1.t) return { out: st(s1.t, s1.w, p), kW: 0, flowKgS: 0, ewt, lwt: ewt, limited: want > 0 };
    let f = coil.flowMax, Q = q(f), limited = false;
    if (Q < want) limited = true;
    else { let lo = 0, hi = coil.flowMax; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (q(mid) < want) lo = mid; else hi = mid; } f = hi; Q = want; }
    const out = st(s1.t + Q / Ca, s1.w, p);
    return { out, kW: Q, flowKgS: f, ewt, lwt: ewt - Q / (f * CPW), limited, eps: Q / (Math.min(Ca, f * CPW) * (ewt - s1.t)) };
  }

  // ---------- fans ----------
  // fan = { Qd m³/s, Pd Pa (design total), p0, c, effPeak }, sys = { sp Pa, k Pa/(m³/s)² }
  function makeFan(Qd, Pd, effPeak) { return { Qd, Pd, p0: 1.25 * Pd / (0.95 * 0.95), c: 0.25 * Pd / (Qd * Qd), effPeak }; } // design point at 95 % speed (selection margin)
  const fanCurve = (fan, Q, N) => fan.p0 * N * N - fan.c * Q * Q;
  const fanEff = (fan, Q, N) => { const x = N > 0 ? Q / N / fan.Qd : 0; return Math.max(0.2, fan.effPeak * (1 - Math.pow((x - 1) / 0.9, 2))); };
  const sysCurve = (sys, Q) => sys.sp + sys.k * Q * Q;
  // Speed for flow Q on this system; N > 1 means the fan cannot (flow is cut to where the curves cross at N = 1).
  function fanPoint(fan, sys, Q, motorDriveEff) {
    let N = Math.sqrt((sysCurve(sys, Q) + fan.c * Q * Q) / fan.p0), short = false;
    if (N > 1) { short = true; N = 1; Q = Math.sqrt((fan.p0 - sys.sp) / (fan.c + sys.k)); }
    const dp = sysCurve(sys, Q), eff = fanEff(fan, Q, N);
    const shaftKW = Q * dp / eff / 1000;
    return { Q, N, dp, eff, shaftKW, elecKW: Q > 0 ? shaftKW / motorDriveEff : 0, short, sp: sys.sp };
  }

  // ---------- 62.1 Ventilation Rate Procedure ----------
  function evFromZp(zp) { for (const [z, e] of EV_TABLE) if (zp <= z) return { ev: e, ok: true }; return { ev: 0.5, ok: false }; }
  function vrp(spec, zoneMinM3s, heating) {
    const Ez = heating ? 0.8 : 1.0;
    const zs = spec.zones.map((z, i) => {
      const Vbz = z.rpLs * z.Pz / 1000 + z.raLs * z.Az / 1000; // m³/s
      const Voz = Vbz / Ez;
      return { name: z.name, Pz: z.Pz, Az: z.Az, Vbz, Voz, Vpz: zoneMinM3s[i], Zpz: zoneMinM3s[i] > 0 ? Voz / zoneMinM3s[i] : Infinity };
    });
    const sumVoz = zs.reduce((s, z) => s + z.Voz, 0);
    if (spec.kind !== 'vav') return { zones: zs, Ez, D: 1, Vou: sumVoz, Ev: 1, Vot: sumVoz, zpMax: NaN, single: true, evOk: true };
    const D = spec.D;
    const Vou = (D * spec.zones.reduce((s, z) => s + z.rpLs * z.Pz, 0) + spec.zones.reduce((s, z) => s + z.raLs * z.Az, 0)) / 1000 / Ez;
    const zpMax = Math.max(...zs.map((z) => z.Zpz));
    const e = evFromZp(zpMax);
    return { zones: zs, Ez, D, Vou, Ev: e.ev, evOk: e.ok, Vot: Vou / e.ev, zpMax, single: false };
  }

  // ---------- one unit, set up once ----------
  const ZONE_LAYOUT = {
    vav: [['North', 'N', 0.1], ['East', 'E', 0.1], ['South', 'S', 0.1], ['West', 'W', 0.1], ['Core 1', null, 0.15], ['Core 2', null, 0.15], ['Core 3', null, 0.15], ['Core 4', null, 0.15]],
    oa100: [['Lab north', 'N', 0.2], ['Lab south', 'S', 0.2], ['Lab east', 'E', 0.15], ['Lab west', 'W', 0.15], ['Prep core', null, 0.3]],
    cv: [['Gym floor', 'ALL', 1]],
  };
  function makeSpec(cfg, over) {
    const o = Object.assign({}, DEFAULTS, over || {});
    const bCfg = CFG.buildings.find((x) => x.id === cfg.building);
    const b = Object.assign(L.building(bCfg.type, bCfg.over), { id: bCfg.id, name: bCfg.name });
    const d = L.derive(b);
    const kind = cfg.kind;
    const designM3s = cfg.designM3s || d.airM3s;
    const layout = ZONE_LAYOUT[kind];
    const wsum = layout.reduce((s, z) => s + z[2] * (z[1] && z[1] !== 'ALL' ? 1.3 : z[1] === 'ALL' ? 1 : 0.8), 0);
    const zones = layout.map(([name, face, a]) => {
      const w = a * (face && face !== 'ALL' ? 1.3 : face === 'ALL' ? 1 : 0.8);
      const maxM3s = (kind === 'vav' ? 1.1 : 1) * designM3s * w / wsum; // VAV boxes add up to more than the fan: not all peak at once
      // Rp: cfm/person -> L/s per person; Ra: cfm/ft² -> L/s per m² (× 0.4719474 / 0.09290304)
      return { name, face, share: a, Az: d.A * a, Pz: d.people * a, rpLs: lps(b.rpCfm), raLs: lps(b.raCfm) / 0.09290304, maxM3s };
    });
    const minFrac = cfg.boxMinFrac !== undefined ? cfg.boxMinFrac : o.boxMinFrac;
    // box minimum: at least the zone's own outdoor air (cooling Ez) and the minimum fraction
    for (const z of zones) {
      const Voz = (z.rpLs * z.Pz + z.raLs * z.Az) / 1000;
      z.minM3s = kind === 'cv' ? z.maxM3s : kind === 'oa100' ? z.maxM3s : Math.max(minFrac * z.maxM3s, Voz);
      z.heatMaxM3s = kind === 'vav' ? Math.max(z.minM3s, o.heatMaxFrac * z.maxM3s) : z.minM3s;
    }
    const ervType = cfg.erv || null;
    const erv = ervType ? Object.assign({ type: ervType }, o.erv[ervType], cfg.ervOver || {}) : null;
    const spec = Object.assign({}, o, {
      id: cfg.id, building: b.id, buildingName: b.name, bType: b.type, kind, kindLabel: o.kinds[kind].label,
      b, d, designM3s, zones, D: cfg.D || 0.75, econ: cfg.econ || 'none', erv, dehum: !!cfg.dehum, humidify: !!cfg.humidify,
      unoccFrac: kind === 'oa100' ? b.achUnocc / b.achOcc : 0,
    });
    spec.pointBase = `CAMPUS/${b.id}/${cfg.id}`;
    spec.vrpDesign = vrp(spec, zones.map((z) => z.minM3s), false);
    spec.minOaM3s = spec.vrpDesign.Vot;
    // fans
    const Pd = cfg.designPa || o.kinds[kind].designPa;
    spec.fan = makeFan(designM3s, Pd, o.fanPeakEff);
    const spD = kind === 'cv' ? 0 : o.spDesignPa;
    spec.sysK = (Pd - spD) / (designM3s * designM3s);
    const retQd = kind === 'oa100' ? designM3s : designM3s * (1 - o.offsetFrac);
    spec.retFan = makeFan(retQd, kind === 'oa100' ? 0.8 * Pd : o.returnPressFrac * Pd, o.fanPeakEff);
    spec.retLabel = kind === 'oa100' ? 'Exhaust fan' : 'Return fan';
    // coils sized at the design days (cooling: 0.4 % day at the design airflow; heating: 99.6 % day)
    size(spec);
    return spec;
  }

  function size(spec) {
    const p = P.pAlt(CFG.town.elevM);
    const des = CFG.design.cooling;
    const oa = st(des.tdb, P.wFromTwb(des.tdb, des.mcwb, p), p);
    const ra = st(spec.b.coolC, P.wFromRH(spec.b.coolC, 0.5, p), p);
    const m = spec.designM3s / ra.v;
    const mOa = spec.kind === 'oa100' ? m : Math.min(m, spec.minOaM3s / oa.v);
    let ent = mix(oa, mOa, ra, m - mOa, p);
    const tl = spec.satLowC - 1; // about 1 K of fan heat after the coil
    const adp = (tl - spec.bypass * ent.t) / (1 - spec.bypass);
    const lv = st(spec.bypass * ent.t + (1 - spec.bypass) * adp, spec.bypass * ent.w + (1 - spec.bypass) * Math.min(ent.w, P.satW(adp, p)), p);
    const Qd = coolTo(ent, m, lv).kW;
    const twmD = spec.chwC + spec.chwDT / 2;
    spec.cc = { Qd, adpD: adp, UAw: Qd / Math.max(0.5, adp - twmD), flowD: Qd / (CPW * spec.chwDT), entD: ent, lvD: lv };
    spec.cc.flowMax = spec.valveMaxFrac * spec.cc.flowD;
    // heating: coldest design hour, minimum outdoor air, air to the warm end of the supply reset (oa100 / cv: up to 35 °C)
    const th = CFG.design.heating.tdb;
    const oaH = st(th, P.wFromRH(th, 0.7, p), p), raH = st(spec.b.heatC, P.wFromRH(spec.b.heatC, 0.3, p), p);
    const mH = spec.kind === 'cv' || spec.kind === 'oa100' ? m : Math.max(spec.minOaM3s / oaH.v, spec.zones.reduce((s, z) => s + z.minM3s, 0) / raH.v);
    const mOaH = spec.kind === 'oa100' ? mH : Math.min(mH, spec.minOaM3s / oaH.v);
    // no credit for energy recovery: coils are sized to carry the unit if the wheel or pump stops (common practice)
    const entH = mix(oaH, mOaH, raH, mH - mOaH, p);
    const tOut = spec.kind === 'cv' ? 35 : spec.satHighC;
    const hwS = CFG.loads.hwDesignC;
    // and morning warm-up: half the design flow, all return air at the setback temperature, up to the night supply temperature
    const mW = 0.5 * m, QwD = mW * cpMoist(raH.w) * (spec.nightSatC - spec.b.heatSetbackC);
    const QmD = mH * cpMoist(entH.w) * (tOut - entH.t);
    const QhD = Math.max(1, QmD, spec.kind === 'cv' ? 0 : QwD);
    const Cw = QhD / (CPW * spec.hwDT), Ca = (QhD === QmD ? mH : mW) * cpMoist(entH.w);
    const Cmin = Math.min(Cw, Ca), Cmax = Math.max(Cw, Ca);
    const tIn = QhD === QmD ? entH.t : spec.b.heatSetbackC;
    const eps = Math.min(0.95, QhD / (Cmin * (hwS - tIn)));
    spec.hc = { Qd: QhD, UA: ntuCF(eps, Cmin / Cmax) * Cmin, flowD: Cw / CPW, flowMax: spec.valveMaxFrac * Cw / CPW, entD: entH, tOutD: tOut };
  }

  function recover(oa, ra, epsS, epsL, p) { return st(oa.t + epsS * (ra.t - oa.t), oa.w + epsL * (ra.w - oa.w), p); }
  // Equal flows: exhaust leaving = t_ra − εs·(t_ra − t_in) ≥ frost → t_in ≥ t_ra − (t_ra − frost)/εs
  function frostPreheatC(erv, tRa) { return tRa - (tRa - erv.frostC) / erv.epsS; }

  // ---------- reading the building engine's hour ----------
  // The loads engine (engine/loads.js) gives the room's heat balance; we keep everything except its own simple
  // ventilation term (this engine does the air handler properly) and split it across zones.
  function roomFromLoads(r, wx) {
    const c = r.components;
    const env = c.conduction + c.infiltration;
    const internal = c.people + c.lights + c.equipment + c.storage;
    const latPeopleKW = Math.max(0, r.latentComponents.people || 0); // infiltration's moisture is redone here with the real room humidity
    const sol = wx.solar, sumF = sol.N + sol.E + sol.S + sol.W;
    return { tZoneC: r.tZoneC, occupied: r.occupied, occ: r.occ, envKW: env, solarKW: c.solar, internalKW: internal, latPeopleKW,
      faceShare: sumF > 0 ? { N: sol.N / sumF, E: sol.E / sumF, S: sol.S / sumF, W: sol.W / sumF } : { N: 0.25, E: 0.25, S: 0.25, W: 0.25 },
      sensKW: env + c.solar + internal, roomQKW: r.roomQKW };
  }
  function zoneLoads(spec, room) { // + = the zone needs cooling (kW)
    const perim = spec.zones.filter((z) => z.face && z.face !== 'ALL');
    const perimShare = perim.reduce((s, z) => s + z.share, 0);
    return spec.zones.map((z) => {
      if (z.face === 'ALL') return room.sensKW;
      let q = room.internalKW * z.share;
      // perimeter: conduction + infiltration by floor share; sun through the windows of this zone's own face
      if (z.face) q += room.envKW * z.share / perimShare + room.solarKW * (room.faceShare[z.face] || 0);
      return q;
    });
  }

  function satReset(spec, oat) {
    const f = Math.min(1, Math.max(0, (oat - spec.resetOatLoC) / (spec.resetOatHiC - spec.resetOatLoC)));
    return spec.satHighC + f * (spec.satLowC - spec.satHighC);
  }

  // ---------- one hour ----------
  // wx: weather record; room: roomFromLoads(...) ; opts: { hwSupplyC, chwSupplyC, wRa0 }
  function hour(spec, wx, room, opts) {
    const o = opts || {};
    const p = wx.p || P.pAlt(CFG.town.elevM);
    const notes = [];
    const oa = st(wx.tdb, wx.w, p);
    const Tz = room.tZoneC;
    const hwS = o.hwSupplyC !== undefined ? o.hwSupplyC : L.hwSupply(spec.b, wx.tdb);
    const chwS = o.chwSupplyC !== undefined ? o.chwSupplyC : spec.chwC;
    const zl = zoneLoads(spec, room);
    const needs = zl.some((q) => Math.abs(q) > 0.5) && Math.abs(room.roomQKW) > 1e-9;
    const on = spec.kind === 'oa100' || room.occupied || needs;
    if (!on) return offHour(spec, wx, oa, Tz, notes, p);
    const occupied = room.occupied || spec.kind === 'oa100';
    const rhoStd = K.RHO_AIR_STD, cpS = K.CP_AIR;

    // supply air temperature setpoint and the zone boxes
    const heating = zl.reduce((s, q) => s + q, 0) < 0;
    let satSp;
    if (spec.kind === 'cv') {
      const V = spec.designM3s;
      satSp = Math.min(40, Math.max(spec.satLowC, Tz - zl[0] / (rhoStd * cpS * V)));
    } else satSp = satReset(spec, wx.tdb);
    // night cycle (empty building, rooms below their setback): outdoor air shut, warm air, no reheat, no economizer
    const nightHeat = !occupied && heating && spec.kind !== 'cv';
    if (nightHeat) { satSp = spec.nightSatC; notes.push(`Night cycle: the building is empty and below its setback, so the unit runs with the outdoor air shut and ${X.q('T', satSp, 0)} supply air.`); }
    const unocc = spec.kind === 'oa100' && !room.occupied ? spec.unoccFrac : 1;
    // Each box, in kW: ρ·c_p·V·ΔT with ρ in kg/m³, c_p in kJ/kg·K, V in m³/s. q > 0: the zone needs cooling.
    const rc = rhoStd * cpS;
    const zones = spec.zones.map((z, i) => {
      const q = zl[i];
      const vMin = z.minM3s * unocc, vMax = spec.kind === 'vav' ? z.maxM3s : z.maxM3s * unocc;
      let V, reheat = 0, td = satSp, unmet = 0;
      if (spec.kind === 'cv') V = vMax;
      else if (satSp > Tz) { // warm supply air (night heat): the box opens for heat, no reheat
        V = q < 0 ? Math.min(vMax, Math.max(vMin, -q / (rc * (satSp - Tz)))) : vMin;
      } else if (q > 0) {
        V = Math.min(vMax, Math.max(vMin, satSp < Tz ? q / (rc * (Tz - satSp)) : vMax));
        const cool = rc * V * (Tz - satSp);
        if (cool > q) { reheat = cool - q; td = satSp + reheat / (rc * V); } else unmet = q - cool;
      } else {
        V = vMin;
        if (spec.kind === 'vav' && -q > rc * vMin * spec.reheatRiseK) V = Math.min(z.heatMaxM3s, -q / (rc * spec.reheatRiseK)); // dual max
        reheat = Math.max(0, -q + rc * V * (Tz - satSp));
        td = satSp + reheat / (rc * V);
        if (td > spec.dischargeMaxC) { unmet = rc * V * (td - spec.dischargeMaxC); td = spec.dischargeMaxC; reheat -= unmet; }
      }
      return { name: z.name, face: z.face, loadKW: q, m3s: V, frac: V / z.maxM3s, reheatKW: reheat, dischargeC: td, unmetKW: unmet };
    });
    const Vs = zones.reduce((s, z) => s + z.m3s, 0);
    const vrpNow = vrp(spec, zones.map((z) => z.m3s), heating);
    let minOa = occupied ? (spec.kind === 'oa100' ? Vs : Math.min(Vs, spec.minOaM3s)) : 0;
    if (occupied && spec.kind !== 'oa100' && spec.minOaM3s > Vs) notes.push(`The design minimum outdoor air (${X.q('air', spec.minOaM3s)}) is more than the supply this hour; the unit runs 100 % outdoor air.`);

    // fans: duct static reset from the widest-open box, then the operating point
    const maxFrac = Math.max(...zones.map((z) => z.frac));
    const spD = spec.kind === 'cv' ? 0 : spec.spDesignPa;
    const sp = spec.kind === 'cv' ? 0 : spec.spReset ? Math.min(spD, Math.max(spec.spMinPa, spD * Math.pow(maxFrac / 0.9, 2))) : spD;
    const sf = fanPoint(spec.fan, { sp, k: spec.sysK }, Vs, spec.motorDriveEff);
    if (sf.short) notes.push('The supply fan cannot move the flow the boxes ask for at full speed: the flow is where the curves cross.');
    const offset = spec.kind === 'oa100' ? 0 : spec.offsetFrac * spec.designM3s;
    const Vr = Math.max(0, sf.Q - offset);
    const rf = fanPoint(spec.retFan, { sp: 0, k: spec.retFan.Pd / (spec.retFan.Qd * spec.retFan.Qd) }, Vr, spec.motorDriveEff);

    // the air side, iterated a few times for the return humidity and the fan heat
    let wRa = o.wRa0 !== undefined ? o.wRa0 : P.wFromRH(Tz, 0.45, p);
    // room moisture balance: supply air + infiltration (outdoor W) + people = return air
    const mInf = spec.d.H_inf / 1006, mPpl = room.latPeopleKW / 2501; // kg/s dry air, kg/s water
    const wRoom = (mS, wSa) => (mS * wSa + mInf * oa.w + mPpl) / (mS + mInf);
    const wSaFor = (mS, wTarget) => ((mS + mInf) * wTarget - mInf * oa.w - mPpl) / mS;
    let out = null;
    for (let it = 0; it < 8; it++) {
      const raRoom = st(Tz, wRa, p);
      const mS = sf.Q / P.volume(satSp, wRa, p); // dry-air kg/s through the supply fan
      const dtRf = Vr > 0 ? rf.elecKW / ((Vr / raRoom.v) * cpMoist(wRa)) : 0;
      const ra = st(Tz + dtRf, wRa, p);
      const dtSf = mS > 0 ? sf.elecKW / (mS * cpMoist(wRa)) : 0;
      const tcl = (spec.kind === 'cv' ? satSp : satSp) - dtSf; // coil leaving target
      out = airSide(spec, { oa, ra, mS, minOaKgS: Math.min(mS, minOa / oa.v), tcl, Tz, hwS, chwS, p, occupied, heating, nightHeat, wSaFor: (x) => wSaFor(mS, x) });
      out.dtSf = dtSf; out.dtRf = dtRf;
      const wNew = wRoom(mS, out.leave.w);
      if (Math.abs(wNew - wRa) < 1e-8) break;
      wRa = wNew;
    }
    const mS = out.mS;
    const sa = st(out.leave.t + sf.elecKW / (mS * cpMoist(out.leave.w)), out.leave.w, p);
    const reheatKW = zones.reduce((s, z) => s + z.reheatKW, 0);
    const reheatFlow = reheatKW / (CPW * spec.hwDT);
    const res = {
      id: spec.id, building: spec.building, hour: wx.hour, on: true, occupied, mode: out.mode, econ: out.econ, oatC: wx.tdb,
      satSpC: satSp, satC: sa.t, matC: out.ma.t, ratC: out.ra.t, tZoneC: Tz,
      supplyM3s: sf.Q, returnM3s: Vr, oaM3s: out.mOa * oa.v, oaFrac: out.mOa / mS, minOaM3s: minOa, reliefM3s: Math.max(0, out.mOa * oa.v - offset),
      states: Object.assign({}, out.states, { sa }), process: out.process.concat([['sa', 'Supply fan heat']]),
      coils: { preheatKW: out.ph.kW, heatKW: out.hc.kW, coolKW: out.cc.kW, coolSensKW: out.cc.sensKW, coolLatKW: out.cc.latKW,
        condKgS: out.cc.condKgS, dehumReheatKW: out.rh.kW, humidKW: out.hum.kW, steamKgS: out.hum.kgS, reheatKW,
        chw: { ewt: chwS, lwt: out.cc.lwt, flowKgS: out.cc.flowKgS, dT: out.cc.lwt - chwS, limited: out.cc.limited, adp: out.cc.adp, wet: out.cc.wet },
        hw: { ewt: hwS, flowKgS: out.hc.flowKgS + out.ph.flowKgS + out.rh.flowKgS + reheatFlow, lwt: NaN, ahuLwt: out.hc.lwt, limited: out.hc.limited, eps: out.hc.eps },
        reheatFlowKgS: reheatFlow },
      erv: out.ervRes,
      fans: { supply: sf, ret: rf, retLabel: spec.retLabel, dtSf: out.dtSf || 0, dtRf: out.dtRf || 0, sp },
      fanKW: sf.elecKW + rf.elecKW,
      zones, vrp: vrpNow, notes: notes.concat(out.notes),
    };
    const hwHeat = res.coils.heatKW + res.coils.preheatKW + res.coils.dehumReheatKW + reheatKW;
    res.coils.hw.lwt = res.coils.hw.flowKgS > 0 ? hwS - hwHeat / (CPW * res.coils.hw.flowKgS) : hwS;
    res.coils.hwKW = hwHeat;
    res.coils.hcFlowKgS = out.hc.flowKgS;
    res.mS = mS; res.latKW = (mPpl + mInf * (oa.w - out.ra.w)) * 2501; // room latent gain (people + infiltration), kW
    res.balance = balance(res, out, mS);
    return res;
  }

  function offHour(spec, wx, oa, Tz, notes, p) {
    notes.push('Unoccupied and the rooms are inside their setback band: the unit is off, dampers shut.');
    const z0 = spec.zones.map((z) => ({ name: z.name, face: z.face, loadKW: 0, m3s: 0, frac: 0, reheatKW: 0, dischargeC: NaN, unmetKW: 0 }));
    return { id: spec.id, building: spec.building, hour: wx.hour, on: false, occupied: false, mode: 'off', econ: { enabled: false, reason: 'unit off' }, oatC: wx.tdb,
      satSpC: NaN, satC: NaN, matC: NaN, ratC: Tz, tZoneC: Tz, supplyM3s: 0, returnM3s: 0, oaM3s: 0, oaFrac: 0, minOaM3s: 0, reliefM3s: 0,
      states: { oa, ra: st(Tz, P.wFromRH(Tz, 0.4, p), p) }, process: [],
      coils: { preheatKW: 0, heatKW: 0, coolKW: 0, coolSensKW: 0, coolLatKW: 0, condKgS: 0, dehumReheatKW: 0, humidKW: 0, steamKgS: 0, reheatKW: 0, hwKW: 0,
        chw: { ewt: spec.chwC, lwt: spec.chwC, flowKgS: 0, dT: 0 }, hw: { ewt: NaN, lwt: NaN, flowKgS: 0 }, reheatFlowKgS: 0 },
      erv: null, fans: { supply: { Q: 0, N: 0, dp: 0, eff: 0, shaftKW: 0, elecKW: 0, sp: 0 }, ret: { Q: 0, N: 0, dp: 0, eff: 0, shaftKW: 0, elecKW: 0 }, retLabel: spec.retLabel, sp: 0 },
      fanKW: 0, zones: z0, vrp: null, notes, balance: { energyKW: 0, energyErr: 0, waterKgS: 0, waterErr: 0 } };
  }

  // The coil train for one hour, given the dry-air flow and the coil-leaving target.
  function airSide(spec, a) {
    const { oa, ra, mS, tcl, hwS, chwS, p } = a;
    const notes = [];
    const none = (s) => ({ out: s, kW: 0, flowKgS: 0, limited: false });
    const econAllowed = spec.econ === 'drybulb' ? oa.t < spec.econDryBulbC : spec.econ === 'enthalpy' ? oa.h < ra.h && oa.t < spec.econEnthDbC : false;
    const econWhy = spec.econ === 'none' ? 'no economizer on this unit'
      : spec.econ === 'drybulb' ? (econAllowed ? `outdoor ${X.q('T', oa.t, 0)} is under the ${X.q('T', spec.econDryBulbC, 0)} high limit` : `outdoor ${X.q('T', oa.t, 0)} is over the ${X.q('T', spec.econDryBulbC, 0)} high limit`)
      : (econAllowed ? 'outdoor enthalpy is below the return air\u2019s' : oa.h >= ra.h ? 'outdoor enthalpy is above the return air\u2019s' : `outdoor ${X.q('T', oa.t, 0)} is over the ${X.q('T', spec.econEnthDbC, 0)} limit`);

    // 1. frost preheat + energy recovery on the outdoor air
    const mOaMin = spec.kind === 'oa100' ? mS : a.minOaKgS;
    let ph = none(oa), ervRes = null, oaT = oa;
    const ervUse = (s) => recover(s, ra, spec.erv.epsS, spec.erv.epsL, p);
    let ervMode = 'off';
    if (spec.erv && mOaMin > 0) {
      const noErvMa = mix(oa, mOaMin, ra, mS - mOaMin, p);
      if (noErvMa.t < tcl && oa.t < ra.t) ervMode = 'heat';
      else if (oa.h > ra.h && (noErvMa.t > tcl || spec.kind === 'oa100')) ervMode = 'cool';
    }
    let eps = 1;
    if (ervMode !== 'off') {
      if (ervMode === 'heat') {
        const tMin = frostPreheatC(spec.erv, ra.t);
        if (oa.t < tMin) {
          const pre = heat(oa, mOaMin, tMin, p);
          ph = { out: pre.out, kW: pre.kW, flowKgS: pre.kW / (CPW * spec.hwDT), limited: false };
          notes.push(`Frost control: outdoor air preheated to ${X.q('T', tMin, 0)} before the ${spec.erv.label} so its exhaust side stays above ${X.q('T', spec.erv.frostC, 0)}.`);
        }
        // modulate (wheel speed / bypass) so the mixed air does not overshoot the coil target
        const full = mix(ervUse(ph.out), mOaMin, ra, mS - mOaMin, p);
        if (full.t > tcl) {
          let lo = 0, hi = 1;
          for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; const s = recover(ph.out, ra, spec.erv.epsS * m, spec.erv.epsL * m, p); if (mix(s, mOaMin, ra, mS - mOaMin, p).t > tcl) hi = m; else lo = m; }
          eps = lo;
        }
      }
      const src = ph.out;
      oaT = recover(src, ra, spec.erv.epsS * eps, spec.erv.epsL * eps, p);
      const mEx = mOaMin; // equal flows
      const ex = st(ra.t - (oaT.t - src.t), ra.w - (oaT.w - src.w), p);
      ervRes = { on: true, mode: ervMode, label: spec.erv.label, epsS: spec.erv.epsS * eps, epsL: spec.erv.epsL * eps, mod: eps,
        recoveredKW: mOaMin * (oaT.h - src.h), exhaust: ex, mExKgS: mEx };
    } else if (spec.erv) ervRes = { on: false, mode: 'bypass', label: spec.erv.label, epsS: 0, epsL: 0, mod: 0, recoveredKW: 0, mExKgS: 0 };

    // 2. mixing box and economizer
    let mOa = mOaMin, econ = false;
    let ma = mix(oaT, mOa, ra, mS - mOa, p);
    if (spec.kind !== 'oa100' && !a.nightHeat && econAllowed && ma.t > tcl && oa.t < ra.t && ervMode !== 'cool') {
      econ = true;
      oaT = oa; ervRes = spec.erv ? { on: false, mode: 'bypass (economizer)', label: spec.erv.label, epsS: 0, epsL: 0, mod: 0, recoveredKW: 0, mExKgS: 0 } : null;
      ph = none(oa);
      const maAt = (m) => mix(oa, m, ra, mS - m, p).t;
      if (maAt(mS) >= tcl) mOa = mS; // integrated: 100 % outdoor air and the coil finishes
      else { let lo = mOaMin, hi = mS; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (maAt(m) > tcl) lo = m; else hi = m; } mOa = hi; }
      ma = mix(oa, mOa, ra, mS - mOa, p);
    }

    // 3. heating coil (up to the coil target), 4. cooling coil (down to it, or to the dehumidifying dew point), 5. reheat
    let s = ma, hc = none(s), cc = { out: s, kW: 0, sensKW: 0, latKW: 0, condKgS: 0, adp: NaN, lwt: chwS, flowKgS: 0, limited: false, wet: false };
    const hcCoil = { UA: spec.hc.UA, flowMax: spec.hc.flowMax };
    if (s.t < tcl - 0.05) { hc = heatingCoil(s, mS, tcl, hwS, hcCoil, p); s = hc.out; if (hc.limited) notes.push('The heating coil is at full flow and cannot reach the supply setpoint.'); }
    let coolTarget = s.t > tcl + 0.05 ? tcl : null;
    let dehum = false;
    if (spec.dehum && a.occupied) {
      const wMax = a.wSaFor(P.wFromRH(a.Tz, spec.dehumMaxRH, p));
      if (s.w > wMax) {
        // leaving = BF·entering + (1−BF)·ADP must reach wMax: pick the leaving dry bulb that does it
        const adp = P.dewPoint(Math.max(1e-4, (wMax - spec.bypass * s.w) / (1 - spec.bypass)), p);
        const tLeave = spec.bypass * s.t + (1 - spec.bypass) * adp;
        if (coolTarget === null || tLeave < coolTarget) { coolTarget = tLeave; dehum = true; }
      }
    }
    if (coolTarget !== null) {
      cc = coolingCoil(s, mS, coolTarget, { ewt: chwS, UAw: spec.cc.UAw, flowMax: spec.cc.flowMax }, spec.bypass, p);
      s = cc.out;
      if (cc.limited) notes.push(`The cooling coil is at full chilled-water flow: air leaves at ${X.q('T', s.t, 1)}, not ${X.q('T', coolTarget, 1)}.`);
    }
    let rh = none(s);
    if (dehum && s.t < tcl - 0.05) {
      const r = heatingCoil(s, mS, tcl, hwS, { UA: spec.hc.UA, flowMax: spec.hc.flowMax }, p);
      rh = r; s = r.out;
      notes.push('Dehumidifying: the cooling coil runs colder than the supply setpoint to wring water out, and the reheat coil warms the air back up.');
    }
    // 6. steam humidifier
    let hum = { kW: 0, kgS: 0 };
    if (spec.humidify && a.occupied) {
      const wMin = a.wSaFor(P.wFromRH(a.Tz, spec.humMinRH, p));
      if (s.w < wMin) {
        const kgS = mS * (wMin - s.w);
        s = steam(s, mS, kgS, HG_STEAM, p);
        hum = { kW: kgS * (HG_STEAM - CPW * 10), kgS }; // electric steam generator fed with 10 °C water
      }
    }
    const mode = econ ? (cc.kW > 0.1 ? 'econ+mech' : 'econ') : dehum ? 'dehum' : cc.kW > 0.1 ? 'mech' : hc.kW > 0.1 || ph.kW > 0.1 ? 'heat' : 'vent';
    const states = { oa, ra, ma, cc: cc.out, leave: s };
    const process = [['oa', 'Outdoor air']];
    if (ph.kW > 0) { states.ph = ph.out; process.push(['ph', 'Frost preheat']); }
    if (ervRes && ervRes.on) { states.erv = oaT; process.push(['erv', `After the ${spec.erv.label}`]); states.ex = ervRes.exhaust; }
    process.push(['ma', 'Mixed air']);
    if (ma.fog) notes.push('The mixed air is past saturation: very cold outdoor air meeting warm return air makes a mist in the mixing box (it shows left of the saturation curve).');
    if (hc.kW > 0) { states.hc = hc.out; process.push(['hc', 'Heating coil']); }
    if (cc.kW > 0) process.push(['cc', 'Cooling coil']);
    if (rh.kW > 0) { states.rh = rh.out; process.push(['rh', 'Reheat coil']); }
    if (hum.kgS > 0) { states.hum = s; process.push(['hum', 'Steam humidifier']); }
    return { mS, mOa, ma, ra, states, process, ph, hc, cc, rh, hum, ervRes, leave: s, mode,
      econ: { enabled: econ, allowed: econAllowed, type: spec.econ, reason: econWhy }, notes };
  }

  // Energy and water balances around the unit (what comes in = what goes out), kW and kg/s.
  function balance(r, out, mS) {
    const s = r.states, c = r.coils;
    const mOa = out.mOa, mRec = mS - mOa;
    const fanSf = r.fans.supply.elecKW;
    const ervGain = r.erv && r.erv.on && !r.econ.enabled ? r.erv.recoveredKW : 0;
    const inKW = mOa * s.oa.h + mRec * s.ra.h + c.preheatKW + ervGain + c.heatKW + c.dehumReheatKW + c.steamKgS * HG_STEAM + fanSf;
    const outKW = mS * s.sa.h + c.coolKW + c.condKgS * CPW * s.cc.t; // condensate leaves at the coil-leaving air temperature (Eq. 44)
    const ervW = r.erv && r.erv.on && !r.econ.enabled ? mOa * (s.erv.w - (s.ph || s.oa).w) : 0;
    const inW = mOa * s.oa.w + mRec * s.ra.w + c.steamKgS + ervW;
    const outW = mS * s.sa.w + c.condKgS;
    return { energyKW: inKW - outKW, energyErr: (inKW - outKW) / Math.max(1, Math.abs(c.coolKW) + c.heatKW + c.hwKW + fanSf + mS * 10),
      waterKgS: inW - outW, waterErr: (inW - outW) / Math.max(1e-9, inW) };
  }

  // same output as toLocaleString('en-US', ...), with one formatter per digit count (it was the hot spot of a campus year)
  const NF = {};
  const nf = (d) => { if (!NF[d]) NF[d] = new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); return NF[d]; };
  const fmt = (v, d = 0) => (isFinite(v) ? nf(d).format(Number(v)) : '–');

  // ---------- the campus's units, days, and the hand-off numbers for the plants and the meters ----------
  function units(over) { return (CFG.ahus || []).map((c) => makeSpec(c, over)); }

  // A building's loads for the 24 hours of one day (two weeks of warm-up before it), then the unit on each hour.
  function day(spec, recs, startHour) {
    const from = Math.max(0, startHour - 24 * 14);
    const slice = recs.slice(from, startHour + 24);
    const lr = L.run(spec.b, slice, { cycles: 1 });
    const hrs = lr.hours.slice(-24);
    const wxs = slice.slice(-24);
    let wRa0;
    return hrs.map((bh, i) => { const r = hour(spec, wxs[i], roomFromLoads(bh, wxs[i]), { wRa0 }); if (r.on) wRa0 = r.states.ra.w; r.loads = bh; r.wx = wxs[i]; return r; });
  }
  function designDay(spec, dayRecs) {
    const lr = L.run(spec.b, dayRecs, { cycles: 10 });
    let wRa0;
    return lr.hours.map((bh, i) => { const r = hour(spec, dayRecs[i], roomFromLoads(bh, dayRecs[i]), { wRa0 }); if (r.on) wRa0 = r.states.ra.w; r.loads = bh; r.wx = dayRecs[i]; return r; });
  }
  // What one hour asks of the plants and the meters (contract shapes: kW, kg/s, °C).
  function handoff(r) {
    return { fanElecKW: r.fanKW, humidElecKW: r.coils.humidKW,
      chw: { loadKW: r.coils.coolKW, flowKgS: r.coils.chw.flowKgS, returnC: r.coils.chw.lwt, supplyC: r.coils.chw.ewt },
      hw: { loadKW: r.coils.hwKW, flowKgS: r.coils.hw.flowKgS, returnC: r.coils.hw.lwt, supplyC: r.coils.hw.ewt } };
  }
  // Trend points (docs/POINTS.md): `CAMPUS/<BUILDING>/<AHU>/<POINT>`, read from ctx.ahu[<spec.pointBase>].
  function points(spec) {
    const b = spec.pointBase, g = (c, k) => c.ahu[b][k];
    return [
      ['analog', `${b}/SAT`, 'degC', `${spec.buildingName} ${spec.id} supply air temperature`, (c) => g(c, 'satC')],
      ['analog', `${b}/SAT_SP`, 'degC', `${spec.buildingName} ${spec.id} supply air temperature setpoint`, (c) => g(c, 'satSpC')],
      ['analog', `${b}/MAT`, 'degC', `${spec.buildingName} ${spec.id} mixed air temperature`, (c) => g(c, 'matC')],
      ['analog', `${b}/RAT`, 'degC', `${spec.buildingName} ${spec.id} return air temperature`, (c) => g(c, 'ratC')],
      ['analog', `${b}/OA_FRAC`, '%', `${spec.buildingName} ${spec.id} outdoor air fraction`, (c) => 100 * g(c, 'oaFrac')],
      ['analog', `${b}/AIRFLOW`, 'm3/s', `${spec.buildingName} ${spec.id} supply airflow`, (c) => g(c, 'supplyM3s')],
      ['analog', `${b}/FAN_KW`, 'kW', `${spec.buildingName} ${spec.id} supply + return fan electric power`, (c) => g(c, 'fanKW')],
      ['analog', `${b}/SF_SPEED`, '%', `${spec.buildingName} ${spec.id} supply fan speed`, (c) => 100 * g(c, 'fans').supply.N],
      ['analog', `${b}/COOL`, 'kW', `${spec.buildingName} ${spec.id} cooling coil load`, (c) => g(c, 'coils').coolKW],
      ['analog', `${b}/HEAT`, 'kW', `${spec.buildingName} ${spec.id} heating, preheat and reheat (hot water)`, (c) => g(c, 'coils').hwKW],
      ['analog', `${b}/CHW_FLOW`, 'kg/s', `${spec.buildingName} ${spec.id} chilled water flow`, (c) => g(c, 'coils').chw.flowKgS],
      ['analog', `${b}/HW_FLOW`, 'kg/s', `${spec.buildingName} ${spec.id} hot water flow`, (c) => g(c, 'coils').hw.flowKgS],
      ['binary', `${b}/ECON`, '', `${spec.buildingName} ${spec.id} economizer on`, (c) => !!g(c, 'econ').enabled],
      ['binary', `${b}/RUN`, '', `${spec.buildingName} ${spec.id} running`, (c) => !!g(c, 'on')],
    ];
  }

  // ---------- the psychrometric chart's lines (for the page) ----------
  function chartLines(p, tMin, tMax) {
    const ts = []; for (let t = tMin; t <= tMax + 1e-9; t += 0.5) ts.push(t);
    const rh = [0.2, 0.4, 0.6, 0.8, 1].map((f) => ({ rh: f, pts: ts.map((t) => [t, P.wFromRH(t, f, p)]) }));
    const hs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((h) => ({ h, pts: ts.map((t) => [t, (h - 1.006 * t) / (2501 + 1.86 * t)]).filter(([t, w]) => w >= 0 && w <= P.satW(t, p)) }));
    return { rh, h: hs };
  }

  // ---------- the maths behind every number (page: click a number) ----------
  function calcSheet(spec, r) {
    const F = (c, d = 1) => X.qq('T', c, d);
    const cfm = (m3) => X.qq('air', m3, [0, 2]);
    const gpm = (kg) => X.qq('flow', kg, [0, 1]);
    const mbh = (kw) => X.qq('P', kw, [0, 1]);
    const s = r.states, c = r.coils, f = r.fans || {};
    const list = [];
    const add = (id, group, label, formula, plug, value, meaning) => list.push({ id, group, label, formula, plug, value, meaning });
    if (!r.on) { add('off', 'Unit', 'Unit off', 'occupied OR a zone outside its setback band', 'unoccupied, rooms inside the band', 'off', 'Nobody is in and no room needs anything, so the fans stop and the outdoor air damper shuts.'); return list; }
    const v = r.vrp;
    add('oa', 'Air', 'Outdoor air', 'measured: dry bulb + humidity ratio', `${F(s.oa.t)}, ${X.q('grains', s.oa.w, [0, 1])}, h = ${fmt(s.oa.h, 1)} kJ/kg`, F(s.oa.t), 'The made-up town\u2019s weather for this hour.');
    add('ra', 'Air', 'Return air', 't_ra = t_room + return fan heat; W_ra = W_sa + q_latent/(ṁ·h_fg)', `${F(r.tZoneC)} + ${fmt(f.dtRf, 2)} K; room latent ${mbh(r.latKW)}`, `${F(s.ra.t)}, ${fmt(s.ra.rh * 100)} % RH`, 'Room air on its way back: a little warmer from the return fan, a little wetter from people breathing and outdoor air leaking in.');
    add('ma', 'Mixing', 'Mixed air', 'ṁ₃h₃ = ṁ₁h₁ + ṁ₂h₂ ; ṁ₃W₃ = ṁ₁W₁ + ṁ₂W₂ (ASHRAE adiabatic mixing)',
      `${fmt(100 * r.oaFrac)} % outdoor at ${X.q('T', (s.erv || s.oa).t, 1)} + ${fmt(100 - 100 * r.oaFrac)} % return at ${X.q('T', s.ra.t, 1)}`, F(s.ma.t),
      'Two airstreams blend; the result lies on the straight line between them on the chart, closer to the bigger stream.');
    add('oafrac', 'Mixing', 'Outdoor air fraction', r.econ.enabled ? 'economizer: open until t_mixed = coil target (or 100 %)' : 'minimum: V_ot / V_supply',
      r.econ.enabled ? `target ${F(r.satSpC - f.dtSf)}` : `${cfm(r.minOaM3s)} / ${cfm(r.supplyM3s)}`, `${fmt(100 * r.oaFrac)} %`,
      `${r.econ.enabled ? 'Free cooling: cool outdoor air replaces chilled water.' : 'Only what 62.1 asks for.'} Economizer: ${r.econ.reason}.`);
    if (v) add('vot', 'Ventilation (62.1)', 'Minimum outdoor air V_ot', v.single ? 'V_ot = ΣV_oz = Σ(R_p·P_z + R_a·A_z)/E_z' : 'V_ot = V_ou / E_v ; V_ou = D·ΣR_p·P_z + ΣR_a·A_z ; E_v from max Z_pz',
      v.single ? `E_z = ${v.Ez}` : `D = ${v.D}, E_z = ${v.Ez}, V_ou = ${cfm(v.Vou)}, max Z_pz = ${fmt(v.zpMax, 2)} → E_v = ${v.Ev}${v.evOk ? '' : ' (past the table: 62.1 Appendix A needed; 0.5 used)'}`,
      cfm(v.Vot), 'Outdoor air for people and for the building itself. In a multi-zone VAV system the zone that needs the most outdoor air for its share of supply sets E_v: lower E_v, more outdoor air at the unit. The page shows this hour\u2019s E_v; the damper minimum uses the design value.');
    if (r.erv) add('erv', 'Energy recovery', `Energy recovery (${r.erv.label})`, 't₂ = t₁ + ε_s·(t_ra − t₁) ; W₂ = W₁ + ε_l·(W_ra − W₁)',
      r.erv.on ? `ε_s = ${fmt(r.erv.epsS, 2)}, ε_l = ${fmt(r.erv.epsL, 2)} (${fmt(100 * r.erv.mod)} % of full)` : 'bypassed', r.erv.on ? `${mbh(r.erv.recoveredKW)} recovered` : 'off',
      'The exhaust air hands its warmth (and with a wheel, its moisture) to the incoming outdoor air. It is bypassed when cool outdoor air is wanted.');
    if (c.preheatKW > 0) add('ph', 'Coils', 'Frost preheat', 't_in ≥ t_ra − (t_ra − t_frost)/ε_s', `t_frost = ${F(spec.erv.frostC, 0)}, ε_s = ${spec.erv.epsS}`, mbh(c.preheatKW), 'Warms the coldest outdoor air just enough that the exhaust leaving the recovery device does not freeze its own moisture.');
    add('hc', 'Coils', 'Heating coil', 'Q = ε·C_min·(t_water,in − t_air,in), counterflow ε-NTU, UA sized at the heating design hour',
      c.heatKW > 0 ? `UA = ${fmt(spec.hc.UA, 2)} kW/K, water in ${F(c.hw.ewt)}, ε = ${fmt(c.hw.eps, 2)}, valve flow ${gpm(c.hcFlowKgS || 0)}` : 'not needed this hour', mbh(c.heatKW),
      'Hot water warms the mixed air up to the coil target. The valve opens until the coil delivers exactly that.');
    add('cc', 'Coils', 'Cooling coil', 'q = ṁ[(h₁ − h₂) − (W₁ − W₂)·h_w] ; leaving = BF·entering + (1 − BF)·ADP',
      c.coolKW > 0 ? `ṁ = ${fmt(r.mS, 2)} kg/s, h ${fmt((s.hc || s.ma).h, 1)} → ${fmt(s.cc.h, 1)} kJ/kg, BF = ${spec.bypass}, ADP = ${F(c.chw.adp)}` : 'not needed this hour',
      `${X.q('cool', c.coolKW, 1)} (${fmt(c.coolKW, 1)} kW)`, 'Chilled water cools the air; if the coil surface (the apparatus dew point) is below the air\u2019s dew point, water condenses and drains away (latent cooling).');
    add('shr', 'Coils', 'Sensible / latent split', 'sensible = ṁ·c_p·(t₁ − t₂) ; latent = total − sensible', `${mbh(c.coolSensKW)} + ${mbh(c.coolLatKW)}`,
      c.coolKW > 0 ? `SHR ${fmt(c.coolSensKW / c.coolKW, 2)}` : '–', 'How much of the cooling lowers temperature and how much removes moisture. Humid days and 100 % outdoor air units have a low sensible heat ratio.');
    add('cond', 'Coils', 'Condensate', 'ṁ_w = ṁ_a·(W₁ − W₂)', `${fmt(r.mS || 0, 2)} kg/s × ${fmt(1000 * ((s.hc || s.ma).w - s.cc.w), 2)} g/kg`, `${fmt(c.condKgS * 3600 / 3.785, 1)} gal/h (${fmt(c.condKgS * 3600, 1)} kg/h)`, 'Water wrung out of the air; it runs down the drain pan.');
    add('chw', 'Water', 'Chilled water to the chiller', 'ṁ_w = q / (c_p·ΔT) ; mean water = ADP − q/UA_w ; LWT = 2·mean − EWT',
      `UA_w = ${fmt(spec.cc.UAw, 1)} kW/K, EWT ${F(c.chw.ewt)}`, `${gpm(c.chw.flowKgS)}, back at ${F(c.chw.lwt)} (ΔT ${X.q('dT', c.chw.dT, 1)})`,
      'What this coil asks of the chilled-water plant. A big ΔT means less pumping and happier chillers; a coil starved of capacity drags ΔT down ("low ΔT syndrome").');
    add('hw', 'Water', 'Hot water to the boiler / heat pump', 'ṁ_w = Σ q_coil / (c_p·ΔT)', `heating ${mbh(c.heatKW)} + preheat ${mbh(c.preheatKW)} + reheat ${mbh(c.reheatKW + c.dehumReheatKW)}, supply ${F(c.hw.ewt)}`,
      `${gpm(c.hw.flowKgS)}`, 'All the hot water this unit and its boxes use, as the boiler or heat pump sees it.');
    add('reheat', 'Zones', 'VAV box reheat', 'q = ρ·c_p·V·(t_discharge − t_supply)', `${r.zones.length} boxes`, mbh(c.reheatKW),
      'Boxes that are at their minimum flow with too-cold supply air warm it back up. Cooling air then reheating it is the price of VAV with reheat; supply air reset trims it.');
    if (c.humidKW > 0) add('hum', 'Coils', 'Steam humidifier', 'ṁ_steam = ṁ_a·(W_target − W) ; Δh/ΔW = h_g', `h_g = ${HG_STEAM} kJ/kg`, `${fmt(c.steamKgS * 3600, 1)} kg/h, ${fmt(c.humidKW, 1)} kW electric`, 'Adds water to dry winter air so the room does not fall below 30 % RH.');
    add('sat', 'Air', 'Supply air', spec.kind === 'cv' ? 't_sa = t_room − q_zone/(ρ·c_p·V)' : `t_sa,sp = reset between ${X.q('T', 12.8)} (warm outside) and ${X.q('T', 15.6)} (cool outside)`,
      `setpoint ${F(r.satSpC)}; fan heat +${X.q('dT', f.dtSf, 1)}`, F(r.satC), 'The air leaving the unit. Supply air reset lets it run warmer in cool weather: less reheat at the boxes, more free cooling.');
    add('sf', 'Fans', 'Supply fan', 'Δp_fan = p₀·N² − c·Q² ; Δp_sys = SP + k·Q² ; P = Q·Δp/η',
      `Q = ${cfm(f.supply.Q)}, SP = ${X.q('pa', f.sp, [2, 0])}, Δp = ${X.q('pa', f.supply.dp, [2, 0])}, η = ${fmt(100 * f.supply.eff)} %`,
      `${fmt(f.supply.elecKW, 1)} kW at ${fmt(100 * f.supply.N)} % speed`, 'Where the fan curve meets the duct\u2019s curve. Static pressure reset lowers SP when no box is wide open: the system curve drops and power falls almost with the cube of flow.');
    add('rf', 'Fans', spec.retLabel, 'Δp = k·Q² (through zero) → P ∝ N³ (affinity laws)', `Q = ${cfm(f.ret.Q)}, Δp = ${X.q('pa', f.ret.dp, [2, 0])}`, `${fmt(f.ret.elecKW, 1)} kW`,
      spec.kind === 'oa100' ? 'Lab exhaust: everything supplied leaves through the exhaust fan.' : 'Tracks the supply fan minus a fixed offset so the building stays slightly pressurized; the rest leaves through the relief damper.');
    add('bal', 'Checks', 'Energy and water balance', 'Σ in − Σ out (enthalpy flows, coils, fan heat, steam, condensate)', `${fmt(r.balance.energyKW, 3)} kW, ${fmt(r.balance.waterKgS * 3600, 3)} kg/h`,
      Math.abs(r.balance.energyErr) < 0.005 ? 'closes' : 'does NOT close', 'Everything that goes into the unit comes out: energy and water are both counted.');
    return list;
  }

  return { VERSION: '1.0.0', DEFAULTS, EV_TABLE, HG_STEAM, mix, heat, coolTo, steam, st, tFromHW, cpMoist, coolingCoil, heatingCoil, effCF, ntuCF,
    makeFan, fanCurve, fanEff, sysCurve, fanPoint, evFromZp, vrp, makeSpec, units, recover, frostPreheatC, roomFromLoads, zoneLoads, satReset,
    hour, day, designDay, handoff, points, chartLines, calcSheet };
});
