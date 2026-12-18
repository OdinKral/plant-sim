// Tests for src/engine/meters.js: roll-ups close, demand windows vs a hand example, bill math, PF / kVA, shave, config, trends.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/engine/meters.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);

// A one-building campus with a flat 100 kW lighting load, no wiggle, no losses, no unmetered: every number is checkable by hand.
const FLAT = {
  buildings: [{ id: 'one', name: 'One Hall', use: 'test', areaSf: 10000, sched: { weekday: [0, 24], weekend: [0, 24] },
    lightW: 1, plugW: 1, fanW: 1, pumpW: 1, otherW: 1, coolWperF2: 1, summerOcc: 1, unmeteredFrac: 0 }],
  plant: { unmeteredFrac: 0 },
  distribution: { ratedKVA: 1500, noLoadKW: 0, loadLossKW: 0, noLoadKVAR: 0, loadLossKVAR: 0 },
  texture: { lighting: 0, plug: 0, fans: 0, pumps: 0, chillers: 0, tower: 0, heatpumps: 0, boilerAux: 0, other: 0, unmetered: 0 },
};
const flatSource = (kw, spike) => ({ hourly: (h) => ({ 'one.lighting': (spike && h === spike.hour) ? spike.kW : kw }), weather: () => ({ tdb: 10 }) });

test('the default campus: every roll-up closes (parent = sum of children, kW and kVAR)', () => {
  const m = M.run();
  const c = M.closure(m);
  assert.ok(c.ok, JSON.stringify(c.worst));
  assert.ok(c.rows.length >= 7, 'main, plant and five buildings are all checked');
  for (const r of c.rows) assert.ok(r.maxResidualKW < 0.01, `${r.id} residual ${r.maxResidualKW}`);
  // the main meter reads more than the sum of the buildings and plant: the difference is the losses leaf, and it is positive
  const main = m.kw('main'), loss = m.kw('main.loss');
  assert.ok(loss[100] > 3 && loss[100] < 40, `losses ${loss[100]} kW look like a 1500 kVA transformer`);
  let parts = 0; for (const id of m.tree.byId.main.children.filter((c) => c !== 'main.loss')) parts += m.kw(id)[5000];
  near(main[5000], parts + loss[5000], 0.001, 'main = buildings + plant + losses');
});

test('the 5-minute wiggle keeps the hour: kWh of every leaf equals the source hour exactly', () => {
  const m = M.run();
  for (const id of ['alder.lighting', 'plant.chillers', 'cedar.other']) {
    const hl = m.hourlyLeaf[id], k = m.kw(id);
    for (const h of [0, 2000, 4500, 6000, 8759]) near(k[h], hl[h], Math.max(1e-4, hl[h] * 1e-5), `${id} hour ${h}`);
  }
  // and the wiggle is real: within a busy hour the five-minute values differ
  const f = m.fine5('plant.chillers'); let hot = 0; for (let h = 5000; h < 5200 && !hot; h++) if (m.kw('plant.chillers')[h] > 20) hot = h;
  assert.ok(hot, 'found a chiller hour'); const vals = Array.from(f.subarray(hot * 12, hot * 12 + 12));
  assert.ok(Math.max(...vals) - Math.min(...vals) > 1, 'the hour has a shape');
});

test('power factor: kVAR = kW tan(acos PF); kW and kVAR add up the tree but kVA does not', () => {
  near(M.tanOfPf(0.8), 0.75, 1e-9); near(M.tanOfPf(1), 0, 1e-9);
  const m = M.run(); const h = 5000;
  const lt = m.tree.byId['alder.lighting'];
  near(m.kvar(lt.id)[h], m.kw(lt.id)[h] * Math.tan(Math.acos(lt.pf)), 1e-4, 'leaf kVAR');
  let sk = 0, sq = 0, sva = 0;
  for (const c of m.tree.byId.alder.children) { sk += m.kw(c)[h]; sq += m.kvar(c)[h]; sva += m.kva(c, h); }
  near(m.kw('alder')[h], sk, 1e-3); near(m.kvar('alder')[h], sq, 1e-3);
  near(m.kva('alder', h), Math.hypot(sk, sq), 1e-3, 'parent kVA = hypot(kW, kVAR)');
  assert.ok(m.kva('alder', h) < sva - 0.01, 'parent kVA is less than the sum of the children kVA when their PFs differ');
  // hand example from the header: 100 kW at PF 1 plus 100 kW at PF 0.8 -> Q = 0 + 75, S = hypot(200, 75) = 213.6 (not 225)
  near(M.kvaOf(200, 75), 213.600, 0.001); assert.ok(M.kvaOf(200, 75) < 100 / 1 + 100 / 0.8);
  const pfMain = m.pf('main', h); assert.ok(pfMain > 0.8 && pfMain < 1, `campus PF ${pfMain}`);
});

