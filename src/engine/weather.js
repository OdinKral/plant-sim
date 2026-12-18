/* engine/weather.js: a made-up cold-climate town's weather, hour by hour (contract: Weather record).
 *
 * The town (name, latitude, elevation in src/config.js) is invented. Nothing here comes from a weather station.
 * Dry bulb = annual mean + seasonal cosine (coldest about Jan 20) + a day-night swing (coldest ~05:00, warmest ~15:00)
 *            + a slow "weather systems" wander (AR(1), about 3 days memory) + a little hourly noise. Seeded: same seed, same year.
 * Wind = seasonal mean (windier in winter) + afternoon rise + its own wander, m/s at 10 m; carried for points, not used by loads.
 * Moisture = a seasonal dew point + its own wander, never above the dry bulb; RH, wet bulb, W, h from engine/psychro.js.
 * Sun = solar position from the day of year and the hour (declination after Cooper 1969; clock time taken as solar time),
 *       clear-sky beam DNI = 1353·0.7^(AM^0.678) (Meinel & Meinel 1976), sky diffuse 10 % of beam-on-horizontal, times a
 *       daily cloudiness from the seed; on each wall: beam·cos(incidence) + isotropic sky diffuse + 0.2 ground reflectance.
 * Design days (invented but plausible for climate zone 6, written as ASHRAE Fundamentals ch. 14 style):
 *   heating 99.6 %: −23 °C (−9 °F) dry bulb, held all day, no sun (the ASHRAE heating-load convention);
 *   cooling 0.4 %: 31 °C (88 °F) dry bulb, 22 °C (72 °F) mean coincident wet bulb, 11 K (20 °F) daily range shaped by the
 *   ch. 14 Table 6 fractions; humidity ratio held at the peak's value (simplified: ASHRAE also cycles the wet bulb), clear sky, July 21.
 * Browser: window.Engine.weather. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./psychro.js') : root.Engine.psychro;
  const CFG = node ? require('../config.js') : root.CampusConfig;
  const api = factory(P, CFG);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.weather = api; }
})(typeof self !== 'undefined' ? self : this, function (P, CFG) {
  'use strict';
  const D2R = Math.PI / 180;
  // Instance values come from src/config.js (town, weather, design); the engine only holds the method.
  const TOWN = CFG.town;
  const DEFAULTS = CFG.weather;
  const DESIGN = CFG.design;
  // ASHRAE Fundamentals ch. 14 Table 6: fraction of the daily range below the peak, hours 1..24 (hour ending).
  const RANGE_FRAC = [0.87, 0.92, 0.96, 0.99, 1.00, 0.98, 0.93, 0.84, 0.71, 0.56, 0.39, 0.23, 0.11, 0.03, 0.00, 0.03, 0.10, 0.21, 0.34, 0.47, 0.58, 0.68, 0.76, 0.82];
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  // Surface azimuth from south, + toward west (Duffie & Beckman convention).
  const FACE_AZ = { S: 0, W: 90, N: 180, E: -90 };

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

  function dateOf(dayOfYear) { // 1-based day -> {month, day}
    let d = dayOfYear;
    for (let m = 0; m < 12; m++) { if (d <= MONTH_DAYS[m]) return { month: m + 1, day: d }; d -= MONTH_DAYS[m]; }
    return { month: 12, day: 31 };
  }
  const dayOfYear = (month, day) => MONTH_DAYS.slice(0, month - 1).reduce((s, v) => s + v, 0) + day;

  // Sun on each face for one hour (midpoint), W/m². clear = 0..1 cloudiness multiplier on the beam.
  function sun(doy, hourOfDay, clear, latDeg) {
    const lat = (latDeg === undefined ? TOWN.latDeg : latDeg) * D2R;
    const dec = 23.45 * D2R * Math.sin(2 * Math.PI * (284 + doy) / 365);
    const ha = (hourOfDay + 0.5 - 12) * 15 * D2R;
    const cosZ = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
    const out = { N: 0, E: 0, S: 0, W: 0, H: 0, altDeg: Math.asin(Math.max(-1, Math.min(1, cosZ))) / D2R };
    if (cosZ <= 0.01) return out;
    const am = 1 / cosZ;
    const dni = 1353 * Math.pow(0.7, Math.pow(am, 0.678)) * clear;
    const dhi = 0.1 * 1353 * Math.pow(0.7, Math.pow(am, 0.678)) * cosZ * (0.5 + 0.5 * clear) + 80 * (1 - clear) * cosZ;
    const ghi = dni * cosZ + dhi;
    out.H = ghi;
    const sinZ = Math.sqrt(1 - cosZ * cosZ);
    // solar azimuth from south, + west
    let cosAz = (cosZ * Math.sin(lat) - Math.sin(dec)) / (sinZ * Math.cos(lat));
    cosAz = Math.max(-1, Math.min(1, cosAz));
    const az = Math.sign(ha || 1e-9) * Math.acos(cosAz);
    for (const f of ['N', 'E', 'S', 'W']) {
      const cosI = sinZ * Math.cos(az - FACE_AZ[f] * D2R); // vertical surface
      out[f] = Math.max(0, dni * cosI) + dhi * 0.5 + 0.2 * ghi * 0.5;
    }
    return out;
  }

  function record(hour, doy, hourOfDay, dow, tdb, w, clear, wind) {
    const p = P.pAlt(TOWN.elevM);
    const s = P.state(tdb, { w }, p);
    const solar = sun(doy, hourOfDay, clear);
    const { month, day } = dateOf(doy);
    return { hour, month, day, hourOfDay, dow, tdb, rh: s.rh, twb: s.twb, tdp: s.tdp, w, h: s.h,
      solar: { N: solar.N, E: solar.E, S: solar.S, W: solar.W, H: solar.H }, sunAltDeg: solar.altDeg, cloud: 1 - clear, p, wind: wind === undefined ? 0 : wind };
  }

  // The whole year, 8760 records. opts override DEFAULTS.
  function year(opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const r = rng(o.seed);
    const p = P.pAlt(TOWN.elevM);
    const out = new Array(8760);
    let wander = 0, dewWander = 0, clear = 1, gust = 0;
    const rw = rng(o.seed + 101); // wind has its own stream so the temperatures do not move when wind changes
    for (let h = 0; h < 8760; h++) {
      const doy = Math.floor(h / 24) + 1, hod = h % 24;
      if (hod === 0) clear = Math.min(1, Math.max(0.15, 0.55 + 0.45 * Math.sin(2 * Math.PI * r()) + 0.1 * gauss(r)));
      const seasonNow = -Math.cos(2 * Math.PI * (doy - 20) / 365);
      const sd = o.wanderC * (1.25 - 0.55 * seasonNow); // winters swing more than summers
      wander = wander * 0.986 + sd * Math.sqrt(1 - 0.986 * 0.986) * gauss(r); // ~3-day memory
      dewWander = dewWander * 0.98 + 2.5 * Math.sqrt(1 - 0.98 * 0.98) * gauss(r);
      const season = -Math.cos(2 * Math.PI * (doy - 20) / 365); // −1 on Jan 20, +1 mid-July
      const dayAmp = (o.dayAmpWinterC + o.dayAmpSummerC) / 2 + season * (o.dayAmpSummerC - o.dayAmpWinterC) / 2;
      const daily = -Math.cos(2 * Math.PI * (hod + 0.5 - 5) / 24) * 0.75 - 0.25 * Math.cos(4 * Math.PI * (hod + 0.5 - 5) / 24);
      const tdb = o.meanC + o.seasonAmpC * season + dayAmp * daily * (0.6 + 0.4 * clear) + wander + 0.3 * gauss(r);
      let tdp = o.dewMeanC + o.dewAmpC * season + dewWander + 0.4 * wander;
      tdp = Math.min(tdp, tdb - 0.3);
      const w = P.wFromPw(P.satPa(tdp), p);
      gust = gust * 0.9 + 1.6 * Math.sqrt(1 - 0.81) * gauss(rw); // wind: windier in winter and in the afternoon, never below 0
      const wind = Math.max(0, o.windMeanMs * (1 - 0.2 * season) * (0.85 + 0.3 * Math.max(0, -Math.cos(2 * Math.PI * (hod - 3) / 24))) + gust);
      out[h] = record(h, doy, hod, Math.floor(h / 24) % 7, tdb, w, clear, wind);
    }
    return out;
  }

  // 24 records for a design day. kind: 'heating' | 'cooling'. Optional override { tdb } shifts the whole day.
  function designDay(kind, override) {
    const p = P.pAlt(TOWN.elevM);
    if (kind === 'heating') {
      const t = override && override.tdb !== undefined ? override.tdb : DESIGN.heating.tdb;
      const w = P.wFromRH(t, 0.7, p);
      return Array.from({ length: 24 }, (_, hod) => Object.assign(record(hod, 21, hod, 2, t, w, 0), { solar: { N: 0, E: 0, S: 0, W: 0, H: 0 } }));
    }
    const d = DESIGN.cooling;
    const peak = override && override.tdb !== undefined ? override.tdb : d.tdb;
    const w = P.wFromTwb(d.tdb, d.mcwb, p);
    const doy = dayOfYear(d.month, d.day);
    return Array.from({ length: 24 }, (_, hod) => {
      const tdb = peak - RANGE_FRAC[hod] * d.range;
      return record(hod, doy, hod, 2, tdb, Math.min(w, P.satW(tdb, p)), 1);
    });
  }

  // Degree-days from hourly records: sum over days of max(0, base − daily mean) (heating) and max(0, mean − base) (cooling).
  function degreeDays(recs, baseC) {
    let hdd = 0, cdd = 0;
    for (let i = 0; i + 23 < recs.length; i += 24) {
      let s = 0;
      for (let k = 0; k < 24; k++) s += recs[i + k].tdb;
      const m = s / 24;
      hdd += Math.max(0, baseC - m); cdd += Math.max(0, m - baseC);
    }
    return { hdd, cdd, baseC };
  }

  // Percentile of hourly dry bulb (0.4 % = hotter than this only 0.4 % of hours).
  function percentile(recs, frac, key) {
    const v = recs.map((r) => r[key || 'tdb']).sort((a, b) => a - b);
    return v[Math.min(v.length - 1, Math.max(0, Math.round(frac * (v.length - 1))))];
  }

  return { TOWN, DEFAULTS, DESIGN, RANGE_FRAC, MONTH_DAYS, year, designDay, degreeDays, percentile, sun, dateOf, dayOfYear, rng };
});
