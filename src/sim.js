/* plant-sim: a made-up campus heating plant, simulated in fast-forward.
 *
 * Everything here is invented: the campus (its name comes from config.js), its buildings, the
 * equipment sizes and the weather. The formulas are simple on purpose and each one is
 * written out in docs/ASSUMPTIONS.md (also served as assumptions.html).
 *
 * Units inside the model: temperature in °F, heat rate in Btu/h, time in hours,
 * energy in Btu. Display converts to MBH (1000 Btu/h), kWh, therms and $.
 *
 * Works in the browser (window.PlantSim) and in Node (module.exports) with no dependencies.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PlantSim = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BTU_PER_KWH = 3412.14;
  const BTU_PER_THERM = 100000;
  const DT_H = 5 / 60; // 5-minute step

  // ---------- the fictional campus ----------
  // UA: envelope + ventilation loss coefficient (Btu/h·°F). tauH: thermal time constant (h),
  // so capacitance C = UA·tau (Btu/°F). Gains in Btu/h. coilMBH: terminal heating capacity
  // at the design water-to-room difference (coilDesignDT).
  const BUILDINGS = [
    { id: 'alder', name: 'Alder Hall', use: 'classrooms', areaSf: 62000, UA: 9000, tauH: 30, gainOcc: 260000, gainUnocc: 40000,
      coilMBH: 820, sched: { weekday: [7, 22], weekend: null } },
    { id: 'birch', name: 'Birch Library', use: 'library', areaSf: 48000, UA: 6000, tauH: 30, gainOcc: 160000, gainUnocc: 30000,
      coilMBH: 560, sched: { weekday: [8, 23], weekend: [10, 20] } },
    { id: 'cedar', name: 'Cedar House', use: 'residence hall', areaSf: 70000, UA: 8000, tauH: 35, gainOcc: 210000, gainUnocc: 130000,
      coilMBH: 720, sched: { weekday: [0, 24], weekend: [0, 24] } },
    { id: 'dunmore', name: 'Dunmore Gym', use: 'gymnasium', areaSf: 45000, UA: 7000, tauH: 20, gainOcc: 190000, gainUnocc: 20000,
      coilMBH: 640, sched: { weekday: [6, 22], weekend: [8, 18] } },
  ];

  const PRESETS = {
    deepWinter: { label: 'Deep winter', meanF: 12, swingF: 8, driftF: 6 },
    winter: { label: 'Winter', meanF: 28, swingF: 9, driftF: 6 },
    shoulder: { label: 'Shoulder (spring/fall)', meanF: 47, swingF: 11, driftF: 5 },
    coldSnap: { label: 'Cold snap', meanF: 18, swingF: 7, driftF: 0, snap: true },
  };

  function defaultParams() {
    return {
      days: 7,
      preset: 'winter',
      meanF: PRESETS.winter.meanF,
      swingF: PRESETS.winter.swingF,
      seed: 7,
      // hot-water reset
      resetOn: true,
      swtMaxF: 160, // supply setpoint at the cold end
      swtMinF: 115, // supply setpoint at the warm end
      resetColdOatF: 0,
      resetWarmOatF: 60,
      wwsdF: 62, // warm-weather shutdown: plant off at or above this OAT
      // heat pumps
      hpCount: 2,
      hpNomMBH: 500, // each, at 47 °F outdoor / 120 °F leaving water
      hpMaxLwtF: 140,
      hpLowLimitF: -5, // manufacturer low-ambient cutoff
      hpChangeoverF: 20, // plant balance point: heat pumps locked out below this OAT
      // boilers
      boilerCount: 2,
      boilerMBH: 1500, // each, output
      boilerLockoutF: 50, // boilers locked out above this OAT
      // zones
      occSetF: 70,
      unoccSetF: 62,
      occupancyPct: 100,
      warmupH: 3,
      // money and carbon
      gasPerTherm: 1.2,
      elecPerKWh: 0.16,
      gasCo2LbPerTherm: 11.7,
      elecCo2LbPerKWh: 0.8,
      // staging
      stageUpFrac: 0.9,
      stageDownFrac: 0.6,
      stageDelayH: 10 / 60,
      minRunH: 0.5,
      rotateLeadH: 24,
    };
  }

  // ---------- small pure functions (each one tested) ----------

  function lerp(x, x0, y0, x1, y1) {
    if (x1 === x0) return y0;
    return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
  }
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  /** Outdoor reset: a straight line from (cold OAT, max SWT) to (warm OAT, min SWT), clamped at both ends. */
  function resetSetpoint(oatF, p) {
    if (!p.resetOn) return p.swtMaxF;
    if (p.resetWarmOatF <= p.resetColdOatF) return p.swtMaxF;
    const sp = lerp(oatF, p.resetColdOatF, p.swtMaxF, p.resetWarmOatF, p.swtMinF);
    return clamp(sp, Math.min(p.swtMinF, p.swtMaxF), Math.max(p.swtMinF, p.swtMaxF));
  }

  // Air-to-water heat pump: the campus-sim heat-pump engine (src/engine/heatpump.js; the Heat pump screen opens up every
  // step). In the browser load engine/heatpump.js before sim.js. 2026-12-18: replaces the old half-Carnot fit here.
  // The plant's hpNomMBH is capacity at 47 °F outdoor / 120 °F leaving water, so the engine's standard unit is scaled to that.
  const hpEngine = () => (typeof module === 'object' && module.exports ? require('./engine/heatpump.js') : self.Engine && self.Engine.heatpump);
  const fToC = (f) => (f - 32) / 1.8;
  const hpSpecs = new Map();
  function hpSpec(nomMBH) {
    if (!hpSpecs.has(nomMBH)) {
      const H = hpEngine();
      const probe = H.defaultSpec('air');
      const at47 = H.pointAt(probe, { mode: 'heat', lwtC: fToC(120), sourceC: fToC(47), rh: 0.8 }, 1).qNet;
      hpSpecs.set(nomMBH, Object.assign(probe, { nominalKW: (probe.nominalKW * (nomMBH * 1000)) / BTU_PER_KWH / at47 }));
    }
    return hpSpecs.get(nomMBH);
  }
  const hpPoint = (oatF, lwtF, nomMBH) => hpEngine().pointAt(hpSpec(nomMBH), { mode: 'heat', lwtC: fToC(lwtF), sourceC: fToC(oatF), rh: 0.8 }, 1);

  /** Air-to-water heat pump COP at full speed (heat out / electricity in, fan and defrost included). Outside the
   *  compressor's envelope it cannot run; capacity is 0 there and COP is reported as 1 so nothing divides by zero. */
  function hpCop(oatF, lwtF) {
    const pt = hpPoint(oatF, lwtF, 100);
    return pt.qNet > 0 ? pt.qNet / pt.inKW : 1;
  }

  /** Heat pump heating capacity (Btu/h) at full speed, net of defrost. */
  function hpCapacity(oatF, lwtF, nomMBH) {
    return hpPoint(oatF, lwtF, nomMBH).qNet * BTU_PER_KWH;
  }

  // Condensing boiler thermal efficiency vs entering (return) water temperature.
  // The shape of published condensing-boiler curves: high below the ~130 °F flue dew point, flat above.
  const BOILER_EFF_TABLE = [
    [60, 0.975], [80, 0.96], [100, 0.94], [120, 0.905], [130, 0.88], [140, 0.87], [160, 0.865], [180, 0.86],
  ];
  function boilerEff(ewtF) {
    const t = BOILER_EFF_TABLE;
    if (ewtF <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++) {
      if (ewtF <= t[i][0]) return lerp(ewtF, t[i - 1][0], t[i - 1][1], t[i][0], t[i][1]);
    }
    return t[t.length - 1][1];
  }

  /** Is the building occupied at hour-of-week h (h=0 is Monday 00:00)? */
  function occupied(b, hourOfWeek, leadH) {
    const lead = leadH || 0;
    const check = (h) => {
      const day = Math.floor(((h % 168) + 168) % 168 / 24);
      const hod = (((h % 24) + 24) % 24);
      const win = day >= 5 ? b.sched.weekend : b.sched.weekday;
      return !!win && hod >= win[0] && hod < win[1];
    };
    return check(hourOfWeek) || (lead > 0 && check(hourOfWeek + lead));
  }

  /** Seeded pseudo-random numbers (mulberry32), so a run is repeatable. */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Outdoor air temperature for each step: a daily cycle (coldest ~4 am, warmest ~4 pm),
   *  a slow multi-day wander, and a little seeded noise. A pattern, not a weather station's data. */
  function weather(p, nSteps) {
    const r = rng(p.seed);
    const preset = PRESETS[p.preset] || PRESETS.winter;
    const days = Math.ceil((nSteps * DT_H) / 24) + 1;
    const dayOffsets = [];
    const phase = r() * Math.PI * 2;
    for (let d = 0; d <= days; d++) {
      let off = preset.driftF * Math.sin((2 * Math.PI * d) / 5 + phase) + (r() - 0.5) * 4;
      if (preset.snap) off = lerp(clamp(d, 1, 4), 1, 8, 4, -20) + (r() - 0.5) * 3; // falls ~28 °F over 3 days
      dayOffsets.push(off);
    }
    const out = new Float64Array(nSteps);
    let noise = 0;
    for (let i = 0; i < nSteps; i++) {
      const h = i * DT_H;
      const d = Math.floor(h / 24);
      const frac = (h % 24) / 24;
      const drift = lerp(frac, 0, dayOffsets[d], 1, dayOffsets[d + 1]);
      noise = 0.97 * noise + (r() - 0.5) * 0.35;
      out[i] = p.meanF + drift - p.swingF * Math.cos((2 * Math.PI * (h - 4)) / 24) + noise;
    }
    return out;
  }

  /** Lead/lag staging for one bank of identical-role units.
   *  units: available capacity of each unit this step (Btu/h, 0 = unavailable)
   *  state: { running: bool[], upTimer, runH: number[], lead } (mutated and returned)
   *  Rules: the lead unit runs whenever there is a request. The next unit stages on when the
   *  request has stayed above stageUpFrac of the running capacity for stageDelayH. The last unit
   *  stages off when the request falls below stageDownFrac of the capacity without it, once it has
   *  run minRunH. Running units share the request equally. Returns outputs per unit (Btu/h). */
  function stageStep(qReq, caps, state, p, dtH) {
    const n = caps.length;
    const order = [];
    for (let k = 0; k < n; k++) order.push((state.lead + k) % n);
    // a unit that has lost availability drops out at once
    for (let k = 0; k < n; k++) if (caps[k] <= 0) state.running[k] = false;
    const avail = order.filter((k) => caps[k] > 0);
    const runningCap = () => order.reduce((s, k) => s + (state.running[k] ? caps[k] : 0), 0);

    if (qReq <= 0 || avail.length === 0) {
      for (let k = 0; k < n; k++) state.running[k] = false;
      state.upTimer = 0;
    } else {
      if (!avail.some((k) => state.running[k])) {
        state.running[avail[0]] = true; // lead (or the next available) starts
        state.onSince[avail[0]] = state.t;
      }
      const capRun = runningCap();
      const next = avail.find((k) => !state.running[k]);
      if (next !== undefined && qReq > p.stageUpFrac * capRun) {
        state.upTimer += dtH;
        if (state.upTimer >= p.stageDelayH - 1e-9) {
          state.running[next] = true;
          state.onSince[next] = state.t;
          state.upTimer = 0;
        }
      } else {
        state.upTimer = 0;
      }
      // stage off: the last-started running unit in the order
      const runningOrdered = avail.filter((k) => state.running[k]);
      if (runningOrdered.length > 1) {
        const last = runningOrdered[runningOrdered.length - 1];
        const capWithout = runningCap() - caps[last];
        if (qReq < p.stageDownFrac * capWithout && state.t - state.onSince[last] >= p.minRunH - 1e-9) {
          state.running[last] = false;
        }
      }
    }
    const runIdx = [];
    for (let k = 0; k < n; k++) if (state.running[k]) runIdx.push(k);
    const out = new Array(n).fill(0);
    if (runIdx.length) {
      // share equally, then pour any unit's shortfall into the others
      let remaining = Math.min(qReq, runIdx.reduce((s, k) => s + caps[k], 0));
      let open = runIdx.slice();
      while (remaining > 1e-6 && open.length) {
        const share = remaining / open.length;
        const still = [];
        for (const k of open) {
          const give = Math.min(share, caps[k] - out[k]);
          out[k] += give;
          remaining -= give;
          if (caps[k] - out[k] > 1e-6) still.push(k);
        }
        if (still.length === open.length) break;
        open = still;
      }
      for (const k of runIdx) state.runH[k] += dtH;
    }
    // rotate the lead on a timer
    state.sinceRotate += dtH;
    if (p.rotateLeadH > 0 && state.sinceRotate >= p.rotateLeadH - 1e-9) {
      state.lead = (state.lead + 1) % n;
      state.sinceRotate = 0;
    }
    state.t += dtH;
    return out;
  }

  function newBankState(n) {
    return { running: new Array(n).fill(false), onSince: new Array(n).fill(0), runH: new Array(n).fill(0),
      upTimer: 0, lead: 0, sinceRotate: 0, t: 0 };
  }

  // ---------- the run ----------

  const COIL_DESIGN_DT = 90; // °F, water minus room, at which coilMBH is rated (160 °F water, 70 °F room)
  const COIL_EXP = 1.3; // terminal-unit exponent, typical of radiation/fin-tube
  const LOOP_DESIGN_DT = 20; // °F supply-return at design flow
  const LOOP_MASS = 30000; // Btu/°F: about 3,600 gallons of water in pipes and boilers
  const LOOP_TAU_H = 0.25; // how fast the plant corrects supply temperature
  const ZONE_KP = 0.5; // valve fraction per °F of error
  const ZONE_KI = 0.4; // valve fraction per °F·h

  function run(pIn) {
    const p = Object.assign(defaultParams(), pIn || {});
    const nSteps = Math.round((p.days * 24) / DT_H);
    const oat = weather(p, nSteps);
    const B = BUILDINGS;
    const nb = B.length;
    const coilTotal = B.reduce((s, b) => s + b.coilMBH * 1000, 0);
    const W = coilTotal / LOOP_DESIGN_DT; // loop capacity rate, Btu/h·°F (= 500·gpm)

    const F = () => new Float64Array(nSteps);
    const rec = {
      tH: F(), oat, swtSp: F(), supply: F(), ret: F(), hpLwt: F(),
      hp: [F(), F()], hpKw: [F(), F()], hpCop: F(), hpOn: F(),
      boiler: [F(), F()], boilerGas: [F(), F()], boilerEff: F(),
      load: F(), unmetPlant: F(),
      zone: B.map(F), zoneSp: B.map(F), zoneHeat: B.map(F), zoneGain: B.map(F), zoneOcc: B.map(F),
      zoneLoss: B.map(F),
    };

    const tz = B.map(() => p.occSetF - 1);
    const integ = B.map(() => 0.3);
    let tSup = resetSetpoint(oat[0], p);
    const tSup0 = tSup;
    const tz0 = tz.slice();
    const hpState = newBankState(p.hpCount);
    const boState = newBankState(p.boilerCount);
    const occScale = p.occupancyPct / 100;

    for (let i = 0; i < nSteps; i++) {
      const h = i * DT_H;
      const To = oat[i];
      rec.tH[i] = h;
      const plantOn = To < p.wwsdF;
      const sp = resetSetpoint(To, p);
      rec.swtSp[i] = plantOn ? sp : NaN;

      // 1) buildings: what the coils deliver at the current supply temperature
      let qLoad = 0;
      const qCoil = new Array(nb);
      for (let j = 0; j < nb; j++) {
        const b = B[j];
        const occNow = occupied(b, h);
        const zsp = occupied(b, h, p.warmupH) ? p.occSetF : p.unoccSetF;
        const err = zsp - tz[j];
        integ[j] = clamp(integ[j] + ZONE_KI * err * DT_H, 0, 1);
        const valve = clamp(ZONE_KP * err + integ[j], 0, 1);
        const dtw = plantOn ? Math.max(0, tSup - tz[j]) : 0;
        const qMax = b.coilMBH * 1000 * Math.pow(dtw / COIL_DESIGN_DT, COIL_EXP);
        qCoil[j] = valve * qMax;
        qLoad += qCoil[j];
        rec.zoneSp[j][i] = zsp;
        rec.zoneOcc[j][i] = occNow ? 1 : 0;
      }
      // the loop cannot hand out more heat than it carries: return no colder than the coldest room
      const tRetRaw = tSup - qLoad / W;
      const floorT = Math.min(...tz);
      if (tRetRaw < floorT && qLoad > 0) {
        const scale = Math.max(0, (W * (tSup - floorT)) / qLoad);
        for (let j = 0; j < nb; j++) qCoil[j] *= scale;
        qLoad *= scale;
      }
      const tRet = tSup - qLoad / W;

      // 2) plant: heat pumps first (on the return), boilers trim downstream (series)
      let qReq = plantOn ? Math.max(0, qLoad + (LOOP_MASS * (sp - tSup)) / LOOP_TAU_H) : 0;
      const hpTarget = Math.min(sp, p.hpMaxLwtF);
      const hpAllowed = plantOn && To >= p.hpChangeoverF && To >= p.hpLowLimitF;
      const hpCapEach = hpAllowed ? hpCapacity(To, hpTarget, p.hpNomMBH) : 0;
      const hpCaps = new Array(p.hpCount).fill(hpCapEach);
      const hpReq = hpAllowed ? Math.min(qReq, Math.max(0, W * (hpTarget - tRet))) : 0;
      const hpOut = stageStep(hpReq, hpCaps, hpState, p, DT_H);
      const qHp = hpOut.reduce((a, b) => a + b, 0);
      const hpLwt = tRet + qHp / W;
      const cop = hpCop(To, hpLwt);

      const boAllowed = plantOn && To <= p.boilerLockoutF;
      const boCaps = new Array(p.boilerCount).fill(boAllowed ? p.boilerMBH * 1000 : 0);
      const boReq = boAllowed ? Math.max(0, qReq - qHp) : 0;
      const boOut = stageStep(boReq, boCaps, boState, p, DT_H);
      const qBo = boOut.reduce((a, b) => a + b, 0);
      const eff = boilerEff(hpLwt);

      // 3) loop storage
      const qProd = qHp + qBo;
      const tSupNext = tSup + ((qProd - qLoad) * DT_H) / LOOP_MASS;

      // 4) rooms: exact solution of C·dT/dt = Q - UA·(T - To) with Q held over the step
      for (let j = 0; j < nb; j++) {
        const b = B[j];
        const C = b.UA * b.tauH;
        const occNow = rec.zoneOcc[j][i] === 1;
        const gain = occNow ? b.gainUnocc + (b.gainOcc - b.gainUnocc) * occScale : b.gainUnocc;
        const qIn = qCoil[j] + gain;
        const teq = To + qIn / b.UA;
        const tNew = teq + (tz[j] - teq) * Math.exp((-b.UA * DT_H) / C);
        rec.zone[j][i] = tz[j];
        rec.zoneHeat[j][i] = qCoil[j];
        rec.zoneGain[j][i] = gain;
        rec.zoneLoss[j][i] = qIn - (C * (tNew - tz[j])) / DT_H; // average loss over the step
        tz[j] = tNew;
      }

      rec.supply[i] = tSup;
      rec.ret[i] = tRet;
      rec.hpLwt[i] = hpLwt;
      for (let k = 0; k < p.hpCount && k < 2; k++) {
        rec.hp[k][i] = hpOut[k];
        rec.hpKw[k][i] = hpOut[k] / (cop * BTU_PER_KWH);
      }
      rec.hpCop[i] = qHp > 0 ? cop : NaN;
      rec.hpOn[i] = qHp > 0 ? 1 : 0;
      for (let k = 0; k < p.boilerCount && k < 2; k++) {
        rec.boiler[k][i] = boOut[k];
        rec.boilerGas[k][i] = boOut[k] / eff;
      }
      rec.boilerEff[i] = qBo > 0 ? eff : NaN;
      rec.load[i] = qLoad;
      rec.unmetPlant[i] = plantOn ? Math.max(0, qReq - qProd) : 0;
      tSup = tSupNext;
    }

    return {
      params: p, nSteps, dtH: DT_H, buildings: B, W, loopMass: LOOP_MASS, rec,
      initial: { tSup: tSup0, tz: tz0 }, final: { tSup, tz: tz.slice() },
      runH: { hp: hpState.runH.slice(), boiler: boState.runH.slice() },
    };
  }

  function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }

  /** Totals for the whole run: energy, money, carbon, comfort. */
  function summarize(res) {
    const { rec, dtH, params: p, buildings: B } = res;
    const hpHeat = (sum(rec.hp[0]) + sum(rec.hp[1])) * dtH;
    const boHeat = (sum(rec.boiler[0]) + sum(rec.boiler[1])) * dtH;
    const kWh = (sum(rec.hpKw[0]) + sum(rec.hpKw[1])) * dtH;
    const therms = ((sum(rec.boilerGas[0]) + sum(rec.boilerGas[1])) * dtH) / BTU_PER_THERM;
    const gasCost = therms * p.gasPerTherm;
    const elecCost = kWh * p.elecPerKWh;
    const co2Lb = therms * p.gasCo2LbPerTherm + kWh * p.elecCo2LbPerKWh;
    let unmetH = 0;
    const unmetByBuilding = B.map(() => 0);
    for (let j = 0; j < B.length; j++) {
      for (let i = 0; i < res.nSteps; i++) {
        if (rec.zoneOcc[j][i] && rec.zone[j][i] < rec.zoneSp[j][i] - 1) unmetByBuilding[j] += dtH;
      }
      unmetH += unmetByBuilding[j];
    }
    const heat = hpHeat + boHeat;
    return {
      heatMMBtu: heat / 1e6,
      hpHeatMMBtu: hpHeat / 1e6,
      boilerHeatMMBtu: boHeat / 1e6,
      hpSharePct: heat > 0 ? (100 * hpHeat) / heat : 0,
      kWh, therms, gasCost, elecCost, cost: gasCost + elecCost, co2Lb,
      seasonalCop: kWh > 0 ? hpHeat / (kWh * BTU_PER_KWH) : NaN,
      boilerSeasonalEff: therms > 0 ? boHeat / (therms * BTU_PER_THERM) : NaN,
      unmetH, unmetByBuilding,
      minOatF: Math.min(...rec.oat), maxOatF: Math.max(...rec.oat),
      runH: res.runH,
    };
  }

  return {
    BUILDINGS, PRESETS, DT_H, BTU_PER_KWH, BTU_PER_THERM, BOILER_EFF_TABLE,
    COIL_DESIGN_DT, COIL_EXP, LOOP_DESIGN_DT, LOOP_MASS,
    defaultParams, resetSetpoint, hpCop, hpCapacity, boilerEff, occupied, weather, stageStep, newBankState,
    run, summarize,
  };
});