test('demand windows: fixed block vs rolling, hand example', () => {
  // one hour of 5-minute kW: 100 100 100 100 200 200 200 100 100 100 100 100
  const f = new Float32Array(12).fill(100); f[4] = f[5] = f[6] = 200;
  const blocks = M.blockDemand(f, 15); // [:00-:15, :15-:30, :30-:45, :45-:60]
  assert.deepStrictEqual(Array.from(blocks).map((x) => +x.toFixed(2)), [100, 166.67, 133.33, 100]);
  const roll = M.rollingDemand(f, 15); // window ENDING at each 5-minute step
  near(roll[6], 200, 1e-4, 'the window :20-:35 sits exactly on the 200 kW run');
  near(roll[7], (200 + 200 + 100) / 3, 1e-3);
  assert.ok(Math.max(...roll) > Math.max(...blocks) + 30, 'rolling finds a higher peak (200) than the clock-aligned block (166.7)');
  // energy: the average of the four blocks is the hour's kW, so kWh is the same either way
  near(Array.from(blocks).reduce((s, x) => s + x, 0) / 4, Array.from(f).reduce((s, x) => s + x, 0) / 12, 1e-4);
});

test('monthly peak finds the 15 minutes and the hour that set it; load factor = kWh / (peak x hours)', () => {
  const spikeHour = 181 * 24 + 14; // Jul 1, 14:00-15:00 (month 7 starts at day 181)
  const m = M.run(FLAT, flatSource(100, { hour: spikeHour, kW: 200 }));
  const p = M.monthlyPeaks(m, { id: 'main' });
  const jul = p[6];
  near(jul.peakKW, 200, 1e-3); assert.strictEqual(jul.hour, spikeHour); assert.match(jul.stamp, /Jul 1, 14:/);
  near(jul.kWh, 100 * 31 * 24 + 100, 1e-2);
  near(jul.loadFactor, jul.kWh / (200 * 744), 1e-9);
  near(M.loadFactor(7400, 100, 74), 1, 1e-9, 'a flat load has load factor 1');
  near(p[0].loadFactor, 1, 1e-6, 'January is flat');
  assert.strictEqual(M.monthHours(2)[1] - M.monthHours(2)[0], 28 * 24, 'February has 28 days in the non-leap sim year');
});

test('bill math, flat 100 kW January by hand (winter, 23 weekdays x 12 on-peak hours)', () => {
  const m = M.run(FLAT, flatSource(100));
  const y = M.billYear(m);
  const jan = y.months[0];
  const kWh = 100 * 744, on = 100 * 23 * 12, off = kWh - on;
  near(jan.kWh, kWh, 1e-2); near(jan.onKWh, on, 1e-2); near(jan.offKWh, off, 1e-2);
  const want = 450 + on * 0.0860 + off * 0.0585 + kWh * 0.0085 + 100 * 9.75;
  near(jan.total, want, 0.05, 'January total');
  near(want, 7168.80, 0.005, 'the hand arithmetic itself: 450 + 2373.60 + 2737.80 + 632.40 + 975.00');
  // each line shows its math
  for (const l of jan.lines) { assert.ok(l.math.includes('×') && l.math.length > 8, l.key); near(l.amount, l.qty * l.rate, 1e-6, l.key); }
  near(jan.lines.reduce((s, l) => s + l.amount, 0), jan.total, 1e-6);
  // summer uses the summer rates
  const jul = y.months[6]; near(jul.lines.find((l) => l.key === 'demand').rate, 14.5, 1e-9);
  near(y.total, y.months.reduce((s, x) => s + x.total, 0), 1e-6);
});

