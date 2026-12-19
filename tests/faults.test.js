// Troubleshooting mode (engine/faults.js): each fault leaves its clues in the physics, its healthy twin does not,
// the same seed replays the same challenge, and the cited numbers hold. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const Fz = require('../src/engine/faults.js');
const K = require('../src/engine/contract.js');

const SEEDS = [3, 11, 29];
const cache = new Map();
const pair = (id, seed) => {
  const key = id + ':' + seed;
  if (!cache.has(key)) { const sc = Fz.scenario(seed, 'random', id); cache.set(key, { sc, r: Fz.run(sc), h: Fz.healthy(sc) }); }
  return cache.get(key);
};

test('the library: at least 8 faults, each with physics, symptoms, a ticket, tempting wrong guesses, a source and what is simplified', () => {
  assert.ok(Fz.LIBRARY.length >= 8);
  const ids = new Set(Fz.ALL_CHOICES.map((c) => c.id));
  for (const f of Fz.LIBRARY) {
    for (const k of ['ticket', 'physics', 'source', 'simplified']) assert.ok(typeof f[k] === 'string' && f[k].length > 20, `${f.id}.${k}`);
    assert.ok(f.name.length > 5);
    assert.ok(f.symptoms.length >= 2, f.id);
    assert.ok(f.tempting.length >= 1, f.id);
    for (const [other, why] of f.tempting) { assert.ok(ids.has(other), `${f.id}: tempting ${other} is a choice`); assert.ok(why.length > 20); }
    assert.ok(Fz.LEVELS.includes(f.level), f.id);
    assert.ok(Fz.PAR[f.id] > 0, `${f.id} has a par`);
  }
  for (const l of Fz.LEVELS) assert.ok(Fz.LIBRARY.some((f) => f.level === l), `a fault at ${l}`);
});

test('point ids follow the naming contract', () => {
  for (const p of Fz.POINTS) assert.deepStrictEqual(K.checkPointId(p.id), [], p.id);
});

test('same seed, same challenge: fault, day and every recorded number', () => {
  const a = Fz.scenario(424242, 'medium'), b = Fz.scenario(424242, 'medium');
  assert.deepStrictEqual(a, b);
  assert.strictEqual(Fz.byId(a.fault).level, 'medium');
  const ra = Fz.run(a), rb = Fz.run(b);
  for (let i = 0; i < ra.data.length; i++) assert.deepStrictEqual(ra.data[i], rb.data[i]);
  assert.notDeepStrictEqual(Fz.scenario(1, 'random'), Fz.scenario(2, 'random'));
});

test('every fault leaves at least two kinds of clue in the trends; its healthy twin shows none of them', () => {
  for (const f of Fz.LIBRARY) for (const seed of SEEDS) {
    const { r, h } = pair(f.id, seed);
    const c = Fz.clues(r, h), ch = Fz.clues(Object.assign({}, h, { sc: r.sc }), h);
    assert.ok(c.length >= 2, `${f.id} seed ${seed}: clues ${c.map((x) => x.point).join(', ')}`);
    assert.strictEqual(ch.length, 0, `${f.id} seed ${seed}: healthy twin shows ${ch.map((x) => x.point).join(', ')}`);
  }
});

test('a healthy building raises no alarms on any fault\'s days', () => {
  for (const f of Fz.LIBRARY) for (const seed of SEEDS) {
    const { h } = pair(f.id, seed);
    assert.deepStrictEqual(h.alarms.map((a) => a.text), [], `${f.id} seed ${seed}`);
  }
});

test('alarms come from readings, not from the fault name: the sensor and DP faults alarm, quiet faults do not', () => {
  const texts = (id) => pair(id, 3).r.alarms.map((a) => a.text).join(' | ');
  assert.match(texts('oat-open'), /out of range/);
  assert.match(texts('pump-reverse'), /differential pressure low/);
  assert.match(texts('ch-lowcharge'), /low suction|Chilled water supply temperature high/);
  assert.strictEqual(texts('boiler-shortcycle'), '', 'short-cycling raises no alarm: it has to be noticed');
  assert.strictEqual(texts('zone-drift'), '', 'a drifting zone sensor fools the zone alarm too');
});

test('pump backwards: about 60 % of the head (Pumps & Systems rule of thumb: ~50 % flow, ~60 % head)', () => {
  const { r, h } = pair('pump-reverse', 3);
  const dp = r.data[Fz.PIDX['PLANT/HW/DP']], dpH = h.data[Fz.PIDX['PLANT/HW/DP']];
  const i = r.n - 1;
  assert.ok(Math.abs(dp[i] / dpH[i] - 0.6) < 0.05, `DP ratio ${(dp[i] / dpH[i]).toFixed(2)}`);
  const hws = r.data[Fz.PIDX['PLANT/HW/HWS_T']], hwr = r.data[Fz.PIDX['PLANT/HW/HWR_T']], hhws = h.data[Fz.PIDX['PLANT/HW/HWS_T']], hhwr = h.data[Fz.PIDX['PLANT/HW/HWR_T']];
  assert.ok(hws[i] - hwr[i] > 1.3 * (hhws[i] - hhwr[i]), 'wider hot water ΔT than healthy');
});

