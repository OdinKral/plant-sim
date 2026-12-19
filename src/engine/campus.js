/* engine/campus.js: the whole made-up campus, one hour at a time, through the shared contract (docs/ENGINE.md).
 *
 *   weather ─► buildings (engine/loads.js) ─► air handlers ─► water loops (hot water, chilled water)
 *           ─► plants (heat pumps on the ground loop first, boilers trim; chillers) ─► meters (kW, gas, CO2, bill)
 *
 * Every arrow is a sum you can check: each hour returns a `balance` with the residuals of
 *   heating:  buildings' heat = heat pumps + boilers + unmet heat
 *   cooling:  buildings' cooling = chillers + unmet cooling
 *   electric: the campus meter = lights + plugs + fans + heat pumps + chillers + towers + pumps
 * and tests/campus.test.js holds them under 1 % over a design day and a whole year.
 *
 * ADAPTERS. A module that has not landed yet is stood in for by a small adapter here, named in `adapters` on every
 * result so the page can say so. Machines use the real engine whenever window.Engine.<kind> (browser) or
 * ./<kind>.js (Node) exists; otherwise a constant-efficiency stand-in that still passes checkEquipmentResult.
 * Air handlers, tower fans, pumps and the ground-loop temperature are adapters until their modules land.
 *
 * Pure functions, no DOM. SI inside. Browser: window.Engine.campus (after config, psychro, contract, weather, loads
 * and any machine engines). Node: module.exports. Everything is invented.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const opt = (name) => { try { return require('./' + name + '.js'); } catch (e) { return null; } };
  const E = node
    ? { contract: require('./contract.js'), psychro: require('./psychro.js'), weather: require('./weather.js'), loads: require('./loads.js'),
      chiller: opt('chiller'), heatpump: opt('heatpump'), boiler: opt('boiler'), ahu: opt('ahu'), controls: opt('controls'), pump: opt('pump') }
    : root.Engine;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const api = factory(E, CFG);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.campus = api; }
})(typeof self !== 'undefined' ? self : this, function (E, CFG) {
  'use strict';
  const K = E.contract, P = E.psychro, W = E.weather, L = E.loads;
  const CP = K.CP_WATER, G = 9.80665;

  // ---------- every adapter number in ONE place ----------
  const A = {
    fanKWperM3s: 1.6, // specific fan power, supply + return, kW per m³/s (a typical VAV system)
    loopHeadM: 25, pumpEff: 0.65, // hot- and chilled-water distribution pumps: design head; constant efficiency without engine/pump.js
    dpFloorFrac: 0.35, // with engine/pump.js: the DP setpoint holds 35 % of design head at no flow (system curve, not fixed head)
    cwHeadM: 18, cwKgSperKW: 0.054, // condenser water: 3 gpm/ton of reject, 18 m head
    towerKWperKW: 0.01, // tower fans, kW per kW of heat rejected
    groundMeanC: 10, groundSwing: 0.2, groundMinC: 2, groundMaxC: 18, // ground-loop water entering the heat pumps
    hpShare: 0.25, boilerShare: 0.6, chillerShare: 0.6, // default plant: each unit's size as a share of the campus peak
    stand: { heatpumpEta: 0.5, boilerEff: 0.92, chillerCOP: 5.5 },
  };

  // ---------- stand-in machines (contract models) for engines that have not landed ----------
  function standIn(kind) {
    const cap = (s) => s.capKW;
    const run = (s, i, cop, fuel) => {
      const flow = i.flowKgS > 0 ? i.flowKgS : s.capKW / (CP * 5);
      const out = Math.max(0, Math.min(i.loadKW, s.capKW));
      const sign = i.mode === 'cool' ? -1 : 1;
      const r = { outputKW: out, inputKW: out > 0 ? out / cop : 0, fuel, efficiency: out > 0 ? cop : 0, kwPerTon: null,
        leavingWaterC: i.enteringWaterC + sign * out / (flow * CP), flowKgS: flow, staging: out > 0 ? 1 : 0,
        unmetKW: i.loadKW - out, notes: ['Stand-in (adapter): constant efficiency until the real engine lands.'] };
      if (kind === 'chiller') { r.kwPerTon = out > 0 ? (r.inputKW / K.U.tons(out)) : null; r.rejectKW = out + r.inputKW; }
      return r;
    };
    if (kind === 'heatpump') return { kind, capacityKW: cap, simulate: (s, i) => {
      const th = i.leavingSetpointC + 273.15, tc = (i.sourceEnteringC != null ? i.sourceEnteringC : A.groundMeanC) - 5 + 273.15;
      return run(s, i, A.stand.heatpumpEta * th / Math.max(5, th - tc), 'elec');
    } };
    if (kind === 'boiler') return { kind, capacityKW: cap, simulate: (s, i) => run(s, i, A.stand.boilerEff, 'gas') };
    return { kind, capacityKW: cap, simulate: (s, i) => run(s, i, A.stand.chillerCOP, 'elec') };
  }

  // A unit from { id, kind, spec } (config.equipment) or a default size. Returns { id, kind, model, spec, real }.
  function makeUnit(id, kind, sizeKW, spec) {
    const eng = E[kind];
    if (eng && eng.model) {
      let s;
      if (kind === 'chiller') s = eng.makeSpec(Object.assign({ tonsEach: spec && spec.tons ? spec.tons : K.U.tons(sizeKW) }, spec));
      else if (kind === 'heatpump') s = Object.assign(eng.defaultSpec((spec && spec.source) || 'water'), { id, nominalKW: sizeKW }, spec);
      else s = eng.spec((spec && spec.type) || 'condensing', Object.assign({ ratedInputKW: sizeKW / 0.92 }, spec));
      return { id, kind, model: eng.model, spec: s, real: true };
    }
    return { id, kind, model: standIn(kind), spec: Object.assign({ capKW: sizeKW }, spec), real: false };
  }

  // ---------- the campus: buildings + design peaks + plant ----------
  function build(opts) {
    const o = opts || {};
    const cfg = o.config || CFG;
    const buildings = L.campus().map((b) => Object.assign(b, { d: L.derive(b) }));
    const hd = W.designDay('heating'), cd = W.designDay('cooling');
    let heatPeak = 0, coolPeak = 0;
    for (const b of buildings) {
      const pk = L.designPeaks(b, hd, cd);
      b.peakHeatKW = pk.heat.heatKW; b.peakCoolKW = pk.cool.coolKW;
      heatPeak += b.peakHeatKW; coolPeak += b.peakCoolKW;
    }
    // config.campus picks the campus plant: `plantIds` from config.equipment plus `extra` units; without it, every equipment unit.
    const all = cfg.campus
      ? (cfg.equipment || []).filter((u) => (cfg.campus.plantIds || []).includes(u.id)).concat(cfg.campus.extra || [])
      : cfg.equipment || [];
    const eq = all.filter((u) => ['heatpump', 'boiler', 'chiller'].includes(u.kind));
    const pick = (kind, n, share, peak, prefix) => {
      const mine = eq.filter((u) => u.kind === kind);
      if (mine.length) return mine.map((u) => makeUnit(u.id, kind, u.sizeKW || share * peak, u.spec));
      return Array.from({ length: n }, (_, i) => makeUnit(`${prefix}-${i + 1}`, kind, share * peak));
    };
    const plant = {
      heatpumps: pick('heatpump', 2, A.hpShare, heatPeak, 'HP'),
      boilers: pick('boiler', 2, A.boilerShare, heatPeak, 'B'),
      chillers: pick('chiller', 2, A.chillerShare, coolPeak, 'CH'),
    };
    // air handlers (engine/ahu.js): one unit per building from config.ahus; a building without one keeps the adapter
    const ahus = {};
    if (o.ahu !== false && E.ahu && E.ahu.units && cfg.ahus) for (const s of E.ahu.units()) ahus[s.building] = s;
    const noAhu = buildings.filter((b) => !ahus[b.id]).map((b) => b.id);
    const adapters = [E.pump ? 'tower fans and condenser pumps' : 'pumps and tower fans', 'ground-loop water temperature'];
    // distribution pumps are sized to the design-day peaks (engine/pump.js reads flow as a share of this)
    const pumpDesign = { hwKgS: heatPeak / (CP * buildings[0].hwDT), chwKgS: coolPeak / (CP * buildings[0].chwDT) };
    if (noAhu.length) adapters.unshift(`air handlers for ${noAhu.join(', ')} (fan power from airflow)`);
    for (const k of ['heatpump', 'boiler', 'chiller']) if (!(E[k] && E[k].model)) adapters.push(`${k} (stand-in, constant efficiency)`);
    // controls (engine/controls.js): schedules, setpoints and water resets per building, when the module is loaded and
    // config has a `controls` block; o.controls === false runs the type schedules instead.
    let stepOpts;
    if (o.controls !== false && E.controls && E.controls.loadsHook && cfg.controls) {
      const tau = {};
      for (const b of buildings) {
        tau[b.id] = b.d.tauH;
        // campus holidays close the building for its people too (engine/loads.js occAt), not only for its schedule
        b.holidays = E.controls.buildingCtl(cfg.controls, b.id).ignoreHolidays ? [] : cfg.controls.holidays || [];
      }
      stepOpts = { ctl: E.controls.loadsHook(cfg.controls, tau) };
    } else adapters.push('controls (each building type\u2019s own schedule)');
    return { cfg, buildings, heatPeakKW: heatPeak, coolPeakKW: coolPeak, plant, adapters, A, stepOpts, ahus, pumpDesign };
  }

  // ---------- weather with an outdoor-air override ----------
  // shift: add this many K to every hour's dry bulb; fixed: hold every hour at this dry bulb. Moisture is kept
  // (capped at saturation), and wet bulb, dew point, RH and enthalpy follow from psychrometrics.
  function overrideOAT(rec, o) {
    if (!o || (o.shiftK == null && o.fixedC == null) || (o.shiftK === 0 && o.fixedC == null)) return rec;
    const t = o.fixedC != null ? o.fixedC : rec.tdb + o.shiftK;
    const p = rec.p || P.P_STD;
    const s = P.state(t, { w: Math.min(rec.w, P.satW(t, p)) }, p);
    return Object.assign({}, rec, { tdb: t, w: s.w, rh: Math.min(1, s.rh), twb: Math.min(s.twb, t), tdp: s.tdp, h: s.h });
  }

  const groundC = (oat) => Math.min(A.groundMaxC, Math.max(A.groundMinC, A.groundMeanC + A.groundSwing * (oat - A.groundMeanC)));
  const pumpKW = (kgs, headM) => (kgs * G * headM) / (A.pumpEff * 1000);
  // Distribution pumps: on a system curve with a DP floor, pump/motor/drive efficiency moving with the point (engine/pump.js,
  // lesson 1-2 on why.html). Design flow is the loop's design-peak flow. Without engine/pump.js: fixed head, constant efficiency.
  const loopPumpKW = (campus, kgs, designKgS) => (E.pump && designKgS > 0
    ? E.pump.wireKW(kgs, designKgS, A.loopHeadM, { dpFloorFrac: A.dpFloorFrac })
    : pumpKW(kgs, A.loopHeadM));

  // ---------- one campus hour ----------
  // states: [{ tm }] per building (carried mass temperatures). Returns { hour, states } with every layer's numbers.
  function hour(campus, wx, states, opts) {
    const bs = campus.buildings;
    const next = [];
    const bld = bs.map((b, i) => {
      const s = L.step(b, b.d, wx, states[i], campus.stepOpts);
      next.push(s.state);
      const r = s.result;
      const spec = campus.ahus && campus.ahus[b.id];
      let ahu, coil, humidKW = 0;
      if (spec) {
        // the real air handler: the room's loads in, coil loads (incl. reheat, preheat, fan heat) and fan power out
        const a = E.ahu.hour(spec, wx, E.ahu.roomFromLoads(r, wx), { hwSupplyC: r.hwSupplyC, chwSupplyC: r.chwSupplyC });
        const MODE = { off: 'off', heat: 'heating', mech: 'cooling', econ: 'economizer', 'econ+mech': 'economizer + cooling', dehum: 'dehumidifying', vent: 'ventilating' };
        humidKW = a.coils.humidKW || 0;
        ahu = { mode: MODE[a.mode] || a.mode, oaFrac: a.oaFrac || 0, airflowM3s: a.supplyM3s || 0, fanKW: a.fanKW || 0, economizer: !!(a.econ && a.econ.enabled),
          erv: !!(a.erv && a.erv.on), adapter: false, unit: a };
        coil = { heatKW: Math.max(0, a.coils.hwKW || 0), coolKW: Math.max(0, a.coils.coolKW || 0) };
      } else {
        // adapter: mode, outdoor-air share, fan power from airflow; the coils carry the room loads as they are
        const mode = r.heatKW > 0 ? 'heating' : r.coolKW > 0 ? (r.economizer ? 'economizer + cooling' : 'cooling') : r.economizer ? 'economizer' : r.mode === 'warmup' ? 'warm-up' : r.mode === 'standby' ? 'standby' : r.occupied ? 'ventilating' : 'setback';
        ahu = { mode, oaFrac: r.oaFrac, airflowM3s: r.airflowM3s, fanKW: A.fanKWperM3s * r.airflowM3s, economizer: r.economizer, erv: r.erv, adapter: true };
        coil = { heatKW: r.heatKW, coolKW: r.coolKW };
      }
      if (spec && ahu.mode !== 'off' && r.mode === 'warmup') ahu.mode += ' (warm-up)';
      const fanKW = ahu.fanKW;
      const lightsKW = Math.max(0, r.components.lights), plugsKW = Math.max(0, r.components.equipment);
      return { id: b.id, name: b.name, type: b.type, r, ahu, coil, elec: { lightsKW, plugsKW, fanKW, humidKW, totalKW: lightsKW + plugsKW + fanKW + humidKW } };
    });

    // water loops: what the air handlers' coils ask of them
    const heatKW = bld.reduce((s, x) => s + x.coil.heatKW, 0);
    const coolKW = bld.reduce((s, x) => s + x.coil.coolKW, 0);
    const heating = bld.filter((x) => x.coil.heatKW > 0);
    const hwsC = heating.length ? Math.max(...heating.map((x) => x.r.hwSupplyC)) : bld[0].r.hwSupplyC;
    // chilled water: the coldest supply any cooling building asks for (controls' chilled-water reset, or the building default)
    const cooling = bld.filter((x) => x.coil.coolKW > 0);
    const chwC = cooling.length ? Math.min(...cooling.map((x) => x.r.chwSupplyC)) : bld[0].r.chwSupplyC;
    const hwDT = bs[0].hwDT, chwDT = bs[0].chwDT;
    const hw = { loadKW: heatKW, supplyC: hwsC, returnC: hwsC - hwDT, flowKgS: heatKW / (CP * hwDT) };
    const chw = { loadKW: coolKW, supplyC: chwC, returnC: chwC + chwDT, flowKgS: coolKW / (CP * chwDT) };
    hw.pumpKW = loopPumpKW(campus, hw.flowKgS, campus.pumpDesign && campus.pumpDesign.hwKgS);
    chw.pumpKW = loopPumpKW(campus, chw.flowKgS, campus.pumpDesign && campus.pumpDesign.chwKgS);

    // heating plant: heat pumps on the ground loop lead, boilers trim what they leave
    const tg = groundC(wx.tdb);
    const hpIn = { mode: 'heat', loadKW: heatKW, enteringWaterC: hw.returnC, leavingSetpointC: hw.supplyC, oatC: wx.tdb, owbC: wx.twb, rh: wx.rh, sourceEnteringC: tg };
    const hp = heatKW > 0 ? K.runPlant(campus.plant.heatpumps, hpIn) : idle(campus.plant.heatpumps, hpIn);
    const bIn = Object.assign({}, hpIn, { loadKW: hp.unmetKW });
    const bo = hp.unmetKW > 1e-9 ? K.runPlant(campus.plant.boilers, bIn) : idle(campus.plant.boilers, bIn);
    const groundKW = Math.max(0, hp.outputKW - hp.inputKW.elec); // heat taken from the well field
    // cooling plant
    const chIn = { mode: 'cool', loadKW: coolKW, enteringWaterC: chw.returnC, leavingSetpointC: chw.supplyC, oatC: wx.tdb, owbC: wx.twb };
    const fixedKW = bld.reduce((s, x) => s + x.elec.totalKW, 0) + hp.inputKW.elec + hw.pumpKW + chw.pumpKW;
    const chill = (askKW) => {
      const input = Object.assign({}, chIn, { loadKW: askKW });
      const c = askKW > 0 ? K.runPlant(campus.plant.chillers, input, flowCapped) : idle(campus.plant.chillers, input);
      const rej = c.units.reduce((s, u) => s + (u.off ? 0 : (u.rejectKW != null ? u.rejectKW : u.outputKW + u.inputKW)), 0);
      const tw = A.towerKWperKW * rej, cwp = pumpKW(A.cwKgSperKW * rej, A.cwHeadM);
      return { ch: c, rejectKW: rej, towerKW: tw, cwPumpKW: cwp, elecKW: fixedKW + c.inputKW.elec + tw + cwp };
    };
    let cp = chill(coolKW), shedKW = 0;
    // demand limit (opts.demandLimitKW > 0): the chillers give up cooling until the campus meter is under the limit;
    // what they give up is unmet cooling (rooms drift warm), so the balance still closes.
    const limit = opts && opts.demandLimitKW > 0 ? opts.demandLimitKW : 0;
    if (limit && cp.elecKW > limit && cp.ch.outputKW > 0) {
      let ask = cp.ch.outputKW;
      for (let i = 0; i < 8 && cp.elecKW > limit + 0.01 && ask > 0; i++) {
        const kwPerKW = (cp.ch.inputKW.elec + cp.towerKW + cp.cwPumpKW) / Math.max(1e-9, cp.ch.outputKW); // electric per kW of cooling
        ask = Math.max(0, ask - (cp.elecKW - limit) / Math.max(0.05, kwPerKW) * 1.02);
        cp = chill(ask);
      }
      shedKW = Math.max(0, chill(coolKW).elecKW - cp.elecKW);
    }
    const { ch, rejectKW, towerKW, cwPumpKW } = cp;

    // meters
    const elecParts = {
      lights: bld.reduce((s, x) => s + x.elec.lightsKW, 0),
      plugs: bld.reduce((s, x) => s + x.elec.plugsKW, 0),
      fans: bld.reduce((s, x) => s + x.elec.fanKW, 0),
      humidifiers: bld.reduce((s, x) => s + x.elec.humidKW, 0),
      heatpumps: hp.inputKW.elec, chillers: ch.inputKW.elec, towers: towerKW,
      pumps: hw.pumpKW + chw.pumpKW + cwPumpKW,
    };
    const elecKW = Object.values(elecParts).reduce((s, v) => s + v, 0);
    const gasKW = bo.inputKW.gas + hp.inputKW.gas + ch.inputKW.gas;
    const t = campus.cfg.tariff;
    const therms = K.U.therms(gasKW);
    const meter = { elecKW, gasKW, therms, elecParts,
      cost: elecKW * t.elecPerKWh + therms * t.gasPerTherm,
      co2Lb: elecKW * t.co2LbPerKWh + therms * t.co2LbPerTherm };

    // plant supply temperature: flow-weighted mix of every running heating unit
    const hotOn = hp.units.concat(bo.units).filter((u) => !u.off && u.flowKgS > 0);
    const fl = hotOn.reduce((s, u) => s + u.flowKgS, 0);
    hw.plantSupplyC = fl > 0 ? hotOn.reduce((s, u) => s + u.flowKgS * u.leavingWaterC, 0) / fl : hw.returnC;
    chw.plantSupplyC = ch.flowKgS > 0 ? ch.leavingWaterC : chw.returnC;

    const heatMet = hp.outputKW + bo.outputKW, heatUnmet = bo.unmetKW;
    const coolMet = ch.outputKW, coolUnmet = Math.max(0, coolKW - ch.outputKW); // (rounding can make it -1e-13)
    const sumParts = Object.values(elecParts).reduce((s, v) => s + v, 0);
    const balance = {
      heatResidKW: heatKW - (heatMet + heatUnmet),
      coolResidKW: coolKW - (coolMet + coolUnmet),
      elecResidKW: elecKW - (bld.reduce((s, x) => s + x.elec.totalKW, 0) + hp.inputKW.elec + ch.inputKW.elec + towerKW + elecParts.pumps),
      partsResidKW: elecKW - sumParts,
    };
    return {
      hour: { hour: wx.hour, wx, oatC: wx.tdb, buildings: bld, hw, chw, groundC: tg, groundKW,
        plant: { hp, boilers: bo, chillers: ch, rejectKW, towerKW, cwPumpKW, heatMet, heatUnmet, coolMet, coolUnmet, shedKW },
        meter, balance },
      states: next,
    };
  }

  // Lead/lag, but a unit counts only what its own design flow can carry across the loop's ΔT
  // (a chiller in cool condenser water could make more than its evaporator flow can take out: stage the next one).
  // Integration seam 2026-12-18: contract.leadLag on capacity alone left up to 37 kW unmet for 18 summer hours.
  function flowCapped(units, input) {
    const dT = Math.abs(input.enteringWaterC - input.leavingSetpointC);
    const capped = units.map((u) => {
      const f = u.spec.evapFlowKgS;
      if (!(f > 0)) return u;
      const cap = (s, c) => Math.min(u.model.capacityKW(s, c), f * CP * dT);
      return Object.assign({}, u, { model: Object.assign({}, u.model, { capacityKW: cap }) });
    });
    return K.leadLag(capped, input);
  }

  function idle(units, input) {
    return { outputKW: 0, unmetKW: input.loadKW, inputKW: { elec: 0, gas: 0 }, leavingWaterC: input.enteringWaterC, flowKgS: 0,
      units: units.map((u) => ({ id: u.id, off: true })), notes: ['No load: every unit off.'] };
  }

  // ---------- a run of hours ----------
  // recs: weather records; opts.oat: { shiftK | fixedC }; opts.cycles (design days: repeat for a steady periodic state); opts.demandLimitKW (0 = off: chillers shed to keep the meter under it);
  // opts.warm: records run first for building mass only (e.g. the two weeks before a chosen day).
  function run(campus, recs, opts) {
    const o = opts || {};
    const wx = recs.map((r) => overrideOAT(r, o.oat));
    let states = campus.buildings.map((b) => ({ tm: b.heatC }));
    const warm = (o.warm || []).map((r) => overrideOAT(r, o.oat));
    for (const r of warm) states = campus.buildings.map((b, i) => L.step(b, b.d, r, states[i], campus.stepOpts).state);
    for (let c = 1; c < (o.cycles || 1); c++) for (const r of wx) states = campus.buildings.map((b, i) => L.step(b, b.d, r, states[i], campus.stepOpts).state);
    const hours = [];
    for (const r of wx) { const h = hour(campus, r, states, o); hours.push(h.hour); states = h.states; }
    return { hours, totals: totals(hours) };
  }

  // Sums over the hours (each hour is 1 h, so kW sums are kWh) and the checks.
  function totals(hours) {
    const t = { hours: hours.length, heatKWh: 0, coolKWh: 0, hpKWh: 0, boilerKWh: 0, chillerKWh: 0, groundKWh: 0, unmetHeatKWh: 0, unmetCoolKWh: 0,
      elecKWh: 0, gasKWh: 0, therms: 0, cost: 0, co2Lb: 0, demandKW: 0, demandHour: null, elecParts: {}, maxResidFrac: 0, worst: null };
    for (const h of hours) {
      t.heatKWh += sumB(h, 'heatKW'); t.coolKWh += sumB(h, 'coolKW');
      t.hpKWh += h.plant.hp.outputKW; t.boilerKWh += h.plant.boilers.outputKW; t.chillerKWh += h.plant.chillers.outputKW; t.groundKWh += h.groundKW;
      t.unmetHeatKWh += h.plant.heatUnmet; t.unmetCoolKWh += h.plant.coolUnmet;
      t.elecKWh += h.meter.elecKW; t.gasKWh += h.meter.gasKW; t.therms += h.meter.therms; t.cost += h.meter.cost; t.co2Lb += h.meter.co2Lb;
      if (h.meter.elecKW > t.demandKW) { t.demandKW = h.meter.elecKW; t.demandHour = h.hour; }
      for (const k in h.meter.elecParts) t.elecParts[k] = (t.elecParts[k] || 0) + h.meter.elecParts[k];
      const f = residFrac(h);
      if (f > t.maxResidFrac) { t.maxResidFrac = f; t.worst = h.hour; }
    }
    return t;
  }
  // the thermal load each building hands the water loops: its air handler's coil loads (heatKW, coolKW), or its room loads under the adapter
  const sumB = (h, k) => h.buildings.reduce((s, x) => s + x.coil[k], 0);
  // The largest hourly imbalance as a fraction of that flow (1 kW floor so an idle hour cannot divide by zero).
  function residFrac(h) {
    const b = h.balance;
    return Math.max(Math.abs(b.heatResidKW) / Math.max(1, sumB(h, 'heatKW')), Math.abs(b.coolResidKW) / Math.max(1, sumB(h, 'coolKW')),
      Math.abs(b.elecResidKW) / Math.max(1, h.meter.elecKW), Math.abs(b.partsResidKW) / Math.max(1, h.meter.elecKW));
  }

  // Straight line through (OAT, thermal kW): the campus load line, heating and cooling.
  function loadLine(hours, key) {
    const pts = hours.map((h) => [h.oatC, sumB(h, key)]).filter((p) => p[1] > 0);
    const n = pts.length;
    if (n < 3) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const den = n * sxx - sx * sx;
    if (!(Math.abs(den) > 1e-9)) return null;
    const slope = (n * sxy - sx * sy) / den, icpt = (sy - slope * sx) / n;
    return { slope, icpt, zeroAtC: -icpt / slope, n };
  }

  // A year in a small, cloneable form (a page, or a Web Worker posting back): per-hour OAT and loop loads, load lines, totals.
  function summary(run) {
    const hs = run.hours;
    return { oatC: hs.map((h) => h.oatC), heatKW: hs.map((h) => sumB(h, "heatKW")), coolKW: hs.map((h) => sumB(h, "coolKW")),
      lineHeat: loadLine(hs, "heatKW"), lineCool: loadLine(hs, "coolKW"), totals: run.totals };
  }

  return { A, build, hour, run, totals, residFrac, loadLine, summary, overrideOAT, groundC, standIn, makeUnit, sumB };
});
