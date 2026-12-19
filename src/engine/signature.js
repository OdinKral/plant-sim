/* engine/signature.js: an energy signature, the way an energy manager reads a year of bills against the weather.
 *
 *   days (mean outdoor temperature, gas kWh, electric kWh) ─► months ─► degree-days at a chosen base temperature
 *     ─► straight line: monthly energy = baseload × days + slope × degree-days ─► slope, baseload, R²
 *
 * What it teaches (docs/help/why.md, lesson 5): the slope is how much the campus spends per degree of weather; the line's
 * height at zero degree-days is what it spends whatever the weather (the baseload). Waste that ignores the weather (a pump that
 * never stops, a boiler kept hot all summer) lifts the baseload; waste that follows the weather steepens the slope. The base
 * temperature that fits best (highest R²) is close to the campus's balance point.
 *
 * Source, cited by title and page only: ASHRAE Handbook, HVAC Applications 2011 (SI), ch. 36 Energy Use and Management,
 * PDF p. 357 (weather-dependent use compared against degree-days). The method and the words here are ours.
 *
 * Pure functions, no DOM. Browser: window.Engine.signature. Node: module.exports. Everything is invented.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.signature = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  /** Days from an hourly campus run (engine/campus.js run().hours): mean OAT, gas kWh, electric kWh per day. */
  function daysFromHours(hours) {
    const out = [];
    for (let i = 0; i + 23 < hours.length; i += 24) {
      let t = 0, g = 0, e = 0;
      for (let k = 0; k < 24; k++) { const h = hours[i + k]; t += h.oatC; g += h.meter.gasKW; e += h.meter.elecKW; }
      out.push({ oatC: t / 24, gasKWh: g, elecKWh: e });
    }
    return out;
  }
  /** Month (0-11) of each day of a 365-day year. */
  function monthOfDay(d) {
    let m = 0, s = 0;
    while (m < 11 && d >= s + MONTH_DAYS[m]) { s += MONTH_DAYS[m]; m++; }
    return m;
  }
  /** Months with degree-days at baseC and energy sums. extra = { gasKW, elecKW } adds a constant (weather-blind) load. */
  function months(days, baseC, extra) {
    const x = extra || {};
    const ms = MONTH_DAYS.map((n, m) => ({ month: m + 1, days: 0, hdd: 0, cdd: 0, gasKWh: 0, elecKWh: 0 }));
    days.forEach((d, i) => {
      const m = ms[monthOfDay(i % 365)];
      m.days++;
      m.hdd += Math.max(0, baseC - d.oatC); m.cdd += Math.max(0, d.oatC - baseC);
      m.gasKWh += d.gasKWh + 24 * (x.gasKW || 0); m.elecKWh += d.elecKWh + 24 * (x.elecKW || 0);
    });
    return ms.filter((m) => m.days > 0);
  }
  /** Least squares y = a + b·x, with R². */
  function fit(xs, ys) {
    const n = xs.length;
    if (n < 3) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; syy += ys[i] * ys[i]; }
    const den = n * sxx - sx * sx;
    if (!(Math.abs(den) > 1e-12)) return null;
    const b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
    const ssTot = syy - sy * sy / n;
    let ssRes = 0;
    for (let i = 0; i < n; i++) ssRes += Math.pow(ys[i] - a - b * xs[i], 2);
    return { a, b, r2: ssTot > 0 ? 1 - ssRes / ssTot : 1, n };
  }
  /** Least squares y = a + b1·x1 + b2·x2 (normal equations, 3×3), with R². */
  function fit2(x1, x2, ys) {
    const n = ys.length;
    if (n < 4) return null;
    const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], v = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const r = [1, x1[i], x2[i]];
      for (let j = 0; j < 3; j++) { v[j] += r[j] * ys[i]; for (let k = 0; k < 3; k++) S[j][k] += r[j] * r[k]; }
    }
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(S);
    if (!(Math.abs(D) > 1e-9)) return null;
    const sol = [0, 1, 2].map((c) => det(S.map((row, j) => row.map((x, k) => (k === c ? v[j] : x)))) / D);
    const mean = ys.reduce((s, y) => s + y, 0) / n;
    let ssT = 0, ssR = 0;
    for (let i = 0; i < n; i++) { ssT += (ys[i] - mean) ** 2; ssR += (ys[i] - sol[0] - sol[1] * x1[i] - sol[2] * x2[i]) ** 2; }
    return { a: sol[0], bH: sol[1], bC: sol[2], r2: ssT > 0 ? 1 - ssR / ssT : 1, n };
  }
  /**
   * The signature, per DAY of each month (so short months do not bend the line):
   *   gas kWh/day  = baseload + slope × HDD/day                     (gas only heats)
   *   elec kWh/day = baseload + slopeH × HDD/day + slopeC × CDD/day  (heat pumps in winter, chillers in summer: a V)
   */
  function signature(days, baseC, extra) {
    const ms = months(days, baseC, extra);
    const per = (k) => ms.map((m) => m[k] / m.days);
    const gas = fit(per('hdd'), per('gasKWh')), elec = fit2(per('hdd'), per('cdd'), per('elecKWh'));
    return { baseC, months: ms, gas, elec };
  }
  /** R² of the gas line as the base temperature moves: the best one sits near the balance point. */
  function baseScan(days, loC, hiC, stepC, key) {
    const out = [];
    for (let t = loC; t <= hiC + 1e-9; t += stepC || 0.5) {
      const s = signature(days, t);
      const f = key === 'elec' ? s.elec : s.gas;
      out.push({ baseC: +t.toFixed(3), r2: f ? f.r2 : NaN });
    }
    const ok = out.filter((r) => isFinite(r.r2));
    return { rows: out, best: ok.length ? ok.reduce((a, b) => (b.r2 > a.r2 ? b : a)) : null };
  }

  return { MONTH_DAYS, daysFromHours, monthOfDay, months, fit, fit2, signature, baseScan };
});