test('ratchet: a July 200 kW spike lifts every other month to 80 % of 200 = 160 kW billed', () => {
  const m = M.run(FLAT, flatSource(100, { hour: 181 * 24 + 14, kW: 200 }));
  const y = M.billYear(m);
  near(y.months[6].billedKW, 200, 1e-3, 'July pays its own peak');
  near(y.months[0].billedKW, 160, 1e-3, 'January billed at the ratchet floor');
  assert.ok(y.months[0].ratchetSet);
  const off = M.billYear(m, { ratchet: { on: false } });
  near(off.months[0].billedKW, 100, 1e-3);
  assert.ok(y.total > off.total);
});

test('power-factor adjustment: billed kW = measured x 0.90 / PF when PF < 0.90', () => {
  const cfg = JSON.parse(JSON.stringify(FLAT)); cfg.pf = { lighting: 0.80 };
  const m = M.run(cfg, flatSource(100));
  const on = M.billYear(m, { ratchet: { on: false } }).months[0], off = M.billYear(m, { ratchet: { on: false }, pfAdjust: { on: false } }).months[0];
  near(on.pfAtPeak, 0.80, 1e-3); near(off.billedKW, 100, 1e-3);
  near(on.billedKW, 100 * 0.9 / 0.8, 0.01, '112.5 kW billed for 100 kW measured at PF 0.80');
  assert.ok(on.demandWhy.some((s) => s.includes('PF adjustment')));
});

test('shaving: clip every interval above (peak - X); saving = X x demand rate, and the ratchet carries it to other months', () => {
  const spike = { hour: 181 * 24 + 14, kW: 200 };
  const m = M.run(FLAT, flatSource(100, spike));
  const s = M.shave(m, 7, 60);
  near(s.peakKW, 200, 1e-3); near(s.level, 140, 1e-3);
  assert.strictEqual(s.intervals, 4, 'the spike hour is four 15-minute blocks');
  near(s.shedKWh, 60 * 4 * 0.25, 1e-2, '60 kW x 4 blocks x 0.25 h = 60 kWh');
  near(s.saveMonth, 60 * 14.5, 0.5, 'July: 60 kW x $14.50');
  assert.ok(s.saveYear > s.saveMonth + 100, 'the ratchet floor of the other 11 months drops from 160 to 112 kW as well');
  // shaving 0 changes nothing
  near(M.shave(m, 7, 0).saveYear, 0, 1e-6);
});

test('rolling-window billing finds a higher peak than the fixed block', () => {
  // the spike sits across a quarter-hour boundary: 200 kW for :10-:25 only (steps 2,3,4 of the hour)
  const m = M.run(FLAT, { hourly: (h) => ({ 'one.lighting': 100 }), weather: () => ({ tdb: 10 }) });
  const f = m.fine5('one.lighting'); const i0 = (181 * 24 + 14) * 12;
  for (const k of [2, 3, 4]) { f[i0 + k] = 200; m.fine5('main')[i0 + k] = 200; }
  const block = M.monthlyPeaks(m, { id: 'main', type: 'block' })[6].peakKW, roll = M.monthlyPeaks(m, { id: 'main', type: 'rolling' })[6].peakKW;
  near(roll, 200, 1e-3, 'a full 15 minutes at 200 kW inside the rolling window'); assert.ok(block < roll - 20, `block ${block} < rolling ${roll}`);
});

test('compare buildings per ft2 and end-use splits', () => {
  const m = M.run();
  const c = M.compareBuildings(m);
  assert.strictEqual(c.rows.length, 5);
  for (const r of c.rows) {
    near(Object.values(r.byUse).reduce((s, x) => s + x, 0), r.kWhPerSf, 1e-3, `${r.id} end uses add to the building`);
    near(r.kWhPerSf, r.kWh / r.areaSf, 1e-9);
    assert.ok(r.kWhPerSf > 3 && r.kWhPerSf < 40, `${r.id} ${r.kWhPerSf} kWh/ft2 is a believable college building`);
    assert.ok(r.coincidentWPerSf <= r.peakWPerSf + 1e-6);
  }
  const by = M.byEndUse(m, 'main', 5000); near(Object.values(by).reduce((s, x) => s + x, 0), m.kw('main')[5000], 1e-3);
});

