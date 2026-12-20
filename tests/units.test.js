// tests/units.test.js: the one units module (polish r4 2026-12-19). The per-screen checks (each screen redraws in the
// other units) are in tests/units-screens.test.js; this file is the cheap maths that runs everywhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const Units = require(path.join(__dirname, '..', 'src', 'units.js'));
const mem = () => { const o = {}; return { getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); } }; };

test('default is IP; the pick is kept under the shared plant-sim.units key', () => {
  const s = mem();
  Units._store(s);
  assert.equal(Units.mode(), 'IP');
  Units.set('SI');
  assert.equal(s.getItem('plant-sim.units'), 'SI');
  assert.equal(Units.mode(), 'SI');
  Units.set('nonsense');
  assert.equal(Units.mode(), 'IP', 'anything but SI reads as IP');
});

test('q / qq / qs: the primary system first, the other beside, in both modes', () => {
  Units._store(mem());
  Units.set('IP');
  assert.equal(Units.q('T', 20), '68 °F');
  assert.equal(Units.qq('T', 20, 1), '68.0 °F (20.0 °C)');
  assert.equal(Units.q('P', 100), '341 MBH');
  assert.equal(Units.q('cool', 351.6853), '100 tons');
  assert.equal(Units.qs('T', 0), '32 °F<small>0 °C</small>');
  Units.set('SI');
  assert.equal(Units.q('T', 20), '20 °C');
  assert.equal(Units.qq('T', 20, 1), '20.0 °C (68.0 °F)');
  assert.equal(Units.q('P', 100), '100 kW');
  assert.equal(Units.q('cool', 351.6853), '352 kW');
  assert.equal(Units.qq('T', 20, [0, 1]), '20.0 °C (68 °F)', 'a digit pair is [IP, SI], kept per system');
});

test('every kind goes there and back, in both modes, and has two symbols', () => {
  for (const m of ['IP', 'SI']) {
    for (const [k, def] of Object.entries(Units.KINDS)) {
      assert.ok(def.ip && def.si, k + ' has both symbols');
      for (const si of [-12.5, 0.37, 7, 1234]) {
        const back = Units.back(k, Units.v(k, si, m), m);
        assert.ok(Math.abs(back - si) < 1e-9 * Math.max(1, Math.abs(si)), `${k} ${m} ${si} -> ${back}`);
      }
    }
  }
});

test('conversions agree with contract.U (the engines\' own factors)', () => {
  const U = require(path.join(__dirname, '..', 'src', 'engine', 'contract.js')).U;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
  near(Units.v('T', 37, 'IP'), U.F(37));
  near(Units.v('dT', 5, 'IP'), U.dF(5));
  near(Units.v('P', 50, 'IP'), U.mbh(50));
  near(Units.v('btuh', 2, 'IP'), U.btuh(2));
  near(Units.v('cool', 500, 'IP'), U.tons(500));
  near(Units.v('flow', 10, 'IP'), U.gpm(10));
  near(Units.v('air', 3, 'IP'), U.cfm(3));
  near(Units.v('area', 100, 'IP'), U.ft2(100));
  near(Units.v('uval', 2, 'IP'), U.uIP(2));
  near(Units.v('grains', 0.01, 'IP'), U.grains(0.01));
});

test('mass kinds (polish r5): kg ↔ lb, tonnes ↔ short tons of 2,000 lb', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
  near(Units.v('mass', 1, 'IP'), 2.2046226218);
  near(Units.v('tonne', 0.90718474, 'IP'), 1);
  near(Units.v('mass', 2000 * 0.45359237, 'IP') / 2000, Units.v('tonne', 0.90718474, 'IP'), 'a short ton is 2,000 lb');
  assert.equal(Units.sym('mass', 'SI'), 'kg');
  assert.equal(Units.sym('tonne', 'IP'), 'short tons'); // never bare "tons": that is cooling (r6)
});

test('slider: written in IP, seen in SI with round ends and a round step', () => {
  const ipS = Units.slider('T', -20, 65, 1, 'IP');
  assert.deepEqual([ipS.min, ipS.max, ipS.step], [-20, 65, 1]);
  const s = Units.slider('T', -20, 65, 1, 'SI');
  assert.ok(s.min <= -28.88 && s.max >= 18.33, 'covers the IP range');
  assert.equal(s.step, 0.5);
  assert.ok(Number.isInteger(s.min / s.step) && Number.isInteger(s.max / s.step), 'ends on the step');
  assert.equal(s.ui(20), 20); assert.equal(s.back(20), 20);
  const p = Units.slider('P', 500, 6000, 100, 'SI');
  assert.equal(p.step, 20);
  assert.ok(p.min <= 146.6 && p.max >= 1758.4);
  assert.equal(Units.rangeKey('boiler-ranges', 'IP'), 'boiler-ranges');
  assert.equal(Units.rangeKey('boiler-ranges', 'SI'), 'boiler-ranges-si');
});
