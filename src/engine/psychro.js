/* engine/psychro.js: moist-air properties, SI, from ASHRAE Handbook—Fundamentals (2017), ch. 1 (Psychrometrics).
 *
 * Saturation pressure: Hyland–Wexler, ch. 1 Eq. (5) over ice (-100..0 °C) and Eq. (6) over water (0..200 °C).
 * Humidity ratio W = 0.621945·pw/(p − pw)  (Eq. 20/22). Enthalpy h = 1.006·t + W·(2501 + 1.86·t) kJ/kg dry air (Eq. 30).
 * Wet bulb from W: Eq. (33) above freezing, Eq. (35) below, solved by bisection. Dew point: bisection on Eq. 5/6.
 * Pressure at altitude: Eq. (3), p = 101.325·(1 − 2.25577e-5·Z)^5.2559 kPa.
 * Moist-air specific volume v = 0.287042·(t + 273.15)·(1 + 1.607858·W)/p  m³/kg dry air (Eq. 26, p in kPa).
 *
 * Reused, with credit, from our own hvac-toolbox (tools/dehum.html: satPa, wFromRH, rhFromW, dewC, enth),
 * which was checked against the ASHRAE tables; wet bulb, altitude and volume added here.
 * Units: °C, Pa, kg/kg, kJ/kg. Browser: window.Engine.psychro. Node: module.exports.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.psychro = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const P_STD = 101325;

  function satPa(tC) {
    const T = tC + 273.15;
    let l;
    if (tC >= 0) l = -5.8002206e3 / T + 1.3914993 - 4.8640239e-2 * T + 4.1764768e-5 * T * T - 1.4452093e-8 * T * T * T + 6.5459673 * Math.log(T);
    else l = -5.6745359e3 / T + 6.3925247 - 9.677843e-3 * T + 6.2215701e-7 * T * T + 2.0747825e-9 * T * T * T - 9.484024e-13 * T * T * T * T + 4.1635019 * Math.log(T);
    return Math.exp(l);
  }
  const pAlt = (zM) => 101325 * Math.pow(1 - 2.25577e-5 * zM, 5.2559);
  const wFromPw = (pw, p = P_STD) => 0.621945 * pw / (p - pw);
  const pwFromW = (w, p = P_STD) => p * w / (0.621945 + w);
  const wFromRH = (t, rh, p = P_STD) => wFromPw(rh * satPa(t), p);
  const satW = (t, p = P_STD) => wFromPw(satPa(t), p);
  const rhFromW = (t, w, p = P_STD) => Math.min(1, pwFromW(w, p) / satPa(t));
  const enthalpy = (t, w) => 1.006 * t + w * (2501 + 1.86 * t); // kJ/kg dry air
  const volume = (t, w, p = P_STD) => 0.287042 * (t + 273.15) * (1 + 1.607858 * w) / (p / 1000);

  function dewPoint(w, p = P_STD) {
    const pw = pwFromW(w, p);
    if (pw <= 0) return -100;
    let lo = -100, hi = 100;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (satPa(m) < pw) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // W that a wet-bulb reading implies (Eq. 33 water / Eq. 35 ice at the wet bulb).
  function wFromTwb(t, twb, p = P_STD) {
    const ws = satW(twb, p);
    if (twb >= 0) return ((2501 - 2.326 * twb) * ws - 1.006 * (t - twb)) / (2501 + 1.86 * t - 4.186 * twb);
    return ((2830 - 0.24 * twb) * ws - 1.006 * (t - twb)) / (2830 + 1.86 * t - 2.1 * twb);
  }

  function wetBulb(t, w, p = P_STD) {
    let lo = Math.min(dewPoint(w, p), t) - 1, hi = t;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (wFromTwb(t, m, p) > w) hi = m; else lo = m; }
    return (lo + hi) / 2;
  }

  // Everything at once, for a dry bulb plus one of { rh } | { w } | { twb }.
  function state(t, given, p = P_STD) {
    const w = given.w !== undefined ? given.w : given.twb !== undefined ? wFromTwb(t, given.twb, p) : wFromRH(t, given.rh, p);
    return { tdb: t, w, rh: rhFromW(t, w, p), twb: wetBulb(t, w, p), tdp: dewPoint(w, p), h: enthalpy(t, w), v: volume(t, w, p), p };
  }

  return { P_STD, satPa, pAlt, wFromPw, pwFromW, wFromRH, satW, rhFromW, enthalpy, volume, dewPoint, wFromTwb, wetBulb, state };
});
