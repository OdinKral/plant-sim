/* engine/meters.js: the campus electrical meter tree, demand windows, power factor and a made-up tariff.
 * Pure functions, no DOM, no dependencies. Works in the browser (window.Engine.meters) and in Node (module.exports).
 *
 * WHAT IT MODELS (docs/help/meters.md says the same in plain words)
 *   - A METER TREE: campus main meter -> building meters and the central-plant meter -> submeters by end use
 *     (lighting, plug, fans, pumps, chillers, cooling tower, heat pumps, boiler auxiliaries, other).
 *   - ROLL-UPS THAT CLOSE: parent = sum of its children + an explicit "unmetered" leaf (wiring, small loads, nobody
 *     put a meter on it); at the main meter the explicit leaf is "losses" (transformer + cable, computed from load).
 *   - Time: the contract is hourly (docs/ENGINE.md). Utilities bill on 15-minute demand, so each hour is dealt out into
 *     12 five-minute values with a zero-mean wiggle: the hour's kWh is kept EXACTLY, only the shape inside the hour is
 *     made up (cycling chillers, elevators). Five minutes is the finest step because a 15-minute window is three of them.
 *   - DEMAND: fixed block (clock-aligned 15 min, what most tariffs bill) and rolling (15 min window slid every 5 min).
 *   - kW, kVAR, kVA, power factor. kW and kVAR ADD up the tree; kVA does NOT (kVA = sqrt(kW^2 + kVAR^2)).
 *   - Load factor, monthly peak and the 15 minutes that set it, load duration, a made-up tariff with the bill math.
 *
 * Units: SI. kW, kWh, kVAR, kVA; areas in ft2 because the sim's campus (src/sim.js) already speaks ft2.
 * Everything here is invented: no real campus, building, utility or tariff.
 *
 * INSTANCE CONFIG: everything that differs between deployments (campus name, buildings, equipment sizes, power
 * factors, losses, tariff, weather) is in DEFAULT_CONFIG below. Pass your own object (deep-merged over this one) to
 * run/buildTree/bill... Nothing else is instance-specific. src/config.js (window.CampusConfig) feeds it through fromCampusConfig(): campus name, building list, and its own 'meters' key.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.meters = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // =====================================================================================================
  // 1. ONE CONFIG OBJECT: everything instance-specific
  // =====================================================================================================
  const DEFAULT_CONFIG = {
    // The campus NAME is not decided here: it comes from src/config.js (instance.campus) through fromCampusConfig().
    campus: { name: 'The campus (made-up)', mainMeterName: 'Campus main meter (utility service entrance)' },

    // Buildings: loads in W per ft2 at full use. sched = [open hour, close hour] or null (same as src/sim.js).
    // sumFrac = occupancy in summer months, term = in term weeks. unmeteredFrac = share of the submetered sum that
    // no submeter sees (wiring, exit signs, a small panel nobody metered).
    buildings: [
      { id: 'alder', name: 'Alder Hall', use: 'classrooms', areaSf: 62000, sched: { weekday: [7, 22], weekend: null },
        lightW: 0.85, plugW: 0.70, fanW: 0.42, pumpW: 0.10, otherW: 0.12, coolWperF2: 6.5, summerOcc: 0.30, unmeteredFrac: 0.025 },
      { id: 'birch', name: 'Birch Library', use: 'library', areaSf: 48000, sched: { weekday: [8, 23], weekend: [10, 20] },
        lightW: 0.95, plugW: 0.55, fanW: 0.45, pumpW: 0.10, otherW: 0.10, coolWperF2: 6.0, summerOcc: 0.45, unmeteredFrac: 0.02 },
      { id: 'cedar', name: 'Cedar House', use: 'residence hall', areaSf: 70000, sched: { weekday: [0, 24], weekend: [0, 24] },
        lightW: 0.55, plugW: 0.80, fanW: 0.22, pumpW: 0.08, otherW: 0.30, coolWperF2: 4.2, summerOcc: 0.40, unmeteredFrac: 0.035 },
      { id: 'dunmore', name: 'Dunmore Gym', use: 'gymnasium', areaSf: 45000, sched: { weekday: [6, 22], weekend: [8, 18] },
        lightW: 1.10, plugW: 0.30, fanW: 0.50, pumpW: 0.12, otherW: 0.20, coolWperF2: 5.0, summerOcc: 0.55, unmeteredFrac: 0.03 },
      { id: 'elm', name: 'Elm Science', use: 'laboratory', areaSf: 55000, sched: { weekday: [7, 21], weekend: [9, 17] },
        lightW: 1.00, plugW: 1.60, fanW: 0.90, pumpW: 0.15, otherW: 0.25, coolWperF2: 7.5, summerOcc: 0.50, unmeteredFrac: 0.025 },
    ],
    // Used for a building that config.js lists but this block has no entry for (area/loads are then generic).
    genericBuilding: { use: 'mixed', areaSf: 50000, sched: { weekday: [7, 22], weekend: [9, 17] },
      lightW: 0.85, plugW: 0.70, fanW: 0.40, pumpW: 0.10, otherW: 0.15, coolWperF2: 5.0, summerOcc: 0.30, unmeteredFrac: 0.03 },

    // Central plant (all sizes made up). Cooling: chillers + tower. Heating: heat pumps first, a gas boiler for the rest
    // (only the boiler's electric auxiliaries -- burner blower, pumps -- hit the meter).
    plant: {
      name: 'Central plant', unmeteredFrac: 0.02,
      chillerKWperTon: 0.62, // at full load; part load handled in the source
      towerKWperChillerKW: 0.07, // tower fans + condenser pumps per kW of chiller input
      chwPumpKWperTon: 0.04,
      heatPumpCapKW: 320, // thermal kW
      heatPumpSupplyC: 45, heatPumpCarnotFrac: 0.5,
      heatingWperF2: 9, // design heat loss, W per ft2 at design outdoor temp
      heatingDesignC: -18, heatingBalanceC: 16,
      boilerAuxFrac: 0.008, boilerAuxStandbyKW: 2.0,
    },

    // Made-up power factor per end use (lagging). kVAR = kW * tan(acos(pf)).
    pf: { lighting: 0.95, plug: 0.92, fans: 0.95, pumps: 0.93, chillers: 0.88, tower: 0.86, heatpumps: 0.90,
          boilerAux: 0.85, other: 0.90, unmetered: 0.90 },

    // Distribution between the utility meter and the buildings (campus-owned transformer + cable). Metering is on the
    // utility (primary) side, so these losses are on the campus bill. Loss = no-load + load-loss * (S / rated)^2.
    distribution: { ratedKVA: 1500, noLoadKW: 3.5, loadLossKW: 12, noLoadKVAR: 7.5, loadLossKVAR: 86 },

    // Shape inside the hour: amplitude of the zero-mean 5-minute wiggle, as a fraction of the hour's kW.
    texture: { lighting: 0.01, plug: 0.05, fans: 0.03, pumps: 0.02, chillers: 0.16, tower: 0.10, heatpumps: 0.12,
               boilerAux: 0.08, other: 0.25, unmetered: 0.05, seed: 1218 },

    // Weather the made-up profiles use when no engine is plugged in (a cold-winter, warm-summer town).
    weather: { meanC: 9, annualSwingC: 15, dailySwingC: 5.5, noiseC: 3.2, seed: 7 },

    // Academic calendar, day-of-year (0 = Jan 1): term is occupied, outside it summerOcc applies.
    calendar: { terms: [[8, 134], [243, 348]], breakDays: [[59, 66], [100, 100]] },

    // Made-up utility and tariff ("Valley Power" is invented). All rates are invented.
    tariff: {
      name: 'Valley Power Rate LG-1 (invented)',
      customerCharge: 450, // $/month
      summerMonths: [6, 7, 8, 9],
      onPeak: { days: 'weekdays', from: 8, to: 20 }, // hours [from, to) on Mon-Fri
      energy: { // $/kWh
        summer: { on: 0.0985, off: 0.0620 },
        winter: { on: 0.0860, off: 0.0585 },
      },
      riders: 0.0085, // $/kWh: fuel and transmission adder, invented
      demand: { // $/kW of billing demand
        summer: 14.5, winter: 9.75,
        type: 'block', // 'block' = fixed clock-aligned interval; 'rolling' = sliding window
        intervalMin: 15,
        onPeakOnly: false, // true: only intervals inside the on-peak window set the demand
      },
      ratchet: { on: true, pct: 0.80 }, // billing demand >= pct * highest demand of the other 11 months
      pfAdjust: { on: true, below: 0.90 }, // billed kW = measured kW * below / pf when pf < below
    },
  };

  const END_USES = [
    { key: 'lighting', label: 'Lighting' },
    { key: 'plug', label: 'Plug loads' },
    { key: 'fans', label: 'Fans' },
    { key: 'pumps', label: 'Pumps' },
    { key: 'chillers', label: 'Chillers' },
    { key: 'tower', label: 'Cooling tower' },
    { key: 'heatpumps', label: 'Heat pumps' },
    { key: 'boilerAux', label: 'Boiler auxiliaries' },
    { key: 'other', label: 'Other' },
    { key: 'unmetered', label: 'Unmetered' },
    { key: 'losses', label: 'Losses' },
  ];
  const END_USE_LABEL = Object.fromEntries(END_USES.map((e) => [e.key, e.label]));
  const PLANT_USES = ['chillers', 'tower', 'heatpumps', 'boilerAux', 'pumps'];
  const BUILDING_USES = ['lighting', 'plug', 'fans', 'pumps', 'other'];

  const HOURS = 8760;
  const FINE_PER_HOUR = 12; // 5-minute steps
  const FINE_MIN = 60 / FINE_PER_HOUR;
  const FINE_N = HOURS * FINE_PER_HOUR;
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MONTH_START_DAY = []; // first day-of-year of each month
  { let d = 0; for (const n of MONTH_DAYS) { MONTH_START_DAY.push(d); d += n; } }

  function deepMerge(base, over) {
    if (Array.isArray(over)) return over.slice();
    if (over && typeof over === 'object') {
      const out = Array.isArray(base) ? [] : Object.assign({}, base);
      for (const k of Object.keys(over)) out[k] = (base && typeof base[k] === 'object' && !Array.isArray(base[k]) && base[k] !== null) ? deepMerge(base[k], over[k]) : (over[k] && typeof over[k] === 'object' ? deepMerge(undefined, over[k]) : over[k]);
      return out;
    }
    return over === undefined ? base : over;
  }
  const config = (over) => deepMerge(DEFAULT_CONFIG, over || {});

  /** Turn the shared instance config (src/config.js: window.CampusConfig / require('../config.js')) into an override for
   *  run()/config(): the campus name, the building list (ids lower-cased here, upper case in point names; sizes from
   *  DEFAULT_CONFIG by id, else genericBuilding, a building's `areaSf` or `over.meters` wins), then everything under the
   *  shared config's own `meters` key (tariff, pf, distribution, plant sizes, ...) on top. */
  function fromCampusConfig(cc) {
    if (!cc) return {};
    const out = {};
    const name = cc.instance && cc.instance.campus;
    if (name) out.campus = { name: /made-up|invented/i.test(name) ? name : `${name} (made-up)` };
    if (Array.isArray(cc.buildings) && cc.buildings.length) {
      const defs = Object.fromEntries(DEFAULT_CONFIG.buildings.map((b) => [b.id, b]));
      out.buildings = cc.buildings.map((b) => {
        const id = String(b.id).toLowerCase(), base = defs[id] || DEFAULT_CONFIG.genericBuilding;
        return Object.assign({}, base, { id, name: b.name || base.name }, b.areaSf ? { areaSf: b.areaSf } : {}, (b.over && b.over.meters) || {});
      });
    }
    return cc.meters ? deepMerge(out, cc.meters) : out;
  }

  // =====================================================================================================
  // 2. TIME helpers (hour 0 = Jan 1 00:00-01:00, a Monday, non-leap year: docs/ENGINE.md)
  // =====================================================================================================
  function hourInfo(h) {
    const doy = Math.floor(h / 24);
    let month = 11;
    for (let m = 0; m < 12; m++) if (doy < MONTH_START_DAY[m] + MONTH_DAYS[m]) { month = m; break; }
    return { hour: h, doy, month: month + 1, day: doy - MONTH_START_DAY[month] + 1, hourOfDay: h % 24, dow: doy % 7 };
  }
  const monthHours = (month) => { const a = MONTH_START_DAY[month - 1] * 24; return [a, a + MONTH_DAYS[month - 1] * 24]; };
  function stamp(h, minute) {
    const i = hourInfo(h);
    const p = (n) => String(n).padStart(2, '0');
    return `${DAY_NAMES[i.dow]} ${MONTH_NAMES[i.month - 1]} ${i.day}, ${p(i.hourOfDay)}:${p(minute || 0)}`;
  }

  // =====================================================================================================
  // 3. THE TREE
  // =====================================================================================================
  /** Nodes: { id, name, kind: 'main'|'plant'|'building'|'enduse'|'unmetered'|'loss', parent, children[], endUse, areaSf, pf } */
  function buildTree(cfgOver) {
    const cfg = config(cfgOver);
    const nodes = [];
    const byId = {};
    const add = (n) => { n.children = []; nodes.push(n); byId[n.id] = n; if (n.parent) byId[n.parent].children.push(n.id); return n; };
    add({ id: 'main', name: cfg.campus.mainMeterName, kind: 'main', parent: null, areaSf: cfg.buildings.reduce((s, b) => s + b.areaSf, 0) });
    const group = (id, name, uses, unmeteredFrac, extra) => {
      add(Object.assign({ id, name, kind: id === 'plant' ? 'plant' : 'building', parent: 'main', unmeteredFrac }, extra));
      for (const u of uses) add({ id: `${id}.${u}`, name: `${name}: ${END_USE_LABEL[u]}`, kind: 'enduse', parent: id, endUse: u, pf: cfg.pf[u] });
      add({ id: `${id}.unmetered`, name: `${name}: unmetered`, kind: 'unmetered', parent: id, endUse: 'unmetered', pf: cfg.pf.unmetered });
    };
    group('plant', cfg.plant.name, PLANT_USES, cfg.plant.unmeteredFrac, { areaSf: 0 });
    for (const b of cfg.buildings) group(b.id, b.name, BUILDING_USES, b.unmeteredFrac, { areaSf: b.areaSf, use: b.use });
    add({ id: 'main.loss', name: 'Distribution losses (transformer + cable)', kind: 'loss', parent: 'main', endUse: 'losses' });
    return { nodes, byId, cfg, leaves: nodes.filter((n) => !n.children.length), root: byId.main };
  }
  const leavesUnder = (tree, id) => {
    const out = [];
    (function walk(n) { if (!n.children.length) out.push(n); else n.children.forEach((c) => walk(tree.byId[c])); })(tree.byId[id]);
    return out;
  };
  const tanOfPf = (pf) => Math.sqrt(Math.max(0, 1 / (pf * pf) - 1)); // tan(acos(pf))
  const kvaOf = (kw, kvar) => Math.hypot(kw, kvar);

  // =====================================================================================================
  // 4. THE SYNTHETIC SOURCE (made-up hourly electric profiles; swap for the real engines, see fromContract)
  // =====================================================================================================
  // A SOURCE is { hourly(h) -> { [leafId]: kW }, weather?(h) -> { tdb } } for the metered leaves
  // ('alder.lighting', 'plant.chillers', ...). The unmetered and loss leaves are made by the engine.
  const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  function syntheticWeather(cfgOver) {
    const w = config(cfgOver).weather;
    const rnd = mulberry(w.seed);
    const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) * Math.SQRT2; };
    const T = new Float32Array(HOURS);
    let ar = 0; // slow weather fronts: AR(1) with a ~3-day memory, refreshed daily
    for (let d = 0; d < 365; d++) {
      ar = 0.7 * ar + Math.sqrt(1 - 0.49) * gauss();
      for (let hh = 0; hh < 24; hh++) {
        const doy = d + hh / 24;
        const season = -w.annualSwingC * Math.cos(2 * Math.PI * (doy - 20) / 365); // coldest ~Jan 20
        const daily = -w.dailySwingC * Math.cos(2 * Math.PI * (hh - 3.5) / 24); // coldest ~3:30, warmest ~15:30
        T[d * 24 + hh] = w.meanC + season + daily + w.noiseC * ar;
      }
    }
    return T;
  }

  function syntheticSource(cfgOver) {
    const cfg = config(cfgOver);
    const tdb = syntheticWeather(cfg);
    const P = cfg.plant;
    const inTerm = (doy) => cfg.calendar.terms.some(([a, b]) => doy >= a && doy <= b) && !cfg.calendar.breakDays.some(([a, b]) => doy >= a && doy <= b);
    const occ = (b, i) => { // 0..1 occupancy of a building in hour i (smooth 1-hour ramps at the schedule edges)
      const s = i.dow >= 5 ? b.sched.weekend : b.sched.weekday;
      let f = 0;
      if (s) { const [o, c] = s; f = clamp(i.hourOfDay + 1 - o, 0, 1) * clamp(c - i.hourOfDay, 0, 1); if (o === 0 && c === 24) f = 1; }
      const termF = inTerm(i.doy) ? 1 : b.summerOcc;
      return f * termF;
    };
    const infos = []; for (let h = 0; h < HOURS; h++) infos.push(hourInfo(h));
    const cache = new Map();
    function hourly(h) {
      if (cache.has(h)) return cache.get(h);
      const i = infos[h], T = tdb[h], out = {};
      let coolTh = 0, heatTh = 0; // campus thermal kW
      for (const b of cfg.buildings) {
        const o = occ(b, i);
        const nextOcc = h + 1 < HOURS ? occ(b, infos[h + 1]) : o;
        const light = b.areaSf * b.lightW / 1000 * (0.12 + 0.88 * o);
        const plug = b.areaSf * b.plugW / 1000 * (0.28 + 0.72 * o);
        // cooling load: envelope+ventilation grows with outdoor temp above 14 C, plus the heat of lights/plugs/people
        const gains = (light + plug) * 0.85 + b.areaSf * 1.1 / 1000 * o; // kW to the room (people ~1.1 W/ft2 at full occupancy)
        const coolKW = Math.max(0, b.areaSf * b.coolWperF2 / 1000 * clamp((T - 13) / 17, 0, 1.3) * (0.35 + 0.65 * o) + (T > 16 ? gains * 0.5 : 0));
        const heatKW = Math.max(0, b.areaSf * P.heatingWperF2 / 1000 * clamp((P.heatingBalanceC - T) / (P.heatingBalanceC - P.heatingDesignC), 0, 1.1) * (0.55 + 0.45 * Math.max(o, 0.2)));
        // pull-down hour: the hour before opening runs the air handlers flat out
        const warm = (nextOcc > o + 0.5) ? 1 : 0;
        const flow = clamp(0.35 + 0.65 * Math.min(1, (coolKW + heatKW) / (b.areaSf * 0.012)), 0.35, 1) * (o > 0.05 || warm ? 1 : 0.4);
        const fanDesign = b.areaSf * b.fanW / 1000;
        const fans = fanDesign * (warm ? 1 : (0.1 + 0.9 * Math.pow(flow, 2.6))) * (o > 0.05 || warm ? 1 : 0.35);
        const pumps = b.areaSf * b.pumpW / 1000 * (0.25 + 0.75 * clamp((coolKW + heatKW) / (b.areaSf * 0.012), 0, 1));
        const other = b.areaSf * b.otherW / 1000 * (0.3 + 0.7 * Math.max(o, i.hourOfDay >= 17 && i.hourOfDay <= 22 ? 0.8 : 0));
        out[`${b.id}.lighting`] = light; out[`${b.id}.plug`] = plug; out[`${b.id}.fans`] = fans;
        out[`${b.id}.pumps`] = pumps; out[`${b.id}.other`] = other;
        coolTh += coolKW; heatTh += heatKW;
      }
      // cooling plant: chillers (part-load: efficiency best near 70 %), tower, chilled-water pumps
      const chillerCapKW = cfg.buildings.reduce((s, b) => s + b.areaSf * b.coolWperF2 / 1000, 0) * 1.1;
      const tons = coolTh / 3.516853;
      const plr = clamp(coolTh / chillerCapKW, 0, 1);
      const plrFactor = coolTh > 0 ? 0.80 + 0.55 * Math.pow(plr - 0.7, 2) / 0.49 + 0.0 : 0; // 0.80 at 70 % load, ~1.1 at ends
      const wbPenalty = 1 + 0.012 * Math.max(0, T - 24);
      const chKW = coolTh > 0 ? tons * P.chillerKWperTon * plrFactor * wbPenalty : 0;
      out['plant.chillers'] = chKW;
      out['plant.tower'] = chKW * P.towerKWperChillerKW * (chKW > 0 ? 1 : 0);
      // heating plant: heat pumps first (half-Carnot COP), the boiler covers the rest
      const srcK = Math.max(T, -25) + 273.15;
      const supK = P.heatPumpSupplyC + 273.15;
      const cop = clamp(P.heatPumpCarnotFrac * supK / (supK - srcK + 3), 1.4, 5.2); // +3 K for the evaporator approach
      const hpTh = Math.min(heatTh, P.heatPumpCapKW * (0.55 + 0.45 * clamp((T + 20) / 30, 0, 1)));
      out['plant.heatpumps'] = hpTh > 0 ? hpTh / cop : 0;
      const boilerTh = Math.max(0, heatTh - hpTh);
      out['plant.boilerAux'] = boilerTh > 0 ? boilerTh * P.boilerAuxFrac + P.boilerAuxStandbyKW : 0;
      out['plant.pumps'] = tons * P.chwPumpKWperTon + (heatTh > 0 ? 2.2 + 0.016 * heatTh : 0); // chilled-water pumps + hot-water pumps
      cache.set(h, out);
      return out;
    }
    return { hourly, weather: (h) => ({ tdb: tdb[h] }), tdb, kind: 'synthetic (made-up profiles)' };
  }

  /** Swap-in for the real engines (docs/ENGINE.md). buildingHours: { alder: result of a building engine hour, ... }
   *  plantUnits: { chillers: [result], towers?: kW, heatpumps: [result], boilers: [result], pumpsKW } (equipment results).
   *  Electric inputs come from the contract: building components (kW) and equipment result.inputKW with fuel 'elec'.
   *  specificFanPower W per m3/s of supply air. Returns the same { leafId: kW } map the synthetic source makes. */
  function fromContract(cfgOver, buildingHours, plantUnits, opts) {
    const cfg = config(cfgOver), o = Object.assign({ specificFanPower: 1250, pumpFrac: 0.012, boilerAuxFrac: cfg.plant.boilerAuxFrac }, opts);
    const sum = (a) => (a || []).reduce((s, r) => s + (r && r.fuel === 'elec' ? r.inputKW : 0), 0);
    const out = {};
    for (const b of cfg.buildings) {
      const r = buildingHours[b.id]; if (!r) continue;
      const c = r.components || {};
      out[`${b.id}.lighting`] = Math.max(0, c.lights || 0);
      out[`${b.id}.plug`] = Math.max(0, c.equipment || 0);
      out[`${b.id}.fans`] = (r.airflowM3s || 0) * o.specificFanPower / 1000;
      out[`${b.id}.pumps`] = (Math.max(0, r.heatKW || 0) + Math.max(0, r.coolKW || 0)) * o.pumpFrac;
      out[`${b.id}.other`] = Math.max(0, c.other || 0);
    }
    const pu = plantUnits || {};
    out['plant.chillers'] = sum(pu.chillers);
    out['plant.tower'] = pu.towerKW || 0;
    out['plant.heatpumps'] = sum(pu.heatpumps);
    out['plant.boilerAux'] = (pu.boilers || []).reduce((s, r) => s + (r.outputKW || 0) * o.boilerAuxFrac, 0);
    out['plant.pumps'] = pu.pumpsKW || 0;
    return out;
  }

  // =====================================================================================================
  // 5. RUN: hourly leaves -> 5-minute -> every node, closed
  // =====================================================================================================
  function run(cfgOver, source) {
    const tree = buildTree(cfgOver), cfg = tree.cfg;
    source = source || syntheticSource(cfg);
    const D = cfg.distribution;
    const fine = {}, kw = {}, kvar = {};
    const newFine = () => new Float32Array(FINE_N);
    const metered = tree.leaves.filter((n) => n.kind === 'enduse');
    const hashSeed = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

    // hourly metered leaves (and the weather the source knew)
    const hourlyLeaf = {};
    for (const n of metered) hourlyLeaf[n.id] = new Float32Array(HOURS);
    for (let h = 0; h < HOURS; h++) {
      const m = source.hourly(h);
      for (const n of metered) hourlyLeaf[n.id][h] = Math.max(0, m[n.id] || 0);
    }
    // 5-minute metered leaves: hourly * (1 + amp * zero-mean wiggle); hourly kWh preserved exactly
    const Qmain = newFine();
    for (const n of metered) {
      const f = fine[n.id] = newFine();
      const amp = cfg.texture[n.endUse] || 0, rnd = mulberry(hashSeed(n.id) ^ cfg.texture.seed);
      const tan = tanOfPf(n.pf), hl = hourlyLeaf[n.id], u = new Float64Array(FINE_PER_HOUR);
      for (let h = 0; h < HOURS; h++) {
        const v = hl[h]; let mu = 0;
        if (v > 0) { for (let k = 0; k < FINE_PER_HOUR; k++) { u[k] = rnd() * 2 - 1; mu += u[k]; } mu /= FINE_PER_HOUR; } else for (let k = 0; k < FINE_PER_HOUR; k++) { rnd(); }
        for (let k = 0; k < FINE_PER_HOUR; k++) {
          const x = v > 0 ? v * (1 + amp * (u[k] - mu)) : 0;
          f[h * FINE_PER_HOUR + k] = x; Qmain[h * FINE_PER_HOUR + k] += x * tan;
        }
      }
    }
    // unmetered leaves = fraction of their siblings
    for (const g of tree.nodes.filter((n) => n.kind === 'building' || n.kind === 'plant')) {
      const u = fine[`${g.id}.unmetered`] = newFine(), t = tanOfPf(cfg.pf.unmetered);
      const sibs = g.children.filter((c) => tree.byId[c].kind === 'enduse');
      for (let i = 0; i < FINE_N; i++) { let s = 0; for (const c of sibs) s += fine[c][i]; const x = s * g.unmeteredFrac; u[i] = x; Qmain[i] += x * t; }
    }
    // group meters = sum of their children
    for (const g of tree.nodes.filter((n) => n.kind === 'building' || n.kind === 'plant')) {
      const f = fine[g.id] = newFine();
      for (const c of g.children) { const a = fine[c]; for (let i = 0; i < FINE_N; i++) f[i] += a[i]; }
    }
    // distribution losses from the load flowing through (S on the load side), then the main meter
    const loss = fine['main.loss'] = newFine(), lossQ = newFine(), main = fine.main = newFine();
    const groups = tree.byId.main.children.filter((c) => c !== 'main.loss');
    for (let i = 0; i < FINE_N; i++) {
      let p = 0; for (const c of groups) p += fine[c][i];
      const s = kvaOf(p, Qmain[i]) / D.ratedKVA, s2 = s * s;
      loss[i] = D.noLoadKW + D.loadLossKW * s2; lossQ[i] = D.noLoadKVAR + D.loadLossKVAR * s2;
      main[i] = p + loss[i];
    }
    // hourly kW (mean of 5-minute) and hourly kVAR per node
    for (const n of tree.nodes) {
      const a = fine[n.id], h = kw[n.id] = new Float32Array(HOURS);
      for (let t = 0; t < HOURS; t++) { let s = 0; for (let k = 0; k < FINE_PER_HOUR; k++) s += a[t * FINE_PER_HOUR + k]; h[t] = s / FINE_PER_HOUR; }
    }
    for (const n of tree.nodes.filter((x) => !x.children.length)) {
      const q = kvar[n.id] = new Float32Array(HOURS);
      if (n.kind === 'loss') { for (let t = 0; t < HOURS; t++) { let s = 0; for (let k = 0; k < FINE_PER_HOUR; k++) s += lossQ[t * FINE_PER_HOUR + k]; q[t] = s / FINE_PER_HOUR; } }
      else { const tn = tanOfPf(n.pf); for (let t = 0; t < HOURS; t++) q[t] = kw[n.id][t] * tn; }
    }
    for (const n of tree.nodes.slice().reverse()) {
      if (!n.children.length) continue;
      const q = kvar[n.id] = new Float32Array(HOURS);
      for (const c of n.children) { const a = kvar[c]; for (let t = 0; t < HOURS; t++) q[t] += a[t]; }
    }
    const model = {
      tree, cfg, source, fine, hourlyLeaf,
      kw: (id) => kw[id], kvar: (id) => kvar[id], fine5: (id) => fine[id],
      kva: (id, h) => kvaOf(kw[id][h], kvar[id][h]),
      pf: (id, h) => { const p = kw[id][h], s = kvaOf(p, kvar[id][h]); return s > 0 ? p / s : 1; },
      kwh: (id, h0, h1) => { const a = kw[id]; let s = 0; for (let h = h0 === undefined ? 0 : h0; h < (h1 === undefined ? HOURS : h1); h++) s += a[h]; return s; },
      tdb: (h) => (source.weather ? source.weather(h).tdb : NaN),
    };
    return model;
  }

  /** Does every roll-up close? Per node and hour: parent - sum(children) must be ~0 (children include the explicit
   *  unmetered / loss leaf). Also kW and kVAR add. Returns { ok, worst: { id, hour, residualKW }, rows } */
  function closure(model, tolRel) {
    const tol = tolRel === undefined ? 1e-4 : tolRel, rows = [];
    let worst = { id: null, hour: -1, residualKW: 0 };
    for (const n of model.tree.nodes) {
      if (!n.children.length) continue;
      const P = model.kw(n.id), Q = model.kvar(n.id);
      let maxKW = 0, maxQ = 0, atH = 0;
      for (let h = 0; h < HOURS; h++) {
        let s = 0, sq = 0;
        for (const c of n.children) { s += model.kw(c)[h]; sq += model.kvar(c)[h]; }
        const r = Math.abs(P[h] - s), rq = Math.abs(Q[h] - sq);
        if (r > maxKW) { maxKW = r; atH = h; }
        if (rq > maxQ) maxQ = rq;
      }
      const scale = Math.max(1, model.kwh(n.id) / HOURS); // tolerance is relative to the node's average kW
      rows.push({ id: n.id, maxResidualKW: maxKW, maxResidualKVAR: maxQ, ok: maxKW <= tol * scale + 1e-3 && maxQ <= tol * scale + 1e-3 });
      if (maxKW > Math.abs(worst.residualKW)) worst = { id: n.id, hour: atH, residualKW: maxKW };
    }
    return { ok: rows.every((r) => r.ok), worst, rows };
  }

  // =====================================================================================================
  // 6. DEMAND: fixed block and rolling windows on the 5-minute series
  // =====================================================================================================
  // Utility practice (sources in docs/help/meters.md): billed demand is the highest AVERAGE kW over a demand interval
  // (15 minutes is the most common; 30 and 60 exist) in the billing month. A FIXED (block) interval is clock-aligned
  // (:00-:15, :15-:30 ...). A ROLLING (sliding) interval re-averages the last N minutes at every sub-interval (here every 5 min).
  /** Fixed blocks of `intervalMin` minutes; returns one average kW per block (block b starts at b*intervalMin minutes). */
  function blockDemand(fine5, intervalMin) {
    const per = Math.round((intervalMin || 15) / FINE_MIN), n = Math.floor(fine5.length / per), out = new Float32Array(n);
    for (let b = 0; b < n; b++) { let s = 0; for (let k = 0; k < per; k++) s += fine5[b * per + k]; out[b] = s / per; }
    return out;
  }
  /** Rolling window: value at i = mean of the `intervalMin` minutes ENDING at the end of 5-min step i
   *  (the first steps average what exists). */
  function rollingDemand(fine5, intervalMin) {
    const per = Math.round((intervalMin || 15) / FINE_MIN), out = new Float32Array(fine5.length);
    let s = 0;
    for (let i = 0; i < fine5.length; i++) { s += fine5[i]; if (i >= per) s -= fine5[i - per]; out[i] = s / Math.min(per, i + 1); }
    return out;
  }
  const stepsOfInterval = (intervalMin) => Math.round((intervalMin || 15) / FINE_MIN);
  /** hour index and minute of the START of a block/step index */
  const blockStart = (b, intervalMin) => { const min = b * (intervalMin || 15); return { hour: Math.floor(min / 60), minute: min % 60 }; };
  const rollingStart = (i, intervalMin) => { const endMin = (i + 1) * FINE_MIN, startMin = endMin - (intervalMin || 15); return { hour: Math.max(0, Math.floor(startMin / 60)), minute: ((startMin % 60) + 60) % 60 }; };

  function isOnPeak(tariff, info) {
    const op = tariff.onPeak;
    return (op.days === 'all' || info.dow < 5) && info.hourOfDay >= op.from && info.hourOfDay < op.to;
  }

  /** Per-month demand: [{ month, peakKW, hour, minute, stamp, kWh, hours, loadFactor, pfAtPeak, kvaAtPeak, top:[{kW,stamp}] }]
   *  opts: { id, type: 'block'|'rolling', intervalMin, onPeakOnly (needs tariff) } */
  function monthlyPeaks(model, opts) {
    const o = Object.assign({ id: 'main', type: 'block', intervalMin: 15, onPeakOnly: false }, opts);
    const f = model.fine5(o.id), cfgT = model.cfg.tariff;
    const series = o.type === 'rolling' ? rollingDemand(f, o.intervalMin) : blockDemand(f, o.intervalMin);
    const per = o.type === 'rolling' ? 1 : stepsOfInterval(o.intervalMin);
    const out = [];
    for (let m = 1; m <= 12; m++) {
      const [h0, h1] = monthHours(m);
      const lo = Math.round(h0 * FINE_PER_HOUR / per), hi = Math.round(h1 * FINE_PER_HOUR / per);
      const cand = [];
      for (let i = lo; i < hi; i++) {
        const st = o.type === 'rolling' ? rollingStart(i, o.intervalMin) : blockStart(i, o.intervalMin);
        if (o.onPeakOnly && !isOnPeak(cfgT, hourInfo(st.hour))) continue;
        cand.push([series[i], i, st]);
      }
      cand.sort((a, b) => b[0] - a[0]);
      const [pk, idx, st] = cand[0];
      // top blocks: distinct hours so the list shows different moments, not the same hour four times
      const top = []; const seen = new Set();
      for (const c of cand) { if (seen.has(c[2].hour)) continue; seen.add(c[2].hour); top.push({ kW: c[0], hour: c[2].hour, minute: c[2].minute, stamp: stamp(c[2].hour, c[2].minute) }); if (top.length >= 5) break; }
      const kWh = model.kwh(o.id, h0, h1), hours = h1 - h0;
      out.push({ month: m, peakKW: pk, index: idx, hour: st.hour, minute: st.minute, stamp: stamp(st.hour, st.minute), kWh, hours,
        loadFactor: kWh / (pk * hours), pfAtPeak: model.pf(o.id, st.hour), kvaAtPeak: model.kva(o.id, st.hour), top });
    }
    return out;
  }

  /** the 5-minute main profile of one day with its fixed blocks and rolling values (for the demand-window picture) */
  function dayDemand(model, id, day, intervalMin) {
    const f = model.fine5(id), a = day * 24 * FINE_PER_HOUR, n = 24 * FINE_PER_HOUR;
    const roll = rollingDemand(f, intervalMin), blocks = blockDemand(f, intervalMin), per = stepsOfInterval(intervalMin);
    const five = Array.from(f.subarray(a, a + n)), rolling = Array.from(roll.subarray(a, a + n));
    const blk = Array.from(blocks.subarray(a / per, (a + n) / per));
    return { five, rolling, blocks: blk, per, intervalMin: intervalMin || 15 };
  }

  const loadFactor = (kWh, peakKW, hours) => kWh / (peakKW * hours);
  /** hourly series sorted high to low */
  const loadDuration = (series) => Float32Array.from(series).sort().reverse();

  // =====================================================================================================
  // 7. THE TARIFF AND THE BILL MATH
  // =====================================================================================================
  const isSummer = (t, m) => t.summerMonths.includes(m);
  const money = (x) => (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = (x, d) => Number(x).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 0 : d });

  /** The raw demand figures per month used by the bill: measured peak (kW), pf at the peak and the pf-adjusted kW. */
  function demandTable(model, tariff, id) {
    const T = tariff || model.cfg.tariff, d = T.demand;
    const peaks = monthlyPeaks(model, { id: id || 'main', type: d.type, intervalMin: d.intervalMin, onPeakOnly: d.onPeakOnly });
    return peaks.map((p) => {
      const adj = T.pfAdjust.on && p.pfAtPeak < T.pfAdjust.below ? T.pfAdjust.below / p.pfAtPeak : 1;
      return Object.assign({}, p, { pfFactor: adj, adjKW: p.peakKW * adj });
    });
  }

  /** Bill for the 12 months. opts: { id, shave: { month, newPeakKW } } (shave replaces that month's MEASURED peak). */
  function billYear(model, tariffOver, opts) {
    const o = Object.assign({ id: 'main' }, opts), T = deepMerge(model.cfg.tariff, tariffOver || {});
    const table = demandTable(model, T, o.id).map((r) => Object.assign({}, r));
    if (o.shave) { const r = table[o.shave.month - 1]; r.peakKW = o.shave.newPeakKW; r.adjKW = r.peakKW * r.pfFactor; }
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const r = table[m - 1], [h0, h1] = monthHours(m), sum = isSummer(T, m);
      let on = 0, off = 0;
      const k = model.kw(o.id);
      for (let h = h0; h < h1; h++) { if (isOnPeak(T, hourInfo(h))) on += k[h]; else off += k[h]; }
      const kWh = on + off, eRate = T.energy[sum ? 'summer' : 'winter'], dRate = T.demand[sum ? 'summer' : 'winter'];
      const others = table.filter((x) => x.month !== m).map((x) => x.adjKW);
      const ratchetKW = T.ratchet.on ? T.ratchet.pct * Math.max(...others) : 0;
      const billedKW = Math.max(r.adjKW, ratchetKW);
      const lines = [
        { key: 'customer', label: 'Customer charge', qty: 1, unit: 'month', rate: T.customerCharge, amount: T.customerCharge, math: `1 month × ${money(T.customerCharge)}` },
        { key: 'energyOn', label: `Energy, on-peak (${sum ? 'summer' : 'winter'})`, qty: on, unit: 'kWh', rate: eRate.on, amount: on * eRate.on, math: `${num(on)} kWh × $${eRate.on.toFixed(4)}/kWh` },
        { key: 'energyOff', label: `Energy, off-peak (${sum ? 'summer' : 'winter'})`, qty: off, unit: 'kWh', rate: eRate.off, amount: off * eRate.off, math: `${num(off)} kWh × $${eRate.off.toFixed(4)}/kWh` },
        { key: 'riders', label: 'Fuel and transmission rider', qty: kWh, unit: 'kWh', rate: T.riders, amount: kWh * T.riders, math: `${num(kWh)} kWh × $${T.riders.toFixed(4)}/kWh` },
        { key: 'demand', label: `Demand (${sum ? 'summer' : 'winter'})`, qty: billedKW, unit: 'kW', rate: dRate, amount: billedKW * dRate,
          math: `${num(billedKW, 1)} kW billed × ${money(dRate)}/kW` },
      ];
      const total = lines.reduce((s, l) => s + l.amount, 0);
      const why = [`measured peak ${num(r.peakKW, 1)} kW (${T.demand.type === 'rolling' ? 'rolling' : 'fixed'} ${T.demand.intervalMin}-min average${T.demand.onPeakOnly ? ', on-peak hours only' : ''})`];
      if (r.pfFactor > 1) why.push(`× PF adjustment ${T.pfAdjust.below} ÷ ${r.pfAtPeak.toFixed(3)} = ${r.pfFactor.toFixed(3)} → ${num(r.adjKW, 1)} kW`);
      if (T.ratchet.on) why.push(`ratchet floor ${T.ratchet.pct} × ${num(Math.max(...others), 1)} kW (highest of the other 11 months) = ${num(ratchetKW, 1)} kW`);
      why.push(`billed = the larger = ${num(billedKW, 1)} kW${ratchetKW > r.adjKW ? ' (RATCHET set it)' : ''}`);
      months.push({ month: m, name: MONTH_NAMES[m - 1], kWh, onKWh: on, offKWh: off, peakKW: r.peakKW, peakStamp: r.stamp, adjKW: r.adjKW,
        ratchetKW, billedKW, ratchetSet: ratchetKW > r.adjKW, lines, total, demandWhy: why, effectivePerKWh: total / kWh, loadFactor: r.loadFactor, pfAtPeak: r.pfAtPeak });
    }
    const total = months.reduce((s, x) => s + x.total, 0), kWh = months.reduce((s, x) => s + x.kWh, 0);
    return { tariff: T, months, total, kWh, effectivePerKWh: total / kWh, table };
  }

  /** Shave X kW off the month's measured peak: every interval above (peak - X) is clipped down to that level.
   *  Returns the intervals touched, the kWh that must be shed, and the saving (this month and, through the ratchet, the year). */
  function shave(model, month, X, tariffOver, opts) {
    const o = Object.assign({ id: 'main' }, opts), T = deepMerge(model.cfg.tariff, tariffOver || {}), d = T.demand;
    const f = model.fine5(o.id), [h0, h1] = monthHours(month);
    const per = stepsOfInterval(d.intervalMin);
    const series = d.type === 'rolling' ? rollingDemand(f, d.intervalMin) : blockDemand(f, d.intervalMin);
    const step = d.type === 'rolling' ? 1 : per;
    const lo = Math.round(h0 * FINE_PER_HOUR / step), hi = Math.round(h1 * FINE_PER_HOUR / step);
    let peak = 0; for (let i = lo; i < hi; i++) { const st = d.type === 'rolling' ? rollingStart(i, d.intervalMin) : blockStart(i, d.intervalMin); if (d.onPeakOnly && !isOnPeak(T, hourInfo(st.hour))) continue; if (series[i] > peak) peak = series[i]; }
    const level = peak - X;
    let n = 0, kWh = 0; const hits = [];
    for (let i = lo; i < hi; i++) {
      const st = d.type === 'rolling' ? rollingStart(i, d.intervalMin) : blockStart(i, d.intervalMin);
      if (d.onPeakOnly && !isOnPeak(T, hourInfo(st.hour))) continue;
      if (series[i] > level) { n++; kWh += (series[i] - level) * (d.type === 'rolling' ? FINE_MIN : d.intervalMin) / 60; hits.push({ kW: series[i], stamp: stamp(st.hour, st.minute) }); }
    }
    const base = billYear(model, T, { id: o.id }), after = billYear(model, T, { id: o.id, shave: { month, newPeakKW: level } });
    const bm = base.months[month - 1], am = after.months[month - 1];
    return { month, peakKW: peak, level, X, intervals: n, shedKWh: kWh, hits: hits.slice(0, 12),
      saveMonth: bm.total - am.total, saveYear: base.total - after.total, billedBefore: bm.billedKW, billedAfter: am.billedKW,
      ratchetNote: after.total < base.total - (bm.total - am.total) - 0.5 ? 'the saving also lowers the ratchet floor of other months' : '' };
  }

  // =====================================================================================================
  // 8. PER-SQUARE-FOOT COMPARISON AND END-USE SPLITS
  // =====================================================================================================
  /** kWh and W per ft2 by building, by end use, plus each building's kW at the campus peak interval. */
  function compareBuildings(model, peakHour) {
    const out = [];
    const main = model.kw('main'); let ph = peakHour; if (ph === undefined) { ph = 0; for (let h = 0; h < HOURS; h++) if (main[h] > main[ph]) ph = h; }
    for (const b of model.cfg.buildings) {
      const n = model.tree.byId[b.id], k = model.kw(b.id);
      let pk = 0, pkH = 0; for (let h = 0; h < HOURS; h++) if (k[h] > pk) { pk = k[h]; pkH = h; }
      const byUse = {};
      for (const c of n.children) { const u = model.tree.byId[c].endUse; byUse[u] = model.kwh(c) / b.areaSf; }
      const kWh = model.kwh(b.id);
      out.push({ id: b.id, name: b.name, use: b.use, areaSf: b.areaSf, kWh, kWhPerSf: kWh / b.areaSf, byUse, peakKW: pk, peakStamp: stamp(pkH), peakWPerSf: pk * 1000 / b.areaSf,
        coincidentKW: k[ph], coincidentWPerSf: k[ph] * 1000 / b.areaSf, avgWPerSf: kWh / HOURS * 1000 / b.areaSf, loadFactor: kWh / (pk * HOURS) });
    }
    return { rows: out, peakHour: ph };
  }
  /** kW by end use for a node at one hour (leaves grouped by end-use tag; nodes below `id` only) */
  function byEndUse(model, id, h) {
    const out = {}; for (const l of leavesUnder(model.tree, id)) out[l.endUse] = (out[l.endUse] || 0) + model.kw(l.id)[h];
    return out;
  }

  // =====================================================================================================
  // 9. TREND POINTS (docs/POINTS.md of the campus-trends registry, feat/trends-1218)
  // =====================================================================================================
  /** Register every meter as analog trend points CAMPUS/METERS/<NODE>/KW (+ KVAR, PF). `registry` is a campus-trends
   *  registry (createRegistry()). read(ctx) uses ctx.hour (hour index of the contract); the recorder is expected to pass it. */
  function registerTrends(registry, model, source) {
    const t = registry.forScreen ? registry.forScreen(source || 'meters') : null;
    const idOf = (n, what) => `CAMPUS/METERS/${n.id.toUpperCase().replace(/\./g, '_')}/${what}`;
    const ids = [];
    for (const n of model.tree.nodes) {
      const hr = (ctx) => (ctx && ctx.hour !== undefined ? ctx.hour : 0);
      const defs = [
        [idOf(n, 'KW'), 'kW', `${n.name}: real power`, (ctx) => model.kw(n.id)[hr(ctx)]],
        [idOf(n, 'KVAR'), 'kVAR', `${n.name}: reactive power`, (ctx) => model.kvar(n.id)[hr(ctx)]],
        [idOf(n, 'PF'), 'ratio', `${n.name}: power factor`, (ctx) => model.pf(n.id, hr(ctx))],
      ];
      for (const [id, unit, desc, read] of defs) {
        if (t) t.analog(id, unit, desc, read); else registry.add({ id, kind: 'analog', unit, desc, read, source: source || 'meters' });
        ids.push(id);
      }
    }
    return ids;
  }
  /** Tiny stand-alone CSV (hourly) for when the shared exporter is not there: columns = node kW, ISO-like local sim time. */
  function toCSV(model, nodeIds, hours) {
    const ids = nodeIds || model.tree.nodes.map((n) => n.id), p = (n) => String(n).padStart(2, '0');
    const h0 = hours ? hours[0] : 0, h1 = hours ? hours[1] : HOURS;
    const rows = [['time (sim, local)'].concat(ids.map((i) => `${i} kW`))];
    for (let h = h0; h < h1; h++) { const i = hourInfo(h); rows.push([`2029-${p(i.month)}-${p(i.day)} ${p(i.hourOfDay)}:00`].concat(ids.map((id) => model.kw(id)[h].toFixed(3)))); }
    return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
  }

  return {
    DEFAULT_CONFIG, config, fromCampusConfig, END_USES, END_USE_LABEL, MONTH_NAMES, DAY_NAMES, MONTH_DAYS, HOURS, FINE_PER_HOUR, FINE_MIN, FINE_N,
    hourInfo, monthHours, stamp, buildTree, leavesUnder, tanOfPf, kvaOf, syntheticWeather, syntheticSource, fromContract, run, closure,
    blockDemand, rollingDemand, monthlyPeaks, dayDemand, loadFactor, loadDuration, isOnPeak, demandTable, billYear, shave,
    compareBuildings, byEndUse, registerTrends, toCSV, money, num,
  };
});
