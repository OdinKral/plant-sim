/* engine/boiler.js: hot-water boilers (condensing and non-condensing) and a boiler plant, on the shared contract.
 *
 * Pure functions, no DOM. SI inside (°C, kW, kg/s); the page converts to °F, MBH, gpm.
 * Everything here is invented or "typical": no real equipment, no brand ratings, no real site.
 *
 * The chain, one hour at a time:
 *   OAT ─► reset schedule ─► supply setpoint Ts
 *   load + Ts ─► emitter law (Q ∝ ΔT_mean^n) ─► coil return Tr, coil flow ─► secondary flow Fs (valves, bypass)
 *   N boilers staged (few at high fire | many at low fire) ─► primary flow Fp ─► decoupler blend ─► boiler entering Tbe
 *   each boiler: firing rate ─► excess air (O2) ─► flue products ─► dew point ─► flue temp = Tbe + approach(firing)
 *     ─► heat-loss method (dry flue, latent, vapour, condensate, jacket, purge) ─► efficiency (HHV) ─► gas, CO2
 *
 * Combustion: natural gas taken as methane, CH4 + 2λ(O2 + 3.76 N2) → CO2 + 2 H2O + 2(λ-1) O2 + 7.52λ N2
 * (same reaction as Purdue ME 418 "Methane Furnace Combustion Example", J. Braun 2024; their efficiency table is a test).
 * Saturation pressure: IAPWS-IF97 Region 4 (exact equations; verification values are a test).
 * Rated test point: DOE/AHRI 1500-2015, 80 °F in / 180 °F out (81 FR 79224, 2016-11-10, section III.F).
 * CO2: EPA GHG Emission Factors Hub, natural gas 53.06 kg CO2 / MMBtu (HHV).
 *
 * Antecedents (credited, not ported): plant-sim src/sim.js boilerEff table (replaced by this physics);
 * an earlier private project (linear efficiency vs return); hvac-flow-sim (part-load curve).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    let cfg = null;
    try { cfg = require('../config.js'); } catch (e) { /* engine works without an instance config */ }
    module.exports = factory(require('./contract.js'), cfg);
  } else {
    root.Engine = root.Engine || {};
    root.Engine.boiler = factory(root.Engine.contract, root.CampusConfig || null);
  }
})(typeof self !== 'undefined' ? self : this, function (K, CFG) {
  'use strict';
  const CP_W = K.CP_WATER;
  const C = K.U.C; // °F → °C, so defaults read the way a US plant is set up

  // ======================= DEFAULTS: the method's own numbers in ONE place =======================
  // Instance values (design day, water temperatures, tariff, the boilers on this campus) come from src/config.js when
  // it is loaded (instanceOverrides below); these are the fallbacks and the "typical" unit shapes.
  const DEFAULTS = {
    fuel: { name: 'natural gas (as methane)', hhvKJmol: 890.6, lhvKJmol: 802.3, molarMass: 16.043, co2KgPerMMBtu: 53.06 },
    airC: 20, // combustion air and boiler room temperature
    pressureKPa: 101.325,
    // "Typical" units, labelled as such on the page: shapes like catalogue curves, not any product's ratings.
    condensing: {
      type: 'condensing', ratedInputKW: 586, // 2,000 MBH input
      turndown: 10, o2FullPct: 4.0, o2LowPct: 5.5, // premix burners run leaner at low fire
      approachLowK: 2.0, approachFullK: 9.0, // flue leaves this much above the entering water (low → full fire)
      jacketFrac: 0.0025, // jacket loss at 70 °C water / 20 °C room, as a fraction of rated input
      designDTK: 20 / 1.8, // 20 °F: the boiler pump's flow at rated output
      minFlowFrac: 0.25, // flow switch: below this fraction of design flow the burner will not fire
      maxLwtC: 88, // high limit (190 °F)
      cycleWaterKg: 400, diffK: 5.6, // water the burner heats between on and off; on/off differential (10 °F)
      minCycleMin: 10, purgeS: 60, // anti-short-cycle (shortest on+off); pre+post purge at full-fire airflow
      cdCycling: 0.2, // cycling degradation C_D, mid of the 0.15-0.25 range (Wijeysundera 2016, p. 642); 0 = purge only
      minReturnC: null,
    },
    noncondensing: {
      type: 'noncondensing', ratedInputKW: 586,
      turndown: 4, o2FullPct: 5.0, o2LowPct: 7.0,
      approachLowK: 70, approachFullK: 130, // flue 300-400 °F
      jacketFrac: 0.01, designDTK: 11.1, minFlowFrac: 0.25, maxLwtC: 93,
      cycleWaterKg: 600, diffK: 5.6, minCycleMin: 10, purgeS: 60,
      cdCycling: 0.2,
      minReturnC: 60, // 140 °F: below this flue gas condenses on surfaces not built for it (typical guidance)
    },
    plant: {
      boilerType: 'condensing', count: 3,
      designLoadKW: 1200, designOatC: C(0), balanceOatC: C(60), lockoutOatC: C(65), // 0 °F, 60 °F, 65 °F
      reset: { oatLoC: C(0), hwsHiC: C(180), oatHiC: C(60), hwsLoC: C(120) }, // 0 °F→180 °F, 60 °F→120 °F
      emitter: { designSupplyC: C(180), designReturnC: C(150), roomC: C(68), n: 1.3 }, // 180/150 °F radiation
      valves: 'two-way', // 'two-way' (variable flow) | 'three-way' (constant flow, bypass at each coil)
      secMinFrac: 0.2, // two-way: secondary pump minimum flow (bypass valve) as a fraction of design
      piping: 'primary-secondary', // | 'variable-primary'
      staging: 'leadLag', // | 'manyLowFire'
      prices: { gasPerTherm: 1.2 },
    },
  };
  const FALLBACK_PLANT = JSON.parse(JSON.stringify(DEFAULTS.plant)); // the 180/150 °F, 0 °F design plant the tests pin

  // ======================= instance config (src/config.js, docs/ENGINE.md "Instance config") =======================
  (function instanceOverrides(cfg) {
    if (!cfg) return;
    const pl = DEFAULTS.plant;
    if (cfg.design && cfg.design.heating && isFinite(cfg.design.heating.tdb)) { pl.designOatC = cfg.design.heating.tdb; pl.reset.oatLoC = cfg.design.heating.tdb; }
    const L = cfg.loads;
    if (L && isFinite(L.hwDesignC) && isFinite(L.hwDT)) {
      pl.emitter.designSupplyC = L.hwDesignC; pl.emitter.designReturnC = L.hwDesignC - L.hwDT;
      pl.reset.hwsHiC = L.hwDesignC;
      if (isFinite(L.hwMildC)) pl.reset.hwsLoC = L.hwMildC;
      if (isFinite(L.heatC)) pl.emitter.roomC = L.heatC;
    }
    if (cfg.tariff && isFinite(cfg.tariff.gasPerTherm)) pl.prices.gasPerTherm = cfg.tariff.gasPerTherm;
    const boilers = (cfg.equipment || []).filter((e) => e.kind === 'boiler');
    if (boilers.length) {
      const s0 = boilers[0].spec || {};
      pl.count = boilers.length;
      if (s0.type) pl.boilerType = s0.type;
      if (isFinite(s0.ratedInputKW)) { DEFAULTS.condensing.ratedInputKW = s0.ratedInputKW; DEFAULTS.noncondensing.ratedInputKW = s0.ratedInputKW; }
      if (isFinite(s0.designLoadKW)) pl.designLoadKW = s0.designLoadKW;
    }
  })(CFG);

  // ======================= water: IAPWS-IF97 Region 4 (saturation line) =======================
  const N4 = [0, 0.11670521452767e4, -0.72421316703206e6, -0.17073846940092e2, 0.12020824702470e5, -0.32325550322333e7,
    0.14915108613530e2, -0.48232657361591e4, 0.40511340542057e6, -0.23855557567849, 0.65017534844798e3];
  /** Saturation pressure, kPa, of water at T °C (IF97 eq. 30). */
  function psatKPa(tC) {
    const T = tC + 273.15, n = N4;
    const th = T + n[9] / (T - n[10]);
    const A = th * th + n[1] * th + n[2], B = n[3] * th * th + n[4] * th + n[5], C = n[6] * th * th + n[7] * th + n[8];
    return Math.pow((2 * C) / (-B + Math.sqrt(B * B - 4 * A * C)), 4) * 1000;
  }
  /** Saturation temperature, °C, at p kPa (IF97 eq. 31): the dew point of a vapour at that partial pressure. */
  function tsatC(pKPa) {
    const n = N4, beta = Math.pow(pKPa / 1000, 0.25);
    const E = beta * beta + n[3] * beta + n[6], F = n[1] * beta * beta + n[4] * beta + n[7], G = n[2] * beta * beta + n[5] * beta + n[8];
    const D = (2 * G) / (-F - Math.sqrt(F * F - 4 * E * G));
    return (n[10] + D - Math.sqrt((n[10] + D) * (n[10] + D) - 4 * (n[9] + n[10] * D))) / 2 - 273.15;
  }
  /** Latent heat of water, kJ/mol, linear fit to steam tables 0-100 °C (44.0 at 25 °C, 40.65 at 100 °C). */
  const hfgKJmol = (tC) => 45.05 - 0.04415 * tC;
  // Mean molar heat capacities 20-250 °C, J/mol·K (NIST-JANAF averages): simplification named on the page.
  const CP = { CO2: 38.5, H2O: 33.8, O2: 29.6, N2: 29.15, liq: 75.3 };

  // ======================= combustion =======================
  /** Air ratio λ from dry flue O2 (fraction): O2 = 2(λ-1)/(1 + 2(λ-1) + 7.52λ) solved for λ. */
  const lambdaFromO2 = (o2) => (2 - o2) / (2 - 9.52 * o2);
  /** Products per mole of methane at air ratio λ, and what follows from them. */
  function combustion(lambda, pKPa) {
    const p = pKPa || DEFAULTS.pressureKPa;
    const n = { CO2: 1, H2O: 2, O2: 2 * (lambda - 1), N2: 7.52 * lambda };
    const dry = n.CO2 + n.O2 + n.N2, wet = dry + n.H2O;
    const pv = (n.H2O / wet) * p;
    return { lambda, excessAir: lambda - 1, n, dry, wet, o2DryPct: (100 * n.O2) / dry, co2DryPct: (100 * n.CO2) / dry,
      h2oWetPct: (100 * n.H2O) / wet, pvKPa: pv, dewPointC: tsatC(pv) };
  }
  /**
   * Heat-loss method (indirect efficiency): what leaves up the flue and down the drain, per mole of fuel, relative to
   * products at the air temperature with all water liquid (the HHV reference). Returns kJ/mol pieces and the
   * combustion efficiency 1 - losses/HHV. `condense` false = no condensate credit (non-condensing heat exchanger).
   */
  function flueLosses(lambda, flueC, opts) {
    const o = opts || {};
    const airC = o.airC == null ? DEFAULTS.airC : o.airC, hhv = o.hhvKJmol || DEFAULTS.fuel.hhvKJmol;
    const c = combustion(lambda, o.pKPa);
    const dT = flueC - airC;
    let nv = c.n.H2O;
    if (o.condense !== false && flueC < c.dewPointC) {
      const x = psatKPa(flueC) / (o.pKPa || DEFAULTS.pressureKPa); // saturated at the flue exit
      nv = Math.min(c.n.H2O, (c.dry * x) / (1 - x));
    }
    const nc = c.n.H2O - nv;
    const dry = (c.n.CO2 * CP.CO2 + c.n.O2 * CP.O2 + c.n.N2 * CP.N2) * dT / 1000;
    const latent = nv * hfgKJmol(airC);
    const vapour = (nv * CP.H2O * dT) / 1000;
    const condensate = (nc * CP.liq * dT) / 1000;
    const total = dry + latent + vapour + condensate;
    return { comb: c, flueC, dry, latent, vapour, condensate, total, eff: 1 - total / hhv,
      condensedFrac: nc / c.n.H2O, condensateKgPerMolFuel: (nc * 18.015) / 1000 };
  }

  // ======================= one boiler (the contract's equipment model) =======================
  const spec = (type, over) => Object.assign({}, DEFAULTS[type === 'noncondensing' ? 'noncondensing' : 'condensing'], over || {});
  const lerp = (a, b, f) => a + (b - a) * f;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const minFire = (s) => 1 / s.turndown;
  const designFlow = (s) => (s.ratedInputKW * 0.9) / (CP_W * s.designDTK); // flow at ~rated output and design ΔT
  /** Fraction of the way from min fire to full fire (0..1). */
  const fireSpan = (s, fire) => clamp((fire - minFire(s)) / (1 - minFire(s)), 0, 1);
  /** Excess air and flue temperature at a firing rate (fraction of rated input) and entering water temperature. */
  function operatingPoint(s, fire, ewtC) {
    const f = fireSpan(s, fire);
    const o2Pct = lerp(s.o2LowPct, s.o2FullPct, f);
    const lambda = lambdaFromO2(o2Pct / 100);
    const approachK = lerp(s.approachLowK, s.approachFullK, f);
    return { o2Pct, lambda, approachK, flueC: ewtC + approachK };
  }
  /** Jacket (casing) loss, kW, scales with water above room temperature. */
  const jacketKW = (s, waterC, airC) => s.jacketFrac * s.ratedInputKW * Math.max(0, waterC - airC) / (70 - 20);
  /** Combustion efficiency (flue + drain only) at a firing rate and entering water. */
  function combustionEff(s, fire, ewtC, airC) {
    const op = operatingPoint(s, fire, ewtC);
    const L = flueLosses(op.lambda, op.flueC, { airC: airC == null ? DEFAULTS.airC : airC, condense: s.type !== 'noncondensing' });
    return Object.assign({ op }, L);
  }

  function capacityKW(s, cond) {
    const ewt = cond && cond.enteringWaterC != null ? cond.enteringWaterC : 60;
    const air = cond && cond.airC != null ? cond.airC : DEFAULTS.airC;
    return Math.max(0, s.ratedInputKW * combustionEff(s, 1, ewt, air).eff - jacketKW(s, ewt + 5, air));
  }

  /**
   * One hour of one boiler. input = { mode:'heat', loadKW, enteringWaterC, leavingSetpointC, flowKgS?, oatC, airC? }.
   * Modulates between min and full fire; below min fire it cycles (on fraction, cycles per hour, purge losses).
   */
  function simulate(s, input) {
    const air = input.airC != null ? input.airC : DEFAULTS.airC;
    const ewt = input.enteringWaterC, load = Math.max(0, input.loadKW);
    const flow = input.flowKgS != null ? input.flowKgS : designFlow(s);
    const notes = [];
    const off = (why) => ({ outputKW: 0, inputKW: 0, fuel: 'gas', efficiency: 0, kwPerTon: null, leavingWaterC: ewt, flowKgS: flow,
      staging: 0, unmetKW: load, notes: why ? [why] : [], firing: 0, onFraction: 0, cyclesPerHour: 0,
      losses: { dry: 0, latent: 0, vapour: 0, condensate: 0, jacket: 0, purge: 0, startup: 0 }, plf: 1, gasThermsH: 0, co2KgH: 0, condensateKgH: 0 });
    if (!(load > 0)) return off();
    if (flow < s.minFlowFrac * designFlow(s)) return off(`Flow ${flow.toFixed(2)} kg/s is below the boiler's minimum ${(s.minFlowFrac * designFlow(s)).toFixed(2)} kg/s: the flow switch keeps the burner off.`);
    const top = Math.min(input.leavingSetpointC == null ? s.maxLwtC : input.leavingSetpointC, s.maxLwtC);
    const roomToSetpoint = flow * CP_W * (top - ewt);
    if (!(roomToSetpoint > 0)) return off('Water is already at the setpoint: nothing to add.');
    const cap = capacityKW(s, { enteringWaterC: ewt, airC: air });
    const out = Math.min(load, cap, roomToSetpoint);
    if (out < load - 1e-9) notes.push(out === cap ? 'At full fire: the load is more than this boiler can make.' : 'Limited by the leaving-water setpoint or high limit.');
    const lwt = ewt + out / (flow * CP_W);
    const jac = jacketKW(s, (ewt + lwt) / 2, air);

    // Modulating: find the firing rate whose heat to water covers output + jacket (fixed point; efficiency moves slowly).
    let fire = clamp((out + jac) / (s.ratedInputKW * 0.9), 0, 1), ce;
    for (let i = 0; i < 30; i++) { ce = combustionEff(s, Math.max(fire, minFire(s)), ewt, air); fire = clamp((out + jac) / (s.ratedInputKW * ce.eff), 0, 1); }
    let onFraction = 1, cycles = 0, purge = 0, firing = fire, inputKW, plf = 1, startupKW = 0;
    if (fire >= minFire(s)) {
      ce = combustionEff(s, fire, ewt, air);
      inputKW = (out + jac) / ce.eff;
    } else {
      // Cycling at min fire. On/off with a differential on a water mass C (classic thermostat result):
      //   t_on = C·ΔT/(Q_min − Q), t_off = C·ΔT/Q  ⇒  cycles/h = 3600·Q_min/(C·ΔT) · f(1 − f), f = Q/Q_min.
      firing = minFire(s);
      ce = combustionEff(s, firing, ewt, air);
      const qMin = s.ratedInputKW * firing * ce.eff; // heat to water while firing
      const C = s.cycleWaterKg * CP_W;
      const op = operatingPoint(s, 1, ewt);
      const airKgS = (s.ratedInputKW / DEFAULTS.fuel.hhvKJmol) * 2 * op.lambda * 4.76 * 0.02897; // full-fire air, kg/s
      const purgeKJ = airKgS * 1.006 * Math.max(0, (ewt + lwt) / 2 - air) * s.purgeS; // air leaves near water temperature
      for (let i = 0; i < 20; i++) {
        onFraction = clamp((out + jac + purge) / qMin, 0, 1);
        cycles = Math.min((3600 * qMin) / (C * s.diffK) * onFraction * (1 - onFraction), 60 / s.minCycleMin);
        purge = (cycles * purgeKJ) / 3600; // kW averaged over the hour
      }
      onFraction = clamp((out + jac + purge) / qMin, 0, 1);
      inputKW = s.ratedInputKW * firing * onFraction;
      // Cycling degradation (improvement 8): the lumped part-load factor PLF = 1 − C_D·(1 − run fraction) that the heat
      // pump already uses (Wijeysundera, Principles of HVAC, 2016, p. 642: C_D typically 0.15-0.25). C_D lumps ALL
      // start/stop penalties: purge air, warming the metal and water each start, flue draught while off. The purge above
      // is one named piece of it, so the rest ("start-up") is what the lump adds beyond purge; never below zero.
      const cd = s.cdCycling || 0;
      const run = clamp((out + jac) / qMin, 0, 1); // run fraction the load alone needs
      plf = 1 - cd * (1 - run);
      startupKW = Math.max(0, (s.ratedInputKW * firing * run) / plf - inputKW); // the lump beyond steady firing + purge
      inputKW += startupKW;
      notes.push(`Load is under min fire (${(100 * firing).toFixed(0)} % of input): the burner cycles ${cycles.toFixed(1)} times an hour, on ${(100 * onFraction).toFixed(0)} % of the time.`);
      if (cd > 0) notes.push(`Each start costs fuel (purge, warming up): part-load factor ${plf.toFixed(2)} at C_D ${cd}, so ${(100 * (1 / plf - 1)).toFixed(0)} % more fuel than steady firing would need.`);
    }
    const fuelMolH = (inputKW * 3600) / DEFAULTS.fuel.hhvKJmol;
    const burnKW = inputKW - startupKW; // fuel that burns at steady combustion efficiency; the start-up lump is all loss
    const losses = { dry: (burnKW * ce.dry) / DEFAULTS.fuel.hhvKJmol, latent: (burnKW * ce.latent) / DEFAULTS.fuel.hhvKJmol,
      vapour: (burnKW * ce.vapour) / DEFAULTS.fuel.hhvKJmol, condensate: (burnKW * ce.condensate) / DEFAULTS.fuel.hhvKJmol, jacket: jac, purge, startup: startupKW };
    if (s.type === 'noncondensing' && s.minReturnC != null && ewt < s.minReturnC) notes.push(`Return ${ewt.toFixed(0)} °C is below ${s.minReturnC} °C: flue gas will condense on surfaces that are not built for it (corrosion).`);
    if (s.type !== 'noncondensing') notes.push(ce.condensedFrac > 0 ? `Condensing: ${(100 * ce.condensedFrac).toFixed(0)} % of the flue water vapour turns to liquid.` : `Not condensing: the flue (${ce.op.flueC.toFixed(0)} °C) is above its dew point (${ce.comb.dewPointC.toFixed(0)} °C).`);
    const therms = K.U.therms(inputKW);
    return { outputKW: out, inputKW, fuel: 'gas', efficiency: out / inputKW, kwPerTon: null, leavingWaterC: lwt, flowKgS: flow,
      staging: 1, unmetKW: load - out, notes,
      firing, onFraction, cyclesPerHour: cycles, plf, startupKW, combustionEff: ce.eff, flueC: ce.op.flueC, dewPointC: ce.comb.dewPointC,
      o2Pct: ce.op.o2Pct, excessAir: ce.op.lambda - 1, condensedFrac: ce.condensedFrac,
      condensateKgH: ce.condensateKgPerMolFuel * fuelMolH, losses,
      gasThermsH: therms, co2KgH: therms * 0.1 * DEFAULTS.fuel.co2KgPerMMBtu };
  }
  const model = { kind: 'boiler', capacityKW, simulate };

  /** DOE/AHRI 1500 rating point: full fire, 80 °F (26.7 °C) in, 180 °F (82.2 °C) out. */
  function ratedPoint(s0) {
    // The test stand recirculates (AHRI 1500 permits it), so the boiler's own minimum flow does not apply here.
    const s = Object.assign({}, s0, { minFlowFrac: 0 });
    const ewt = K.U.C(80), lwt = K.U.C(180);
    const flow = capacityKW(s, { enteringWaterC: ewt }) / (CP_W * (lwt - ewt));
    return simulate(s, { mode: 'heat', loadKW: capacityKW(s, { enteringWaterC: ewt }), enteringWaterC: ewt, leavingSetpointC: lwt, flowKgS: flow });
  }

  // ======================= the plant: reset, emitters, decoupler, staging =======================
  /** Hot-water supply setpoint from outdoor air: a straight line between two points, flat outside them. */
  function resetSetpoint(r, oatC) {
    const f = clamp((oatC - r.oatLoC) / (r.oatHiC - r.oatLoC), 0, 1);
    return lerp(r.hwsHiC, r.hwsLoC, f);
  }
  /** Heat an emitter gives at supply Ts and coil flow m: solve Q = m·cp·(Ts − Tr) = Qd·((Ts+Tr)/2 − Troom)^n / ΔTm_d^n. */
  function emitterAtFlow(e, qDesign, tsC, m) {
    const dTmD = (e.designSupplyC + e.designReturnC) / 2 - e.roomC;
    const g = (tr) => m * CP_W * (tsC - tr) - qDesign * Math.pow(Math.max(0, (tsC + tr) / 2 - e.roomC) / dTmD, e.n);
    let lo = Math.min(e.roomC, tsC), hi = tsC; // g(lo) ≥ 0 ≥ g(hi)
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (g(mid) > 0) lo = mid; else hi = mid; }
    const tr = (lo + hi) / 2;
    return { qKW: m * CP_W * (tsC - tr), trC: tr };
  }
  /**
   * Emitter choices (lesson 4 on why.html). Exponents from Cold Climate HVAC 2018 (Springer Proceedings), PDF p. 689, a
   * paper's model: radiators n = 1.3, underfloor about 1.1. Design temperatures are "typical", ours.
   */
  const EMITTERS = {
    radiator: { label: 'radiators / fin-tube (180/150 °F)', designSupplyC: C(180), designReturnC: C(150), roomC: C(68), n: 1.3 },
    underfloor: { label: 'radiant floor (95/86 °F)', designSupplyC: C(95), designReturnC: C(86), roomC: C(68), n: 1.1 },
  };
  /**
   * Supply and return water an emitter needs to give a share `loadFrac` of its design heat at constant (design) flow:
   *   Q/Qd = (ΔT_mean/ΔT_mean,d)^n  ⇒  ΔT_mean = ΔT_mean,d·L^(1/n);  water ΔT = ΔT_d·L;  Ts = Troom + ΔT_mean + ΔT/2.
   * The lower the design temperatures and the smaller n, the lower and flatter the reset line.
   */
  function emitterSupplyC(e, loadFrac) {
    const L = clamp(loadFrac, 0, 1.5);
    const dTmD = (e.designSupplyC + e.designReturnC) / 2 - e.roomC, dTw = (e.designSupplyC - e.designReturnC) * L;
    const tm = e.roomC + dTmD * Math.pow(L, 1 / e.n);
    return { supplyC: tm + dTw / 2, returnC: tm - dTw / 2, meanC: tm };
  }
  /** The reset line an emitter asks for: load share falls straight from 1 at the design OAT to 0 at the balance OAT. */
  function emitterReset(e, oatC, designOatC, balanceOatC) {
    const L = clamp((balanceOatC - oatC) / (balanceOatC - designOatC), 0, 1);
    return Object.assign({ loadFrac: L }, emitterSupplyC(e, L));
  }

  /**
   * The building side for one hour: what return water comes back and how much flow the secondary pump moves.
   * two-way valves: coil flow throttles to the load; the secondary pump keeps a minimum (bypass at supply temp).
   * three-way valves: the loop flow is constant; unused flow bypasses each coil at supply temp.
   */
  function buildingSide(p, loadKW, tsC) {
    const e = p.emitter, qd = p.designLoadKW;
    const mD = qd / (CP_W * (e.designSupplyC - e.designReturnC));
    if (!(loadKW > 0)) return { coilKgS: 0, secKgS: p.valves === 'three-way' ? mD : p.secMinFrac * mD, trCoilC: tsC, returnC: tsC, deliveredKW: 0, unmetKW: 0 };
    let m, r = emitterAtFlow(e, qd, tsC, mD), unmet = 0;
    if (r.qKW <= loadKW) { m = mD; unmet = loadKW - r.qKW; }
    else {
      let lo = 1e-6, hi = mD;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (emitterAtFlow(e, qd, tsC, mid).qKW < loadKW) lo = mid; else hi = mid; }
      m = (lo + hi) / 2; r = emitterAtFlow(e, qd, tsC, m);
    }
    const sec = p.valves === 'three-way' ? mD : Math.max(m, p.secMinFrac * mD);
    const ret = (m * r.trC + (sec - m) * tsC) / sec;
    return { coilKgS: m, secKgS: sec, trCoilC: r.trC, returnC: ret, deliveredKW: r.qKW, unmetKW: unmet };
  }
  /**
   * Primary/secondary decoupler (common pipe). Fp > Fs: extra primary water runs supply → return and warms the boiler
   * inlet. Fp < Fs: return water runs up the common pipe and cools the supply the buildings get.
   */
  function decouple(fpKgS, fsKgS, tBoilerOutC, tReturnC) {
    if (fpKgS >= fsKgS) {
      return { boilerInC: (fsKgS * tReturnC + (fpKgS - fsKgS) * tBoilerOutC) / fpKgS, supplyC: tBoilerOutC, commonKgS: fpKgS - fsKgS, direction: 'supply→return' };
    }
    return { boilerInC: tReturnC, supplyC: (fpKgS * tBoilerOutC + (fsKgS - fpKgS) * tReturnC) / fsKgS, commonKgS: fsKgS - fpKgS, direction: 'return→supply' };
  }
  /** How many boilers to run: few at high fire (stage on only when needed) or many at low fire (each stays above min fire). */
  function stageCount(strategy, loadKW, capEach, minOutEach, N) {
    if (!(loadKW > 0)) return 0;
    const need = Math.min(N, Math.ceil(loadKW / capEach - 1e-9));
    if (strategy !== 'manyLowFire') return need;
    let n = N;
    while (n > need && loadKW / n < minOutEach) n--;
    return Math.max(need, n);
  }
  /** Contract-shaped strategy (units, input) → loads: many at low fire, equal fraction of capacity each. */
  function manyLowFire(units, input) {
    const caps = units.map((u) => u.model.capacityKW(u.spec, input));
    const mins = units.map((u, i) => caps[i] / (u.spec.turndown || 1));
    let n = stageCount('manyLowFire', input.loadKW, Math.min(...caps), Math.max(...mins), units.length);
    const capOn = caps.slice(0, n).reduce((a, b) => a + b, 0);
    const share = capOn > 0 ? Math.min(1, input.loadKW / capOn) : 0;
    return caps.map((c, i) => (i < n ? c * share : 0));
  }

  /** Heating load of the made-up campus at an outdoor temperature: linear from balance point to design. */
  const loadAtOat = (p, oatC) => (oatC >= p.lockoutOatC ? 0 : Math.max(0, p.designLoadKW * (p.balanceOatC - oatC) / (p.balanceOatC - p.designOatC)));

  /**
   * One plant hour. p = plant settings (DEFAULTS.plant shape) + optional boilerSpec; h = { oatC, loadKW? }.
   * Returns the whole chain so the page can show the math for every number.
   */
  function plantHour(p, h, boilerSpec) {
    const s = boilerSpec || spec(p.boilerType);
    const N = p.count;
    const loadKW = h.loadKW != null ? h.loadKW : loadAtOat(p, h.oatC);
    const tsC = Math.min(resetSetpoint(p.reset, h.oatC), s.maxLwtC);
    const bld = buildingSide(p, loadKW, tsC);
    const ask = bld.deliveredKW;
    const units = Array.from({ length: N }, (_, i) => ({ id: `B${i + 1}`, model, spec: s }));
    const capEach = capacityKW(s, { enteringWaterC: bld.returnC });
    let n = stageCount(p.staging, ask, capEach, capEach / s.turndown, N);
    const perFlow0 = designFlow(s);
    // Primary/secondary: the boiler pumps must move at least what the buildings pull, or return water runs up the
    // common pipe into the supply. Plants stage another boiler (and its pump) on that, not only on load.
    let stagedForFlow = false;
    if (p.piping !== 'variable-primary') while (n > 0 && n < N && n * perFlow0 < bld.secKgS - 1e-9) { n++; stagedForFlow = true; }
    const perFlow = designFlow(s);
    let fp, dec;
    const pipe = () => {
      // variable primary: boiler flow follows the buildings, its minimum kept by a bypass valve;
      // primary/secondary: each running boiler's own pump at its design flow.
      fp = p.piping === 'variable-primary' ? Math.max(bld.secKgS, n * s.minFlowFrac * perFlow) : n * perFlow;
      dec = decouple(fp, bld.secKgS, tsC, bld.returnC);
    };
    pipe();
    // Capacity was judged at the building return; blending may hand the boilers warmer water (less capacity). Re-check.
    while (n > 0 && n < N && ask > n * capacityKW(s, { enteringWaterC: dec.boilerInC }) + 1e-9) { n++; pipe(); }
    // Boilers can only make what heats the primary flow from its inlet to the setpoint.
    const boilerAsk = n > 0 ? Math.min(ask, fp * CP_W * (tsC - dec.boilerInC)) : 0;
    const strat = (us) => us.map((u, i) => (i < n ? boilerAsk / n : 0));
    const plant = n > 0 ? K.runPlant(units, { mode: 'heat', loadKW: boilerAsk, enteringWaterC: dec.boilerInC, leavingSetpointC: s.maxLwtC,
      flowKgS: fp / n, oatC: h.oatC }, strat) : { outputKW: 0, unmetKW: 0, inputKW: { elec: 0, gas: 0 }, units: [], leavingWaterC: dec.boilerInC, notes: ['No boilers running.'] };
    const on = plant.units.filter((u) => !u.off);
    const gasKW = plant.inputKW.gas;
    const lossKW = on.reduce((a, u) => a + Object.values(u.losses).reduce((x, y) => x + y, 0), 0);
    return {
      oatC: h.oatC, loadKW, setpointC: tsC, building: bld, piping: p.piping, primaryKgS: fp, decoupler: dec, stagedForFlow,
      boilersOn: n, units: on, outputKW: plant.outputKW, gasKW, lossKW,
      unmetKW: Math.max(0, loadKW - plant.outputKW),
      efficiency: gasKW > 0 ? plant.outputKW / gasKW : NaN,
      firing: on.length ? on[0].firing : 0, onFraction: on.length ? on[0].onFraction : 0,
      cyclesPerHour: on.reduce((a, u) => a + u.cyclesPerHour, 0), condensing: on.some((u) => u.condensedFrac > 0),
      condensateKgH: on.reduce((a, u) => a + u.condensateKgH, 0),
      gasThermsH: on.reduce((a, u) => a + u.gasThermsH, 0), co2KgH: on.reduce((a, u) => a + u.co2KgH, 0),
    };
  }

  /**
   * A run of hours (a day, a season, a year of OAT): totals and seasonal efficiency. hours = [{ oatC, loadKW?, hours? }].
   * `hours` on a row is a weight: a bin of the year (ASHRAE bin method) counts that many identical hours.
   */
  function seasonRun(p, hours, boilerSpec) {
    const rows = hours.map((h) => plantHour(p, h, boilerSpec));
    const t = rows.reduce((a, r, i) => {
      const w = hours[i].hours == null ? 1 : hours[i].hours;
      a.outKWh += w * r.outputKW; a.gasKWh += w * r.gasKW; a.lossKWh += w * r.lossKW; a.unmetKWh += w * r.unmetKW;
      a.therms += w * r.gasThermsH; a.co2Kg += w * r.co2KgH; a.cycles += w * r.cyclesPerHour; a.condensateKg += w * r.condensateKgH;
      if (r.outputKW > 0) { a.hoursOn += w; if (r.condensing) a.hoursCondensing += w; }
      return a;
    },{ outKWh: 0, gasKWh: 0, lossKWh: 0, unmetKWh: 0, therms: 0, co2Kg: 0, cycles: 0, condensateKg: 0, hoursOn: 0, hoursCondensing: 0 });
    t.seasonalEff = t.gasKWh > 0 ? t.outKWh / t.gasKWh : NaN;
    t.cost = t.therms * p.prices.gasPerTherm;
    return { rows, totals: t };
  }

  return { DEFAULTS, FALLBACK_PLANT, CP, psatKPa, tsatC, hfgKJmol, lambdaFromO2, combustion, flueLosses, spec, designFlow, operatingPoint,
    jacketKW, combustionEff, capacityKW, simulate, model, ratedPoint, resetSetpoint, emitterAtFlow, buildingSide, decouple,
    stageCount, manyLowFire, loadAtOat, plantHour, seasonRun, EMITTERS, emitterSupplyC, emitterReset };
});
