/* why-app.js: the Why screen's six lessons. All numbers come from the engines (pump, boiler, chiller, campus, signature);
 * this file only draws and wires. Display in °F, kW; the engines work in SI. Everything is invented. */
(function () {
  'use strict';
  const E = window.Engine, XY = window.XYChart;
  const $ = (id) => document.getElementById(id);
  const F = (c) => c * 1.8 + 32, C = (f) => (f - 32) / 1.8;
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
  const s3 = { fire: 0.5, ret: 140 };
  function draw3() {
    const xs = []; for (let f = 70; f <= 180; f += 1) xs.push(f);
    const pts = xs.map((f) => B.combustionEff(bs, s3.fire, C(f)));
    const ce = B.combustionEff(bs, s3.fire, C(s3.ret));
    const knee = F(ce.comb.dewPointC - ce.op.approachK), rated = B.ratedPoint(bs).efficiency;
    const i = xs.indexOf(Math.round(s3.ret));
    chart('g3', { title: 'Condensing boiler efficiency vs return water', note: `at ${pct(s3.fire)} firing`, x: xs, xLabel: 'water entering the boiler, °F',
      series: [{ name: 'efficiency (HHV)', color: '--s2', data: pts.map((r) => 100 * r.eff), dot: i, width: 3 }],
      marks: [{ x: knee, label: `flue reaches its dew point (${fx(F(ce.comb.dewPointC), 0)} °F)`, color: '--s7', dash: true },
        { x: 80, label: 'rating test: 80 °F in', color: '--ink2', dash: true }],
      hlines: [{ y: 100 * rated, label: `rated ${pct(rated, 1)}`, color: '--ink2' }],
      vFmt: (v) => fx(v, 1) + ' %', hxFmt: (x) => fx(x, 0) + ' °F return', height: 260 });
    say('a3', `Return water at <b>${fx(s3.ret, 0)} °F</b>: the flue leaves at ${fx(F(ce.op.flueC), 0)} °F against a dew point of
      ${fx(F(ce.comb.dewPointC), 0)} °F, so <b>${ce.condensedFrac > 0 ? pct(ce.condensedFrac) + ' of the vapour condenses' : 'nothing condenses'}</b>
      and the boiler makes <b>${pct(ce.eff, 1)}</b> (before jacket losses). The rating says ${pct(rated, 1)}: that is
      ${fx(100 * (rated - ce.eff), 1)} points ${rated > ce.eff ? 'more than' : 'less than'} this return gets.`);
  }
  slider('c3', 'Return water', 70, 180, 1, s3.ret, (v) => fx(v, 0) + ' °F', (v) => { s3.ret = v; draw3(); });
  slider('c3', 'Firing rate', 0.1, 1, 0.05, s3.fire, (v) => pct(v), (v) => { s3.fire = v; draw3(); });

  // ---------- lesson 4: emitters and the reset line ----------
  const s4 = { oat: 20 };
  const dOat = C(0), bal = C(60);
  function draw4() {
    const xs = []; for (let f = -10; f <= 65; f += 1) xs.push(f);
    const R = B.EMITTERS.radiator, U = B.EMITTERS.underfloor;
    const r = xs.map((f) => B.emitterReset(R, C(f), dOat, bal)), u = xs.map((f) => B.emitterReset(U, C(f), dOat, bal));
    const i = xs.indexOf(Math.round(s4.oat));
    chart('g4a', { title: 'The water each emitter needs', note: 'reset line, constant flow', x: xs, xLabel: 'outdoor air, °F',
      series: [
        { name: 'radiators supply', color: '--s8', data: r.map((p) => F(p.supplyC)), dot: i },
        { name: 'radiators return', color: '--s8', data: r.map((p) => F(p.returnC)), dash: true },
        { name: 'floor supply', color: '--s1', data: u.map((p) => F(p.supplyC)), dot: i },
        { name: 'floor return', color: '--s1', data: u.map((p) => F(p.returnC)), dash: true },
      ], hlines: [{ y: 130, label: 'flue dew point ~130 °F', color: '--s7' }],
      vFmt: (v) => fx(v, 0) + ' °F', hxFmt: (x) => fx(x, 0) + ' °F outdoors', height: 260, group: 'l4' });
    const eff = (p) => 100 * B.combustionEff(bs, 0.5, p.returnC).eff;
    chart('g4b', { title: 'Condensing boiler efficiency on each line', note: 'half fire, lesson 3', x: xs, xLabel: 'outdoor air, °F',
      series: [{ name: 'radiators', color: '--s8', data: r.map(eff), dot: i }, { name: 'radiant floor', color: '--s1', data: u.map(eff), dot: i }],
      vFmt: (v) => fx(v, 1) + ' %', hxFmt: (x) => fx(x, 0) + ' °F outdoors', height: 260, group: 'l4' });
    const a = B.emitterReset(R, C(s4.oat), dOat, bal), b = B.emitterReset(U, C(s4.oat), dOat, bal);
    say('a4', `At <b>${fx(s4.oat, 0)} °F</b> outdoors the buildings need ${pct(a.loadFrac)} of their design heat. Radiators want
      <b>${fx(F(a.supplyC), 0)} °F</b> supply and send back ${fx(F(a.returnC), 0)} °F (boiler ${fx(eff(a), 1)} %); the floor wants
      <b>${fx(F(b.supplyC), 0)} °F</b> and sends back ${fx(F(b.returnC), 0)} °F (boiler ${fx(eff(b), 1)} %). Exponents: radiators n = ${R.n}, floor n = ${U.n}.`);
  }
  slider('c4', 'Outdoor air', -10, 65, 1, s4.oat, (v) => fx(v, 0) + ' °F', (v) => { s4.oat = v; draw4(); });

  // ---------- lesson 5: energy signature (needs a campus year) ----------
  const S = E.signature;
  const s5 = { baseF: 52, waste: 0, kind: 'gas' };
  let days = null;
  function draw5() {
    if (!days) return;
    const extra = s5.kind === 'gas' ? { gasKW: s5.waste } : { elecKW: s5.waste };
    const sg = S.signature(days, C(s5.baseF), extra), ms = sg.months;
    const per = (k) => ms.map((m) => m[k] / m.days);
    const hdd = per('hdd').map((v) => v * 1.8), gas = per('gasKWh'); // °C·day → °F·day
    const g = sg.gas, lo = 0, hi = Math.max(...hdd);
    chart('g5a', { title: 'Gas per day vs heating degree-days per day', note: 'each dot is a month', x: hdd, xLabel: `HDD per day (base ${fx(s5.baseF, 0)} °F)`,
      series: [{ name: 'month', color: '--s2', data: gas, points: true },
        { name: 'fitted line', color: '--ink2', x: [lo, hi], data: [g.a, g.a + g.b * hi / 1.8] }],
      yMin: 0, vFmt: (v) => fx(v, 0) + ' kWh/day', hxFmt: (x) => fx(x, 1) + ' HDD/day', height: 250 });
    const e = sg.elec;
    const tMean = monthMeans.map(F);
    const order = tMean.map((t, k) => k).sort((a, b) => tMean[a] - tMean[b]);
    const elecFit = ms.map((m) => e.a + e.bH * m.hdd / m.days + e.bC * m.cdd / m.days);
    chart('g5b', { title: 'Electricity per day vs the month\u2019s mean outdoor air', note: 'heat pumps in winter, chillers in summer',
      x: tMean, xLabel: 'month mean outdoor air, °F',
      series: [{ name: 'month', color: '--s1', data: per('elecKWh'), points: true },
        { name: 'two-slope fit', color: '--ink2', x: order.map((k) => tMean[k]), data: order.map((k) => elecFit[k]) }],
      marks: [{ x: s5.baseF, label: 'base temperature', color: '--s7', dash: true }],
      vFmt: (v) => fx(v, 0) + ' kWh/day', hxFmt: (x) => fx(x, 0) + ' °F', height: 250 });
    chart('g5c', { title: 'How well a straight line fits, vs the base temperature', note: 'R², 1 = perfect', x: scan.gas.rows.map((r) => F(r.baseC)),
      xLabel: 'base temperature, °F', series: [{ name: 'gas', color: '--s2', data: scan.gas.rows.map((r) => r.r2) },
        { name: 'electricity', color: '--s1', data: scan.elec.rows.map((r) => r.r2) }],
      marks: [{ x: s5.baseF, label: 'your base', color: '--s7', dash: true }, { x: F(scan.elec.best.baseC), label: 'best for electricity', color: '--s1' }],
      yMax: 1, vFmt: (v) => fx(v, 3), hxFmt: (x) => fx(x, 1) + ' °F', height: 200 });
    say('a5', `Gas: <b>${fx(g.a, 0)} kWh/day</b> whatever the weather, plus <b>${fx(g.b / 1.8, 0)} kWh</b> per °F-day (R² ${fx(g.r2, 3)}).
      Electricity: <b>${fx(e.a, 0)} kWh/day</b> baseload, ${fx(e.bH / 1.8, 0)} kWh per heating °F-day, ${fx(e.bC / 1.8, 0)} kWh per cooling °F-day
      (R² ${fx(e.r2, 3)}). ${s5.waste > 0 ? `The ${fx(s5.waste, 0)} kW of waste adds ${fx(24 * s5.waste, 0)} kWh to every day: it shows up in the baseload, not the slope.` : ''}
      The electric line fits best at a base of <b>${fx(F(scan.elec.best.baseC), 0)} °F</b>, near the buildings' balance point; gas fits best
      at <b>${fx(F(scan.gas.best.baseC), 0)} °F</b>, where the heat pumps run out and the boilers start.
      ${g.a < 0 ? 'A baseload below zero cannot be real: it means this base temperature is too warm for the gas meter. Slide it down and watch the gas line straighten.' : ''}`);
  }
  let monthMeans = [], scan = null;
  slider('c5', 'Base temperature', 20, 70, 1, s5.baseF, (v) => fx(v, 0) + ' °F', (v) => { s5.baseF = v; draw5(); });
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
  const s6 = { wb: 65, load: 0.6, ex: 0 };
  function draw6() {
    const cfg = { twbC: C(s6.wb), tdbC: C(s6.wb + 12), loadTons: s6.load * Ch.DEFAULTS.count * Ch.DEFAULTS.tonsEach };
    const o = Ch.cwOptimum(cfg, s6.ex * 1.8);
    const ok = o.rs.filter((r) => r.reach), x = ok.map((r) => F(r.sp));
    chart('g6a', { title: 'Chiller + tower fans vs condenser water', note: `${fx(cfg.loadTons, 0)} tons, wet bulb ${fx(s6.wb, 0)} °F`, x, xLabel: 'condenser water setpoint, °F',
      series: [
        { name: 'chillers', color: '--s1', data: ok.map((r) => r.chillerKW) },
        { name: 'tower fans', color: '--s3', data: ok.map((r) => r.fanKW) },
        { name: 'total', color: '--s8', data: ok.map((r) => r.sumKW), width: 3 },
      ], marks: [{ x: F(o.best.sp), label: 'cheapest', color: '--s8' }, { x: F(o.reset.sp), label: 'wet bulb + approach rule', color: '--ink2', dash: true }],
      yMin: 0, vFmt: (v) => fx(v, 1) + ' kW', hxFmt: (v) => fx(v, 1) + ' °F', height: 260 });
    const by = Ch.cwOptimumByLoad({ twbC: cfg.twbC, tdbC: cfg.tdbC }, [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], s6.ex * 1.8);
    chart('g6b', { title: 'The cheapest condenser water at each load', note: 'against the rule', x: by.map((r) => 100 * r.frac), xLabel: 'plant load, %',
      series: [{ name: 'cheapest', color: '--s8', data: by.map((r) => F(r.best.sp)) }, { name: 'rule', color: '--ink2', data: by.map((r) => F(r.reset.sp)), dash: true }],
      vFmt: (v) => fx(v, 1) + ' °F', hxFmt: (v) => fx(v, 0) + ' % load', height: 260 });
    const save = o.reset.sumKW - o.best.sumKW;
    say('a6', `Wet bulb <b>${fx(s6.wb, 0)} °F</b>, plant at <b>${pct(s6.load)}</b>. The rule aims at <b>${fx(F(o.reset.sp), 1)} °F</b>
      (chillers ${fx(o.reset.chillerKW, 0)} kW + fans ${fx(o.reset.fanKW, 1)} kW = ${fx(o.reset.sumKW, 0)} kW). The cheapest is <b>${fx(F(o.best.sp), 1)} °F</b>
      (${fx(o.best.chillerKW, 0)} + ${fx(o.best.fanKW, 1)} = ${fx(o.best.sumKW, 0)} kW): <b>${fx(save, 1)} kW</b> less
      (${pct(save / Math.max(1e-9, o.reset.sumKW), 1)}). ${s6.ex > 0 ? `With the chiller caring ${fx(s6.ex * 100, 1)} % more per °F, colder water pays off sooner.` : 'With the 90.1 curves as they are, the chillers barely notice a few degrees, so the fans win.'}`);
  }
  slider('c6', 'Wet bulb', 40, 78, 1, s6.wb, (v) => fx(v, 0) + ' °F', (v) => { s6.wb = v; draw6(); });
  slider('c6', 'Plant load', 0.2, 1, 0.05, s6.load, (v) => pct(v), (v) => { s6.load = v; draw6(); });
  slider('c6', 'Extra chiller sensitivity', 0, 0.02, 0.0025, s6.ex, (v) => fx(100 * v, 2) + ' %/°F', (v) => { s6.ex = v; draw6(); });

  draw1(); draw2(); draw3(); draw4(); draw6();
  setTimeout(() => {
    try { runYear(); } catch (e) { say('a5', 'The campus year could not run here: ' + String(e && e.message).replace(/[<>&]/g, '')); }
    document.body.dataset.ready = '1';
  }, 30);
})();
