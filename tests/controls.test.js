// controls.js: schedules (week, holidays, exceptions, overrides), setpoints, optimal start, resets, trim and respond,
// PI step response (stable vs hunting), the loads hook, and the scenario diff round-trip.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/engine/controls.js');
const CFG = require('../src/config.js');
const L = require('../src/engine/loads.js');
const W = require('../src/engine/weather.js');

const ctl = C.clone(CFG.controls);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);
// 2029: Jan 1 is a Monday; Jan 2 a Tuesday; Jan 6 a Saturday; Jul 4 a Wednesday.
const wx = (month, day, hourOfDay, tdb) => ({ month, day, hourOfDay, dow: C.dowOf(month, day), tdb: tdb === undefined ? 0 : tdb });

test('calendar: 2029 starts on a Monday, day of year round-trips', () => {
  assert.equal(C.dowOf(1, 1), 0);
  assert.equal(C.dowOf(1, 6), 5);
  assert.equal(C.dowOf(7, 4), 2);
  for (const d of [1, 59, 60, 200, 365]) { const x = C.dateOf(d); assert.equal(C.doyOf(x.month, x.day), d); }
});

test('schedule: week blocks, gaps are unoccupied, standby blocks', () => {
  const bc = C.buildingCtl(ctl, 'ALDER');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 10).mode, 'occ');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 6).mode, 'unocc');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 6.5).mode, 'occ', 'block start is inclusive');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 19.5).mode, 'occ', 'occupied until 20:00 (people stay until then; 2026-12-18)');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 20).mode, 'standby', 'block end is exclusive; standby follows');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 2, 21).mode, 'unocc');
  assert.equal(C.modeAt(bc, ctl.holidays, 1, 6, 12).mode, 'unocc', 'Saturday is empty');
  assert.deepEqual(C.checkWeek(ctl.defaultWeek), []);
  assert.equal(C.checkWeek([[[5, 3, 'occ']], [], [], [], [], [], []]).length, 1);
});

test('schedule: holidays replace the day unless the building ignores them; exceptions beat both', () => {
  const alder = C.buildingCtl(ctl, 'ALDER');
  const r = C.modeAt(alder, ctl.holidays, 7, 4, 10);
  assert.equal(r.mode, 'unocc');
  assert.match(r.source, /holiday: Midsummer/);
  const cedar = C.buildingCtl(ctl, 'CEDAR');
  assert.equal(C.modeAt(cedar, ctl.holidays, 7, 4, 10).mode, 'occ', 'the dorm ignores holidays');
  const c2 = C.clone(ctl);
  c2.buildings.ALDER = { exceptions: [{ month: 7, day: 4, name: 'open day', blocks: [[9, 13, 'occ']] }] };
  const ex = C.modeAt(C.buildingCtl(c2, 'ALDER'), c2.holidays, 7, 4, 10);
  assert.equal(ex.mode, 'occ');
  assert.match(ex.source, /exception: open day/);
  assert.equal(C.modeAt(C.buildingCtl(c2, 'ALDER'), c2.holidays, 7, 4, 14).mode, 'unocc');
});

test('priority array: override at 8 beats the schedule at 16; relinquish when empty', () => {
  assert.deepEqual(C.priority([], 'unocc'), { value: 'unocc', level: null, who: 'relinquish default' });
  const p = C.priority([{ level: 16, value: 'unocc', who: 'schedule' }, { level: 8, value: 'occ' }], 'unocc');
  assert.equal(p.value, 'occ');
  assert.equal(p.level, 8);
  assert.equal(p.who, 'manual operator');
  assert.equal(C.priorityTable([{ level: 8, value: 1 }])[7].value, 1);
  // through hourControl: Saturday noon is unoccupied by schedule, occupied with an operator override
  const c2 = C.clone(ctl);
  c2.optimalStart.on = false;
  assert.equal(C.hourControl(c2, 'ALDER', wx(1, 6, 12)).mode, 'unocc');
  c2.buildings.ALDER = { overrides: [{ point: 'mode', level: 8, value: 'occ' }] };
  const h = C.hourControl(c2, 'ALDER', wx(1, 6, 12));
  assert.equal(h.mode, 'occ');
  assert.equal(h.who, 'manual operator');
  assert.equal(h.heatSetC, 21);
});

