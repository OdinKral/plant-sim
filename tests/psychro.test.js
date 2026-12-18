// Psychrometrics vs ASHRAE Handbook—Fundamentals (2017) ch. 1 table values and worked example.
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/engine/psychro.js');

const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: got ${got}, table ${want}`);

test('saturation pressure matches ASHRAE ch. 1 Table 3 to 0.1 %', () => {
  // t °C : pws kPa (Table 3, over ice below 0)
  const table = [[-20, 0.10326], [-10, 0.25990], [0, 0.61115], [10, 1.2282], [20, 2.3392], [30, 4.2467], [40, 7.3844], [50, 12.3513]];
  for (const [t, kPa] of table) near(P.satPa(t) / 1000, kPa, 0.001, `pws(${t} °C)`);
});

// Table 2 includes the enhancement factor f_s (~1.004); we use the ideal-gas Eq. 22 without it, so allow 0.6 %.
test('saturation humidity ratio and enthalpy match Table 2 to 0.6 % (no enhancement factor)', () => {
  // t °C : Ws kg/kg, hs kJ/kg (Table 2, 101.325 kPa)
  const table = [[0, 0.003789, 9.475], [10, 0.007661, 29.344], [20, 0.014758, 57.556], [30, 0.027329, 100.004]];
  for (const [t, ws, hs] of table) {
    near(P.satW(t), ws, 0.006, `Ws(${t})`);
    near(P.enthalpy(t, P.satW(t)), hs, 0.006, `hs(${t})`);
  }
});

test('wet bulb: ch. 1 Example 2 (40 °C db, 20 °C wb) gives W ≈ 0.0065 and round-trips', () => {
  // Example 2 (SI): 40 °C dry bulb, 20 °C thermodynamic wet bulb, 101.325 kPa: W = 0.0065 kg/kg, RH = 14 %, h = 56.7 kJ/kg
  const w = P.wFromTwb(40, 20);
  near(w, 0.0065, 0.02, 'W');
  near(P.rhFromW(40, w), 0.14, 0.05, 'RH');
  near(P.enthalpy(40, w), 56.7, 0.01, 'h');
  assert.ok(Math.abs(P.wetBulb(40, w) - 20) < 1e-6, 'wet bulb round trip');
  // saturated air: wet bulb = dew point = dry bulb
  const s = P.state(15, { rh: 1 });
  assert.ok(Math.abs(s.twb - 15) < 1e-4 && Math.abs(s.tdp - 15) < 1e-4);
  // below freezing branch round-trips too
  const wc = P.wFromRH(-15, 0.6);
  assert.ok(Math.abs(P.wFromTwb(-15, P.wetBulb(-15, wc)) - wc) < 1e-9);
});

test('altitude pressure: Table 1 (1500 m → 84.556 kPa)', () => near(P.pAlt(1500) / 1000, 84.556, 0.001, 'p(1500 m)'));
