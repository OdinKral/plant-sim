/* engine/trends-points.js: the points and fast-run sources the trend screen ships with.
 *
 *  1. Outdoor air (CAMPUS/WEATHER/*): OAT, RH, WETBULB, DEWPT, ENTH, W, SOLAR_H, WIND, read from a weather record
 *     in the contract shape (docs/ENGINE.md section 1). Dew point, wet bulb and enthalpy are derived here.
 *  2. The existing plant simulator (sim.js): hot-water loop, heat pumps, boilers, four buildings' rooms.
 *  3. Two sources the screen can run fast: a stand-in weather year (hourly) and the plant simulator (5-minute).
 *
 * The stand-in weather year is a placeholder so the trend screen works before the weather engine
 * (src/engine/weather.js, feat/building-loads-1218) lands; when Engine.weather.year exists the source uses it.
 * All data is invented. Instance-specific numbers live in DEFAULTS below, one place, replaced by src/config.js later.
 */
(function (root, factory) {
  const T = typeof module === 'object' && module.exports ? require('./trends.js') : root.Engine.trends;
  const PS = typeof module === 'object' && module.exports ? require('../sim.js') : root.PlantSim;
  const api = factory(T, PS, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.trendsPoints = api; }
})(typeof self !== 'undefined' ? self : this, function (T, PS, root) {
  'use strict';

  // ---------- instance settings (one place; src/config.js will own these) ----------
  const DEFAULTS = {
    climate: { meanC: 9, annualSwingC: 14, dailySwingC: 4.5, coldestDay: 20, seed: 11 }, // made-up cold-winter town
    latitudeDeg: 43, // only shapes the stand-in sun; a made-up place
  };

  const mulberry = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function monthDay(doy) { let d = doy, m = 0; while (d >= MDAYS[m]) { d -= MDAYS[m]; m++; } return { month: m + 1, day: d + 1 }; }
  const P = T.psychro;

  // ---------- stand-in weather year (contract shape) ----------
  /** 8760 hourly records. opts: climate overrides. Deterministic for a seed. */
  function standInYear(opts) {
    const c = Object.assign({}, DEFAULTS.climate, opts);
    const rnd = mulberry(c.seed);
    const out = [];
    let front = 0, dep = 4, cloud = 0.7, wind = 3;
    const lat = (DEFAULTS.latitudeDeg * Math.PI) / 180;
    for (let h = 0; h < 8760; h++) {
      const doy = Math.floor(h / 24), hod = h % 24;
      if (hod === 0) front = 0.85 * front + (rnd() - 0.5) * 6; // weather fronts: day-scale wander, about +-3 C
      const season = -Math.cos((2 * Math.PI * (doy - c.coldestDay)) / 365);
      const diurnal = -Math.cos((2 * Math.PI * (hod - 4)) / 24);
      const tdb = c.meanC + c.annualSwingC * season + c.dailySwingC * diurnal + front + (rnd() - 0.5) * 0.8;
      dep = Math.max(0.4, 0.97 * dep + 0.03 * (3 + 2.5 * (diurnal + 1)) + (rnd() - 0.5) * 0.6); // dew-point depression, C
      const rh = Math.max(0.12, Math.min(1, P.satPa(tdb - dep) / P.satPa(tdb)));
      cloud = Math.max(0.15, Math.min(1, 0.985 * cloud + 0.015 * 0.65 + (rnd() - 0.5) * 0.12));
      const decl = 0.4093 * Math.sin((2 * Math.PI * (doy - 80)) / 365);
      const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(((hod + 0.5 - 12) * Math.PI) / 12);
      const H = sinEl > 0 ? 1000 * Math.pow(sinEl, 1.15) * cloud : 0;
      wind = Math.max(0, 0.95 * wind + 0.05 * 3.2 + (rnd() - 0.5) * 1.2);
      const w = P.wFromRH(tdb, rh);
      const am = hod < 12 ? 1 : 0.35;
      out.push({ hour: h, month: monthDay(doy).month, day: monthDay(doy).day, hourOfDay: hod, dow: doy % 7, tdb, rh, twb: P.wetBulb(tdb, rh), w,
        solar: { N: 0.22 * H, E: H * 0.75 * am, S: H * 0.7, W: H * 0.75 * (1.35 - am), H }, wind });
    }
    return out;
  }
  /** the weather year the sources use: the real engine when it has landed, else the stand-in */
  function weatherYear() {
    const W = root && root.Engine && root.Engine.weather;
    return W && typeof W.year === 'function' ? W.year() : standInYear();
  }

  // ---------- 1. outdoor air points ----------
  function registerOutdoorAir(reg) {
    const t = reg.forScreen('weather');
    const wx = (c) => c.weather;
    t.analog('CAMPUS/WEATHER/OAT', 'degC', 'outdoor air temperature, dry bulb', (c) => wx(c).tdb, { isDefault: true });
    t.analog('CAMPUS/WEATHER/RH', '%', 'outdoor air relative humidity', (c) => 100 * wx(c).rh, { isDefault: true });
    t.analog('CAMPUS/WEATHER/WETBULB', 'degC', 'outdoor air wet-bulb temperature (cooling tower approach, free cooling)', (c) => (Number.isFinite(wx(c).twb) ? wx(c).twb : P.wetBulb(wx(c).tdb, wx(c).rh)), { isDefault: true });
    t.analog('CAMPUS/WEATHER/DEWPT', 'degC', 'outdoor air dew point', (c) => P.dewPoint(wx(c).tdb, wx(c).rh), { isDefault: true });
    t.analog('CAMPUS/WEATHER/ENTH', 'kJ/kg', 'outdoor air enthalpy (economizer changeover)', (c) => P.enthalpy(wx(c).tdb, Number.isFinite(wx(c).w) ? wx(c).w : P.wFromRH(wx(c).tdb, wx(c).rh)), { isDefault: true });
    t.analog('CAMPUS/WEATHER/W', 'kg/kg', 'outdoor air humidity ratio', (c) => (Number.isFinite(wx(c).w) ? wx(c).w : P.wFromRH(wx(c).tdb, wx(c).rh)));
    t.analog('CAMPUS/WEATHER/SOLAR_H', 'W/m2', 'sun on a horizontal surface', (c) => wx(c).solar && wx(c).solar.H);
    t.analog('CAMPUS/WEATHER/WIND', 'm/s', 'wind speed', (c) => wx(c).wind);
  }
  const OA_IDS = ['CAMPUS/WEATHER/OAT', 'CAMPUS/WEATHER/RH', 'CAMPUS/WEATHER/WETBULB', 'CAMPUS/WEATHER/DEWPT', 'CAMPUS/WEATHER/ENTH', 'CAMPUS/WEATHER/W', 'CAMPUS/WEATHER/SOLAR_H', 'CAMPUS/WEATHER/WIND'];

  // ---------- 2. the plant simulator's points (sim.js works in degF, Btu/h; points are SI) ----------
  const C = (f) => (f - 32) / 1.8;
  const KW = (btuh) => btuh / 3412.142;
  function registerPlantSim(reg) {
    const t = reg.forScreen('plant');
    const r = (c) => c.plant.res.rec;
    const i = (c) => c.plant.i;
    t.analog('PLANT/HHW/SUP_T', 'degC', 'hot-water loop supply temperature', (c) => C(r(c).supply[i(c)]));
    t.analog('PLANT/HHW/RET_T', 'degC', 'hot-water loop return temperature', (c) => C(r(c).ret[i(c)]));
    t.analog('PLANT/HHW/SUP_SP', 'degC', 'hot-water supply setpoint (outdoor-air reset); blank when the plant is shut down', (c) => C(r(c).swtSp[i(c)]));
    t.analog('PLANT/HHW/LOAD', 'kW', 'heat the buildings are drawing from the loop', (c) => KW(r(c).load[i(c)]), { ipUnit: 'MBH' });
    t.analog('PLANT/HHW/UNMET', 'kW', 'heat the plant could not supply', (c) => KW(r(c).unmetPlant[i(c)]));
    t.analog('PLANT/HP/LWT', 'degC', 'heat pump leaving-water temperature', (c) => C(r(c).hpLwt[i(c)]));
    t.analog('PLANT/HP/COP', 'COP', 'heat pump coefficient of performance (blank when off)', (c) => r(c).hpCop[i(c)]);
    t.binary('PLANT/HP/RUN', 'any heat pump running', (c) => r(c).hpOn[i(c)] > 0);
    for (let k = 0; k < 2; k++) {
      t.analog(`PLANT/HP-${k + 1}/HEAT`, 'kW', `heat pump ${k + 1} heat output`, (c) => KW(r(c).hp[k][i(c)]));
      t.analog(`PLANT/HP-${k + 1}/ELEC`, 'kW', `heat pump ${k + 1} electric input`, (c) => r(c).hpKw[k][i(c)]); // sim.js already stores this in kW
      t.binary(`PLANT/HP-${k + 1}/RUN`, `heat pump ${k + 1} running`, (c) => r(c).hp[k][i(c)] > 0);
      t.analog(`PLANT/BLR-${k + 1}/HEAT`, 'kW', `boiler ${k + 1} heat output`, (c) => KW(r(c).boiler[k][i(c)]));
      t.analog(`PLANT/BLR-${k + 1}/GAS`, 'kW', `boiler ${k + 1} gas input (higher heating value)`, (c) => KW(r(c).boilerGas[k][i(c)]));
      t.binary(`PLANT/BLR-${k + 1}/RUN`, `boiler ${k + 1} running`, (c) => r(c).boiler[k][i(c)] > 0);
    }
    t.analog('PLANT/BLR/EFF', '%', 'boiler thermal efficiency (blank when off)', (c) => 100 * r(c).boilerEff[i(c)]);
    PS.BUILDINGS.forEach((b, j) => {
      const id = b.id.toUpperCase();
      t.analog(`CAMPUS/${id}/ZONE_T`, 'degC', `${b.name} room temperature`, (c) => C(r(c).zone[j][i(c)]));
      t.analog(`CAMPUS/${id}/ZONE_SP`, 'degC', `${b.name} room setpoint (occupied or setback)`, (c) => C(r(c).zoneSp[j][i(c)]));
      t.analog(`CAMPUS/${id}/HEAT`, 'kW', `${b.name} heat delivered by its coils`, (c) => KW(r(c).zoneHeat[j][i(c)]));
      t.analog(`CAMPUS/${id}/GAIN`, 'kW', `${b.name} free heat from people, lights and equipment`, (c) => KW(r(c).zoneGain[j][i(c)]));
      t.binary(`CAMPUS/${id}/OCC`, `${b.name} occupied by schedule`, (c) => r(c).zoneOcc[j][i(c)] > 0);
    });
  }

  /** a contract-shaped weather record from the plant sim's outdoor temperature alone: humidity is derived, not simulated */
  function weatherFromOat(tdb, hourOfDay) {
    const diurnal = -Math.cos((2 * Math.PI * (hourOfDay - 4)) / 24); // -1 at 4 am, +1 at 4 pm
    const dep = 2 + 2.5 * (diurnal + 1); // dew-point depression, C: moist at dawn, drier in the afternoon
    const rh = Math.max(0.15, Math.min(1, P.satPa(tdb - dep) / P.satPa(tdb)));
    return { tdb, rh, twb: P.wetBulb(tdb, rh), w: P.wFromRH(tdb, rh), solar: { H: NaN }, wind: NaN };
  }

  // ---------- 3. sources ----------
  const noop = async () => {};
  const YIELD_EVERY = 500;

  const weatherSource = {
    id: 'weather-year', label: 'Weather year (hourly)', stepMin: 60, maxDays: 365, snapStartDays: 1,
    desc: 'The made-up town\u2019s outdoor air, hour by hour: temperature, humidity, wet bulb, dew point, enthalpy, sun, wind.',
    points: OA_IDS.slice(),
    options: [],
    async run(o, rec, progress) {
      const wx = weatherYear();
      const h0 = o.startDay * 24, n = Math.min(o.days, 365 - o.startDay) * 24;
      for (let k = 0; k < n; k++) {
        rec.sample((h0 + k) * 60, { weather: wx[h0 + k] });
        if (k % YIELD_EVERY === 0) await (progress || noop)(k / n);
      }
      return { samples: n, fromMin: h0 * 60, toMin: (h0 + n) * 60, note: 'weather source: ' + (root && root.Engine && root.Engine.weather ? 'weather engine' : 'stand-in weather') };
    },
  };

  const plantSource = {
    id: 'plant-sim', label: 'Heating plant + 4 buildings (5-minute)', stepMin: 5, maxDays: 120, snapStartDays: 7,
    desc: 'The heat-pump + boiler plant simulator on a made-up winter/shoulder pattern: loop temperatures, machine outputs, room temperatures. Starts on a Monday.',
    points: OA_IDS.slice(0, 5).concat([]), // refined below once registered
    options: [{ key: 'preset', label: 'Weather pattern', choices: Object.entries(PS.PRESETS).map(([k, v]) => [k, v.label]), default: 'winter' }],
    async run(o, rec, progress) {
      const res = PS.run({ days: o.days, preset: o.preset || 'winter', meanF: (PS.PRESETS[o.preset || 'winter']).meanF, swingF: (PS.PRESETS[o.preset || 'winter']).swingF });
      const n = res.nSteps, t0 = Math.floor(o.startDay / 7) * 7 * 1440;
      for (let k = 0; k < n; k++) {
        const hod = Math.floor(((k * 5) / 60) % 24);
        const weather = weatherFromOat(C(res.rec.oat[k]), hod);
        rec.sample(t0 + k * 5, { weather, plant: { res, i: k } });
        if (k % YIELD_EVERY === 0) await (progress || noop)(k / n);
      }
      return { samples: n, fromMin: t0, toMin: t0 + n * 5, note: 'plant source: outdoor humidity is derived from temperature, solar and wind are not simulated' };
    },
  };

  /** register everything on a registry and (browser) on the shared sources list; returns the sources */
  function install(reg, sources) {
    registerOutdoorAir(reg);
    registerPlantSim(reg);
    const plantIds = reg.list().filter((d) => d.source === 'plant' || /^CAMPUS\/(ALDER|BIRCH|CEDAR|DUNMORE)\//.test(d.id)).map((d) => d.id);
    plantSource.points = OA_IDS.slice(0, 5).concat(plantIds);
    const list = sources || T.sources;
    list.push(weatherSource, plantSource);
    return list;
  }

  return { DEFAULTS, standInYear, weatherYear, weatherFromOat, registerOutdoorAir, registerPlantSim, install, OA_IDS, weatherSource, plantSource };
});