test('setpoints: modes, building overrides, dead band forced open', () => {
  // a building's own setpoints override the campus ones (the base campus has none since 2026-12-18, so make one)
  const own = { ...ctl, buildings: { ...ctl.buildings, DUNMORE: { ...ctl.buildings.DUNMORE, setpoints: { occHeatC: 19 } } } };
  const sp = C.buildingCtl(own, 'DUNMORE').setpoints;
  assert.equal(C.setpointsFor(sp, 'occ').heatC, 19);
  assert.equal(C.setpointsFor(C.buildingCtl(ctl, 'DUNMORE').setpoints, 'occ').heatC, 21, 'the base gym uses the campus 21 °C');
  assert.equal(C.setpointsFor(sp, 'unocc').heatC, 15.5);
  const bad = Object.assign({}, ctl.setpoints, { occCoolC: 21.5 });
  const s = C.setpointsFor(bad, 'occ');
  assert.equal(s.deadbandFixed, true);
  near(s.coolC, 22.1, 1e-9, 'cooling pushed to heat + 1.1 K');
  assert.equal(C.checkSetpoints(bad).length, 1);
  assert.deepEqual(C.checkSetpoints(ctl.setpoints), []);
});

test('reset lines interpolate and clamp (both directions)', () => {
  const hw = ctl.resets.hw;
  assert.equal(C.line(hw, -30), 60);
  assert.equal(C.line(hw, 20), 43);
  near(C.line(hw, -4), 51.5, 1e-9, 'midpoint');
  const chw = ctl.resets.chw;
  assert.equal(C.line(chw, 10), 10);
  assert.equal(C.line(chw, 35), 6.7);
  near(C.line(chw, 22.5), 8.35, 1e-9, 'chw midpoint');
  const flipped = { x1: 15, y1: 43, x2: -23, y2: 60 };
  assert.equal(C.line(flipped, -30), 60, 'points given in either order');
});

test('trim and respond: trims with few requests, responds and caps, stays in limits', () => {
  const p = ctl.resets.static;
  assert.equal(C.trimRespond(250, 0, p).sp, 240);
  assert.equal(C.trimRespond(250, 2, p).sp, 240, 'ignored requests still trim');
  assert.equal(C.trimRespond(250, 3, p).sp, 265, 'one request over the ignore: +res');
  assert.equal(C.trimRespond(250, 10, p).sp, 282, 'capped at resMax');
  assert.equal(C.trimRespond(370, 10, p).sp, 375, 'clamped at the maximum');
  const s = C.trimRespondSeries(p, new Array(40).fill(0));
  assert.equal(s[s.length - 1].sp, p.spMin, 'no requests trims down to the minimum');
  const dat = ctl.resets.dat; // cooling requests pull the discharge air down
  assert.ok(C.trimRespond(15.5, 5, dat).sp < 15.5);
  assert.ok(C.trimRespond(15.5, 0, dat).sp > 15.5);
});

test('PI step response: sensible gains settle, aggressive gains hunt, SIMC gains are stable', () => {
  const loop = ctl.loops.find((l) => l.id === 'AHU-DAT');
  const good = C.stepResponse(loop, { seconds: 1200 });
  assert.equal(good.metrics.verdict, 'stable', JSON.stringify(good.metrics));
  near(good.pv[good.pv.length - 1], good.sp[0], 0.02, 'no offset with integral action');
  const hot = C.stepResponse(Object.assign({}, loop, { kp: 40, tiS: 15 }), { seconds: 1200 });
  assert.equal(hot.metrics.verdict, 'hunting', JSON.stringify(hot.metrics));
  const sim = C.simc(loop.process);
  const s = C.stepResponse(Object.assign({}, loop, sim), { seconds: 1200 });
  assert.equal(s.metrics.verdict, 'stable', JSON.stringify(s.metrics));
  assert.ok(s.metrics.overshootPct < 15);
  const ponly = C.stepResponse(Object.assign({}, loop, { tiS: 0 }), { seconds: 1200 });
  assert.ok(Math.abs(ponly.pv[ponly.pv.length - 1] - ponly.sp[0]) > 0.05, 'P-only leaves an offset');
  for (const l of ctl.loops) assert.notEqual(C.stepResponse(l, { seconds: 2400 }).metrics.verdict, 'hunting', l.id + ' ships tuned');
});

