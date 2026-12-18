const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/engine/trends.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);

function demoRegistry() {
  const reg = T.createRegistry();
  const w = reg.forScreen('weather');
  w.analog('CAMPUS/WEATHER/OAT', 'degC', 'outdoor air dry bulb', (c) => c.t);
  w.analog('CAMPUS/WEATHER/RH', '%', 'outdoor relative humidity', (c) => c.rh);
  const p = reg.forScreen('chiller');
  p.analog('PLANT/CH-1/KW', 'kW', 'chiller electric input', (c) => c.kw, { ipUnit: 'ton' });
  p.binary('PLANT/CH-1/RUN', 'chiller proven on', (c) => c.kw > 0);
  p.multi('PLANT/CH-1/STAGE', ['Off', 'Low', 'High'], 'chiller stage', (c) => (c.kw > 100 ? 2 : c.kw > 0 ? 1 : 0));
  return reg;
}

test('time: epoch is a Monday, ISO round trip', () => {
  assert.equal(T.isoOf(0), '2029-01-01T00:00:00');
  assert.equal(new Date(T.EPOCH_MS).getUTCDay(), 1);
  assert.equal(T.isoOf(60 * 8760 - 60), '2029-12-31T23:00:00');
  assert.equal(T.isoOf(90, ' '), '2029-01-01 01:30:00');
  assert.equal(T.minOfIso('2029-01-02T06:30:00'), 1440 + 390);
  assert.equal(T.minOfIso('2029-01-02 06:30'), 1440 + 390);
  assert.ok(Number.isNaN(T.minOfIso('nonsense')));
  assert.equal(T.labelOf(0), 'Mon Jan 1 00:00');
  assert.equal(T.labelOf(1440 * 6 + 60), 'Sun Jan 7 01:00');
});

test('registry: ids validated, search, tree, one-liners', () => {
  const reg = demoRegistry();
  assert.equal(reg.size, 5);
  assert.throws(() => reg.add({ id: 'bad id', unit: 'kW' }), /must look like/);
  assert.throws(() => reg.add({ id: 'ONLY', unit: 'kW' }), /must look like/);
  assert.throws(() => reg.add({ id: 'A/b', unit: 'kW' }), /must look like/);
  assert.throws(() => reg.add({ id: 'A/B', kind: 'analog' }), /needs a unit/);
  assert.throws(() => reg.add({ id: 'A/B', kind: 'multistate' }), /needs states/);
  assert.throws(() => reg.add({ id: 'A/B', unit: 'kW', ipUnit: 'furlong' }), /no conversion/);
  assert.throws(() => reg.add({ id: 'CAMPUS/WEATHER/OAT', unit: 'degC' }), /already registered/);
  assert.deepEqual(reg.search('outdoor humidity').map((d) => d.id), ['CAMPUS/WEATHER/RH']);
  assert.equal(reg.search('chiller').length, 3);
  assert.equal(reg.search('').length, 5);
  assert.equal(reg.tree().PLANT['CH-1'].KW.unit, 'kW');
  assert.equal(reg.get('PLANT/CH-1/RUN').kind, 'binary');
  assert.equal(reg.get('PLANT/CH-1/KW').source, 'chiller');
  assert.equal(reg.get('CAMPUS/WEATHER/OAT').name, 'WEATHER OAT');
});

test('units: IP conversions and ip overrides', () => {
  const reg = demoRegistry();
  const oat = reg.get('CAMPUS/WEATHER/OAT'), kw = reg.get('PLANT/CH-1/KW'), run = reg.get('PLANT/CH-1/RUN');
  assert.equal(T.unitOf(oat, 'SI'), 'degC');
  assert.equal(T.unitOf(oat, 'IP'), 'degF');
  near(T.convert(oat, 100, 'IP'), 212, 1e-9);
  near(T.convert(oat, -40, 'IP'), -40, 1e-9);
  assert.equal(T.unitOf(kw, 'IP'), 'ton');
  near(T.convert(kw, 3.516853, 'IP'), 1, 1e-9);
  assert.equal(T.unitOf(run, 'IP'), 'on/off'); // binary never converts
  assert.equal(T.convert(run, 1, 'IP'), 1);
  assert.ok(Number.isNaN(T.convert(oat, NaN, 'IP')));
  // a delta temperature scales by 1.8 with no 32 offset
  assert.equal(T.CONV['ddegC>ddegF'](10), 18);
});

