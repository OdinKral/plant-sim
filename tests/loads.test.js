// Building loads: the RC model conserves energy, the design heating load matches a hand calculation,
// every hour meets the contract, and the weather year agrees with its design days. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/engine/loads.js');
const W = require('../src/engine/weather.js');
const K = require('../src/engine/contract.js');

const year = W.year();
const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);

test('weather year: every record meets the contract and the tails sit near the design days', () => {
  assert.equal(year.length, 8760);
  for (const r of year) assert.deepEqual(K.checkWeather(r), [], `hour ${r.hour}`);
  for (const r of W.designDay('cooling').concat(W.designDay('heating'))) assert.deepEqual(K.checkWeather(r), []);
  const cold = W.percentile(year, 0.004), hot = W.percentile(year, 0.996);
  assert.ok(Math.abs(cold - W.DESIGN.heating.tdb) < 1.5, `coldest 0.4 % ${cold.toFixed(1)} vs design ${W.DESIGN.heating.tdb}`);
  assert.ok(Math.abs(hot - W.DESIGN.cooling.tdb) < 1.5, `hottest 0.4 % ${hot.toFixed(1)} vs design ${W.DESIGN.cooling.tdb}`);
  const same = W.year();
  assert.equal(same[4000].tdb, year[4000].tdb, 'same seed, same year');
});

for (const type of Object.keys(L.TYPES)) {
  test(`${type}: RC model conserves energy over a year, every hour meets the contract`, () => {
    const b = L.building(type);
    const r = L.run(b, year);
    for (const h of r.hours) assert.deepEqual(K.checkBuildingHour(h), [], `hour ${h.hour}`);
    // per hour: coil heat at minimum outdoor air + every component + economizer free cooling = 0 (air node has no storage)
    for (const h of r.hours) {
      const all = Object.values(h.components).reduce((s, v) => s + v, 0);
      assert.ok(Math.abs(h.roomQKW + all + h.econKW) < 1e-6 * (1 + Math.abs(h.roomQKW)), `hour ${h.hour}: room balance`);
    }
    // whole year: heat stored in the mass = −Σ storage component, independently from the mass temperatures
    const storedKWh = -sum(r.hours, (h) => h.components.storage);
    const fromTemps = r.derived.Cm * (r.tmEnd - r.tm0) / 3.6e6;
    assert.ok(Math.abs(storedKWh - fromTemps) < 1e-6 * (1 + Math.abs(fromTemps)), `stored ${storedKWh} vs Cm·ΔT ${fromTemps}`);
    // coils: net sensible = Σ components incl. ventilation
    for (const h of r.hours.slice(0, 2000)) {
      const c = h.components;
      const net = Object.values(c).reduce((s, v) => s + v, 0);
      assert.ok(Math.abs(h.coolSensKW - h.heatKW - net) < 1e-6 * (1 + Math.abs(net)), `hour ${h.hour}: coil net`);
    }
  });
}

test('design heating load of a simple box matches the hand calculation to 1 %', () => {
  // A plain box: 10,000 ft², 1 story, 12 ft, 20 % windows, numbers easy to check with a calculator.
  const b = L.building('office', { ft2: 10000, stories: 1, ftPerStory: 12, wwr: 0.2, wallU: 0.1, roofU: 0.05, winU: 0.5, ach: 0.5,
    rpCfm: 5, raCfm: 0.06, per1000: 5, erv: false });
  // by hand, IP: side 100 ft, wall gross 4·100·12 = 4800 ft², windows 960, opaque 3840, roof 10,000, volume 120,000 ft³
  //   UA = 0.5·960 + 0.1·3840 + 0.05·10000 = 480 + 384 + 500 = 1364 Btu/h·°F
  //   infiltration 0.5 ACH = 1000 cfm; ventilation 5·50 + 0.06·10000 = 850 cfm; 1.08·(1000 + 850) = 1998 Btu/h·°F
  //   ΔT = 21 − (−23) °C = 44 K = 79.2 °F  →  (1364 + 1998)·79.2 = 266,270 Btu/h = 78.0 kW
  const handKW = (1364 + 1.08 * (1000 + 850)) * 79.2 / 3412.142;
  const pk = L.designPeaks(b, W.designDay('heating'), W.designDay('cooling'));
  const err = Math.abs(pk.heat.heatKW - handKW) / handKW;
  // 1.08 is the IP rounding of ρ·cp·60 at standard air; our SI uses 1.204·1006 (1.0 % apart), so 1 % is the honest bar.
  assert.ok(err < 0.01, `model ${pk.heat.heatKW.toFixed(2)} kW vs hand ${handKW.toFixed(2)} kW (${(100 * err).toFixed(2)} %)`);
  // and the model's own UA hand calc agrees with the RC model to 0.1 %
  const hand = L.handHeatingKW(b, -23);
  assert.ok(Math.abs(pk.heat.heatKW - hand.kW) / hand.kW < 0.001);
});

test('economizer and energy recovery cut what they should', () => {
  const office = L.run(L.building('office'), year).hours, noEcon = L.run(L.building('office', { economizer: false }), year).hours;
  assert.ok(sum(office, (h) => h.coolKW) < sum(noEcon, (h) => h.coolKW), 'economizer lowers cooling');
  const lab = L.run(L.building('lab'), year).hours, labNoErv = L.run(L.building('lab', { erv: false }), year).hours;
  assert.ok(sum(lab, (h) => h.heatKW) < 0.8 * sum(labNoErv, (h) => h.heatKW), 'heat recovery lowers lab heating a lot');
  const dcv = L.run(L.building('gym', { dcv: true }), year).hours, fixed = L.run(L.building('gym'), year).hours;
  assert.ok(sum(dcv, (h) => h.heatKW) < sum(fixed, (h) => h.heatKW), 'demand-controlled ventilation lowers gym heating');
});

test('balance point: held steady at full occupancy and no sun, heating stops right at T_bal', () => {
  // full occupancy every hour: a schedule of 1.0, lights and plugs at full, no sun
  const b = L.building('office', { setback: false, occ: { wd: new Array(24).fill(1), we: new Array(24).fill(1) } });
  const bp = L.balancePoint(b);
  const steady = (t) => {
    const day = W.designDay('heating', { tdb: t });
    return L.run(b, day, { cycles: 40, tm0: 21 }).hours[23].heatKW;
  };
  const hand = L.handHeatingKW(b, 0);
  assert.ok(steady(bp.tC - 1) > 0.9 * hand.UA / 1000, 'one kelvin colder: about UA·1 K of heat needed');
  // The formula T_bal = T_set − gains/UA treats every gain as landing in the air. In the 2-node model half the internal
  // gains are radiant and warm the mass, which loses a little more through the opaque walls, so heating ends a few
  // hundredths of a kelvin warmer. 0.3 K is the honest bar.
  assert.ok(steady(bp.tC - 0.3) > 0 && steady(bp.tC + 0.3) === 0, `heating should end near ${bp.tC.toFixed(2)} °C`);
});

test('load line: heating hours fall on a line whose slope is near the building UA', () => {
  const b = L.building('office', { setback: false });
  const line = L.loadLine(L.run(b, year).hours.filter((h) => h.occupied));
  const ua = L.handHeatingKW(b, 0).UA / 1000;
  assert.ok(line.slope < 0 && Math.abs(-line.slope - ua) / ua < 0.35, `slope ${line.slope.toFixed(2)} kW/K vs UA ${ua.toFixed(2)} kW/K`);
});
