const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/engine/scenarios.js');
const CFG = require('../src/config.js');

const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, raw: m }; };
const base = S.baseSettings();
const run = (d, period, withPoints) => S.runOne(S.apply(base, d), { period: period || 'week', withPoints: !!withPoints });

test('base settings are read from the instance config', () => {
  assert.equal(base['controls.resets.hw.y1'], CFG.controls.resets.hw.y1);
  assert.equal(base['campus.extra.0.spec.nominalKW'], CFG.campus.extra[0].spec.nominalKW);
  assert.equal(base['tariff.gasPerTherm'], CFG.tariff.gasPerTherm);
  assert.equal(base.demandLimitKW, 0);
  for (const s of S.SETTINGS) assert.notEqual(base[s.key], undefined, s.key);
});

test('diff/apply round-trip', () => {
  const full = Object.assign({}, base, { 'controls.resets.hw.y1': 70, demandLimitKW: 600 });
  const d = S.diff(base, full);
  assert.deepEqual(d, { 'controls.resets.hw.y1': 70, demandLimitKW: 600 });
  assert.deepEqual(S.apply(base, d), full);
  assert.deepEqual(S.diff(base, base), {});
});

test('checkDiff catches unknown, wrong type, out of range', () => {
  assert.equal(S.checkDiff({ 'tariff.elecPerKWh': 0.2 }).length, 0);
  assert.equal(S.checkDiff({ nope: 1 }).length, 1);
  assert.equal(S.checkDiff({ 'tariff.elecPerKWh': 'high' }).length, 1);
  assert.equal(S.checkDiff({ 'controls.resets.hw.y1': 900 }).length, 1);
  assert.equal(S.checkDiff({ 'controls.optimalStart.on': 1 }).length, 1);
  assert.equal(S.checkDiff({ sim_param: 3 }).length, 1);
});

test('display units: temperatures show in degF, stored in degC', () => {
  const s = S.SETTING['controls.setpoints.occHeatC'];
  assert.equal(S.toUi(s, 21).toFixed(1), '69.8');
  assert.ok(Math.abs(S.fromUi(s, S.toUi(s, 21)) - 21) < 1e-12);
  assert.equal(S.uiUnit(s), '\u00b0F');
  assert.equal(S.uiUnit(S.SETTING.demandLimitKW), 'kW');
  assert.match(S.describeDiff(base, { 'controls.setpoints.occHeatC': 20 })[0].text, /69\.8 \u00b0F \u2192 68 \u00b0F/);
});

test('library: seed, save, rename, duplicate, delete, persist', () => {
  const st = mem();
  const lib = S.createLibrary(st);
  assert.equal(lib.list().length, S.starters().length);
  const c = lib.put({ name: 'Mine', diff: { 'tariff.elecPerKWh': 0.2 } });
  assert.ok(c.id);
  assert.ok(lib.rename(c.id, 'Pricey power'));
  const dup = lib.duplicate(c.id);
  assert.equal(dup.name, 'Pricey power (copy)');
  assert.deepEqual(dup.diff, { 'tariff.elecPerKWh': 0.2 });
  assert.equal(lib.rename('base', 'x'), false);
  assert.equal(lib.remove('base'), false);
  assert.ok(lib.remove(dup.id));
  const lib2 = S.createLibrary(st);
  assert.deepEqual(lib2.list().map((s) => s.name), lib.list().map((s) => s.name));
  assert.equal(lib2.get(c.id).name, 'Pricey power');
  assert.deepEqual(lib2.get('base').diff, {});
});

test('JSON export/import round-trip, with bad input handled', () => {
  const lib = S.createLibrary(mem());
  const text = S.exportJSON(lib.list());
  const back = S.importJSON(text);
  assert.deepEqual(back.problems, []);
  const orig = lib.list().filter((s) => s.id !== 'base');
  assert.deepEqual(back.scenarios, orig);
  const again = S.importJSON(text, { existing: orig.map((s) => s.id) });
  assert.ok(again.scenarios.every((s) => !orig.some((o) => o.id === s.id)));
  assert.equal(S.importJSON('not json').scenarios.length, 0);
  assert.equal(S.importJSON('{"format":"other"}').scenarios.length, 0);
  const mixed = S.importJSON(JSON.stringify({ format: S.FORMAT, version: 2, scenarios: [
    { name: 'ok', diff: { 'tariff.gasPerTherm': 2, mystery: 3, swtMaxF: 170, 'controls.resets.hw.y1': 900 } }, { diff: {} }] }));
  assert.deepEqual(mixed.scenarios[0].diff, { 'tariff.gasPerTherm': 2 });
  assert.equal(mixed.scenarios.length, 1);
  assert.ok(mixed.problems.length >= 4);
  // a version-1 file (old plant-sim keys) reads with a note and keeps nothing it cannot use
  const old = S.importJSON(JSON.stringify({ format: S.FORMAT, version: 1, scenarios: [{ name: 'old', diff: { swtMaxF: 180 } }] }));
  assert.deepEqual(old.scenarios[0].diff, {});
  assert.ok(old.problems.some((p) => /version/.test(p)));
});