test('recorder: reads every point each step, booleans become 0/1, a failing read becomes NaN', () => {
  const reg = demoRegistry();
  reg.add({ id: 'TEST/BROKEN/X', unit: 'kW', read: () => { throw new Error('boom'); } });
  const rec = T.createRecorder(reg);
  rec.sample(0, { t: 1, rh: 50, kw: 0 });
  rec.sample(60, { t: 2, rh: 60, kw: 150 });
  const s = rec.store;
  assert.equal(s.n, 2);
  assert.deepEqual([...s.col('CAMPUS/WEATHER/OAT')], [1, 2]);
  assert.deepEqual([...s.col('PLANT/CH-1/RUN')], [0, 1]);
  assert.deepEqual([...s.col('PLANT/CH-1/STAGE')], [0, 2]);
  assert.ok(Number.isNaN(s.col('TEST/BROKEN/X')[0]));
});

test('store: grows, backfills late points with NaN, overwrites equal time, refuses going back, dump/load', () => {
  const s = T.createStore();
  for (let i = 0; i < 3000; i++) s.append(i, { A: i });
  assert.equal(s.n, 3000);
  s.append(3000, { A: 1, B: 7 });
  assert.ok(Number.isNaN(s.col('B')[0]));
  assert.equal(s.col('B')[3000], 7);
  s.append(3000, { B: 8 }); // same time: same row
  assert.equal(s.n, 3001);
  assert.equal(s.col('B')[3000], 8);
  assert.equal(s.col('A')[3000], 1);
  assert.throws(() => s.append(10, { A: 1 }), /backwards/);
  assert.throws(() => s.append(NaN, { A: 1 }), /finite/);
  const d = s.dump();
  const s2 = T.createStore();
  s2.load(d);
  assert.equal(s2.n, 3001);
  assert.equal(s2.col('B')[3000], 8);
  assert.ok(Number.isNaN(s2.col('B')[5]));
});

function minuteStore() {
  const s = T.createStore();
  // 3 hours at 1-minute steps: value = minute index, flag on for minutes 30-89, state = hour index
  for (let m = 0; m < 180; m++) s.append(m, { V: m, F: m >= 30 && m < 90 ? 1 : 0, S: Math.floor(m / 60) });
  return s;
}

test('resample: avg / min / max / last / first are exact on a known ramp', () => {
  const s = minuteStore();
  const H = (agg) => T.resample(s, ['V'], { intervalMin: 60, agg }).cols.V;
  assert.deepEqual([...T.resample(s, ['V'], { intervalMin: 60 }).times], [0, 60, 120]);
  assert.deepEqual([...H('avg')], [29.5, 89.5, 149.5]);
  assert.deepEqual([...H('min')], [0, 60, 120]);
  assert.deepEqual([...H('max')], [59, 119, 179]);
  assert.deepEqual([...H('last')], [59, 119, 179]);
  assert.deepEqual([...H('first')], [0, 60, 120]);
  assert.deepEqual([...T.resample(s, ['V'], { intervalMin: 15, agg: 'avg' }).cols.V].slice(0, 3), [7, 22, 37]);
  assert.equal(T.resample(s, ['V'], { intervalMin: 5 }).times.length, 36);
  assert.throws(() => T.resample(s, ['V'], { intervalMin: 60, agg: 'median' }), /unknown aggregation/);
});

test('resample: auto picks avg for analog, last for binary/multistate; binary avg is the on-fraction', () => {
  const reg = T.createRegistry();
  reg.add({ id: 'T/X/V', unit: 'kW' });
  reg.add({ id: 'T/X/F', kind: 'binary' });
  reg.add({ id: 'T/X/S', kind: 'multistate', states: ['a', 'b', 'c'] });
  const s = T.createStore();
  for (let m = 0; m < 180; m++) s.append(m, { 'T/X/V': m, 'T/X/F': m >= 30 && m < 90 ? 1 : 0, 'T/X/S': Math.floor(m / 60) });
  const r = T.resample(s, ['T/X/V', 'T/X/F', 'T/X/S'], { intervalMin: 60, registry: reg });
  assert.deepEqual([...r.cols['T/X/V']], [29.5, 89.5, 149.5]);
  assert.deepEqual([...r.cols['T/X/F']], [1, 0, 0]); // last sample of each hour (minute 59 is on)
  assert.deepEqual([...r.cols['T/X/S']], [0, 1, 2]);
  const duty = T.resample(s, ['T/X/F'], { intervalMin: 60, agg: 'avg' }).cols['T/X/F'];
  assert.deepEqual([...duty], [0.5, 0.5, 0]);
  const any = T.resample(s, ['T/X/F'], { intervalMin: 60, agg: 'max' }).cols['T/X/F'];
  assert.deepEqual([...any], [1, 1, 0]);
  const mix = T.resample(s, ['T/X/V', 'T/X/F'], { intervalMin: 60, agg: { 'T/X/V': 'max', 'T/X/F': 'avg' } });
  assert.deepEqual([...mix.cols['T/X/V']], [59, 119, 179]);
  assert.deepEqual([...mix.cols['T/X/F']], [0.5, 0.5, 0]);
});

