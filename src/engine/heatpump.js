/* engine/heatpump.js: a made-up heat pump (air-to-water or water-to-water), on the shared equipment contract.
 *
 * Read docs/ENGINE.md section 3 first. This is model = { kind: 'heatpump', capacityKW, simulate } plus the
 * pieces the heat-pump page opens up (Carnot, refrigerant temperatures, defrost, part load, balance point, a day).
 *
 * The chain, in order (every step is a plain formula the page can show):
 *  1. Refrigerant temperatures from water/air temperatures plus heat-exchanger approaches.
 *     The approach grows with how hard the exchanger works: approach = full-load approach × compressor speed.
 *  2. Carnot COP between the refrigerant temperatures (the ceiling for this lift). Pressures from a
 *     Clausius-Clapeyron fit to an R-410A-like refrigerant; their ratio is what the compressor must make.
 *  3. Capacity: the compressor moves a fixed VOLUME of suction gas per turn; colder suction gas is thinner
 *     (p/RT), so the refrigerant mass flow and the heat picked up fall in the cold. Hotter liquid flashes more
 *     at the valve (less heat per kg as the lift grows). Volumetric efficiency falls with pressure ratio
 *     (re-expansion of the clearance gas).
 *  4. Power: polytropic work per displaced volume, divided by the compressor's isentropic efficiency (best at
 *     its design pressure ratio). COP = heat / power falls out; it is never imposed. Two scales are calibrated
 *     so the rating point gives the nominal capacity at a typical COP.
 *  5. Air-source heating in the frost band (17-45 °F): the AHRI 210/240 frost triangle, scaled by humidity; see defrost().
 *  6. Part load: inverter turns down to minSpeed; below that it cycles, with the AHRI default
 *     degradation coefficient C_D = 0.25: PLF = 1 − C_D·(1 − runFraction).
 *  7. Water-source: the source water leaves colder (heating) or warmer (cooling) by Q/(ṁ·cp); solved by
 *     fixed-point iteration because the evaporating temperature depends on the heat it picks up.
 *
 * SI inside: °C, kW, kg/s. Pure functions, no state, no DOM. Browser: window.Engine.heatpump; Node: module.exports.
 * Everything is invented: a generic "typical" unit, no maker's ratings.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.heatpump = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CP_WATER = 4.186; // kJ/kg·K, same as contract.CP_WATER
  const K0 = 273.15;
  const P_ATM = 101325; // Pa
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------- moist air (only what defrost needs) ----------
  // Saturation pressure, Hyland-Wexler as printed in ASHRAE Handbook—Fundamentals (2017) ch. 1, eqs. 5 (over ice)
  // and 6 (over water). Pa. (psychro.js on feat/building-loads-1218 has the same; switch to it once both are merged.)
  function satPa(tC) {
    const T = tC + K0;
    if (tC < 0) {
      return Math.exp(-5.6745359e3 / T + 6.3925247 - 9.677843e-3 * T + 6.2215701e-7 * T * T + 2.0747825e-9 * T ** 3 -
        9.484024e-13 * T ** 4 + 4.1635019 * Math.log(T));
    }
    return Math.exp(-5.8002206e3 / T + 1.3914993 - 4.8640239e-2 * T + 4.1764768e-5 * T * T - 1.4452093e-8 * T ** 3 + 6.5459673 * Math.log(T));
  }
  // Humidity ratio, kg water / kg dry air: W = 0.621945·pw/(p − pw) (ASHRAE Fundamentals ch. 1, eq. 20).
  const humRatio = (tC, rh) => { const pw = clamp(rh, 0, 1) * satPa(tC); return (0.621945 * pw) / (P_ATM - pw); };

  // ---------- refrigerant: R-410A-like saturation line (typical, fitted) ----------
  // ln p = ln p0 − B·(1/T − 1/T0), Clausius-Clapeyron with a constant B = h_fg/R fitted through the
  // R-410A saturation table at 0 °C (799 kPa) and 40 °C (about 2420 kPa): B = 2367 K. Checked against the Lemmon (2003)
  // reference equation from -20 to 37 °C within 1 % (tests/heatpump.test.js).
  const REF = { name: 'R-410A-like (typical)', p0kPa: 799, t0C: 0, B: 2367 };
  const psatKPa = (tC) => REF.p0kPa * Math.exp(-REF.B * (1 / (tC + K0) - 1 / (REF.t0C + K0)));

  // ---------- Carnot ----------
  // Heating: COP = T_hot / (T_hot − T_cold). Cooling: COP = T_cold / (T_hot − T_cold). Kelvin.
  function carnot(mode, tHotC, tColdC) {
    const th = tHotC + K0, tc = tColdC + K0, lift = Math.max(th - tc, 0.5);
    return mode === 'cool' ? tc / lift : th / lift;
  }

  // ---------- the unit ----------
  // source: 'air' (air-to-water) or 'water' (water-to-water, e.g. on the ground loop).
  // nominalKW: heating output at the rating point, full speed. Rating points (EN 14511-2 style):
  //   air A7/W35 (outdoor 7 °C, water leaving 35 °C); water B0/W35 (source entering 0 °C, ISO 13256-2 ground-loop style).
  function defaultSpec(source) {
    const air = source !== 'water';
    return {
      id: air ? 'HP-A1' : 'HP-W1',
      source: air ? 'air' : 'water',
      nominalKW: 100,
      rating: air ? { sourceC: 7, lwtC: 35 } : { sourceC: 0, lwtC: 35 },
      // full-load approaches, K: refrigerant vs the fluid it trades heat with
      appCond: 3, // plate condenser, refrigerant above leaving hot water
      appEvapWater: 3, // plate evaporator, refrigerant below leaving water
      appEvapAir: 8, // finned outdoor coil, refrigerant below outdoor air (heating)
      appCondAir: 13, // finned outdoor coil, refrigerant above outdoor air (cooling)
      copRated: air ? 4.0 : 3.8, // COP at the rating point (typical: A7/W35 about 4, B0/W35 about 3.8); sets the compressor's power scale
      etaPeak: 0.7, // best isentropic efficiency of the compressor, typical scroll
      prOpt: 2.5, // pressure ratio where that best happens
      etaSlope: 0.03, // above prOpt η falls 3 % of its peak per unit of pressure ratio; below prOpt it falls as the square
      prMax: 10, // compressor envelope: above this pressure ratio it cannot run (discharge temperature, motor)
      clearance: 0.05, // volumetric efficiency: 1 − c·(PR^(1/n) − 1), n = 1.1
      minSpeed: 0.3, // inverter turn-down (fraction of full compressor speed)
      boost: 1.0, // max speed in the cold (cold-climate units run the compressor faster below 2 °C)
      cd: 0.25, // cycling degradation coefficient (AHRI 210/240 default)
      maxLwtC: 60, // hottest water this refrigerant can make
      minOatC: -25, // air-source: locks out below this outdoor temperature
      designDeltaT: 5, // K across the load side at nominal output (sets the flow when none is given)
      sourceDeltaT: 4, // K across the source side at nominal (water-source: sets the constant source flow)
      fanFrac: 0.02, // air-source fan power at full speed, as a fraction of nominalKW
    };
  }

  // Air-source frost penalty (heating only).
  // Shape: the AHRI 210/240 frost band. Between 17 °F and 45 °F the standard draws heating capacity and power through
  // the 35 °F frost/defrost test point, and when that test is not run it takes the 35 °F point as 0.90 × capacity and
  // 0.985 × power of the straight 17-47 °F line. So the penalty is a triangle: zero at 17 °F, worst at 35 °F
  // (−10 % capacity, −1.5 % power, about −8.6 % COP), zero again at 45 °F.
  // Humidity (OURS, illustrative): the triangle is scaled by how much water the air can drop on the coil,
  // ΔW = W_out − W_sat(T_coil) with T_coil ≈ 0.82·T_out − 8.589 °C (EnergyPlus DX heating coil frost model),
  // normalised to 1 at the 35 °F test air (35 °F dry bulb / 33 °F wet bulb, about 82 % RH) and capped at 2.
  const FROST = { loC: (17 - 32) / 1.8, peakC: (35 - 32) / 1.8, hiC: (45 - 32) / 1.8, cap: 0.1, pow: 0.015, refRh: 0.82 };
  const coilDW = (oatC, rh) => {
    const tCoilC = 0.82 * oatC - 8.589;
    const wOut = humRatio(oatC, rh), wSat = humRatio(tCoilC, 1);
    return { tCoilC, wOut, wSat, dW: Math.max(0, wOut - wSat) };
  };
  const DW_REF = coilDW(FROST.peakC, FROST.refRh).dW;
  function frostTri(oatC) {
    if (oatC <= FROST.loC || oatC >= FROST.hiC) return 0;
    return oatC <= FROST.peakC ? (oatC - FROST.loC) / (FROST.peakC - FROST.loC) : (FROST.hiC - oatC) / (FROST.hiC - FROST.peakC);
  }
  function defrost(spec, oatC, rh) {
    const tri = spec.source === 'air' ? frostTri(oatC) : 0;
    if (!(tri > 0)) return { active: false, capMult: 1, powMult: 1, tri: 0, scale: 0, dW: 0, tCoilC: NaN, wOut: NaN, wSat: NaN };
    const c = coilDW(oatC, rh == null ? 0.8 : rh);
    const scale = clamp(c.dW / DW_REF, 0, 2);
    const f = tri * scale;
    return Object.assign(c, { active: f > 0, tri, scale, capMult: 1 - FROST.cap * f, powMult: 1 - FROST.pow * f });
  }

  // Compressor isentropic efficiency: η = etaPeak·(1 − slope·(PR − PR_opt)) above the best ratio, etaPeak·(1 − slope·(PR − PR_opt)²) below.
  const etaCycle = (spec, pr) => clamp(spec.etaPeak * (1 - spec.etaSlope * (pr >= spec.prOpt ? pr - spec.prOpt : (pr - spec.prOpt) ** 2)), 0.15, spec.etaPeak);
  // Flash gas: liquid arrives at the expansion valve at the condensing temperature; cooling it to the evaporating
  // temperature boils off part of it, so each kg picks up less heat in the evaporator:
  // refrigerating effect ≈ h_fg(T_e) − c_p,liquid·(T_c − T_e). R-410A-like: h_fg ≈ 221 kJ/kg at 0 °C, c_p,liq ≈ 1.6 kJ/kg·K
  // (ASHRAE Fundamentals ch. 30 tables, typical); we keep h_fg constant and return the fraction left.
  const REF_HFG = 221, REF_CPL = 1.6;
  const flashFrac = (tcC, teC) => clamp(1 - (REF_CPL * (tcC - teC)) / REF_HFG, 0.1, 1);
  const volEff = (spec, pr) => clamp(1 - spec.clearance * (Math.pow(pr, 1 / 1.1) - 1), 0.3, 1);
  // suction gas density relative to 0 °C saturated (ideal gas p/RT on the saturation line)
  const rhoRel = (teC) => (psatKPa(teC) / psatKPa(0)) * (K0 / (teC + K0));
  // Compressor work per unit of displaced volume, polytropic ideal gas (Stoecker & Jones, compressors chapter):
  // w = p_suction · n/(n − 1) · (PR^((n−1)/n) − 1) · η_v / η_is, n = 1.15. Relative to 0 °C suction; the scale is calibrated.
  // As suction pressure falls at a fixed discharge this peaks and then falls: the textbook compressor power curve.
  const N_POLY = 1.15, E_POLY = (N_POLY - 1) / N_POLY;
  const workRel = (teC, pr, ve, eta) => (psatKPa(teC) / psatKPa(0)) * (1 / E_POLY) * (Math.pow(pr, E_POLY) - 1) * ve / eta;
  const sourceFlowKgS = (spec) => (spec.nominalKW * 0.75) / (CP_WATER * spec.sourceDeltaT); // evaporator ≈ 75 % of output at rating

  // One steady operating point at compressor speed s. cond = { mode 'heat'|'cool', lwtC (load water leaving),
  // sourceC (outdoor air °C, or source water entering °C), rh (air), sourceFlowKgS (water, optional) }.
  // kk = { k: displacement scale (rating point gives nominalKW), kw: power scale (rating point gives copRated) }.
  function cycleAt(spec, cond, s, kk) {
    const heat = cond.mode !== 'cool';
    const air = spec.source === 'air';
    const mSrc = cond.sourceFlowKgS || sourceFlowKgS(spec);
    let srcOutC = cond.sourceC; // water-source leaving temperature (iterated)
    let out = null;
    for (let it = 0; it < 60; it++) {
      let tc, te;
      if (heat) {
        tc = cond.lwtC + spec.appCond * s;
        te = (air ? cond.sourceC - spec.appEvapAir * s : srcOutC - spec.appEvapWater * s);
      } else {
        te = cond.lwtC - spec.appEvapWater * s;
        tc = (air ? cond.sourceC + spec.appCondAir * s : srcOutC + spec.appCond * s);
      }
      te = Math.min(te, tc - 1); // never a negative lift
      const pr = psatKPa(tc) / psatKPa(te);
      const eta = etaCycle(spec, pr); // compressor isentropic efficiency
      const copCarnotRef = carnot(cond.mode, tc, te);
      const ve = volEff(spec, pr);
      const fl = flashFrac(tc, te);
      const inEnv = pr <= spec.prMax;
      const qEvap = inEnv ? kk.k * s * rhoRel(te) * ve * fl : 0; // heat picked up by the evaporator, kW (0 outside the envelope)
      const w = inEnv ? kk.k * kk.kw * s * workRel(te, pr, ve, eta) : 0; // compressor power into the refrigerant, kW
      let qOut, qSrc;
      if (heat) { qOut = qEvap + w; qSrc = qEvap; } else { qOut = qEvap; qSrc = qEvap + w; }
      const cop = w > 0 ? qOut / w : 0; // compressor COP (heating in heat mode, cooling in cool mode)
      out = { s, tc, te, pr, eta, ve, fl, copCarnotRef, cop, secondRef: copCarnotRef > 0 ? cop / copCarnotRef : 0, qEvap, qOut, w, qSrc, mSrc: air ? null : mSrc, srcOutC: air ? null : srcOutC };
      if (air) break;
      const next = heat ? cond.sourceC - qSrc / (mSrc * CP_WATER) : cond.sourceC + qSrc / (mSrc * CP_WATER);
      if (Math.abs(next - srcOutC) < 1e-7) { out.srcOutC = next; break; }
      srcOutC = srcOutC + 0.6 * (next - srcOutC); // damped: the loop is stiff when the source flow is small
      out.srcOutC = srcOutC;
    }
    return out;
  }

  // Displacement and power scales so that full speed at the rating point (heating) gives nominalKW at copRated.
  // COP − 1 = Q_evap/W is inversely proportional to kw; capacity is proportional to k. A few passes (the water-source
  // leaving temperature depends on both).
  function normalise(spec) {
    const cond = { mode: 'heat', lwtC: spec.rating.lwtC, sourceC: spec.rating.sourceC, rh: 0.8 };
    const kk = { k: spec.nominalKW * 0.75, kw: 1 };
    for (let i = 0; i < 100; i++) {
      const c = cycleAt(spec, cond, 1, kk);
      const kw2 = (kk.kw * (c.cop - 1)) / (spec.copRated - 1);
      const k2 = kk.k * (spec.nominalKW / c.qOut);
      const done = Math.abs(k2 - kk.k) < 1e-11 * kk.k && Math.abs(kw2 - kk.kw) < 1e-11 * kk.kw;
      kk.k = k2; kk.kw = kw2;
      if (done) break;
    }
    return kk;
  }
  const kCache = new Map();
  function kOf(spec) {
    const key = JSON.stringify(spec);
    if (!kCache.has(key)) { if (kCache.size > 200) kCache.clear(); kCache.set(key, normalise(spec)); }
    return kCache.get(key);
  }

  // Everything at one speed, including fan, defrost and what reaches the water. Returns net figures.
  function pointAt(spec, cond, s) {
    const c = cycleAt(spec, cond, s, kOf(spec));
    const air = spec.source === 'air';
    const fanKW = air ? spec.fanFrac * spec.nominalKW * s : 0;
    const df = cond.mode !== 'cool' ? defrost(spec, cond.sourceC, cond.rh) : defrost({ source: 'water' });
    const qNet = c.qOut * df.capMult;
    const wNet = c.w * df.powMult;
    return Object.assign(c, { fanKW, df, qNet: Math.max(0, qNet), wNet, inKW: wNet + fanKW });
  }

  function maxSpeed(spec, cond) {
    return spec.source === 'air' && cond.mode !== 'cool' && cond.sourceC < 2 ? Math.max(1, spec.boost) : 1;
  }
  function lockedOut(spec, cond) {
    if (spec.source === 'air' && cond.sourceC < spec.minOatC) return `Outdoor air ${cond.sourceC.toFixed(1)} °C is below the unit's ${spec.minOatC} °C limit: it is locked out.`;
    if (cond.mode !== 'cool' && cond.lwtC > spec.maxLwtC) return `Asked for ${cond.lwtC.toFixed(1)} °C water; this refrigerant tops out at ${spec.maxLwtC} °C.`;
    return null;
  }

  // Build the operating condition from a contract input.
  function condOf(spec, input) {
    const heat = input.mode !== 'cool';
    const air = spec.source === 'air';
    const sourceC = air ? input.oatC : (input.sourceEnteringC != null ? input.sourceEnteringC : spec.rating.sourceC);
    return { mode: heat ? 'heat' : 'cool', lwtC: input.leavingSetpointC, sourceC, rh: input.rh, sourceFlowKgS: input.sourceFlowKgS };
  }

  // contract: capacityKW(spec, cond) -> kW available now (net of defrost), 0 when locked out
  function capacityKW(spec, input) {
    const cond = condOf(spec, input);
    if (lockedOut(spec, cond)) return 0;
    return pointAt(spec, cond, maxSpeed(spec, cond)).qNet;
  }

  // contract: simulate(spec, input) -> result (docs/ENGINE.md section 3). Extra, optional input fields:
  //   rh (outdoor relative humidity 0-1, for frost), sourceEnteringC and sourceFlowKgS (water-source).
  // Extra result field `detail` holds every intermediate number the page opens up.
  function simulate(spec, input) {
    const heat = input.mode !== 'cool';
    const cond = condOf(spec, input);
    const flow = input.flowKgS > 0 ? input.flowKgS : spec.nominalKW / (CP_WATER * spec.designDeltaT);
    const load = Math.max(0, input.loadKW || 0);
    const notes = [];
    const why = lockedOut(spec, cond);
    const sMax = maxSpeed(spec, cond);
    const full = why ? null : pointAt(spec, cond, sMax);
    let cap = full ? full.qNet : 0;
    // the water can only be taken as far as the refrigerant allows
    if (heat && full) cap = Math.min(cap, Math.max(0, flow * CP_WATER * (spec.maxLwtC - input.enteringWaterC)));
    const outputKW = Math.min(load, cap);
    const unmetKW = load - outputKW;
    const leavingWaterC = input.enteringWaterC + (heat ? 1 : -1) * (outputKW / (flow * CP_WATER));
    const base = { kind: 'heatpump', fuel: 'elec', kwPerTon: null, flowKgS: flow, unmetKW, outputKW, leavingWaterC };
    if (why) notes.push(why);
    else if (full && !(full.qNet > 0)) notes.push(`The lift from ${cond.sourceC.toFixed(1)} °C to ${cond.lwtC.toFixed(1)} °C is too big for this compressor (pressure ratio ${full.pr.toFixed(1)}): it cannot run.`);
    if (!(outputKW > 1e-9)) {
      if (!why) notes.push('No load asked: the heat pump is off.');
      return Object.assign(base, { outputKW: 0, unmetKW: load, inputKW: 0, efficiency: 0, staging: 0, leavingWaterC: input.enteringWaterC, notes,
        detail: { capKW: cap, full, at: null, speed: 0, cycling: false, runFrac: 0, plf: 1, sMax } });
    }
    // the refrigerant follows the water actually made, not the setpoint
    const c2 = Object.assign({}, cond, { lwtC: leavingWaterC });
    const sMin = Math.min(spec.minSpeed, sMax);
    const lowest = pointAt(spec, c2, sMin);
    let at, runFrac = 1, plf = 1, cycling = false, inputKW;
    if (outputKW < lowest.qNet) {
      cycling = true;
      at = lowest;
      runFrac = outputKW / lowest.qNet;
      plf = 1 - spec.cd * (1 - runFrac);
      inputKW = (lowest.inKW * runFrac) / plf;
      notes.push(`Below the inverter's lowest speed (${Math.round(100 * sMin)} %): it runs ${Math.round(100 * runFrac)} % of the time and loses ${Math.round(100 * (1 - plf))} % to start-up.`);
    } else {
      let lo = sMin, hi = sMax;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (pointAt(spec, c2, m).qNet < outputKW) lo = m; else hi = m; }
      at = pointAt(spec, c2, (lo + hi) / 2);
      inputKW = at.inKW * (outputKW / at.qNet); // tiny bisection residue folded in so COP = output/input exactly
    }
    if (unmetKW > 1e-6) notes.push(`Short ${unmetKW.toFixed(1)} kW: backup heat or another unit has to cover it.`);
    if (at.df.active && heat) notes.push(`Frost band: defrost costs ${Math.round(100 * (1 - at.df.capMult))} % of capacity this hour.`);
    const efficiency = outputKW / inputKW;
    const r = Object.assign(base, { inputKW, efficiency, staging: 1, notes,
      detail: { capKW: cap, full, at, speed: cycling ? sMin * runFrac : at.s, cycling, runFrac, plf, sMax,
        carnotWater: carnot(input.mode, heat ? leavingWaterC : cond.sourceC, heat ? cond.sourceC : leavingWaterC),
        secondLaw: efficiency / carnot(input.mode, heat ? leavingWaterC : cond.sourceC, heat ? cond.sourceC : leavingWaterC),
        sourceKW: at.qSrc * (outputKW / at.qOut) } });
    if (!heat) r.rejectKW = outputKW + inputKW; // heat sent to the outdoor air or the ground
    return r;
  }

  const model = { kind: 'heatpump', modes: ['heat', 'cool'], capacityKW, simulate };

  // ---------- heat recovery (simultaneous heating + cooling) ----------
  // A water-to-water unit lifting heat from the chilled-water loop straight into the hot-water loop: the
  // evaporator does the cooling and the condenser the heating, so both are useful. Whatever does not match
  // is left for other machines. Returns the matched part and the leftovers.
  function heatRecovery(spec, q) {
    const s = Object.assign({}, spec, { source: 'water' });
    const cond = { mode: 'heat', lwtC: q.hwLwtC, sourceC: q.chwEntC, sourceFlowKgS: q.chwFlowKgS };
    const full = pointAt(s, cond, 1);
    const cop = full.cop; // heating COP at this lift
    // heating made Qh = Qe·COP/(COP − 1); limited by the hot load, the cold load and the machine
    const qh = Math.max(0, Math.min(q.heatKW, (q.coolKW * cop) / (cop - 1), full.qOut));
    const w = qh / cop, qe = qh - w;
    return { cop, copTotal: qh > 0 ? (qh + qe) / w : 0, heatKW: qh, coolKW: qe, inputKW: w,
      leftoverHeatKW: q.heatKW - qh, leftoverCoolKW: Math.max(0, q.coolKW - qe), tc: full.tc, te: full.te, carnot: full.copCarnotRef, capKW: full.qOut };
  }

  // ---------- the building side, for the balance-point picture ----------
  // A made-up straight load line: zero at the building's balance temperature, designKW at the design outdoor temperature.
  const loadLine = (oatC, b) => Math.max(0, (b.designKW * (b.balanceC - oatC)) / (b.balanceC - b.designOatC));
  // Outdoor reset of the hot-water supply: hot at design, cooler in mild weather (straight line, clamped).
  function resetLwt(oatC, r) {
    if (!r.on) return r.hotC;
    const f = clamp((oatC - r.coldOatC) / (r.warmOatC - r.coldOatC), 0, 1);
    return r.hotC + f * (r.mildC - r.hotC);
  }
  // The outdoor temperature where heat-pump capacity meets the load; below it, backup runs. Bisection on
  // capacity − load, searched from -40 to the building balance temperature. null if it never crosses.
  function balancePoint(spec, b, reset, rh) {
    const f = (t) => capacityKW(spec, { mode: 'heat', oatC: t, rh, leavingSetpointC: resetLwt(t, reset), enteringWaterC: resetLwt(t, reset) - spec.designDeltaT, sourceEnteringC: b.sourceC }) - loadLine(t, b);
    let lo = -40, hi = b.balanceC;
    if (f(lo) >= 0) return { oatC: null, coversAll: true };
    if (f(hi) < 0) return { oatC: null, coversAll: false };
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
    return { oatC: (lo + hi) / 2, coversAll: false };
  }

  // A made-up design day: a sine between the low (at 05:00) and the high (at 15:00). 24 values, °C.
  function dayTemps(minC, maxC) {
    const out = [];
    for (let h = 0; h < 24; h++) {
      // cosine that bottoms at 5 and peaks at 15: falls 15→5 over 14 h, rises 5→15 over 10 h
      const ph = h >= 5 && h < 15 ? (h - 5) / 10 : ((h - 15 + 24) % 24) / 14 + 1;
      out.push(minC + ((maxC - minC) * (1 - Math.cos(Math.PI * ph))) / 2);
    }
    return out;
  }

  // An hourly day: heat pump first, backup (electric resistance or a boiler) takes what it cannot.
  function day(spec, o) {
    const temps = o.temps || dayTemps(o.minC, o.maxC);
    return temps.map((t, h) => {
      const lwt = resetLwt(t, o.reset);
      const load = loadLine(t, o.building);
      const r = simulate(spec, { mode: 'heat', loadKW: load, oatC: t, rh: o.rh, enteringWaterC: lwt - spec.designDeltaT * (load / spec.nominalKW),
        leavingSetpointC: lwt, sourceEnteringC: o.sourceC, flowKgS: spec.nominalKW / (CP_WATER * spec.designDeltaT) });
      return { hour: h, oatC: t, lwtC: lwt, loadKW: load, hpKW: r.outputKW, backupKW: r.unmetKW, elecKW: r.inputKW, cop: r.outputKW > 0 ? r.efficiency : NaN,
        defrost: !!(r.detail.at && r.detail.at.df.active), cycling: r.detail.cycling, result: r };
    });
  }

  return { REF, CP_WATER, satPa, humRatio, psatKPa, carnot, defaultSpec, defrost, etaCycle, volEff, rhoRel, workRel, cycleAt, pointAt,
    flashFrac, FROST, frostTri, normalise, capacityKW, simulate, model, heatRecovery, loadLine, resetLwt, balancePoint, dayTemps, day, sourceFlowKgS };
});