test('identical scenarios give identical KPIs; runs are deterministic; the shared config is untouched', () => {
  const before = JSON.stringify(CFG);
  const a = run({}, 'day');
  const b = run({}, 'day');
  assert.deepEqual(a.kpis, b.kpis);
  const cmp = S.compare([a, b], 0);
  for (const k of S.KPIS) assert.ok(['base', 'same', 'neutral'].includes(cmp[1][k.key].verdict), k.key);
  run({ 'controls.resets.hw.y1': 70, 'tariff.elecPerKWh': 0.5 }, 'day');
  assert.equal(JSON.stringify(CFG), before);
});

test('every KPI comes from the campus engine: heating AND cooling, and the balance closes', () => {
  const win = run({}, 'week'), sum = run({}, 'summerWeek');
  assert.ok(win.kpis.peakHeatMBH > 100 && win.kpis.gasTherms >= 0);
  assert.ok(win.kpis.hpCop > 2);
  // January cooling is small, not zero (integration 2026-12-18, with engine/ahu.js in the chain): Cedar House's unit has no
  // economizer and an energy-recovery wheel, so on mild afternoons the wheel warms the mixed air past the supply setpoint and the
  // cooling coil trims it. Reported to the AHU owner (a real unit would turn its wheel down first).
  assert.ok(win.kpis.chillerKWperTon === null || win.kpis.peakCoolTons < 0.15 * sum.kpis.peakCoolTons, `winter cooling ${win.kpis.peakCoolTons} tons`);
  assert.ok(sum.kpis.chillerKWperTon > 0.3 && sum.kpis.chillerKWperTon < 3);
  assert.ok(sum.kpis.peakCoolTons > 100);
  assert.ok(sum.kpis.elecKWh > 0 && sum.kpis.bill > 0 && sum.kpis.co2Lb > 0);
  assert.ok(win.maxResidFrac < 0.01 && sum.maxResidFrac < 0.01);
  assert.ok(sum.adapters.length > 0);
});

test('a hot-water reset change moves the plants the right way', () => {
  const baseR = run({}, 'week');
  const hot = run({ 'controls.resets.hw.y1': 70, 'controls.resets.hw.y2': 53 }, 'week');
  assert.ok(hot.kpis.gasTherms > baseR.kpis.gasTherms, 'hotter loop: heat pumps drop out, boilers carry more');
  assert.ok(hot.kpis.elecKWh < baseR.kpis.elecKWh);
  const cmp = S.compare([baseR, hot], 0);
  assert.equal(cmp[1].gasTherms.verdict, 'worse');
  assert.equal(cmp[1].elecKWh.verdict, 'better');
  assert.equal(cmp[1].hpSharePct.verdict, 'neutral');
  const small = run({ 'campus.extra.0.spec.nominalKW': 285, 'campus.extra.1.spec.nominalKW': 285 }, 'week');
  assert.ok(small.kpis.gasTherms > baseR.kpis.gasTherms);
});

test('chilled water reset is modeled: a warmer supply changes chiller efficiency', () => {
  const a = run({}, 'summerWeek'), b = run({ 'controls.resets.chw.y1': 14, 'controls.resets.chw.y2': 8.5 }, 'summerWeek');
  // With the real air handlers in the chain (integration 2026-12-18), warmer chilled water also means the coils take out less
  // moisture: the chillers make less cooling and sit lower on their part-load curve, so kW/ton can RISE while energy, bill and
  // peak all FALL. The test checks what the reset is for.
  assert.ok(b.kpis.elecKWh < a.kpis.elecKWh, `${b.kpis.elecKWh} < ${a.kpis.elecKWh} kWh`);
  assert.ok(b.kpis.peakKW < a.kpis.peakKW && b.kpis.bill < a.kpis.bill);
  assert.ok(b.kpis.peakCoolTons < a.kpis.peakCoolTons, 'warmer water, less latent removed');
  assert.ok(b.kpis.chillerKWperTon !== a.kpis.chillerKWperTon, 'the chillers see the reset');
  assert.deepEqual(b.notModeled, []);
});

test('demand limiting is modeled: chillers shed, unmet cooling rises, the meter stays under the limit', () => {
  const a = run({}, 'summerWeek');
  const lim = Math.round(a.kpis.peakKW * 0.85);
  const b = run({ demandLimitKW: lim }, 'summerWeek');
  assert.ok(b.kpis.shedKWh > 0);
  assert.ok(b.kpis.unmetCoolKWh > a.kpis.unmetCoolKWh);
  assert.ok(b.kpis.peakKW < a.kpis.peakKW);
  assert.ok(b.maxResidFrac < 0.01, 'balance still closes with shed cooling');
  assert.equal(S.compare([a, b], 0)[1].unmetCoolKWh.verdict, 'worse');
});

