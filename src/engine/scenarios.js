/* engine/scenarios.js: compare settings side by side. Pure functions, no DOM.
 *
 * A SCENARIO is a name plus a DIFF against the base settings: only the settings that changed.
 * Keys of a diff are CONFIG PATHS ('controls.resets.hw.y1', 'tariff.elecPerKWh', 'campus.extra.0.spec.nominalKW'; the same
 * dotted paths engine/controls.js diff/apply and the controls screen use), plus one run option, 'demandLimitKW'.
 * The BASE is the instance's own config (src/config.js). A run is: config + diff -> Engine.campus.build({ config })
 * -> Engine.campus.run over the same weather and period -> KPIs from the campus meter and plants (heating AND cooling).
 * Library = save / rename / duplicate / delete in localStorage; import/export as a JSON file.
 * Results = a fixed set of KPIs plus trend points (hourly, or daily for a year) the screen can overlay.
 *
 * Periods: a winter day, the coldest design day, a winter week, the hottest design day, a summer week, a whole year (8760 h).
 * Runs that are not a whole year start from a warm-up (the 14 days before, or the design day repeated) so buildings begin warm.
 * Everything is invented data. Browser: window.Engine.scenarios. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const T = node ? require('./trends.js') : root.Engine.trends;
  const TP = node ? require('./trends-points.js') : root.Engine.trendsPoints;
  const Cm = node ? require('./campus.js') : root.Engine.campus;
  const Ct = node ? require('./controls.js') : root.Engine.controls;
  const W = node ? require('./weather.js') : root.Engine.weather;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const Kp = node ? require('./kpi.js') : root.Engine.kpi; // BOPTEST-style standard scores (optional in a browser page)
  const api = factory(T, TP, Cm, Ct, W, CFG, Kp);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.scenarios = api; }
})(typeof self !== 'undefined' ? self : this, function (T, TP, Cm, Ct, W, CFG, Kp) {
  'use strict';

  const FORMAT = 'campus-scenarios';
  const VERSION = 2; // 2 = config-path diffs (version 1 diffed the old plant sim's parameters and is read with a note)
  const LIBRARY_SLOT = 'campus-scenarios-v2';
  const BASE_ID = 'base';
  const RUN_KEYS = ['demandLimitKW'];

  // ---------- the settings a scenario may change ----------
  // key = config path (or a run option). Values are stored as the config stores them (°C); temp:true = shown in °F.
  const hw = 'controls.resets.hw.', chw = 'controls.resets.chw.', sp = 'controls.setpoints.';
  const SETTINGS = [
    { key: hw + 'y1', label: 'Hot water supply at the cold end', unit: '\u00b0C', temp: true, kind: 'num', min: 30, max: 90, step: 0.5, group: 'Hot-water reset' },
    { key: hw + 'y2', label: 'Hot water supply at the warm end', unit: '\u00b0C', temp: true, kind: 'num', min: 30, max: 90, step: 0.5, group: 'Hot-water reset' },
    { key: hw + 'x1', label: 'Hot water reset: cold outdoor temperature', unit: '\u00b0C', temp: true, kind: 'num', min: -40, max: 20, step: 0.5, group: 'Hot-water reset' },
    { key: hw + 'x2', label: 'Hot water reset: warm outdoor temperature', unit: '\u00b0C', temp: true, kind: 'num', min: 0, max: 35, step: 0.5, group: 'Hot-water reset' },
    { key: chw + 'y1', label: 'Chilled water supply when mild', unit: '\u00b0C', temp: true, kind: 'num', min: 4, max: 16, step: 0.1, group: 'Chilled-water reset' },
    { key: chw + 'y2', label: 'Chilled water supply when hot', unit: '\u00b0C', temp: true, kind: 'num', min: 4, max: 16, step: 0.1, group: 'Chilled-water reset' },
    { key: chw + 'x1', label: 'Chilled water reset: mild outdoor temperature', unit: '\u00b0C', temp: true, kind: 'num', min: 5, max: 30, step: 0.5, group: 'Chilled-water reset' },
    { key: chw + 'x2', label: 'Chilled water reset: hot outdoor temperature', unit: '\u00b0C', temp: true, kind: 'num', min: 15, max: 40, step: 0.5, group: 'Chilled-water reset' },
    { key: sp + 'occHeatC', label: 'Heating setpoint, occupied', unit: '\u00b0C', temp: true, kind: 'num', min: 15, max: 25, step: 0.5, group: 'Rooms' },
    { key: sp + 'occCoolC', label: 'Cooling setpoint, occupied', unit: '\u00b0C', temp: true, kind: 'num', min: 21, max: 30, step: 0.5, group: 'Rooms' },
    { key: sp + 'unoccHeatC', label: 'Heating setpoint, setback', unit: '\u00b0C', temp: true, kind: 'num', min: 10, max: 21, step: 0.5, group: 'Rooms' },
    { key: sp + 'unoccCoolC', label: 'Cooling setpoint, setup', unit: '\u00b0C', temp: true, kind: 'num', min: 24, max: 36, step: 0.5, group: 'Rooms' },
    { key: 'controls.optimalStart.on', label: 'Optimal start', unit: '', kind: 'bool', group: 'Rooms' },
    { key: 'campus.extra.0.spec.nominalKW', label: 'Ground-source heat pump 1, heating size', unit: 'kW', kind: 'num', min: 50, max: 2000, step: 10, group: 'Plant' },
    { key: 'campus.extra.1.spec.nominalKW', label: 'Ground-source heat pump 2, heating size', unit: 'kW', kind: 'num', min: 50, max: 2000, step: 10, group: 'Plant' },
    { key: 'tariff.elecPerKWh', label: 'Electricity price', unit: '$/kWh', kind: 'num', min: 0, max: 1, step: 0.005, group: 'Prices' },
    { key: 'tariff.gasPerTherm', label: 'Gas price', unit: '$/therm', kind: 'num', min: 0, max: 5, step: 0.05, group: 'Prices' },
    { key: 'demandLimitKW', label: 'Electric demand limit (0 = off)', unit: 'kW', kind: 'num', min: 0, max: 5000, step: 10, group: 'Meters', base: 0,
      hint: 'Chillers give up cooling to keep the campus meter under this; what they give up shows as unmet cooling.' },
  ];
  const SETTING = Object.fromEntries(SETTINGS.map((s) => [s.key, s]));

  const getPath = (o, path) => path.split('.').reduce((t, k) => (t == null ? t : t[k]), o);
  /** the base settings: every catalogued key, read from the instance config */
  function baseSettings(cfg) {
    const c = cfg || CFG, out = {};
    for (const s of SETTINGS) out[s.key] = s.base !== undefined ? s.base : getPath(c, s.key);
    return out;
  }

  // ---------- display units (config values stay SI; screens show °F) ----------
  const toUi = (s, v) => (s && s.temp && typeof v === 'number' ? v * 1.8 + 32 : v);
  const fromUi = (s, v) => (s && s.temp && typeof v === 'number' ? (v - 32) / 1.8 : v);
  const uiUnit = (s) => (s && s.temp ? '\u00b0F' : s ? s.unit : '');
  const uiRound = (s, v) => (s && s.temp ? Math.round(v * 10) / 10 : v);

  // ---------- diff and apply ----------
  const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b);
  /** only what differs from base, for catalogued settings */
  function diff(base, settings) {
    const d = {};
    for (const s of SETTINGS) if (s.key in settings && !same(settings[s.key], base[s.key])) d[s.key] = settings[s.key];
    return d;
  }
  /** base + diff -> full settings (new object) */
  function apply(base, d) { return Object.assign({}, base, d || {}); }

  /** problems with a diff's values: unknown key, wrong type, out of range. Empty list = fine. */
  function checkDiff(d) {
    const problems = [];
    for (const k of Object.keys(d || {})) {
      const s = SETTING[k], v = d[k];
      if (!s) { problems.push(`unknown setting "${k}"`); continue; }
      if (s.kind === 'bool') { if (typeof v !== 'boolean') problems.push(`${k}: must be true or false`); continue; }
      if (typeof v !== 'number' || !Number.isFinite(v)) { problems.push(`${k}: must be a number`); continue; }
      if (v < s.min || v > s.max) problems.push(`${k}: ${v} is outside ${s.min}..${s.max} ${s.unit}`);
    }
    return problems;
  }

  /** human-readable list of a diff: [{key,label,from,to,unit,text,notModeled}] */
  function describeDiff(base, d) {
    const fmt = (s, v) => (s.kind === 'bool' ? (v ? 'on' : 'off') : `${Number(toUi(s, v).toPrecision(5))}${uiUnit(s) ? ' ' + uiUnit(s) : ''}`);
    return Object.keys(d || {}).filter((k) => SETTING[k]).map((k) => {
      const s = SETTING[k];
      return { key: k, label: s.label, from: base[k], to: d[k], unit: uiUnit(s), notModeled: s.modeled === false,
        text: `${s.label}: ${fmt(s, base[k])} \u2192 ${fmt(s, d[k])}` };
    });
  }

  // ---------- scenarios and the library ----------
  let seq = 0;
  const newId = () => 's' + Date.now().toString(36) + (seq++).toString(36) + Math.floor(Math.random() * 1296).toString(36);
  function makeScenario(name, d, note) { return { id: newId(), name: String(name || 'Scenario').slice(0, 80), note: note ? String(note).slice(0, 400) : '', diff: Object.assign({}, d || {}) }; }

  const STARTERS = [
    { id: BASE_ID, name: 'Base', note: 'The instance as configured. Every other column is compared with this one.', diff: {} },
    { id: 'hotter-reset', name: 'Hotter hot-water reset', note: 'Hot water supply 10 K hotter at both ends of the reset: heat pumps lift less efficiently, boilers and pumps see a hotter loop.',
      diff: { 'controls.resets.hw.y1': 70, 'controls.resets.hw.y2': 53 } },
    { id: 'chw-reset', name: 'Stronger chilled water reset', note: 'Let the chilled water supply rise further as the weather cools: 14 \u00b0C at the mild end (was 10) and 8.5 \u00b0C when hot (was 6.7). Chillers lift less.',
      diff: { 'controls.resets.chw.y1': 14, 'controls.resets.chw.y2': 8.5 } },
    { id: 'small-ghp', name: 'Smaller ground-source heat pumps', note: 'Half-size ground-source heat pumps (285 kW each instead of 570): boilers trim more of the heating.',
      diff: { 'campus.extra.0.spec.nominalKW': 285, 'campus.extra.1.spec.nominalKW': 285 } },
    { id: 'demand-limit', name: 'Demand limiting', note: 'Cap the campus electric meter at 700 kW: chillers give up cooling on the hottest hours, so unmet cooling rises.',
      diff: { demandLimitKW: 700 } },
  ];
  const starters = () => STARTERS.map((s) => ({ id: s.id, name: s.name, note: s.note, diff: Object.assign({}, s.diff) }));

  /** the library over a storage-like object ({getItem,setItem}); in Node pass an in-memory stub */
  function createLibrary(storage) {
    let items = null;
    const load = () => {
      if (items) return items;
      try { const j = JSON.parse(storage.getItem(LIBRARY_SLOT) || 'null'); if (j && Array.isArray(j.scenarios)) items = j.scenarios.filter((s) => s && s.id && s.name && s.diff && typeof s.diff === 'object'); } catch (e) { items = null; }
      if (!items || !items.some((s) => s.id === BASE_ID)) { items = (items || []).filter((s) => s.id !== BASE_ID); items = (items.length ? [starters()[0]] : starters()).concat(items); }
      return items;
    };
    const save = () => { try { storage.setItem(LIBRARY_SLOT, JSON.stringify({ format: FORMAT, version: VERSION, scenarios: items })); } catch (e) { /* storage full or blocked: keep working in memory */ } };
    const find = (id) => load().find((s) => s.id === id);
    return {
      list: () => load().map((s) => Object.assign({}, s, { diff: Object.assign({}, s.diff) })),
      get: (id) => { const s = find(id); return s ? Object.assign({}, s, { diff: Object.assign({}, s.diff) }) : null; },
      /** add or replace by id. The base scenario keeps an empty diff. */
      put(s) {
        load();
        const c = { id: s.id || newId(), name: String(s.name || 'Scenario').slice(0, 80), note: String(s.note || '').slice(0, 400), diff: c_diff(s) };
        if (c.id === BASE_ID) c.diff = {};
        const i = items.findIndex((x) => x.id === c.id);
        if (i >= 0) items[i] = c; else items.push(c);
        save(); return c;
      },
      rename(id, name) { const s = find(id); if (!s || id === BASE_ID) return false; s.name = String(name || '').trim().slice(0, 80) || s.name; save(); return true; },
      duplicate(id) { const s = find(id); if (!s) return null; const c = makeScenario(s.name + ' (copy)', s.diff, s.note); items.push(c); save(); return Object.assign({}, c); },
      remove(id) { if (id === BASE_ID) return false; const n = load().length; items = items.filter((s) => s.id !== id); save(); return items.length < n; },
      restoreStarters() { load(); const have = new Set(items.map((s) => s.id)); for (const s of starters()) if (!have.has(s.id)) items.push(s); save(); },
      reset() { items = starters(); save(); },
    };
  }
  const c_diff = (s) => Object.assign({}, s.diff || {});

  // ---------- JSON file in and out ----------
  /** list of scenarios -> JSON text. Ids are kept so a re-import can tell "same scenario". */
  function exportJSON(list, meta) {
    return JSON.stringify({ format: FORMAT, version: VERSION, instance: (CFG && CFG.instance && CFG.instance.id) || '', exported: meta && meta.exported || undefined,
      scenarios: list.filter((s) => s.id !== BASE_ID).map((s) => ({ id: s.id, name: s.name, note: s.note || '', diff: s.diff })) }, null, 2) + '\n';
  }
  /** JSON text -> { scenarios, problems }. Never throws. Unknown settings are dropped with a note; bad values drop that setting.
   *  Ids that collide with existing ones (opts.existing: ids) get a fresh id so nothing is overwritten. */
  function importJSON(text, opts) {
    const problems = [], out = [];
    let j;
    try { j = JSON.parse(text); } catch (e) { return { scenarios: [], problems: ['not a JSON file: ' + e.message] }; }
    if (!j || j.format !== FORMAT) return { scenarios: [], problems: [`not a campus scenarios file (format should be "${FORMAT}")`] };
    if (j.version !== VERSION) problems.push(`file version ${j.version}, this screen reads version ${VERSION}: reading it anyway`);
    if (!Array.isArray(j.scenarios)) return { scenarios: [], problems: problems.concat('no "scenarios" list in the file') };
    const taken = new Set((opts && opts.existing) || []);
    for (const s of j.scenarios) {
      if (!s || typeof s !== 'object' || typeof s.name !== 'string' || !s.diff || typeof s.diff !== 'object') { problems.push('skipped an entry without a name and a diff'); continue; }
      const d = {};
      for (const k of Object.keys(s.diff)) {
        const bad = checkDiff({ [k]: s.diff[k] });
        if (bad.length) problems.push(`${s.name}: dropped ${bad[0]}`); else d[k] = s.diff[k];
      }
      let id = typeof s.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(s.id) && s.id !== BASE_ID ? s.id : newId();
      if (taken.has(id)) id = newId();
      taken.add(id);
      out.push({ id, name: s.name.slice(0, 80), note: typeof s.note === 'string' ? s.note.slice(0, 400) : '', diff: d });
    }
    return { scenarios: out, problems };
  }

  // ---------- periods and weather ----------
  // ---------- periods ----------
  let YEAR = null;
  const weatherYear = () => YEAR || (YEAR = W.year());
  const slice = (wx, day0, days) => wx.slice(day0 * 24, (day0 + days) * 24);
  const warmBefore = (wx, day0, days) => wx.slice(Math.max(0, day0 - days) * 24, day0 * 24);
  const PERIODS = {
    day: { label: 'A winter day', note: 'January 15, after 14 warm-up days.',
      recs: () => ({ recs: slice(weatherYear(), 14, 1), warm: warmBefore(weatherYear(), 14, 14) }) },
    design: { label: 'The coldest design day', note: 'The campus\u2019s heating design day, repeated three times so the buildings settle; the last day is shown.',
      recs: () => ({ recs: W.designDay('heating'), cycles: 3 }) },
    week: { label: 'A winter week', note: 'January 8 to 14, after 14 warm-up days.',
      recs: () => ({ recs: slice(weatherYear(), 7, 7), warm: warmBefore(weatherYear(), 7, 14) }) },
    designCool: { label: 'The hottest design day', note: 'The campus\u2019s cooling design day, repeated three times so the buildings settle; the last day is shown.',
      recs: () => ({ recs: W.designDay('cooling'), cycles: 3 }) },
    summerWeek: { label: 'A summer week', note: 'July 8 to 14, after 14 warm-up days.',
      recs: () => ({ recs: slice(weatherYear(), 188, 7), warm: warmBefore(weatherYear(), 188, 14) }) },
    year: { label: 'A whole year', note: 'All 8,760 hours of the made-up weather year (the last 14 days run first as warm-up). About 10 to 30 seconds per scenario (every air handler, every hour).',
      recs: () => ({ recs: weatherYear(), warm: weatherYear().slice(-336) }) },
  };

  // ---------- KPIs ----------
  // better: 'lower' | 'higher' | null (neutral: shown, never coloured good or bad)
  const KPIS = [
    { key: 'bill', label: 'Energy bill', unit: '$', fmt: 0, better: 'lower', main: true },
    { key: 'co2Lb', label: 'Carbon', unit: 'lb CO\u2082', fmt: 0, better: 'lower', main: true },
    { key: 'siteKWh', label: 'Site energy, all fuels', unit: 'kWh', fmt: 0, better: 'lower', main: true },
    { key: 'elecKWh', label: 'Electricity, whole campus', unit: 'kWh', fmt: 0, better: 'lower' },
    { key: 'gasTherms', label: 'Gas (boilers)', unit: 'therms', fmt: 0, better: 'lower' },
    { key: 'peakKW', label: 'Peak electric demand (hourly)', unit: 'kW', fmt: 0, better: 'lower', main: true },
    { key: 'hpCop', label: 'Heat pump seasonal COP', unit: '', fmt: 2, better: 'higher' },
    { key: 'boilerEff', label: 'Boiler seasonal efficiency', unit: '%', fmt: 1, better: 'higher' },
    { key: 'hpSharePct', label: 'Heat from heat pumps', unit: '%', fmt: 0, better: null },
    { key: 'chillerKWperTon', label: 'Chiller plant efficiency', unit: 'kW/ton', fmt: 2, better: 'lower' },
    { key: 'unmetHeatKWh', label: 'Heating the plant could not supply', unit: 'kWh', fmt: 0, better: 'lower', main: true },
    { key: 'unmetCoolKWh', label: 'Cooling the plant could not supply', unit: 'kWh', fmt: 0, better: 'lower', main: true },
    { key: 'shedKWh', label: 'Electricity shed by demand limiting', unit: 'kWh', fmt: 0, better: null },
    { key: 'peakHeatMBH', label: 'Peak heating load', unit: 'MBH', fmt: 0, better: null },
    { key: 'peakCoolTons', label: 'Peak cooling load', unit: 'tons', fmt: 0, better: null },
    { key: 'minOatF', label: 'Coldest outdoor air in the run', unit: '\u00b0F', fmt: 0, better: null },
  ];
  const KPI = Object.fromEntries(KPIS.map((k) => [k.key, k]));

  /** the KPI object from a campus run's hours (each hour = 1 h, so kW sums are kWh) */
  function kpisOf(hours) {
    const t = Cm.totals(hours);
    let hpHeat = 0, hpElec = 0, boHeat = 0, boGas = 0, chCool = 0, chElec = 0, shed = 0, peakHeat = 0, peakCool = 0, minOat = Infinity;
    for (const h of hours) {
      hpHeat += h.plant.hp.outputKW; hpElec += h.plant.hp.inputKW.elec;
      boHeat += h.plant.boilers.outputKW; boGas += h.plant.boilers.inputKW.gas;
      chCool += h.plant.chillers.outputKW; chElec += h.plant.chillers.inputKW.elec;
      shed += h.plant.shedKW || 0;
      peakHeat = Math.max(peakHeat, Cm.sumB(h, 'heatKW')); peakCool = Math.max(peakCool, Cm.sumB(h, 'coolKW'));
      minOat = Math.min(minOat, h.oatC);
    }
    const heat = hpHeat + boHeat;
    return {
      bill: t.cost, co2Lb: t.co2Lb, siteKWh: t.elecKWh + t.gasKWh, elecKWh: t.elecKWh, gasTherms: t.therms, peakKW: t.demandKW,
      hpCop: hpElec > 0 ? hpHeat / hpElec : null, boilerEff: boGas > 0 ? (100 * boHeat) / boGas : null,
      hpSharePct: heat > 0 ? (100 * hpHeat) / heat : null,
      // rated only over at least 100 ton-hours (polish 2026-12-18): a few hours of trim cooling gave 21 kW/ton, true but misleading
      chillerKWperTon: chCool / 3.516853 >= 100 ? chElec / (chCool / 3.516853) : null,
      unmetHeatKWh: t.unmetHeatKWh, unmetCoolKWh: t.unmetCoolKWh, shedKWh: shed,
      peakHeatMBH: peakHeat * 3.412142, peakCoolTons: peakCool / 3.516853, minOatF: minOat * 1.8 + 32,
    };
  }

  // ---------- trend points a run records (its own registry; same point machinery as engine/trends.js) ----------
  let REG = null;
  const sumB = (h, k) => h.buildings.reduce((s, x) => s + x.r[k], 0);
  function registry() {
    if (REG) return REG;
    REG = T.createRegistry();
    TP.registerOutdoorAir(REG); // reads ctx.weather
    const t = REG.forScreen('campus');
    const kwElec = { ipUnit: 'kW' }, ton = { ipUnit: 'ton' };
    t.analog('CAMPUS/LOAD/HEAT', 'kW', 'campus heating load', (h) => sumB(h, 'heatKW'));
    t.analog('CAMPUS/LOAD/COOL', 'kW', 'campus cooling load', (h) => sumB(h, 'coolKW'), ton);
    t.analog('PLANT/HW/SUP_T', 'degC', 'hot-water supply setpoint (reset)', (h) => h.hw.supplyC);
    t.analog('PLANT/CHW/SUP_T', 'degC', 'chilled-water supply setpoint (reset)', (h) => h.chw.supplyC);
    t.analog('PLANT/GROUND/T', 'degC', 'ground-loop water entering the heat pumps', (h) => h.groundC);
    t.analog('PLANT/HP/HEAT', 'kW', 'heat pumps, heat out', (h) => h.plant.hp.outputKW);
    t.analog('PLANT/HP/ELEC', 'kW', 'heat pumps, electric in', (h) => h.plant.hp.inputKW.elec, kwElec);
    t.analog('PLANT/BOILER/HEAT', 'kW', 'boilers, heat out', (h) => h.plant.boilers.outputKW);
    t.analog('PLANT/BOILER/GAS', 'kW', 'boilers, gas in', (h) => h.plant.boilers.inputKW.gas);
    t.analog('PLANT/CHILLER/COOL', 'kW', 'chillers, cooling out', (h) => h.plant.chillers.outputKW, ton);
    t.analog('PLANT/CHILLER/ELEC', 'kW', 'chillers, electric in', (h) => h.plant.chillers.inputKW.elec, kwElec);
    t.analog('PLANT/CHILLER/SHED', 'kW', 'electric demand shed by the demand limit', (h) => h.plant.shedKW || 0, kwElec);
    t.analog('PLANT/HEAT/UNMET', 'kW', 'heating the plant could not supply', (h) => h.plant.heatUnmet);
    t.analog('PLANT/COOL/UNMET', 'kW', 'cooling the plant could not supply', (h) => h.plant.coolUnmet, ton);
    t.analog('CAMPUS/METER/ELEC', 'kW', 'campus electric meter', (h) => h.meter.elecKW, kwElec);
    t.analog('CAMPUS/METER/GAS', 'kW', 'campus gas meter (as power)', (h) => h.meter.gasKW);
    t.analog('CAMPUS/METER/COST', '$/h', 'energy cost rate', (h) => h.meter.cost);
    return REG;
  }
  function pointList() { return registry().list().filter((d) => d.read); }
  /** points shown first in the overlay picker */
  const DEFAULT_POINTS = ['CAMPUS/METER/ELEC', 'PLANT/CHW/SUP_T', 'PLANT/HW/SUP_T', 'CAMPUS/WEATHER/OAT', 'PLANT/CHILLER/ELEC', 'PLANT/HP/ELEC'];

  // ---------- running ----------
  /** split full settings into the config diff (paths) and the run options */
  function splitSettings(settings) {
    const paths = {}, runOpts = {};
    for (const k of Object.keys(settings)) { if (RUN_KEYS.includes(k)) runOpts[k] = settings[k]; else if (SETTING[k]) paths[k] = settings[k]; }
    return { paths, runOpts };
  }
  /** the instance config with these settings applied (new object; the shared config is never touched) */
  const configFor = (settings) => Ct.apply(CFG, splitSettings(settings).paths);

  /** run ONE scenario's full settings over a period. Synchronous, deterministic.
   *  o: { period, withPoints: true } -> { kpis, series, notModeled, period, adapters, maxResidFrac }
   *  series: { times (minutes from the run start), stepMin, ids, cols } hourly, daily for a whole year */
  function runOne(settings, o) {
    o = o || {};
    const per = PERIODS[o.period || 'week'];
    if (!per) throw new Error(`unknown period "${o.period}"`);
    const bad = checkDiff(settings); if (bad.length) throw new Error(bad[0]);
    const { runOpts } = splitSettings(settings);
    const campus = Cm.build({ config: configFor(settings) });
    const sel = per.recs();
    const res = Cm.run(campus, sel.recs, { demandLimitKW: runOpts.demandLimitKW || 0, warm: sel.warm, cycles: sel.cycles });
    const out = { period: o.period || 'week', kpis: kpisOf(res.hours), notModeled: SETTINGS.filter((s) => s.modeled === false && s.key in settings && !same(settings[s.key], s.base)).map((s) => s.key),
      adapters: campus.adapters, maxResidFrac: res.totals.maxResidFrac };
    // the standard scores (engine/kpi.js: BOPTEST's core KPI names, per zone and per m²), 2026-12-18
    if (Kp) out.boptest = Kp.of(campus, res.hours);
    if (o.withPoints !== false) {
      const reg = registry();
      const ids = pointList().map((d) => d.id);
      const rec = T.createRecorder(reg, { ids });
      res.hours.forEach((h, i) => rec.sample(i * 60, Object.assign({ weather: h.wx }, h)));
      const stepMin = res.hours.length > 400 ? 1440 : 60;
      const r = T.resample(rec.store, ids, { intervalMin: stepMin, agg: 'auto', registry: reg });
      const cols = {};
      for (const id of ids) cols[id] = r.cols[id];
      out.series = { times: r.times, stepMin, ids, cols };
    }
    return out;
  }

  /** run several scenarios (full objects with diff) against a base, the same period. Calls onResult(i, result) as each finishes.
   *  A pluggable `runner(settings, o)` (default runOne) lets the screen send each run to a Web Worker. */
  async function runAll(scenarios, base, o, onResult) {
    const runner = (o && o.runner) || runOne;
    const out = [];
    for (let i = 0; i < scenarios.length; i++) {
      const settings = apply(base, scenarios[i].diff);
      const r = await runner(settings, { period: o && o.period, withPoints: o && o.withPoints });
      const res = Object.assign({ id: scenarios[i].id, name: scenarios[i].name }, r);
      out.push(res);
      if (onResult) onResult(i, res);
    }
    return out;
  }

  // ---------- comparing ----------
  /** per-KPI numbers against the base result: abs and pct change, and good / bad / same / neutral (a word, so colour is never alone) */
  function compare(results, baseIndex) {
    const b = results[baseIndex || 0];
    return results.map((r, ri) => {
      const row = {};
      for (const k of KPIS) {
        const v = r.kpis[k.key], bv = b.kpis[k.key];
        const cell = { value: v, abs: null, pct: null, verdict: 'neutral' };
        if (Number.isFinite(v) && Number.isFinite(bv)) {
          cell.abs = v - bv;
          cell.pct = Math.abs(bv) > 1e-6 ? (100 * (v - bv)) / Math.abs(bv) : (Math.abs(v) <= 1e-6 ? 0 : null); // a pct against a zero base means nothing
          const tiny = Math.abs(cell.abs) <= 1e-6 * Math.max(1, Math.abs(bv)) || (cell.pct !== null && Math.abs(cell.pct) < 0.05);
          cell.verdict = ri === (baseIndex || 0) ? 'base' : tiny ? 'same' : !k.better ? 'neutral' : (k.better === 'lower') === (cell.abs < 0) ? 'better' : 'worse';
        } else if (ri === (baseIndex || 0)) cell.verdict = 'base';
        row[k.key] = cell;
      }
      return row;
    });
  }

  /** number formatting for a KPI */
  function fmtKpi(k, v) {
    if (!Number.isFinite(v)) return k.notModeled ? 'not modeled' : '\u2013';
    const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: k.fmt, maximumFractionDigits: k.fmt });
    return (k.unit === '$' ? '$' : '') + (v < 0 && Number(s.replace(/,/g, '')) !== 0 ? '\u2212' : '') + s;
  }
  function fmtDelta(k, cell) {
    if (cell.abs === null) return '';
    if (cell.verdict === 'same') return 'same';
    const sign = cell.abs > 0 ? '+' : '\u2212';
    const num = Math.abs(cell.abs).toLocaleString('en-US', { minimumFractionDigits: k.fmt, maximumFractionDigits: k.fmt });
    if (k.unit === '%') return `${sign}${num} points`; // a percent KPI moves in percentage points (polish r2, 2026-12-18)
    const pct = cell.pct === null ? '' : ` (${sign}${Math.abs(cell.pct).toFixed(Math.abs(cell.pct) < 10 ? 1 : 0)}%)`;
    return `${sign}${k.unit === '$' ? '$' : ''}${num}${pct}`;
  }

  /** one plain sentence on a scenario's biggest change against the base */
  function why(scenario, result, cmpRow, base) {
    const changes = describeDiff(base, scenario.diff);
    if (!changes.length) return `${scenario.name} is the base: nothing changed.`;
    if (result.notModeled && result.notModeled.length && result.notModeled.length === changes.length)
      return `${scenario.name} changes only settings the simulator does not model yet (${changes.map((c) => c.label.toLowerCase()).join(', ')}), so nothing moves.`;
    const cands = KPIS.filter((k) => k.main && cmpRow[k.key].pct !== null && cmpRow[k.key].verdict !== 'same');
    if (!cands.length) return `${scenario.name} changes ${changes.map((c) => c.label.toLowerCase()).join(', ')} with no measurable effect on the main numbers over this period (the changed equipment may not run in this weather).`;
    cands.sort((a, b) => Math.abs(cmpRow[b.key].pct) - Math.abs(cmpRow[a.key].pct));
    const top = cands[0], cell = cmpRow[top.key];
    // the driver: the component that moved the most, relative to its own size
    const comps = [['electricity', 'elecKWh'], ['gas', 'gasTherms']].filter(([, k]) => cmpRow[k].pct !== null && cmpRow[k].verdict !== 'same');
    comps.sort((a, b) => Math.abs(cmpRow[b[1]].pct) - Math.abs(cmpRow[a[1]].pct));
    const dir = cell.abs > 0 ? 'up' : 'down';
    const driver = comps.length ? ` mostly because ${comps[0][0]} use went ${cmpRow[comps[0][1]].abs > 0 ? 'up' : 'down'} ${Math.abs(cmpRow[comps[0][1]].pct).toFixed(0)}%` : '';
    const cop = cmpRow.hpCop.pct !== null && cmpRow.hpCop.verdict !== 'same' ? `; heat pump COP went ${cmpRow.hpCop.abs > 0 ? 'up' : 'down'} ${Math.abs(cmpRow.hpCop.abs).toFixed(2)}` : '';
    const amt = fmtDelta(top, cell).replace(/^[+\u2212]/, '').replace(/^\$/, '$');
    return `${scenario.name}: ${top.label.toLowerCase()} is ${dir} ${amt}${top.unit && top.unit !== '$' ? ' ' + top.unit : ''}${driver}${cop}. What changed: ${changes.map((c) => c.text).join('; ')}.`;
  }

  /** the comparison as CSV text (CRLF, quoted where needed): settings that differ, KPIs with deltas, then optional trend point */
  function comparisonCSV(scenarios, results, base, o) {
    const cmp = compare(results, 0);
    const rows = [['Campus sim scenario comparison (made-up data)'], ['period', (PERIODS[results[0] && results[0].period] || {}).label || ''], []];
    rows.push(['setting'].concat(scenarios.map((s) => s.name)));
    const keys = new Set(); scenarios.forEach((s) => Object.keys(s.diff).forEach((k) => SETTING[k] && keys.add(k)));
    for (const k of keys) rows.push([`${SETTING[k].label} (${uiUnit(SETTING[k]) || 'on/off'})`].concat(scenarios.map((s) => { const v = k in s.diff ? s.diff[k] : base[k]; return typeof v === 'boolean' ? (v ? 'on' : 'off') : uiRound(SETTING[k], toUi(SETTING[k], v)); })));
    rows.push([]);
    rows.push(['result'].concat(scenarios.flatMap((s, i) => (i === 0 ? [s.name] : [s.name, 'change vs ' + scenarios[0].name]))));
    for (const k of KPIS) rows.push([`${k.label} (${k.unit || 'ratio'})`].concat(results.flatMap((r, i) => {
      const v = r.kpis[k.key];
      const val = Number.isFinite(v) ? T.fmtNum(v) : '';
      return i === 0 ? [val] : [val, Number.isFinite(cmp[i][k.key].abs) ? `${T.fmtNum(cmp[i][k.key].abs)}${cmp[i][k.key].pct === null ? '' : ' (' + cmp[i][k.key].pct.toFixed(1) + '%)'}` : ''];
    })));
    if (Kp && results.every((r) => r.boptest)) {
      rows.push([], ['standard scores: BOPTEST core KPIs (IBPSA Project 1, github.com/ibpsa/project1-boptest), re-implemented; hourly steps, comfort band 21-24 C occupied / 15-30 C empty']);
      for (const k of Kp.KPIS) rows.push([`${k.label}, ${k.key} (${k.unit})`].concat(results.flatMap((r, i) => {
        const v = T.fmtNum(r.boptest[k.key]);
        if (i === 0) return [v];
        const c = Kp.compare(results[0].boptest, r.boptest)[k.key];
        return [v, `${T.fmtNum(c.delta)}${c.pct === null ? '' : ' (' + c.pct.toFixed(1) + '%)'} ${c.verdict}`];
      })));
    }
    if (o && o.pointId && results.every((r) => r.series && r.series.cols[o.pointId])) {
      const def = registry().get(o.pointId);
      const sys = o.system || 'IP';
      rows.push([], [`trend: ${o.pointId}, ${(results[0].series.stepMin || 60) >= 1440 ? 'daily' : 'hourly'} average, ${T.unitOf(def, sys)}`], [(results[0].series.stepMin || 60) >= 1440 ? 'day' : 'hour'].concat(scenarios.map((s) => s.name)));
      const n = results[0].series.times.length;
      for (let i = 0; i < n; i++) rows.push([i].concat(results.map((r) => { const v = r.series.cols[o.pointId][i]; return Number.isFinite(v) ? T.fmtNum(T.convert(def, v, sys)) : ''; })));
    }
    return T.writeCSV(rows);
  }

  return {
    FORMAT, VERSION, LIBRARY_SLOT, BASE_ID, SETTINGS, SETTING, KPIS, KPI, PERIODS, DEFAULT_POINTS,
    baseSettings, diff, apply, checkDiff, describeDiff, makeScenario, starters, createLibrary, exportJSON, importJSON,
    toUi, fromUi, uiUnit, uiRound, configFor, registry, pointList, runOne, runAll, compare, fmtKpi, fmtDelta, why, comparisonCSV,
  };
});