test('resample: NaN samples are skipped, empty buckets stay NaN, ranges are [from, to), daily buckets align to midnight', () => {
  const s = T.createStore();
  s.append(0, { A: 1 }); s.append(60, { A: NaN }); s.append(180, { A: 5 }); s.append(1440 + 60, { A: 9 });
  const h = T.resample(s, ['A'], { intervalMin: 60 });
  assert.equal(h.times.length, 26);
  assert.equal(h.cols.A[0], 1);
  assert.ok(Number.isNaN(h.cols.A[1]) && Number.isNaN(h.cols.A[2]));
  assert.equal(h.cols.A[3], 5);
  const d = T.resample(s, ['A'], { intervalMin: 1440 });
  assert.deepEqual([...d.times], [0, 1440]);
  assert.deepEqual([...d.cols.A], [3, 9]); // mean of 1 and 5 (NaN skipped)
  const part = T.resample(s, ['A'], { intervalMin: 0, from: 60, to: 1440 + 60 });
  assert.deepEqual([...part.times], [60, 180]);
  assert.equal(T.resample(s, ['A'], { intervalMin: 60, from: 5000 }).times.length, 0);
  const missing = T.resample(s, ['NOPE'], { intervalMin: 60 });
  assert.ok(Number.isNaN(missing.cols.NOPE[0]));
});

test('resample: a year of hourly samples rolls to 365 exact daily means', () => {
  const s = T.createStore();
  for (let h = 0; h < 8760; h++) s.append(h * 60, { A: Math.floor(h / 24) }); // each day constant = day index
  const d = T.resample(s, ['A'], { intervalMin: 1440 });
  assert.equal(d.times.length, 365);
  assert.ok([...d.cols.A].every((v, i) => v === i));
});

test('stats: min / max / mean / count', () => {
  const s = minuteStore();
  const st = T.stats(s, 'V', 0, 60);
  assert.deepEqual([st.min, st.max, st.mean, st.count], [0, 59, 29.5, 60]);
  assert.equal(T.stats(s, 'NOPE'), null);
  assert.equal(T.stats(s, 'V', 9999).count, 0);
});

test('CSV: RFC 4180 quoting, CRLF, embedded newline and quotes, BOM', () => {
  const rows = [['a', 'b,c', 'say "hi"', 'two\nlines', ' pad ', ''], ['1', '2', '3', '4', '5', '6']];
  const text = T.writeCSV(rows);
  assert.ok(text.endsWith('\r\n'));
  assert.equal(text.split('\r\n')[0], 'a,"b,c","say ""hi""","two\nlines"," pad ",');
  assert.deepEqual(T.parseCSV(text), rows);
  assert.deepEqual(T.parseCSV('\ufeffx,y\n1,2'), [['x', 'y'], ['1', '2']]); // BOM, LF, no final newline
  assert.deepEqual(T.parseCSV('"a""b",c\r\n'), [['a"b', 'c']]);
  assert.deepEqual(T.parseCSV('a,b\r\n\r\n'), [['a', 'b'], ['']]);
  assert.deepEqual(T.parseCSV(''), []);
});

