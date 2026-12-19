/* engine/chiller.js: a made-up chilled-water plant. Chillers (water-cooled centrifugal or screw, or air-cooled),
 * cooling towers, pumps, staging of N chillers, and a waterside economizer. Pure functions, no DOM.
 *
 * Speaks the shared contract (docs/ENGINE.md): `model = { kind: 'chiller', capacityKW(spec, cond), simulate(spec, input) }`,
 * and the plant uses contract.runPlant with its own staging strategy. SI inside: °C, kW, kg/s, m of water head.
 *
 * The chiller curves are the "minimally compliant" sets ASHRAE publishes for simulation (Standard 90.1-2019 Addendum bd,
 * Normative Appendix J, Table J-5, SI, Path A): they are generic, not any maker's machine. Everything else (campus,
 * sizes, loads) is invented. Each formula has its source next to it; docs/help/chiller.md says it in plain words.
 *
 * Works in the browser (window.Engine.chiller, after contract.js and psychro.js) and in Node (module.exports).
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const contract = node ? require('./contract.js') : root.Engine.contract;
  const psychro = node ? require('./psychro.js') : root.Engine.psychro;
  const config = node ? (() => { try { return require('../config.js'); } catch (e) { return null; } })() : root.CampusConfig || null;
  const api = factory(contract, psychro, config);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.chiller = api; }
})(typeof self !== 'undefined' ? self : this, function (K, P, CFG) {
  'use strict';

  const CP = K.CP_WATER; // kJ/kg·K
  const G = 9.80665; // m/s²
  const KW_PER_TON = 3.516853;
  const F2C = (f) => (f - 32) / 1.8;

  // ---------- every default in ONE place; the instance-specific ones are then taken from src/config.js ----------
  const DEFAULTS = {
    type: 'centrifugal', // 'centrifugal' | 'screw' | 'aircooled'
    count: 3, // identical chillers in parallel
    tonsEach: 350, // rated capacity of each, at AHRI conditions
    flKwPerTon: null, // rated full-load kW/ton; null = the 90.1 set's own value
    chwsC: F2C(44), // chilled-water supply setpoint
    loadTons: 600, // what the buildings ask for this hour
    twbC: F2C(75), // outdoor wet bulb
    tdbC: F2C(90), // outdoor dry bulb (air-cooled condensers see this)
    designDTK: 10 / 1.8, // chiller design evaporator ΔT (10 °F, i.e. AHRI's 2.4 gpm/ton)
    coilDTK: 10 / 1.8, // the ΔT the building coils actually return (low-ΔT syndrome when this falls)
    pumping: 'ps', // 'ps' primary/secondary | 'vp' variable primary
    staging: 'loadflow', // 'load' | 'loadflow' | 'best'
    stageUpFrac: 0.9, // add a chiller when the running ones pass 90 % of what they can make now
    vpMinFrac: 0.4, // variable primary: lowest flow a chiller allows (fraction of design)
    vpMaxFrac: 1.25, // and the highest
    cwReset: true, // condenser water reset: aim the tower at wet bulb + approach target
    towerApproachTargetK: 7 / 1.8,
    fixedEcwtC: F2C(85), // without reset the tower holds this
    minEcwtC: F2C(65), // the chillers' lowest allowed entering condenser water (oil return, head pressure)
    towerCells: 'match', // 'match' = one cell per running chiller | 'all' = spread the water over every cell
    econ: false, // waterside economizer (plate HX ahead of the chillers)
    hxApproachK: 2 / 1.8,
    primaryHeadM: 25 * 0.3048,
    secondaryHeadM: 70 * 0.3048,
    dpFloorFrac: 0.35, // share of the secondary head held by the differential-pressure setpoint at no flow
    cwHeadM: 60 * 0.3048,
    pumpEff: 0.65, // wire-to-water
    cwGpmPerTon: 3.0, // AHRI 550/590 condenser flow
    towerGpmPerHp: 40.2, // 90.1-2019 Table 6.8.1-7 minimum for open propeller towers (95/85/75 °F)
    towerLGd: 1.2, // design water/air mass ratio
    merkelN: 0.6, // KaV/L = C·(L/G)^-n
    fanMinSpeed: 0.2,
  };
  // The instance's own plant comes from src/config.js (docs/ENGINE.md, "Instance config"): the chillers listed in
  // config.equipment (kind 'chiller') set type, count and size; config.loads sets the chilled-water supply and design ΔT.
  // The rest above is method (how the model works), not instance.
  function fromConfig(cfg) {
    if (!cfg) return {};
    const out = {};
    const ch = (cfg.equipment || []).filter((e) => e.kind === 'chiller');
    if (ch.length) {
      out.count = ch.length;
      if (ch[0].spec && ch[0].spec.type) out.type = ch[0].spec.type;
      if (ch[0].spec && ch[0].spec.tons) out.tonsEach = ch[0].spec.tons;
    }
    if (cfg.loads && isFinite(cfg.loads.chwC)) out.chwsC = cfg.loads.chwC;
    if (cfg.loads && isFinite(cfg.loads.chwDT)) { out.designDTK = cfg.loads.chwDT; out.coilDTK = cfg.loads.chwDT; }
    return out;
  }
  Object.assign(DEFAULTS, fromConfig(CFG));

  // ---------- ASHRAE 90.1-2019 Addendum bd, Table J-5 (SI), Path A ----------
  // T1 biquadratic f(x = leaving chilled water °C, y = entering condenser water or outdoor air °C);
  // T2 quadratic / T3 cubic in PLR. Rated point x = 7 °C, y = 30 °C (water) or 35 °C (air). Bounds from Table J-3.
  const SETS = {
    centrifugal: { label: 'Water-cooled centrifugal (90.1 set I, 300–400 tons)', set: 'I', condenser: 'water',
      eirft: [0.647193, -0.024484, 0.000426, 0.028764, -0.000421, 0.000077],
      capft: [1.207878, 0.026951, -0.001148, -0.020576, 0.000202, 0.000479],
      eirfplr: [0.276961, 0.101749, 0.621383], flKwPerTon: 0.560, iplvKwPerTon: 0.520,
      x: [4, 16], y: [12.8, 40], ref: [7, 30], minPLR: 0.15, evapAppK: 1.1, condAppK: 1.1 },
    screw: { label: 'Water-cooled screw (90.1 set F, 300–600 tons)', set: 'F', condenser: 'water',
      eirft: [0.636828, -0.029245, 0.001397, 0.018817, 0.000008, -0.000332],
      capft: [0.863175, 0.023955, -0.001135, 0.004955, -0.000197, 0.000268],
      eirfplr: [0.244926, 0.218890, 0.532972], flKwPerTon: 0.610, iplvKwPerTon: 0.520,
      x: [4, 16], y: [12.8, 40], ref: [7, 30], minPLR: 0.10, evapAppK: 1.4, condAppK: 1.4 },
    aircooled: { label: 'Air-cooled screw/scroll (90.1 set B, ≥150 tons)', set: 'B', condenser: 'air',
      eirft: [0.807832, -0.029452, 0.001431, -0.002832, 0.000399, -0.000278],
      capft: [0.794185, 0.060199, -0.002016, 0.006203, -0.000229, -0.000183],
      eirfplr: [0.118081, 0.107477, 1.570838, -0.794051], flEER: 10.1, iplvEER: 14.0,
      x: [4, 16], y: [12.8, 52], ref: [7, 35], minPLR: 0.15, evapAppK: 1.7, condAppK: 15 },
  };
  SETS.aircooled.flKwPerTon = 12 / SETS.aircooled.flEER; // kW/ton = 12 / EER (Btu/Wh)

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const biquad = (c, x, y) => c[0] + c[1] * x + c[2] * x * x + c[3] * y + c[4] * y * y + c[5] * x * y;
  const poly = (c, x) => c.reduce((s, k, i) => s + k * Math.pow(x, i), 0);

  // ---------- the unit: spec from settings ----------
  function makeSpec(cfg) {
    const c = Object.assign({}, DEFAULTS, cfg);
    const set = SETS[c.type] || SETS.centrifugal;
    const kwt = c.flKwPerTon || set.flKwPerTon;
    const capRefKW = c.tonsEach * KW_PER_TON;
    const copRef = KW_PER_TON / kwt;
    const evapFlowKgS = capRefKW / (CP * c.designDTK);
    const condFlowKgS = set.condenser === 'water' ? K.U.kgs(c.cwGpmPerTon * c.tonsEach) : 0;
    return { type: c.type, set, capRefKW, copRef, kwPerTonRef: kwt, minPLR: set.minPLR, evapFlowKgS, condFlowKgS, tonsEach: c.tonsEach };
  }

  // condenser-side temperature the curves see: entering condenser water (water) or outdoor dry bulb (air)
  function condTemp(spec, cond) {
    if (spec.set.condenser === 'air') return isFinite(cond.oatC) ? cond.oatC : spec.set.ref[1];
    if (isFinite(cond.ecwtC)) return cond.ecwtC;
    if (isFinite(cond.owbC)) return Math.max(DEFAULTS.minEcwtC, cond.owbC + DEFAULTS.towerApproachTargetK); // no tower given: a typical one
    return spec.set.ref[1];
  }

  function curves(spec, lchwC, tcondC) {
    const s = spec.set;
    const x = clamp(lchwC, s.x[0], s.x[1]), y = clamp(tcondC, s.y[0], s.y[1]);
    return { capft: biquad(s.capft, x, y), eirft: biquad(s.eirft, x, y), x, y, clipped: x !== lchwC || y !== tcondC };
  }
  const eirfplr = (spec, plr) => poly(spec.set.eirfplr, plr);

  function capacityKW(spec, cond) {
    const lchw = isFinite(cond.leavingSetpointC) ? cond.leavingSetpointC : spec.set.ref[0];
    return spec.capRefKW * curves(spec, lchw, condTemp(spec, cond)).capft;
  }

  // One chiller, one hour. Contract input: { mode:'cool', loadKW, enteringWaterC, leavingSetpointC, flowKgS?, oatC, owbC, ecwtC? }
  function simulate(spec, input) {
    const notes = [];
    const flow = input.flowKgS > 0 ? input.flowKgS : spec.evapFlowKgS;
    const tcond = condTemp(spec, input);
    const cv0 = curves(spec, input.leavingSetpointC, tcond);
    const avail = spec.capRefKW * cv0.capft;
    const byFlow = Math.max(0, flow * CP * (input.enteringWaterC - input.leavingSetpointC)); // most it can take out and still stop at setpoint
    const out = Math.max(0, Math.min(input.loadKW, avail, byFlow));
    if (input.loadKW > avail + 1e-9) notes.push('Asked for more than this chiller can make at these temperatures.');
    else if (input.loadKW > byFlow + 1e-9) notes.push('The water coming back is not warm enough: at this flow the chiller hits its setpoint before it has taken out the load.');
    const lchw = input.enteringWaterC - out / (flow * CP);
    const cv = curves(spec, lchw, tcond);
    const cap = spec.capRefKW * cv.capft;
    const plr = cap > 0 ? out / cap : 0;
    const plrUsed = Math.max(plr, spec.minPLR);
    if (out > 0 && plr < spec.minPLR) notes.push(`Below its lowest stable load (${Math.round(spec.minPLR * 100)} %): it false-loads (hot-gas bypass), so it uses the power of ${Math.round(spec.minPLR * 100)} %.`);
    if (cv.clipped) notes.push('Temperatures outside the curve range: the curves are held at their edge.');
    const kw = out > 0 ? (cap / spec.copRef) * cv.eirft * eirfplr(spec, plrUsed) : 0;
    const reject = out + kw; // all compressor work ends up in the condenser (hermetic motor)
    const cflow = spec.set.condenser === 'water' ? (input.condFlowKgS || spec.condFlowKgS) : 0;
    const lcwt = cflow > 0 ? tcond + reject / (cflow * CP) : tcond;
    // refrigerant temperatures, approaches shrink with load (heat exchanger: ΔT_approach ∝ Q at fixed UA)
    const tEvap = lchw - spec.set.evapAppK * Math.max(plr, 0.05);
    const tCond = lcwt + spec.set.condAppK * Math.max(plr, 0.05);
    const copCarnot = (tEvap + 273.15) / Math.max(0.5, tCond - tEvap);
    const cop = kw > 0 ? out / kw : 0;
    return { outputKW: out, inputKW: kw, fuel: 'elec', efficiency: cop, kwPerTon: out > 0 ? kw / (out / KW_PER_TON) : null,
      leavingWaterC: lchw, flowKgS: flow, staging: out > 0 ? 1 : 0, unmetKW: Math.max(0, input.loadKW - out), rejectKW: reject, notes,
      // extras for the page
      availKW: cap, plr, plrUsed, capft: cv.capft, eirft: cv.eirft, eirfplr: out > 0 ? eirfplr(spec, plrUsed) : 0, tcondIn: tcond, lcwtC: lcwt, condFlowKgS: cflow,
      tEvapC: tEvap, tCondC: tCond, liftK: tCond - tEvap, copCarnot, secondLaw: copCarnot > 0 ? cop / copCarnot : 0 };
  }

  const model = { kind: 'chiller', capacityKW, simulate };

  // ---------- AHRI 550/590 IPLV ----------
  // Weights 1/42/45/12 % at 100/75/50/25 % of rated load; ECWT 85/75/65/65 °F (water) or EAT 95/80/65/55 °F (air); LCHWT 44 °F.
  // IPLV (kW/ton) = 1 / (0.01/A + 0.42/B + 0.45/C + 0.12/D).
  function iplv(spec) {
    const water = spec.set.condenser === 'water';
    const conds = (water ? [85, 75, 65, 65] : [95, 80, 65, 55]).map(F2C);
    const pts = [1, 0.75, 0.5, 0.25].map((f, i) => {
      const q = f * spec.capRefKW; // percent of RATED capacity, leaving water held at 44 °F, design evaporator flow
      const r = simulate(spec, { mode: 'cool', loadKW: q, enteringWaterC: F2C(44) + q / (spec.evapFlowKgS * CP), leavingSetpointC: F2C(44),
        flowKgS: spec.evapFlowKgS, ecwtC: conds[i], oatC: conds[i] });
      return r.kwPerTon;
    });
    const w = [0.01, 0.42, 0.45, 0.12];
    return { points: pts, kwPerTon: 1 / w.reduce((s, wi, i) => s + wi / pts[i], 0), eer: w.reduce((s, wi, i) => s + wi * (12 / pts[i]), 0) };
  }

  // ---------- psychrometrics for the tower: the shared engine/psychro.js (ASHRAE Handbook—Fundamentals ch. 1) ----------
  const wSat = (tC) => P.satW(tC);
  const hSat = (tC) => P.enthalpy(tC, P.satW(tC));

  // ---------- cooling tower: Merkel with the Chebyshev 4-point integral (CTI ATC-105; ASHRAE HVAC Systems & Equipment ch. 40) ----------
  // KaV/L = cp·∫dT/(h_s(T) − h_a(T)); air enters at h_s(T_wb) and its enthalpy rises along the line h_a = h_in + (L/G)·cp·(T − T_out).
  const CHEB = [0.1, 0.4, 0.6, 0.9];
  function merkel(tIn, tOut, twb, LG) {
    const range = tIn - tOut, hin = hSat(twb);
    let s = 0;
    for (const f of CHEB) {
      const t = tOut + f * range;
      const d = hSat(t) - (hin + LG * CP * (t - tOut));
      if (!(d > 0)) return Infinity; // the air line touches saturation: not possible
      s += 1 / d;
    }
    return (CP * range / 4) * s;
  }
  // Tower characteristic: KaV/L = C·(L/G)^-n, C fixed by the CTI design point 95 → 85 °F at 78 °F wet bulb.
  const TOWER_DESIGN = { inC: F2C(95), outC: F2C(85), wbC: F2C(78) };
  function towerC(LGd, n) { return merkel(TOWER_DESIGN.inC, TOWER_DESIGN.outC, TOWER_DESIGN.wbC, LGd) * Math.pow(LGd, n); }

  // One tower cell set: water flow L (kg/s) over `cells` cells, heat Q (kW), wet bulb, fan speed 0-1 -> leaving water.
  function towerOut(t, Q, L, twb, speed) {
    if (!(L > 0) || !(Q > 0)) return { tOut: twb + 0.0, range: 0, approach: 0, LG: 0, need: 0, hAirOut: hSat(twb) };
    const range = Q / (L * CP);
    const Lc = L / t.cells, Gc = t.cellAirKgS * Math.max(speed, 1e-3);
    const LG = Lc / Gc;
    const need = t.C * Math.pow(LG, -t.n);
    let lo = twb + 1e-4, hi = twb + 60;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (merkel(mid + range, mid, twb, LG) > need) lo = mid; else hi = mid;
    }
    const tOut = hi;
    return { tOut, range, approach: tOut - twb, LG, need, hAirOut: hSat(twb) + LG * CP * range, airKgS: Gc * t.cells };
  }
  function makeTower(cfg, cells, spec) {
    const c = Object.assign({}, DEFAULTS, cfg);
    const cellWaterKgS = spec.condFlowKgS;
    const cellAirKgS = cellWaterKgS / c.towerLGd;
    const cellFanKW = (K.U.gpm(cellWaterKgS) / c.towerGpmPerHp) * 0.7457;
    return { cells, cellWaterKgS, cellAirKgS, cellFanKW, C: towerC(c.towerLGd, c.merkelN), n: c.merkelN, minSpeed: c.fanMinSpeed };
  }
  // Fan speed that brings the water to setpoint (affinity: airflow ∝ speed, fan power ∝ speed³).
  function towerControl(t, Q, L, twb, sp) {
    return Object.assign(towerControl0(t, Q, L, twb, sp), { cellsUsed: t.cells, cellAir: t.cellAirKgS, cellFanKW: t.cellFanKW, C: t.C });
  }
  function towerControl0(t, Q, L, twb, sp) {
    const full = towerOut(t, Q, L, twb, 1);
    if (full.tOut >= sp) return Object.assign(full, { speed: 1, fanKW: t.cells * t.cellFanKW, bypass: false, tSupply: full.tOut });
    const slow = towerOut(t, Q, L, twb, t.minSpeed);
    if (slow.tOut <= sp) return Object.assign(slow, { speed: t.minSpeed, fanKW: t.cells * t.cellFanKW * Math.pow(t.minSpeed, 3), bypass: true, tSupply: sp });
    let lo = t.minSpeed, hi = 1, r = full;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      r = towerOut(t, Q, L, twb, mid);
      if (r.tOut > sp) lo = mid; else hi = mid;
    }
    const speed = (lo + hi) / 2;
    return Object.assign(r, { speed, fanKW: t.cells * t.cellFanKW * Math.pow(speed, 3), bypass: false, tSupply: r.tOut });
  }

  // ---------- pumps ----------
  // Hydraulic power P = ṁ·g·H (water: 1 gpm at 1 ft = 1/3960 hp). Variable-speed loop with a differential-pressure setpoint:
  // H = H_d·(f + (1 − f)(Q/Q_d)²): only when f = 0 (system curve through zero) does power fall with the cube of flow.
  const pumpKW = (mKgS, headM, eff) => (mKgS * G * headM) / 1000 / eff;
  const loopHead = (headD, frac, f) => headD * (f + (1 - f) * frac * frac);

  // ---------- the plant for one hour ----------
  function plantHour(cfg) {
    const c = Object.assign({}, DEFAULTS, cfg);
    const spec = makeSpec(c);
    const water = spec.set.condenser === 'water';
    const N = Math.max(1, Math.round(c.count));
    const loadKW = Math.max(0, c.loadTons * KW_PER_TON);
    const tRet = c.chwsC + c.coilDTK; // what the coils send back
    const mSec = loadKW > 0 ? loadKW / (CP * c.coilDTK) : 0;
    const designFlowAll = N * spec.evapFlowKgS;
    const ecwtSp = c.cwReset ? Math.max(c.minEcwtC, c.twbC + c.towerApproachTargetK) : c.fixedEcwtC;

    // waterside economizer: all cells but one (at least one) at up to full fan, plate HX ahead of the chillers; the last cell stays for the chillers
    let econ = { on: false, kw: 0, tPre: tRet, fanKW: 0, pumpKW: 0 };
    if (c.econ && water && mSec > 0) {
      const eCells = Math.max(1, N - 1), t1 = makeTower(c, eCells, spec);
      const mcw = eCells * spec.condFlowKgS;
      // find the precooled temperature where the HX and the tower agree: tPre = tower water + HX approach (bisection, monotone)
      const towerFor = (tp) => towerControl(t1, Math.max(mSec * CP * (tRet - tp), 1e-6), mcw, c.twbC, c.chwsC - c.hxApproachK);
      let lo = c.chwsC, hi = tRet, tw = null;
      if (towerFor(lo).tSupply + c.hxApproachK <= lo) hi = lo; // free cooling can carry it all
      for (let i = 0; i < 60 && hi > lo; i++) {
        const mid = (lo + hi) / 2;
        if (towerFor(mid).tSupply + c.hxApproachK > mid) lo = mid; else hi = mid;
      }
      const tPre = hi;
      tw = towerFor(tPre);
      const q = mSec * CP * (tRet - tPre);
      if (q > 0.005 * loadKW) econ = { on: true, kw: q, tPre, tw, fanKW: tw.fanKW, pumpKW: pumpKW(mcw, c.cwHeadM * 0.6, c.pumpEff), cells: eCells, full: tPre <= c.chwsC + 1e-6 };
    }
    const chLoad = mSec * CP * (econ.tPre - c.chwsC); // what is left for the chillers
    const tIntoPlant = econ.tPre;

    function evalN(n) {
      const r = { n, notes: [] };
      if (n === 0 || chLoad <= 1e-9) {
        Object.assign(r, { chillerKW: 0, out: 0, unmet: Math.max(0, chLoad), units: [], mCh: 0, tEnt: tIntoPlant, tSupply: c.chwsC, bypass: 0, deficit: 0, ecwt: ecwtSp, tower: null });
      } else {
        // flows through the chillers
        let mCh, tEnt, bypass = 0, deficit = 0;
        if (c.pumping === 'ps') mCh = n * spec.evapFlowKgS;
        else mCh = clamp(mSec, n * c.vpMinFrac * spec.evapFlowKgS, n * c.vpMaxFrac * spec.evapFlowKgS);
        if (mCh >= mSec) { bypass = mCh - mSec; tEnt = (mSec * tIntoPlant + bypass * c.chwsC) / mCh; } else { deficit = mSec - mCh; tEnt = tIntoPlant; }
        const units = []; for (let i = 0; i < N; i++) units.push({ id: 'CH-' + (i + 1), model, spec });
        const strategy = (us) => us.map((u, i) => (i < n ? chLoad / n : 0));
        let ecwt = water ? ecwtSp : c.tdbC, plant = null, tower = null;
        const cells = c.towerCells === 'all' ? N - (econ.on ? 1 : 0) || 1 : n;
        const t = water ? makeTower(c, cells, spec) : null;
        for (let it = 0; it < 12; it++) {
          plant = K.runPlant(units, { mode: 'cool', loadKW: chLoad, enteringWaterC: tEnt, leavingSetpointC: c.chwsC, flowKgS: mCh / n,
            oatC: c.tdbC, owbC: c.twbC, ecwtC: ecwt }, strategy);
          if (!water) break;
          const rej = plant.units.filter((u) => !u.off).reduce((s, u) => s + u.rejectKW, 0);
          tower = towerControl(t, rej, n * spec.condFlowKgS, c.twbC, ecwtSp);
          if (Math.abs(tower.tSupply - ecwt) < 1e-4) { ecwt = tower.tSupply; break; }
          ecwt = tower.tSupply;
        }
        const on = plant.units.filter((u) => !u.off);
        const chillerKW = plant.inputKW.elec;
        const out = plant.outputKW;
        const tSupply = deficit > 0 ? (mCh * plant.leavingWaterC + deficit * tIntoPlant) / mSec : c.chwsC;
        if (deficit > 0) r.notes.push(`Secondary pumps move more water than the running chillers: ${K.U.gpm(deficit).toFixed(0)} gpm of warm return flows backwards through the decoupler and mixes into the supply.`);
        Object.assign(r, { chillerKW, out, unmet: Math.max(0, chLoad - out), units: on, mCh, tEnt, tSupply, bypass, deficit, ecwt, tower, plantLeaving: plant.leavingWaterC });
      }
      // pumps
      if (c.pumping === 'ps') {
        r.primaryKW = n * pumpKW(spec.evapFlowKgS, c.primaryHeadM, c.pumpEff);
        r.secHead = loopHead(c.secondaryHeadM, mSec / designFlowAll, c.dpFloorFrac);
        r.secondaryKW = mSec > 0 ? pumpKW(mSec, r.secHead, c.pumpEff) : 0;
      } else {
        r.primaryKW = 0;
        const head = c.primaryHeadM + c.secondaryHeadM;
        r.secHead = loopHead(head, r.mCh / designFlowAll, c.dpFloorFrac);
        r.secondaryKW = r.mCh > 0 ? pumpKW(r.mCh, r.secHead, c.pumpEff) : 0;
      }
      r.cwKW = water ? n * pumpKW(spec.condFlowKgS, c.cwHeadM, c.pumpEff) : 0;
      r.fanKW = r.tower ? r.tower.fanKW : 0;
      r.pumpsKW = r.primaryKW + r.secondaryKW + r.cwKW + econ.pumpKW;
      r.fansKW = r.fanKW + econ.fanKW;
      r.totalKW = r.chillerKW + r.pumpsKW + r.fansKW;
      r.unmetTotal = r.unmet + (r.deficit > 0 ? 0 : 0);
      return r;
    }

    // staging
    const capNow = capacityKW(spec, { leavingSetpointC: c.chwsC, ecwtC: water ? ecwtSp : undefined, oatC: c.tdbC });
    const nLoad = chLoad <= 1e-9 ? 0 : Math.min(N, Math.ceil(chLoad / (c.stageUpFrac * capNow) - 1e-9));
    const flowMax = c.pumping === 'ps' ? spec.evapFlowKgS : c.vpMaxFrac * spec.evapFlowKgS;
    const nFlow = chLoad <= 1e-9 ? 0 : Math.min(N, Math.ceil(mSec / flowMax - 1e-9));
    let n, tried = null;
    if (c.staging === 'load') n = nLoad;
    else if (c.staging === 'loadflow') n = Math.max(nLoad, nFlow);
    else {
      tried = [];
      for (let k = chLoad > 0 ? 1 : 0; k <= N; k++) tried.push(evalN(k));
      const ok = tried.filter((x) => x.unmet + (x.deficit > 0 ? 1e9 : 0) < 0.005 * Math.max(1, loadKW) || x.n === N);
      const pick = (ok.length ? ok : tried).reduce((a, b) => (b.totalKW < a.totalKW - 1e-9 ? b : a));
      n = pick.n;
    }
    if (isFinite(c.fixedN) && chLoad > 1e-9) n = clamp(Math.round(c.fixedN), 1, N); // a sweep that must not restage (cwOptimum)
    const r = evalN(n);
    const delivered = econ.kw + r.out;
    const unmetKW = Math.max(0, loadKW - delivered);
    const rej = r.units.reduce((s, u) => s + u.rejectKW, 0);
    const evapGpm = r.tower ? K.U.gpm((rej + econ.kw) / 2450) : econ.on ? K.U.gpm(econ.kw / 2450) : 0; // water evaporated, hfg ≈ 2450 kJ/kg
    const notes = [].concat(r.notes);
    if (n > nLoad && c.staging !== 'best') notes.push(`${n - nLoad} more chiller${n - nLoad > 1 ? 's' : ''} running for FLOW, not load: the coils send back too little ΔT.`);
    if (r.tower && r.tower.bypass) notes.push('The tower is too good for this hour even with the fans at their slowest: a bypass valve holds the condenser water at its setpoint.');
    if (r.tower && r.tower.speed >= 1 && r.ecwt > ecwtSp + 0.05) notes.push('Tower fans at full speed and still above the setpoint: the wet bulb is too high for this approach.');
    if (econ.on) notes.push(econ.full ? 'Free cooling carries the whole load: the chillers can rest.' : 'Free cooling takes the first part of the load; the chillers finish it.');
    return {
      cfg: c, spec, N, n, nLoad, nFlow, tried, loadKW, mSec, tRet, ecwtSp, econ, chLoad, delivered, unmetKW,
      chillerKW: r.chillerKW, fansKW: r.fansKW, pumpsKW: r.pumpsKW, totalKW: r.totalKW, primaryKW: r.primaryKW, secondaryKW: r.secondaryKW, cwKW: r.cwKW,
      plantKwPerTon: delivered > 0 ? r.totalKW / (delivered / KW_PER_TON) : NaN,
      chillerKwPerTon: r.out > 0 ? r.chillerKW / (r.out / KW_PER_TON) : NaN,
      unit: r.units[0] || null, units: r.units, mCh: r.mCh, tEnt: r.tEnt, tSupply: r.tSupply, bypass: r.bypass, deficit: r.deficit, ecwt: r.ecwt, tower: r.tower,
      secHead: r.secHead, rejectKW: rej, evapGpm, notes,
    };
  }

  // ---------- sweeps for the charts ----------
  function curveSweep(cfg, conds) { // kW/ton vs load fraction at several condenser temperatures (one chiller)
    const c = Object.assign({}, DEFAULTS, cfg), spec = makeSpec(c);
    const xs = []; for (let f = 0.1; f <= 1.0001; f += 0.025) xs.push(+f.toFixed(3));
    return { x: xs, series: conds.map((t) => ({ t, data: xs.map((f) => {
      const cap = capacityKW(spec, { leavingSetpointC: c.chwsC, ecwtC: t, oatC: t });
      const load = f * cap;
      return simulate(spec, { mode: 'cool', loadKW: load, enteringWaterC: c.chwsC + load / (spec.evapFlowKgS * CP), leavingSetpointC: c.chwsC, ecwtC: t, oatC: t }).kwPerTon;
    }) })) };
  }
  function loadSweep(cfg) { // plant power split vs plant load
    const c = Object.assign({}, DEFAULTS, cfg), cap = c.count * c.tonsEach;
    const xs = []; for (let i = 1; i <= 40; i++) xs.push(+(cap * i / 40).toFixed(1));
    const rs = xs.map((t) => plantHour(Object.assign({}, c, { loadTons: t })));
    return { x: xs, rs };
  }
  function wbSweep(cfg) { // plant power vs wet bulb at this load (dry bulb kept the same distance above wet bulb)
    const c = Object.assign({}, DEFAULTS, cfg), gap = Math.max(0, c.tdbC - c.twbC);
    const xs = []; for (let f = 30; f <= 82; f += 2) xs.push(f);
    return { x: xs, rs: xs.map((f) => plantHour(Object.assign({}, c, { twbC: F2C(f), tdbC: F2C(f) + gap }))) };
  }
  function liftSweep(cfg) { // COP vs lift, real and Carnot, condenser temperature swept at full and at this part load
    const c = Object.assign({}, DEFAULTS, cfg), spec = makeSpec(c);
    const lo = spec.set.y[0], hi = spec.set.y[1];
    const one = (f) => { const pts = []; for (let t = lo; t <= hi + 1e-9; t += 1) {
      const cap = capacityKW(spec, { leavingSetpointC: c.chwsC, ecwtC: t, oatC: t });
      const r = simulate(spec, { mode: 'cool', loadKW: f * cap, enteringWaterC: c.chwsC + (f * cap) / (spec.evapFlowKgS * CP), leavingSetpointC: c.chwsC, ecwtC: t, oatC: t });
      pts.push(r);
    } return pts; };
    return { full: one(1), half: one(0.5) };
  }
  function dtSweep(cfg) { // low-ΔT syndrome: chillers on, supply temperature, plant kW vs coil ΔT
    const c = Object.assign({}, DEFAULTS, cfg);
    const xs = []; for (let f = 3; f <= 16.001; f += 0.5) xs.push(f);
    return { x: xs, rs: xs.map((f) => plantHour(Object.assign({}, c, { coilDTK: f / 1.8 }))) };
  }
  function towerSweep(cfg) { // approach and fan power vs fan speed at this hour's heat
    const c = Object.assign({}, DEFAULTS, cfg), base = plantHour(c);
    if (!base.tower) return null;
    const t = makeTower(c, c.towerCells === 'all' ? base.N : base.n, base.spec);
    const L = base.n * base.spec.condFlowKgS, Q = base.rejectKW;
    const xs = []; for (let s = 0.2; s <= 1.0001; s += 0.05) xs.push(+s.toFixed(2));
    return { x: xs, rs: xs.map((s) => Object.assign(towerOut(t, Q, L, c.twbC, s), { fanKW: t.cells * t.cellFanKW * s * s * s })), tower: t };
  }

  /**
   * Lesson 6 (why.html): colder condenser water makes the chillers cheaper and the tower fans dearer. Sweep the tower's
   * condenser-water setpoint at this hour's load and wet bulb (reset off, fixed setpoint), and find the cheapest total.
   * Condenser pumps run at constant flow, so they do not move the answer and are left out of `sumKW`.
   * Source: ASHRAE Handbook, HVAC Applications 2011, ch. 47 Design and Application of Controls, p. 47.5 (condenser water floats
   * between limits; tower fans set from chiller load). Our own words; the numbers are the model's.
   * The 90.1 Path A curves (set I) make a constant-speed centrifugal care little about condenser water near 30 °C (capacity
   * falls about as fast as EIR rises). `extraPerK` is a labelled teaching knob: extra chiller kW per K of condenser water,
   * as a share, about 85 °F (0 = the curves as they are; 0.02 is about 1 %/°F, a chiller that cares more, like a VSD one).
   */
  function cwOptimum(cfg, extraPerK) {
    const c = Object.assign({}, DEFAULTS, cfg);
    const ex = isFinite(extraPerK) ? extraPerK : 0;
    const adj = (kw, t) => kw * Math.max(0.2, 1 + ex * (t - F2C(85)));
    if (makeSpec(c).set.condenser !== 'water') return null;
    const lo = Math.max(c.minEcwtC, c.twbC + 1.0), hi = Math.max(lo + 2, F2C(90));
    const xs = []; for (let t = lo; t <= hi + 1e-9; t += (hi - lo) / 40) xs.push(t);
    // the chillers the reset rule would run stay on across the sweep, so the chart shows the temperature trade-off, not a restaging
    const rr = plantHour(Object.assign({}, c, { cwReset: true }));
    const rs = xs.map((t) => {
      const r = plantHour(Object.assign({}, c, { cwReset: false, fixedEcwtC: t, fixedN: rr.n }));
      const reach = !(r.tower && r.tower.speed >= 1 && r.ecwt > t + 0.05); // the tower can make it at all
      const ch = adj(r.chillerKW, r.ecwt);
      return { sp: t, ecwt: r.ecwt, chillerKW: ch, fanKW: r.fansKW, sumKW: ch + r.fansKW, reach, unmet: r.unmetKW, n: r.n };
    });
    const ok = rs.filter((r) => r.reach && r.unmet < 0.005 * Math.max(1, c.loadTons * KW_PER_TON));
    const best = (ok.length ? ok : rs).reduce((a, b) => (b.sumKW < a.sumKW ? b : a));
    const rch = adj(rr.chillerKW, rr.ecwt);
    const reset = { sp: rr.ecwtSp, ecwt: rr.ecwt, chillerKW: rch, fanKW: rr.fansKW, sumKW: rch + rr.fansKW };
    return { x: xs, rs, best, reset, twbC: c.twbC, n: rr.n };
  }
  /** Lesson 6: the cheapest condenser water at each share of plant load, against the wet-bulb + approach reset. */
  function cwOptimumByLoad(cfg, fracs, extraPerK) {
    const c = Object.assign({}, DEFAULTS, cfg), cap = c.count * c.tonsEach;
    const fs = fracs || [0.15, 0.25, 0.35, 0.5, 0.65, 0.8, 0.95];
    return fs.map((f) => { const o = cwOptimum(Object.assign({}, c, { loadTons: f * cap }), extraPerK); return { frac: f, best: o.best, reset: o.reset }; });
  }

  return { VERSION: '1.0.0', DEFAULTS, fromConfig, SETS, cwOptimum, cwOptimumByLoad, KW_PER_TON, model, kind: 'chiller', capacityKW, simulate, makeSpec, curves, eirfplr, iplv,
    wSat, hSat, merkel, towerC, towerOut, towerControl, makeTower, TOWER_DESIGN, pumpKW, loopHead,
    plantHour, curveSweep, loadSweep, wbSweep, liftSweep, dtSweep, towerSweep, F2C };
});
