/* why-app.js: the Why screen's six lessons. All numbers come from the engines (pump, boiler, chiller, campus, signature);
 * this file only draws and wires. The engines work in SI; every temperature goes through units.js (the site-wide switch,
 * polish r5 2026-12-19), so the screen reads in °F or °C. State is kept in SI; sliders are written in IP and shown through
 * Units.slider. kW of electricity and kWh on the meters stay kW/kWh in both. No Units.onChange: a switch reloads the page.
 * Everything is invented. */
(function () {
  'use strict';
  const E = window.Engine, XY = window.XYChart, U = window.Units;
  const $ = (id) => document.getElementById(id);
  const C = (f) => (f - 32) / 1.8; // a temperature WRITTEN in °F in this file (a standard's words, a design choice) to °C
  const IP = U.mode() === 'IP';
  const tv = (c) => U.v('T', c), tS = U.sym('T'); // °C -> shown number, symbol
  const tq = (c, d) => U.q('T', c, d == null ? 0 : d);
  const TD = IP ? 0 : 1; // digits for a slider-set temperature (SI sliders step by 0.5)
  const tslider = (ipMin, ipMax, ipStep) => U.slider('T', ipMin, ipMax, ipStep);
  const axis = (sl) => { const xs = []; for (let k = 0; sl.min + k * sl.step <= sl.max + 1e-9; k++) xs.push(+(sl.min + k * sl.step).toFixed(6)); return xs; };
  const nearest = (xs, x) => xs.reduce((b, v, k) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? k : b), 0);
  const fx = (v, d) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const pct = (v, d) => fx(100 * v, d == null ? 0 : d) + ' %';

  // a labelled slider; onInput(value) on every move
  function slider(host, label, min, max, step, value, fmt, onInput) {
    const lab = document.createElement('label');
    const inp = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
    const out = document.createElement('output');
    lab.append(label + ' ', inp, out);
    $(host).appendChild(lab);
    const set = () => { out.textContent = fmt(+inp.value); onInput(+inp.value); };
    out.textContent = fmt(+inp.value);
    inp.addEventListener('input', set);
    inp.setAttribute('aria-label', label);
    return { inp, out, set, get: () => +inp.value };
  }
  function select(host, label, opts, value, onChange) {
    const lab = document.createElement('label');
    const s = document.createElement('select');
    for (const [v, t] of opts) s.append(Object.assign(document.createElement('option'), { value: v, textContent: t }));
    s.value = value;
    lab.append(label + ' ', s);
    $(host).appendChild(lab);
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }
  const charts = {};
  function chart(id, spec) { if (charts[id]) charts[id].update(spec); else charts[id] = XY.make($(id), spec); }
  const say = (id, html) => { $(id).innerHTML = html; }; // only our own numbers and words go in here

  // ---------- lesson 1: pump power vs the cube law ----------
  const P = E.pump;
  const s1 = { f: 0.35, q: 0.5 };
  function draw1() {
    const sw = P.sweep({ dpFloorFrac: s1.f });
    const i = sw.x.reduce((b, x, k) => (Math.abs(x - s1.q) < Math.abs(sw.x[b] - s1.q) ? k : b), 0);
    chart('g1', { title: 'Pump power vs flow', note: 'share of design', x: sw.x.map((v) => 100 * v), xLabel: 'flow, % of design',
      series: [
        { name: 'cube law', color: '--s4', data: sw.cube.map((v) => 100 * v), dash: true },
        { name: 'with the pressure setpoint', color: '--s1', data: sw.floor.map((v) => 100 * v), dot: i },
        { name: '+ real pump, motor, drive', color: '--s8', data: sw.wire.map((v) => 100 * v), dot: i },
      ], marks: [{ x: 100 * s1.q, label: 'you are here', color: '--ink2', dash: true }],
      yMin: 0, vFmt: (v) => fx(v, 1) + ' %', hxFmt: (x) => fx(x, 0) + ' % flow', height: 260 });
    const q = s1.q, cube = q * q * q, flo = P.point(q, { dpFloorFrac: s1.f, curves: false }).wireFrac, real = P.point(q, { dpFloorFrac: s1.f }).wireFrac;
    say('a1', `At <b>${pct(q)}</b> flow the cube law says <b>${pct(cube, 1)}</b> of design power. With the pressure setpoint holding
      ${pct(s1.f)} of the head, the system curve gives <b>${pct(flo, 1)}</b>; with the pump sliding off its best point and the motor and drive
      losses, <b>${pct(real, 1)}</b>. ${s1.f === 0 ? 'With no setpoint the first two agree: the cube law holds.' : `That is ${fx(real / cube, 1)}× what the cube law promised.`}`);
  }
  slider('c1', 'Pressure held at no flow', 0, 0.6, 0.05, s1.f, (v) => pct(v) + ' of head', (v) => { s1.f = v; draw1(); });
  slider('c1', 'Flow', 0.1, 1, 0.05, s1.q, (v) => pct(v), (v) => { s1.q = v; draw1(); });

  // ---------- lesson 2: efficiencies along the curve ----------
  const s2 = { f: 0.35 };
  function draw2() {
    const sw = P.sweep({ dpFloorFrac: s2.f }), x = sw.x.map((v) => 100 * v);
    chart('g2a', { title: 'Efficiency vs flow', x, xLabel: 'flow, % of design', yMin: 0, yMax: 100,
      series: [
        { name: 'pump', color: '--s1', data: sw.pts.map((r) => 100 * r.etaPump) },
        { name: 'motor', color: '--s3', data: sw.pts.map((r) => 100 * r.etaMotor) },
        { name: 'drive', color: '--s4', data: sw.pts.map((r) => 100 * r.etaVfd) },
        { name: 'wire to water', color: '--s8', data: sw.pts.map((r) => 100 * r.etaWire), width: 3 },
      ], vFmt: (v) => fx(v, 1) + ' %', hxFmt: (v) => fx(v, 0) + ' % flow', height: 240, group: 'l2' });
    chart('g2b', { title: 'Where the pump runs on its curve', note: 'flow ÷ (speed × design flow); 100 = best point', x,
      xLabel: 'flow, % of design', series: [
        { name: 'speed', color: '--s7', data: sw.pts.map((r) => 100 * r.n) },
        { name: 'flow vs best point', color: '--s2', data: sw.pts.map((r) => (r.n > 0 ? 100 * r.q / r.n : NaN)) },
      ], hlines: [{ y: 100, label: 'best point', color: '--ink2' }], yMin: 0, vFmt: (v) => fx(v, 0) + ' %', hxFmt: (v) => fx(v, 0) + ' % flow', height: 240, group: 'l2' });
    const h = P.point(0.5, { dpFloorFrac: s2.f }), d = P.point(1, { dpFloorFrac: s2.f });
    say('a2', `At design the chain is <b>${pct(d.etaWire)}</b> wire to water (pump ${pct(d.etaPump)} × motor ${pct(d.etaMotor)} × drive ${pct(d.etaVfd)}).
      At half flow the pump runs at <b>${pct(h.n)}</b> speed and <b>${pct(h.q / h.n)}</b> of its best-point flow: pump ${pct(h.etaPump)},
      motor ${pct(h.etaMotor)}, drive ${pct(h.etaVfd)}, so <b>${pct(h.etaWire)}</b> wire to water. ${s2.f === 0 ? 'With no setpoint the pump stays at its best point; only the motor and drive lose ground.' : ''}`);
  }
  slider('c2', 'Pressure held at no flow', 0, 0.6, 0.05, s2.f, (v) => pct(v) + ' of head', (v) => { s2.f = v; draw2(); });

  // ---------- lesson 3: the condensing knee ----------
  const B = E.boiler, bs = B.spec('condensing');
  const s3 = { fire: 0.5, retC: C(140) };
  const sl3 = tslider(70, 180, 1);
  function draw3() {
    const xs = axis(sl3);
    const pts = xs.map((x) => B.combustionEff(bs, s3.fire, U.back('T', x)));
    const ce = B.combustionEff(bs, s3.fire, s3.retC);
    const knee = tv(ce.comb.dewPointC - ce.op.approachK), rated = B.ratedPoint(bs).efficiency;
    const i = nearest(xs, tv(s3.retC));
    chart('g3', { title: 'Condensing boiler efficiency vs return water', note: `at ${pct(s3.fire)} firing`, x: xs, xLabel: `water entering the boiler, ${tS}`,
      series: [{ name: 'efficiency (HHV)', color: '--s2', data: pts.map((r) => 100 * r.eff), dot: i, width: 3 }],
      marks: [{ x: knee, label: `flue reaches its dew point (${tq(ce.comb.dewPointC)})`, color: '--s7', dash: true },
        IP ? { x: 80, label: 'rating test: 80 °F in', color: '--ink2', dash: true } : { x: tv(C(80)), label: `rating test: 80 °F (${tq(C(80), 1)}) in`, color: '--ink2', dash: true }],
      hlines: [{ y: 100 * rated, label: `rated ${pct(rated, 1)}`, color: '--ink2' }],
      vFmt: (v) => fx(v, 1) + ' %', hxFmt: (x) => fx(x, TD) + ` ${tS} return`, height: 260 });
    say('a3', `Return water at <b>${tq(s3.retC, TD)}</b>: the flue leaves at ${tq(ce.op.flueC)} against a dew point of
      ${tq(ce.comb.dewPointC)}, so <b>${ce.condensedFrac > 0 ? pct(ce.condensedFrac) + ' of the vapour condenses' : 'nothing condenses'}</b>
      and the boiler makes <b>${pct(ce.eff, 1)}</b> (before jacket losses). The rating says ${pct(rated, 1)}: that is
      ${fx(100 * (rated - ce.eff), 1)} points ${rated > ce.eff ? 'more than' : 'less than'} this return gets.`);
  }
  const r3 = slider('c3', 'Return water', sl3.min, sl3.max, sl3.step, sl3.ui(s3.retC), (v) => fx(v, TD) + ' ' + tS, (v) => { s3.retC = sl3.back(v); draw3(); });
  s3.retC = sl3.back(r3.get()); // the slider snaps to its step; the answer reads what the slider shows
  slider('c3', 'Firing rate', 0.1, 1, 0.05, s3.fire, (v) => pct(v), (v) => { s3.fire = v; draw3(); });

  // ---------- lesson 4: emitters and the reset line ----------
  const s4 = { oatC: C(20) };
  const dOat = C(0), bal = C(60);
  const sl4 = tslider(-10, 65, 1);
  function draw4() {
    const xs = axis(sl4);
    const R = B.EMITTERS.radiator, Uf = B.EMITTERS.underfloor;
    const r = xs.map((x) => B.emitterReset(R, U.back('T', x), dOat, bal)), u = xs.map((x) => B.emitterReset(Uf, U.back('T', x), dOat, bal));
    const i = nearest(xs, tv(s4.oatC));
    chart('g4a', { title: 'The water each emitter needs', note: 'reset line, constant flow', x: xs, xLabel: `outdoor air, ${tS}`,
      series: [
        { name: 'radiators supply', color: '--s8', data: r.map((p) => tv(p.supplyC)), dot: i },
        { name: 'radiators return', color: '--s8', data: r.map((p) => tv(p.returnC)), dash: true },
        { name: 'floor supply', color: '--s1', data: u.map((p) => tv(p.supplyC)), dot: i },
        { name: 'floor return', color: '--s1', data: u.map((p) => tv(p.returnC)), dash: true },
      ], hlines: [{ y: IP ? 130 : tv(C(130)), label: `flue dew point ~${tq(C(130))}`, color: '--s7' }],
      vFmt: (v) => fx(v, 0) + ' ' + tS, hxFmt: (x) => fx(x, TD) + ` ${tS} outdoors`, height: 260, group: 'l4' });
    const eff = (p) => 100 * B.combustionEff(bs, 0.5, p.returnC).eff;
    chart('g4b', { title: 'Condensing boiler efficiency on each line', note: 'half fire, lesson 3', x: xs, xLabel: `outdoor air, ${tS}`,
      series: [{ name: 'radiators', color: '--s8', data: r.map(eff), dot: i }, { name: 'radiant floor', color: '--s1', data: u.map(eff), dot: i }],
      vFmt: (v) => fx(v, 1) + ' %', hxFmt: (x) => fx(x, TD) + ` ${tS} outdoors`, height: 260, group: 'l4' });
    const a = B.emitterReset(R, s4.oatC, dOat, bal), b = B.emitterReset(Uf, s4.oatC, dOat, bal);
    say('a4', `At <b>${tq(s4.oatC, TD)}</b> outdoors the buildings need ${pct(a.loadFrac)} of their design heat. Radiators want
      <b>${tq(a.supplyC)}</b> supply and send back ${tq(a.returnC)} (boiler ${fx(eff(a), 1)} %); the floor wants
      <b>${tq(b.supplyC)}</b> and sends back ${tq(b.returnC)} (boiler ${fx(eff(b), 1)} %). Exponents: radiators n = ${R.n}, floor n = ${Uf.n}.`);
  }
  const r4 = slider('c4', 'Outdoor air', sl4.min, sl4.max, sl4.step, sl4.ui(s4.oatC), (v) => fx(v, TD) + ' ' + tS, (v) => { s4.oatC = sl4.back(v); draw4(); });
  s4.oatC = sl4.back(r4.get());

  // ---------- lesson 5: energy signature (needs a campus year) ----------
  const S = E.signature;
  const s5 = { baseC: C(52), waste: 0, kind: 'gas' };
  const sl5 = tslider(20, 70, 1);
  const kday = IP ? '°F' : 'K'; // a degree-day: °C·day in the engine, °F·day in IP, K·day in SI
  let days = null;
  function draw5() {
    if (!days) return;
    const extra = s5.kind === 'gas' ? { gasKW: s5.waste } : { elecKW: s5.waste };
    const sg = S.signature(days, s5.baseC, extra), ms = sg.months;
    const per = (k) => ms.map((m) => m[k] / m.days);
    const hdd = per('hdd').map((v) => U.v('dT', v)), gas = per('gasKWh'); // °C·day → shown degree-days
    const g = sg.gas, lo = 0, hi = Math.max(...hdd);
    chart('g5a', { title: 'Gas per day vs heating degree-days per day', note: 'each dot is a month', x: hdd,
      xLabel: IP ? `HDD per day (base ${fx(tv(s5.baseC), 0)} °F)` : `HDD per day, K·day (base ${tq(s5.baseC, TD)})`,
      series: [{ name: 'month', color: '--s2', data: gas, points: true },
        { name: 'fitted line', color: '--ink2', x: [lo, hi], data: [g.a, g.a + g.b * U.back('dT', hi)] }],
      yMin: 0, vFmt: (v) => fx(v, 0) + ' kWh/day', hxFmt: (x) => fx(x, 1) + (IP ? ' HDD/day' : ' K·day/day'), height: 250 });
    const e = sg.elec;
    const tMean = monthMeans.map(tv);
    const order = tMean.map((t, k) => k).sort((a, b) => tMean[a] - tMean[b]);
    const elecFit = ms.map((m) => e.a + e.bH * m.hdd / m.days + e.bC * m.cdd / m.days);
    chart('g5b', { title: 'Electricity per day vs the month\u2019s mean outdoor air', note: 'heat pumps in winter, chillers in summer',
      x: tMean, xLabel: `month mean outdoor air, ${tS}`,
      series: [{ name: 'month', color: '--s1', data: per('elecKWh'), points: true },
        { name: 'two-slope fit', color: '--ink2', x: order.map((k) => tMean[k]), data: order.map((k) => elecFit[k]) }],
      marks: [{ x: tv(s5.baseC), label: 'base temperature', color: '--s7', dash: true }],
      vFmt: (v) => fx(v, 0) + ' kWh/day', hxFmt: (x) => fx(x, TD) + ' ' + tS, height: 250 });
    chart('g5c', { title: 'How well a straight line fits, vs the base temperature', note: 'R², 1 = perfect', x: scan.gas.rows.map((r) => tv(r.baseC)),
      xLabel: `base temperature, ${tS}`, series: [{ name: 'gas', color: '--s2', data: scan.gas.rows.map((r) => r.r2) },
        { name: 'electricity', color: '--s1', data: scan.elec.rows.map((r) => r.r2) }],
      marks: [{ x: tv(s5.baseC), label: 'your base', color: '--s7', dash: true }, { x: tv(scan.elec.best.baseC), label: 'best for electricity', color: '--s1' }],
      yMax: 1, vFmt: (v) => fx(v, 3), hxFmt: (x) => fx(x, 1) + ' ' + tS, height: 200 });
    const perDeg = U.v('dT', 1); // shown degrees in one K: kWh per °C·day ÷ this = kWh per shown degree-day
    say('a5', `Gas: <b>${fx(g.a, 0)} kWh/day</b> whatever the weather, plus <b>${fx(g.b / perDeg, 0)} kWh</b> per ${kday}-day (R² ${fx(g.r2, 3)}).
      Electricity: <b>${fx(e.a, 0)} kWh/day</b> baseload, ${fx(e.bH / perDeg, 0)} kWh per heating ${kday}-day, ${fx(e.bC / perDeg, 0)} kWh per cooling ${kday}-day
      (R² ${fx(e.r2, 3)}). ${s5.waste > 0 ? `The ${fx(s5.waste, 0)} kW of waste adds ${fx(24 * s5.waste, 0)} kWh to every day: it shows up in the baseload, not the slope.` : ''}
      The electric line fits best at a base of <b>${tq(scan.elec.best.baseC)}</b>, near the buildings' balance point; gas fits best
      at <b>${tq(scan.gas.best.baseC)}</b>, where the heat pumps run out and the boilers start.
      ${g.a < 0 ? 'A baseload below zero cannot be real: it means this base temperature is too warm for the gas meter. Slide it down and watch the gas line straighten.' : ''}`);
  }
  let monthMeans = [], scan = null;
  const r5 = slider('c5', 'Base temperature', sl5.min, sl5.max, sl5.step, sl5.ui(s5.baseC), (v) => fx(v, TD) + ' ' + tS, (v) => { s5.baseC = sl5.back(v); draw5(); });
  s5.baseC = sl5.back(r5.get());
  slider('c5', 'Waste, always on', 0, 60, 5, s5.waste, (v) => fx(v, 0) + ' kW', (v) => { s5.waste = v; draw5(); });
  select('c5', 'Waste on the', [['gas', 'gas meter (a boiler kept hot)'], ['elec', 'electric meter (a pump that never stops)']], s5.kind, (v) => { s5.kind = v; draw5(); });
  function runYear() {
    const camp = E.campus, W = E.weather;
    const cp = camp.build({ ahu: false }), y = W.year();
    days = S.daysFromHours(camp.run(cp, y, { warm: y.slice(-24 * 14) }).hours);
    const sums = new Array(12).fill(0), n = new Array(12).fill(0);
    days.forEach((d, i) => { const m = S.monthOfDay(i % 365); sums[m] += d.oatC; n[m]++; });
    monthMeans = sums.map((s, m) => s / n[m]);
    scan = { gas: S.baseScan(days, C(-5), C(72), 0.5), elec: S.baseScan(days, C(-5), C(72), 0.5, 'elec') };
    draw5();
  }

  // ---------- lesson 6: condenser water trade-off ----------
  const Ch = E.chiller;
  // exK: extra chiller power per K of condenser water (what the engine takes); the slider shows it per °F (IP) or per K (SI)
  const s6 = { wbC: C(65), load: 0.6, exK: 0 };
  const sl6 = tslider(40, 78, 1), dPer = IP ? '°F' : 'K';
  const exShown = (k) => k / U.v('dT', 1); // per K -> per shown degree
  function draw6() {
    const cfg = { twbC: s6.wbC, tdbC: s6.wbC + 12 / 1.8, loadTons: s6.load * Ch.DEFAULTS.count * Ch.DEFAULTS.tonsEach }; // dry bulb 12 °F over the wet bulb
    const o = Ch.cwOptimum(cfg, s6.exK);
    const ok = o.rs.filter((r) => r.reach), x = ok.map((r) => tv(r.sp));
    chart('g6a', { title: 'Chiller + tower fans vs condenser water', note: `${U.q('cool', cfg.loadTons * 3.516853, 0)}, wet bulb ${tq(s6.wbC, TD)}`, x, xLabel: `condenser water setpoint, ${tS}`,
      series: [
        { name: 'chillers', color: '--s1', data: ok.map((r) => r.chillerKW) },
        { name: 'tower fans', color: '--s3', data: ok.map((r) => r.fanKW) },
        { name: 'total', color: '--s8', data: ok.map((r) => r.sumKW), width: 3 },
      ], marks: [{ x: tv(o.best.sp), label: 'cheapest', color: '--s8' }, { x: tv(o.reset.sp), label: 'wet bulb + approach rule', color: '--ink2', dash: true }],
      yMin: 0, vFmt: (v) => fx(v, 1) + ' kW', hxFmt: (v) => fx(v, 1) + ' ' + tS, height: 260 });
    const by = Ch.cwOptimumByLoad({ twbC: cfg.twbC, tdbC: cfg.tdbC }, [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], s6.exK);
    chart('g6b', { title: 'The cheapest condenser water at each load', note: 'against the rule', x: by.map((r) => 100 * r.frac), xLabel: 'plant load, %',
      series: [{ name: 'cheapest', color: '--s8', data: by.map((r) => tv(r.best.sp)) }, { name: 'rule', color: '--ink2', data: by.map((r) => tv(r.reset.sp)), dash: true }],
      vFmt: (v) => fx(v, 1) + ' ' + tS, hxFmt: (v) => fx(v, 0) + ' % load', height: 260 });
    const save = o.reset.sumKW - o.best.sumKW;
    say('a6', `Wet bulb <b>${tq(s6.wbC, TD)}</b>, plant at <b>${pct(s6.load)}</b>. The rule aims at <b>${tq(o.reset.sp, 1)}</b>
      (chillers ${fx(o.reset.chillerKW, 0)} kW + fans ${fx(o.reset.fanKW, 1)} kW = ${fx(o.reset.sumKW, 0)} kW). The cheapest is <b>${tq(o.best.sp, 1)}</b>
      (${fx(o.best.chillerKW, 0)} + ${fx(o.best.fanKW, 1)} = ${fx(o.best.sumKW, 0)} kW): <b>${fx(save, 1)} kW</b> less
      (${pct(save / Math.max(1e-9, o.reset.sumKW), 1)}). ${s6.exK > 0 ? `With the chiller caring ${fx(exShown(s6.exK) * 100, 1)} % more per ${dPer}, colder water pays off sooner.` : 'With the 90.1 curves as they are, the chillers barely notice a few degrees, so the fans win.'}`);
  }
  const r6 = slider('c6', 'Wet bulb', sl6.min, sl6.max, sl6.step, sl6.ui(s6.wbC), (v) => fx(v, TD) + ' ' + tS, (v) => { s6.wbC = sl6.back(v); draw6(); });
  s6.wbC = sl6.back(r6.get());
  slider('c6', 'Plant load', 0.2, 1, 0.05, s6.load, (v) => pct(v), (v) => { s6.load = v; draw6(); });
  // IP: 0-2 %/°F by 0.25 (as before); SI: 0-3.5 %/K by 0.25 (the same physical range, 2 %/°F = 3.6 %/K, on round steps)
  if (IP) slider('c6', 'Extra chiller sensitivity', 0, 0.02, 0.0025, s6.exK, (v) => fx(100 * v, 2) + ' %/°F', (v) => { s6.exK = v * 1.8; draw6(); });
  else slider('c6', 'Extra chiller sensitivity', 0, 0.035, 0.0025, s6.exK, (v) => fx(100 * v, 2) + ' %/K', (v) => { s6.exK = v; draw6(); });

  draw1(); draw2(); draw3(); draw4(); draw6();
  setTimeout(() => {
    try { runYear(); } catch (e) { say('a5', 'The campus year could not run here: ' + String(e && e.message).replace(/[<>&]/g, '')); }
    document.body.dataset.ready = '1';
  }, 30);
})();