test('optimal start: recovery time from the first-order formula, grows with cold, learns tau', () => {
  const o = { t0C: 15.5, tSpC: 21, tOutC: -10, tauH: 60, oversize: 1.15, designInC: 21, designOutC: -23 };
  const teq = -10 + 1.15 * 44;
  near(C.recoveryHours(o), 60 * Math.log((teq - 15.5) / (teq - 21)), 1e-9, 'formula');
  assert.ok(C.recoveryHours(Object.assign({}, o, { tOutC: -20 })) > C.recoveryHours(o), 'colder → longer');
  assert.equal(C.recoveryHours(Object.assign({}, o, { t0C: 22, mode: 'heat' })), 0, 'already warm');
  assert.equal(C.recoveryHours(Object.assign({}, o, { oversize: 0.1 })), null, 'too small a plant never gets there');
  const actual = C.recoveryHours(Object.assign({}, o, { tauH: 30 }));
  const learned = C.learnTau(60, o, actual, 1);
  near(learned, 30, 1e-9, 'alpha 1 learns the observed tau exactly');
  near(C.learnTau(60, o, actual, 0.3), 51, 1e-9, 'alpha 0.3 moves 30 % of the way');
  // hourControl: Tuesday 05:00 in the cold, a cooled-off building warms up before 06:30
  const h = C.hourControl(ctl, 'ALDER', wx(1, 2, 5, -15), { tZoneC: 15.5, tauH: 60 });
  assert.equal(h.mode, 'warmup');
  assert.equal(h.occupied, false, 'no outdoor air during warm-up');
  assert.equal(h.heatSetC, 21);
  const off = C.clone(ctl); off.optimalStart.on = false;
  assert.equal(C.hourControl(off, 'ALDER', wx(1, 2, 5, -15), { tZoneC: 15.5 }).mode, 'unocc');
  const mild = C.hourControl(ctl, 'ALDER', wx(1, 2, 3, 10), { tZoneC: 20.5, tauH: 60 });
  assert.equal(mild.mode, 'unocc', 'mild weather, nearly warm: no early start 3.5 h ahead');
});

test('loads hook: the controls drive the building model (setback saves heat; an override costs it)', () => {
  const recs = W.year().slice(0, 24 * 21); // three January weeks
  const b = L.campus().find((x) => x.id === 'ALDER');
  const heat = (c) => L.run(b, recs, { ctl: C.loadsHook(c) }).hours.slice(-24 * 7).reduce((s, r) => s + r.heatKW, 0);
  const base = heat(ctl);
  const noSetback = C.clone(ctl);
  Object.assign(noSetback.setpoints, { unoccHeatC: 21, unoccCoolC: 24, stbyHeatC: 21, stbyCoolC: 24 });
  assert.ok(heat(noSetback) > base, 'no night setback uses more heat');
  const run = L.run(b, recs, { ctl: C.loadsHook(ctl) }).hours;
  const tue10 = run.find((r) => r.hour === 24 * 15 + 10);
  assert.equal(tue10.mode, 'occ');
  near(tue10.tZoneC, 21, 0.01, 'occupied zone held at 21');
  near(tue10.hwSupplyC, C.line(ctl.resets.hw, tue10.tOutC), 1e-9, 'hot water follows the controls reset');
  assert.ok(run.some((r) => r.mode === 'warmup'), 'optimal start shows up in January');
  // without the hook the engine behaves exactly as before
  const plain = L.run(b, recs).hours;
  assert.equal(plain[0].mode, plain[0].occupied ? 'occ' : 'unocc');
});

test('scenario diff: only what changed, applies back exactly', () => {
  const edited = C.clone(ctl);
  edited.setpoints.occHeatC = 20;
  edited.resets.hw.y1 = 65;
  edited.buildings.ALDER = { overrides: [{ point: 'mode', level: 8, value: 'occ' }] };
  const sc = C.scenario('cooler rooms', ctl, edited, '2029-01-01T00:00:00Z');
  assert.deepEqual(Object.keys(sc.diff).sort(), ['controls.buildings.ALDER.overrides', 'controls.resets.hw.y1', 'controls.setpoints.occHeatC']);
  const back = C.apply({ controls: ctl }, sc.diff);
  assert.deepEqual(back.controls, edited);
  assert.deepEqual(C.diff(ctl, ctl), {});
  assert.deepEqual(JSON.parse(JSON.stringify(sc)), sc, 'JSON round-trip');
});
