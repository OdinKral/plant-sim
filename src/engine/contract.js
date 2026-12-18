/* engine/contract.js: the shared contract every campus-sim engine speaks (weather, buildings, equipment, plants).
 *
 * Read docs/ENGINE.md first: it says the same thing in words. This file holds the shapes as checkers
 * (each returns a list of problems, empty = good), the unit conversions, and the one plant-sequencing hook.
 *
 * Units INSIDE every engine: SI. °C, kW (heat rates and power), kg/s (water), m³/s (air), m², W/m²·K,
 * kg water per kg dry air (humidity ratio), Pa. The pages convert to °F, MBH, tons, gpm, cfm, ft² for display.
 * Timestep: one hour. A year is 8760 hours (hour 0 = Jan 1 00:00-01:00, a Monday); a design day is 24 hours.
 *
 * Works in the browser (window.Engine.contract) and in Node (module.exports), no dependencies.
 * Everything that runs on it is invented: no real site, building or weather station.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.contract = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.0.0';
  const HOURS_PER_YEAR = 8760;
  const CP_WATER = 4.186; // kJ/kg·K, liquid water near 10-60 °C (±0.5 %)
  const CP_AIR = 1.006; // kJ/kg·K, dry air (ASHRAE Fundamentals ch. 1)
  const RHO_AIR_STD = 1.204; // kg/m³ at 20 °C, 101.325 kPa

  // ---------- units: SI inside, IP shown ----------
  const U = {
    F: (c) => c * 1.8 + 32,
    C: (f) => (f - 32) / 1.8,
    dF: (dc) => dc * 1.8,
    dC: (df) => df / 1.8,
    kW: (btuh) => btuh / 3412.142,
    btuh: (kw) => kw * 3412.142,
    mbh: (kw) => kw * 3.412142,
    tons: (kw) => kw / 3.516853,
    kWfromTons: (t) => t * 3.516853,
    gpm: (kgs, rho) => (kgs / (rho || 998)) * 15850.32,
    kgs: (gpm, rho) => (gpm / 15850.32) * (rho || 998),
    cfm: (m3s) => m3s * 2118.88,
    m3s: (cfm) => cfm / 2118.88,
    ft2: (m2) => m2 * 10.76391,
    m2: (ft2) => ft2 / 10.76391,
    uIP: (uSI) => uSI / 5.678263, // W/m²·K -> Btu/h·ft²·°F
    uSI: (uIP) => uIP * 5.678263,
    grains: (w) => w * 7000, // kg/kg -> grains per lb dry air
    kWperTon: (kwIn, kwCool) => (kwCool > 0 ? kwIn / U.tons(kwCool) : NaN),
    therms: (kWh) => kWh / 29.3071,
  };

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  function need(obj, key, problems, where, test, why) {
    if (!(key in obj)) { problems.push(`${where}.${key} is missing`); return; }
    if (test && !test(obj[key])) problems.push(`${where}.${key} = ${JSON.stringify(obj[key])}: ${why}`);
  }

  // ---------- 1. Weather record (one hour) ----------
  // { hour, month (1-12), day (1-31), hourOfDay (0-23), dow (0 = Monday), tdb °C, rh 0-1, twb °C, w kg/kg,
  //   solar: { N, E, S, W, H } W/m² total irradiance on each vertical face and the horizontal, wind m/s (optional) }
  const FACES = ['N', 'E', 'S', 'W', 'H'];
  function checkWeather(r) {
    const p = [];
    if (!r || typeof r !== 'object') return ['weather record is not an object'];
    need(r, 'hour', p, 'weather', (v) => Number.isInteger(v) && v >= 0, 'integer hour index ≥ 0');
    need(r, 'hourOfDay', p, 'weather', (v) => Number.isInteger(v) && v >= 0 && v < 24, '0-23');
    need(r, 'dow', p, 'weather', (v) => Number.isInteger(v) && v >= 0 && v < 7, '0-6, 0 = Monday');
    need(r, 'tdb', p, 'weather', (v) => isNum(v) && v > -60 && v < 60, '°C, -60 to 60');
    need(r, 'rh', p, 'weather', (v) => isNum(v) && v >= 0 && v <= 1, 'fraction 0-1');
    need(r, 'twb', p, 'weather', (v) => isNum(v) && v <= r.tdb + 1e-6, 'wet bulb °C, never above dry bulb');
    need(r, 'w', p, 'weather', (v) => isNum(v) && v >= 0 && v < 0.05, 'humidity ratio kg/kg');
    need(r, 'solar', p, 'weather', (v) => v && FACES.every((f) => isNum(v[f]) && v[f] >= 0), `W/m² on each of ${FACES.join(',')}`);
    if ('wind' in r && !(isNum(r.wind) && r.wind >= 0)) p.push('weather.wind must be m/s ≥ 0 when given');
    return p;
  }

  // ---------- 2. Building hourly result ----------
  // { hour, heatKW ≥ 0, coolSensKW ≥ 0, coolLatKW ≥ 0, coolKW = sens + lat,
  //   hwSupplyC, hwReturnC (hot water wanted), chwSupplyC, chwReturnC (chilled water wanted),
  //   airflowM3s ≥ 0, oaFrac 0-1, tZoneC, components: { name: kW (+ = heat gain to the space, - = loss) } }
  function checkBuildingHour(r) {
    const p = [];
    if (!r || typeof r !== 'object') return ['building hour is not an object'];
    for (const k of ['heatKW', 'coolSensKW', 'coolLatKW']) need(r, k, p, 'building', (v) => isNum(v) && v >= 0, 'kW ≥ 0');
    need(r, 'coolKW', p, 'building', (v) => isNum(v) && Math.abs(v - r.coolSensKW - r.coolLatKW) < 1e-6 * (1 + Math.abs(v)), 'coolKW = coolSensKW + coolLatKW');
    for (const k of ['hwSupplyC', 'hwReturnC', 'chwSupplyC', 'chwReturnC', 'tZoneC']) need(r, k, p, 'building', isNum, '°C');
    if (isNum(r.hwSupplyC) && isNum(r.hwReturnC) && !(r.hwSupplyC > r.hwReturnC)) p.push('building: hot-water supply must be warmer than return');
    if (isNum(r.chwSupplyC) && isNum(r.chwReturnC) && !(r.chwSupplyC < r.chwReturnC)) p.push('building: chilled-water supply must be colder than return');
    need(r, 'airflowM3s', p, 'building', (v) => isNum(v) && v >= 0, 'm³/s ≥ 0');
    need(r, 'oaFrac', p, 'building', (v) => isNum(v) && v >= 0 && v <= 1, 'fraction 0-1');
    need(r, 'components', p, 'building', (v) => v && typeof v === 'object' && Object.values(v).every(isNum), 'object of kW numbers');
    return p;
  }

  // ---------- 3. Equipment ----------
  // An equipment MODEL is a plain object: { kind: 'chiller'|'heatpump'|'boiler'|..., mode(s) it serves,
  //   capacityKW(spec, cond) -> kW available now, simulate(spec, input) -> result }. Pure functions, no state;
  //   anything that persists between hours (runtime, lead rotation) lives in the plant, not the unit.
  // input:  { mode: 'heat'|'cool', loadKW ≥ 0 asked of this unit, enteringWaterC, leavingSetpointC,
  //           flowKgS (optional: if missing the unit picks flow from its design ΔT), oatC, owbC (optional) }
  // result: { outputKW ≥ 0 (heat delivered or removed), inputKW ≥ 0 (electric or fuel), fuel: 'elec'|'gas',
  //           efficiency (COP for elec units, thermal efficiency 0-1 for fuel), kwPerTon (chillers, else null),
  //           leavingWaterC, flowKgS, staging (0 = off, 1.. = stages/compressors on), unmetKW ≥ 0,
  //           rejectKW (heat sent to the air/ground/tower, optional), notes: [plain sentences] }
  // Rule: outputKW + unmetKW = loadKW, and leavingWaterC agrees with Q = m·cp·ΔT within 1 %.
  function checkEquipmentResult(input, r) {
    const p = [];
    if (!r || typeof r !== 'object') return ['equipment result is not an object'];
    for (const k of ['outputKW', 'inputKW', 'unmetKW']) need(r, k, p, 'equipment', (v) => isNum(v) && v >= -1e-9, 'kW ≥ 0');
    need(r, 'fuel', p, 'equipment', (v) => v === 'elec' || v === 'gas', "'elec' or 'gas'");
    need(r, 'efficiency', p, 'equipment', (v) => isNum(v) && v >= 0, 'number ≥ 0');
    need(r, 'leavingWaterC', p, 'equipment', isNum, '°C');
    need(r, 'flowKgS', p, 'equipment', (v) => isNum(v) && v >= 0, 'kg/s ≥ 0');
    need(r, 'staging', p, 'equipment', (v) => Number.isInteger(v) && v >= 0, 'integer ≥ 0');
    need(r, 'notes', p, 'equipment', Array.isArray, 'array of sentences');
    if (p.length) return p;
    if (Math.abs(r.outputKW + r.unmetKW - input.loadKW) > 1e-6 * (1 + input.loadKW)) p.push(`equipment: output ${r.outputKW} + unmet ${r.unmetKW} ≠ load ${input.loadKW}`);
    if (r.outputKW > 1e-9 && r.flowKgS > 0) {
      const dT = r.outputKW / (r.flowKgS * CP_WATER);
      const want = input.mode === 'heat' ? input.enteringWaterC + dT : input.enteringWaterC - dT;
      if (Math.abs(want - r.leavingWaterC) > 0.01 * Math.max(1, dT)) p.push(`equipment: leaving ${r.leavingWaterC.toFixed(3)} °C but Q = m·cp·ΔT gives ${want.toFixed(3)} °C`);
    }
    if (r.outputKW > 1e-9 && r.fuel === 'elec' && r.inputKW > 0 && Math.abs(r.efficiency - r.outputKW / r.inputKW) > 0.01 * r.efficiency) p.push('equipment: COP ≠ output / input');
    if (r.outputKW > 1e-9 && r.fuel === 'gas' && !(r.efficiency > 0 && r.efficiency <= 1.0)) p.push('equipment: fuel efficiency must be in (0, 1] (HHV basis)');
    return p;
  }

  // ---------- 4. Plants: how equipment combines (the sequencing hook) ----------
  // runPlant(units, input, strategy?) where units = [{ id, model, spec }] in lead-first order.
  // A strategy is a function (units, input) -> array of loadKW asked of each unit (same order).
  // The default, leadLag, stages units on in order until their capacity covers the load, then shares the load
  // in proportion to capacity among the running ones. Pumps are in PARALLEL on a common header: each running
  // unit sees the plant's entering water; the plant leaving temperature is the flow-weighted mix.
  // Returns { outputKW, unmetKW, inputKW: { elec, gas }, leavingWaterC, flowKgS, units: [results], notes }.
  function leadLag(units, input) {
    const caps = units.map((u) => Math.max(0, u.model.capacityKW(u.spec, input)));
    let on = 0, capOn = 0;
    while (on < units.length && capOn < input.loadKW - 1e-9) { capOn += caps[on]; on++; }
    if (!(capOn > 0)) return caps.map(() => 0);
    const share = Math.min(1, input.loadKW / capOn); // every running unit at the same fraction of its capacity
    return caps.map((c, i) => (i < on ? c * share : 0));
  }

  function runPlant(units, input, strategy) {
    const asks = (strategy || leadLag)(units, input);
    const results = units.map((u, i) => {
      if (!(asks[i] > 0)) return { id: u.id, off: true };
      const r = u.model.simulate(u.spec, Object.assign({}, input, { loadKW: asks[i] }));
      return Object.assign({ id: u.id }, r);
    });
    const on = results.filter((r) => !r.off);
    const outputKW = on.reduce((s, r) => s + r.outputKW, 0);
    const flowOn = on.reduce((s, r) => s + r.flowKgS, 0);
    const inputKW = { elec: 0, gas: 0 };
    on.forEach((r) => { inputKW[r.fuel] += r.inputKW; });
    const leavingWaterC = flowOn > 0 ? on.reduce((s, r) => s + r.flowKgS * r.leavingWaterC, 0) / flowOn : input.enteringWaterC;
    return { outputKW, unmetKW: Math.max(0, input.loadKW - outputKW), inputKW, leavingWaterC, flowKgS: flowOn, units: results,
      notes: on.length ? [`${on.length} of ${units.length} units running.`] : ['No units running.'] };
  }

  // ---------- 5. Point names (adopted from campus-trends' docs/POINTS.md, 2026-12-18) ----------
  // <SCOPE>/<EQUIPMENT>/<POINT>, upper case, A-Z 0-9 _ -, 2 to 6 parts. SCOPE is CAMPUS or PLANT.
  // e.g. CAMPUS/WEATHER/OAT, CAMPUS/ALDER/ZONE_T, PLANT/CH-1/KW_PER_TON. Values stored SI.
  const POINT_RE = /^(CAMPUS|PLANT)(\/[A-Z0-9][A-Z0-9_-]*){1,5}$/;
  const checkPointId = (id) => (POINT_RE.test(id) ? [] : [`point id ${JSON.stringify(id)}: want SCOPE/EQUIP/POINT, upper case, SCOPE = CAMPUS or PLANT`]);
  // The weather record's fields as points (the trends screen derives dew point, wet bulb and enthalpy itself, or reads them).
  const WEATHER_POINTS = { tdb: 'CAMPUS/WEATHER/OAT', rh: 'CAMPUS/WEATHER/RH', twb: 'CAMPUS/WEATHER/WETBULB', tdp: 'CAMPUS/WEATHER/DEWPT',
    w: 'CAMPUS/WEATHER/W', h: 'CAMPUS/WEATHER/ENTH', wind: 'CAMPUS/WEATHER/WIND', 'solar.H': 'CAMPUS/WEATHER/SOLAR_H' };
  // A building hour's fields as points: CAMPUS/<building id>/<POINT>.
  const BUILDING_POINTS = { heatKW: 'HEAT', coolKW: 'COOL', coolSensKW: 'COOL_SENS', coolLatKW: 'COOL_LAT', tZoneC: 'ZONE_T',
    hwSupplyC: 'HHW_SUP_T_SP', chwSupplyC: 'CHW_SUP_T_SP', airflowM3s: 'AIRFLOW', oaFrac: 'OA_FRAC' };

  return { POINT_RE, checkPointId, WEATHER_POINTS, BUILDING_POINTS, VERSION, HOURS_PER_YEAR, CP_WATER, CP_AIR, RHO_AIR_STD, FACES, U, checkWeather, checkBuildingHour, checkEquipmentResult, leadLag, runPlant };
});