test('series: hourly for a week, daily for a year; overlayable; CSV carries them', () => {
  const r1 = run({}, 'week', true), r2 = run({ 'controls.resets.hw.y1': 70 }, 'week', true);
  assert.equal(r1.series.times.length, 168);
  assert.equal(r1.series.stepMin, 60);
  assert.ok(r1.series.ids.includes('PLANT/HW/SUP_T') && r1.series.ids.includes('CAMPUS/METER/ELEC') && r1.series.ids.includes('CAMPUS/WEATHER/OAT'));
  const scen = [{ name: 'Base', diff: {} }, { name: 'Hotter', diff: { 'controls.resets.hw.y1': 70 } }];
  const csv = S.comparisonCSV(scen, [r1, r2], base, { pointId: 'PLANT/HW/SUP_T' });
  const lines = csv.split('\r\n');
  assert.ok(lines.some((l) => l.startsWith('Energy bill')));
  assert.ok(lines.some((l) => l.startsWith('Hot water supply at the cold end (\u00b0F)') && l.includes('140') && l.includes('158')));
  assert.equal(lines.filter((l) => /^\d+,/.test(l)).length, 168);
});

test('why sentences', () => {
  const rb = run({}, 'week');
  const scen = { name: 'Hot', diff: { 'controls.resets.hw.y1': 70, 'controls.resets.hw.y2': 53 } };
  const r = run(scen.diff, 'week');
  const row = S.compare([rb, r], 0)[1];
  const s = S.why(scen, r, row, base);
  assert.match(s, /Hot/); assert.match(s, /Hot water supply/);
  assert.match(S.why({ name: 'Base', diff: {} }, rb, row, base), /base/);
  assert.match(S.why({ name: 'C', diff: { x: 1 } }, { notModeled: ['x'] }, row, base), /not model|nothing/);
});

test('runAll with a pluggable runner', async () => {
  const seen = [];
  const out = await S.runAll([{ id: 'a', name: 'A', diff: {} }, { id: 'b', name: 'B', diff: { 'controls.setpoints.occHeatC': 19 } }], base, { period: 'day', withPoints: false,
    runner: async (st, o) => { seen.push(st['controls.setpoints.occHeatC']); return S.runOne(st, o); } });
  assert.deepEqual(seen, [21, 19]);
  assert.ok(out[1].kpis.gasTherms + out[1].kpis.elecKWh !== out[0].kpis.gasTherms + out[0].kpis.elecKWh);
});

test('no percent against a zero base; no negative zero', () => {
  const mk = (v) => ({ kpis: Object.fromEntries(S.KPIS.map((k) => [k.key, v])) });
  const cmp = S.compare([mk(0), mk(0.08)], 0);
  assert.equal(cmp[1].bill.pct, null);
  assert.ok(cmp[1].bill.abs > 0);
  assert.equal(S.fmtKpi(S.KPI.minOatF, -0.2), '0');
  assert.equal(S.fmtDelta(S.KPI.bill, cmp[1].bill), '+$0');
});

test('a whole year runs, daily series, starters all modeled', () => {
  const y = S.runOne(S.apply(base, {}), { period: 'year', withPoints: true });
  assert.equal(y.series.times.length, 365);
  assert.equal(y.series.stepMin, 1440);
  assert.ok(y.kpis.siteKWh > 1e6);
  assert.ok(y.maxResidFrac < 0.01);
  for (const s of S.starters()) assert.deepEqual(S.checkDiff(s.diff), [], s.name);
  assert.ok(S.SETTINGS.every((s) => s.modeled !== false));
});

// polish 2026-12-18: a winter week's few ton-hours of trim cooling gave "21.41 kW/ton", true arithmetic that reads as a broken plant.
test('chiller kW/ton is only rated when the chillers made at least 100 ton-hours', () => {
  const win = run({}, 'week'), sum = run({}, 'summerWeek');
  assert.equal(win.kpis.chillerKWperTon, null, 'winter week: too little cooling to rate');
  assert.equal(S.fmtKpi(S.KPI.chillerKWperTon, win.kpis.chillerKWperTon), '\u2013');
  assert.ok(sum.kpis.chillerKWperTon > 0.3 && sum.kpis.chillerKWperTon < 3, 'summer is still rated');
});

// polish round 2 (2026-12-18): a KPI that is itself a percent changes in percentage points, not a percent of a percent
test('a percent KPI shows its change in points ("−88 points"), not "−88 (−90%)"', () => {
  const cell = { value: 10, abs: -88, pct: -89.8, verdict: 'neutral' };
  assert.equal(S.fmtDelta(S.KPI.hpSharePct, cell), '\u221288 points');
  assert.equal(S.fmtDelta(S.KPI.boilerEff, { value: 88.1, abs: -2.7, pct: -2.97, verdict: 'worse' }), '\u22122.7 points');
});