test('swap-in: fromContract maps contract-shaped results onto the same leaf ids', () => {
  const out = M.fromContract(undefined,
    { alder: { heatKW: 100, coolKW: 50, airflowM3s: 8, components: { lights: 40, equipment: 30 } } },
    { chillers: [{ fuel: 'elec', inputKW: 90 }, { fuel: 'elec', inputKW: 10 }], heatpumps: [{ fuel: 'elec', inputKW: 25 }], boilers: [{ fuel: 'gas', outputKW: 500 }], towerKW: 6, pumpsKW: 12 });
  near(out['alder.lighting'], 40, 1e-9); near(out['alder.plug'], 30, 1e-9);
  near(out['alder.fans'], 8 * 1250 / 1000, 1e-9, 'airflow x specific fan power');
  near(out['plant.chillers'], 100, 1e-9); near(out['plant.heatpumps'], 25, 1e-9); near(out['plant.boilerAux'], 500 * 0.008, 1e-9);
  const m = M.run(undefined, { hourly: () => out }); assert.ok(m.kw('alder.lighting')[10] > 39.9);
});

test('instance config: a different campus, tariff and units come only from the config object', () => {
  const m = M.run({ campus: { name: 'Pine Valley (made-up)' }, buildings: [FLAT.buildings[0], Object.assign({}, FLAT.buildings[0], { id: 'two', name: 'Two Hall' })], tariff: { customerCharge: 1000 } }, flatSource(50));
  assert.strictEqual(m.cfg.campus.name, 'Pine Valley (made-up)');
  assert.deepStrictEqual(m.tree.byId.main.children.filter((c) => /^(one|two)$/.test(c)), ['one', 'two']);
  assert.ok(!m.tree.byId.alder, 'no leftover default buildings');
  near(M.billYear(m).months[0].lines[0].amount, 1000, 1e-9, 'tariff override reaches the bill');
  assert.ok(M.DEFAULT_CONFIG.buildings.length === 5, 'defaults untouched');
});

test('trend points: every meter registers kW, kVAR and PF; ids fit the registry pattern', () => {
  const m = M.run(), got = [];
  const reg = { add: (d) => { got.push(d); return d; }, forScreen: (src) => ({ analog: (id, unit, desc, read) => reg.add({ id, unit, desc, read, source: src }) }) };
  const ids = M.registerTrends(reg, m);
  assert.strictEqual(ids.length, m.tree.nodes.length * 3);
  const re = /^[A-Z0-9_-]+(\/[A-Z0-9_-]+){1,5}$/;
  for (const id of ids) assert.match(id, re);
  const main = got.find((d) => d.id === 'CAMPUS/METERS/MAIN/KW'); near(main.read({ hour: 5000 }), m.kw('main')[5000], 1e-6);
  const csv = M.toCSV(m, ['main', 'alder'], [0, 3]).trim().split('\r\n'); assert.strictEqual(csv.length, 4); assert.match(csv[1], /^2029-01-01 00:00,/);
});

test('shared instance config (src/config.js) names the campus and lists the buildings; no campus name is hard-coded here', () => {
  const CC = require('../src/config.js');
  const over = M.fromCampusConfig(CC);
  assert.strictEqual(over.campus.name.replace(/ \(made-up\)$/, ''), CC.instance.campus, 'name comes from the config');
  assert.deepStrictEqual(over.buildings.map((b) => b.id.toUpperCase()), CC.buildings.map((b) => b.id), 'same buildings, same order');
  const m = M.run(over);
  assert.ok(m.tree.byId.elm && m.tree.byId.alder, 'tree follows the config list');
  assert.ok(M.closure(m).ok);
  // a renamed campus with an unknown building and its own tariff under the config's `meters` key
  const odd = M.fromCampusConfig({ instance: { campus: 'Santulana College' }, buildings: [{ id: 'ZED', name: 'Zed Hall' }], meters: { tariff: { customerCharge: 99 } } });
  assert.strictEqual(odd.campus.name, 'Santulana College (made-up)');
  const m2 = M.run(odd); assert.strictEqual(m2.tree.byId.zed.areaSf, M.DEFAULT_CONFIG.genericBuilding.areaSf);
  assert.strictEqual(m2.cfg.tariff.customerCharge, 99);
  assert.deepStrictEqual(M.fromCampusConfig(null), {});
  assert.ok(!/santulana/i.test(JSON.stringify(M.DEFAULT_CONFIG)), 'the engine defaults name no campus');
});