test('CSV: trend table round trip, SI and IP, units in the header, blanks for missing', () => {
  const reg = demoRegistry();
  const rec = T.createRecorder(reg);
  for (let h = 0; h < 48; h++) rec.sample(h * 60, { t: -5 + 0.37 * h, rh: 40 + (h % 7) * 3.3, kw: h % 5 === 0 ? 0 : 20 + h * 3.1 });
  rec.store.append(48 * 60, { 'CAMPUS/WEATHER/OAT': NaN }); // a gap row
  const ids = ['CAMPUS/WEATHER/OAT', 'CAMPUS/WEATHER/RH', 'PLANT/CH-1/KW', 'PLANT/CH-1/RUN', 'PLANT/CH-1/STAGE'];
  const table = T.resample(rec.store, ids, { intervalMin: 60, registry: reg });
  for (const sys of ['SI', 'IP']) {
    const text = T.toCSV(table, ids, { registry: reg, units: sys });
    const lines = text.split('\r\n');
    assert.equal(lines[0], sys === 'SI'
      ? 'Timestamp,CAMPUS/WEATHER/OAT [degC],CAMPUS/WEATHER/RH [%],PLANT/CH-1/KW [kW],PLANT/CH-1/RUN [on/off],PLANT/CH-1/STAGE [state]'
      : 'Timestamp,CAMPUS/WEATHER/OAT [degF],CAMPUS/WEATHER/RH [%],PLANT/CH-1/KW [ton],PLANT/CH-1/RUN [on/off],PLANT/CH-1/STAGE [state]');
    assert.ok(lines[1].startsWith('2029-01-01T00:00:00,'));
    const back = T.parseTrendCSV(text);
    assert.deepEqual(back.ids, ids);
    assert.equal(back.times.length, table.times.length);
    back.times.forEach((t, i) => assert.equal(t, table.times[i]));
    ids.forEach((id, k) => {
      const d = reg.get(id);
      assert.equal(back.units[k], T.unitOf(d, sys));
      table.cols[id].forEach((v, i) => {
        const want = T.convert(d, v, sys), got = back.cols[id][i];
        if (Number.isNaN(want)) assert.ok(Number.isNaN(got), `${id}[${i}] should be blank`);
        else near(got, want, Math.abs(want) * 1e-6 + 1e-9, `${id}[${i}]`);
      });
    });
  }
  const last = T.toCSV(table, ids, { registry: reg }).trim().split('\r\n').pop();
  assert.ok(last.startsWith('2029-01-03T00:00:00,,')); // the gap row: empty cells, not "NaN"
  assert.ok(!T.toCSV(table, ids, { registry: reg }).includes('NaN'));
});

test('CSV: friendly names and the Excel time form; a name with a comma is quoted and still parses', () => {
  const reg = T.createRegistry();
  reg.add({ id: 'A/B/C', unit: 'kW', name: 'Boiler, main "north"' });
  const s = T.createStore();
  s.append(0, { 'A/B/C': 1.5 });
  const table = T.resample(s, ['A/B/C'], { intervalMin: 0 });
  const text = T.toCSV(table, ['A/B/C'], { registry: reg, header: 'name', timeFormat: 'excel' });
  assert.equal(text.split('\r\n')[0], 'Timestamp,"Boiler, main ""north"" [kW]"');
  assert.ok(text.split('\r\n')[1].startsWith('2029-01-01 00:00:00,'));
  const back = T.parseTrendCSV(text);
  assert.deepEqual(back.ids, ['Boiler, main "north"']);
  assert.equal(back.cols['Boiler, main "north"'][0], 1.5);
  assert.throws(() => T.parseTrendCSV('Stamp,x [kW]\r\n'), /Timestamp/);
  assert.throws(() => T.parseTrendCSV('Timestamp,x\r\n'), /\[unit\]/);
});

test('number format: 7 significant digits, no float noise', () => {
  assert.equal(T.fmtNum(0.1 + 0.2), '0.3');
  assert.equal(T.fmtNum(1234.56789123), '1234.568');
  assert.equal(T.fmtNum(NaN), '');
  assert.equal(T.fmtNum(-0), '0');
});

test('fileName', () => {
  assert.equal(T.fileName(0, 7 * 1440, 60, 'IP'), 'trend_2029-01-01_to_2029-01-08_hourly_IP.csv');
  assert.equal(T.fileName(0, 1440, 0, 'SI'), 'trend_2029-01-01_to_2029-01-02_raw_SI.csv');
});

test('psychrometrics match ASHRAE table values (sea level)', () => {
  const P = T.psychro;
  near(P.satPa(20), 2339.2, 3, 'sat 20 C'); // ASHRAE: 2.3392 kPa
  near(P.satPa(0), 611.2, 1.5, 'sat 0 C');
  near(P.satPa(-10), 259.9, 1.5, 'sat -10 C over ice'); // 0.2599 kPa
  near(P.dewPoint(20, 0.5), 9.27, 0.05, 'dew point 20 C 50 %');
  near(P.wFromRH(20, 0.5), 0.00726, 0.00003, 'w 20 C 50 %');
  near(P.enthalpy(20, P.wFromRH(20, 0.5)), 38.5, 0.15, 'h 20 C 50 %');
  near(P.wetBulb(20, 0.5), 13.9, 0.15, 'wet bulb 20 C 50 %'); // ASHRAE chart ~13.8-13.9
  near(P.wetBulb(30, 1), 30, 0.01, 'saturated: wet bulb = dry bulb');
  near(P.dewPoint(30, 1), 30, 0.01, 'saturated: dew point = dry bulb');
  assert.ok(P.wetBulb(-5, 0.6) <= -5);
  assert.ok(P.dewPoint(-5, 0.6) < -5);
});