test('boiler short-cycling: many more starts an hour, and every start costs fuel (gas up, not down)', () => {
  for (const seed of SEEDS) {
    const { r, h } = pair('boiler-shortcycle', seed);
    const st = (x) => x.data[Fz.PIDX['PLANT/B-1/STARTS']][x.n - 1];
    const hours = r.n / 60;
    assert.ok(st(r) / hours > 3, `fault ${(st(r) / hours).toFixed(1)} starts/h`);
    assert.ok(st(h) / hours < 1.5, `healthy ${(st(h) / hours).toFixed(1)} starts/h`);
    const gas = (x) => x.data[Fz.PIDX['PLANT/B-1/GAS']].reduce((a, b) => a + b, 0);
    assert.ok(gas(r) > gas(h), `gas ${gas(r).toFixed(0)} vs ${gas(h).toFixed(0)}`);
  }
});

test('low charge: high superheat with low subcooling on the gauges; the healthy chiller shows ~5 K superheat', () => {
  const { r, h } = pair('ch-lowcharge', 3);
  const sh = Math.max(...r.data[Fz.PIDX['PLANT/CH-1/SUPERHEAT']]), shH = Math.max(...h.data[Fz.PIDX['PLANT/CH-1/SUPERHEAT']]);
  assert.ok(sh > 12 && shH <= 5.0001, `${sh} vs ${shH}`);
  const g = Fz.READINGS.find((x) => x.id === 'gauges');
  const rd = g.read(r);
  if (rd.si) assert.ok(rd.si.sc < 3, 'low subcooling');
});

test('R-134a saturation fit within 1.5 % of the NIST WebBook table at −10, 0 and 10 °C', () => {
  for (const [t, p] of [[-10, 200.6], [0, 292.8], [10, 414.6]]) assert.ok(Math.abs(Fz.r134aKPa(t) / p - 1) < 0.015, `${t} °C`);
});

test('override: priority 8 holds the unit occupied all weekend and the gas shows it', () => {
  const { r, h } = pair('override', 3);
  assert.strictEqual(r.now.override, true);
  assert.match(r.now.who, /priority 8/);
  const occWeekend = (x) => { let n = 0; for (let i = 0; i < x.n; i++) if (Math.floor((x.t0 + i) / 1440) % 7 >= 5 && x.data[Fz.PIDX['CAMPUS/AHU-1/OCC']][i] === 1) n++; return n; };
  assert.ok(occWeekend(r) > 40 * 60 && occWeekend(h) === 0);
});

test('field readings tell the truth: the handheld finds what the drifting sensor hides', () => {
  const { r } = pair('zone-drift', 3);
  const hand = Fz.READINGS.find((x) => x.id === 'thermo-zone').read(r).t;
  const bas = r.data[Fz.PIDX['CAMPUS/ZONE-1/ZN_T']][r.n - 1];
  assert.ok(hand - bas > 2, `handheld ${hand.toFixed(1)} vs BAS ${bas.toFixed(1)}`);
  const rot = Fz.READINGS.find((x) => x.id === 'rotation');
  assert.match(rot.read(pair('pump-reverse', 3).r).say, /AGAINST/);
  assert.doesNotMatch(rot.read(pair('pump-reverse', 3).h).say, /AGAINST/);
});

test('score: right answer at par = 100, each step over par −4, floor 20; wrong = 0', () => {
  assert.deepStrictEqual(Fz.score('oat-open', 'oat-open', 2).score, 100);
  assert.strictEqual(Fz.score('oat-open', 'oat-open', 7).score, 80);
  assert.strictEqual(Fz.score('oat-open', 'oat-open', 99).score, 20);
  assert.strictEqual(Fz.score('oat-open', 'override', 1).score, 0);
});

test('export: one row a minute of the trended points, ISO time first, units in every header, IP by default', () => {
  require('../src/engine/export-faults.js');
  const X = require('../src/engine/exports.js');
  const { r } = pair('oat-open', 3);
  const o = X.make('faults', 'build', { run: r, ids: ['CAMPUS/WEATHER/OAT', 'PLANT/HW/DP'] });
  assert.strictEqual(o.rows.length, r.n + 1);
  assert.deepStrictEqual(o.rows[0].slice(1).map((h) => /\[(.+)\]$/.exec(h)[1]), ['degF', 'psi']);
  assert.match(o.rows[1][0], /^2029-\d\d-\d\dT\d\d:\d\d:00$/);
  assert.match(o.filename, /-faults-trend-\d{4}-\d\d-\d\d\.csv$/);
  // the lying sensor lies in the file too: −40 °C is −40 °F
  assert.ok(o.rows.some((row) => +row[1] === -40));
});

test('a challenge runs fast enough for a phone (one run under 400 ms in Node)', () => {
  const sc = Fz.scenario(77, 'random', 'override'); // the longest run (weekend)
  const t = Date.now(); Fz.run(sc); Fz.healthy(sc);
  assert.ok(Date.now() - t < 800, `${Date.now() - t} ms for two runs`);
});
