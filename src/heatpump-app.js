/* heat-pump page: sliders -> Engine.heatpump -> tiles, opened maths, Carnot-vs-real charts, balance point, a day, heat recovery.
 * Everything instance-specific sits in PAGE_DEFAULTS below (one place; moves to src/config.js when that lands).
 */
(function () {
  'use strict';
  // ---------- defaults for this screen: the instance (unit, design temperature) from src/config.js, the rest here ----------
  const CFG = window.CampusConfig || {};
  const hpCfg = ((CFG.equipment || []).find((e) => e.kind === 'heatpump') || { spec: {} }).spec;
  const designTdb = CFG.design && CFG.design.heating && Number.isFinite(CFG.design.heating.tdb) ? CFG.design.heating.tdb : -17.78;
  const PAGE_DEFAULTS = {
    source: hpCfg.source === 'water' ? 'ground' : 'air', // 'air' | 'ground' (water-to-water on the Ground loop screen's field) | 'water' (fixed source water)
    mode: 'heat', climate: hpCfg.boost > 1 ? 'cold' : 'standard', nominalKW: hpCfg.nominalKW || 100, minSpeed: hpCfg.minSpeed || 0.3, maxLwtC: hpCfg.maxLwtC || 60,
    oatC: 0, rh: 0.8, lwtC: 45, chwC: 7, srcC: 10, loadKW: 60,
    designKW: 150, designOatC: designTdb, balanceC: 16, resetOn: 'on', hotC: 45, mildC: 32,
    dayMinC: -15, dayMaxC: -5, hrCoolPct: 50,
  };
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  // Sliders are written in IP display units and shown through Units.slider. kW stays kW in both systems (tons/MBH beside).
  const X = window.Units, IP = X.mode() === 'IP';
  const KEY = 'heatpump-params', RKEY = X.rangeKey('heatpump-ranges');

  const H = window.Engine.heatpump;
  const U = window.Engine.contract.U;
  const R = window.Ranges;
  const XY = window.XYChart;
  const CP = H.CP_WATER;
  const fmt = (v, d = 0) => (isFinite(v) ? Number(Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const tF = (c, d = 0) => X.q('T', c, d);
  const tFC = (c) => X.qq('T', c, [0, 1]);
  const dTq = (k) => X.q('dT', k, 0);
  const psig = (kpaAbs) => `${fmt(X.v('kpa', kpaAbs - 101.325), 0)} ${IP ? 'psig' : 'kPa gauge'}`;
  const Ts = X.sym('T'), tv = (c) => X.v('T', c); // chart axes
  const kw = (v, d = 1) => `${fmt(v, d)} kW`;
  const kwIP = (v) => `${fmt(v, 1)} kW (${fmt(U.tons(v), 1)} tons, ${fmt(U.mbh(v), 0)} MBH)`;
  const reset = /[?&]reset/.test(location.search);

  const p = Object.assign({}, PAGE_DEFAULTS);
  if (!reset) { try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ } }
  let custom = {};
  if (!reset) { try { custom = JSON.parse(localStorage.getItem(RKEY) || '{}') || {}; } catch (e) { custom = {}; } }
  const saveRanges = () => { try { localStorage.setItem(RKEY, JSON.stringify(custom)); } catch (e) { /* private mode */ } };

  // ---------- controls ----------
  const degF = { kind: 'T', both: true, digits: [0, 1] };
  const CONTROLS = [
    { group: 'The unit' },
    { key: 'source', label: 'Heat comes from', type: 'select', options: [['air', 'outdoor air (air-to-water)'], ['ground', 'water, from the ground loop'], ['water', 'water at a fixed temperature']] },
    { key: 'mode', label: 'Mode this hour', type: 'select', options: [['heat', 'heating (makes hot water)'], ['cool', 'cooling (makes chilled water)']] },
    { key: 'climate', label: 'Compressor', type: 'select', options: [['standard', 'standard'], ['cold', `cold-climate (130 % speed below ${tF(U.C(36))}, runs to ${tF(-30).replace('-', '−')})`]] },
    { key: 'nominalKW', label: 'Size (heating at the rating point)', min: 20, max: 500, step: 5, show: (v) => kwIP(v) },
    { key: 'minSpeed', label: 'Inverter turn-down (lowest speed)', min: 0.1, max: 1, step: 0.05, shown: 100, show: (v) => `${fmt(100 * v)} %` },
    { key: 'maxLwtC', label: 'Hottest water it can make', ...degF, min: 113, max: 176, step: 1 },
    { group: 'This hour' },
    { key: 'oatC', label: 'Outdoor air', min: -30, max: 110, step: 1, ...degF },
    { key: 'rh', label: 'Outdoor humidity', min: 0.2, max: 1, step: 0.05, shown: 100, show: (v) => `${fmt(100 * v)} % RH` },
    { key: 'lwtC', label: 'Hot water leaving (heating)', min: 80, max: 160, step: 1, ...degF },
    { key: 'chwC', label: 'Chilled water leaving (cooling)', min: 38, max: 60, step: 1, ...degF },
    { key: 'srcC', label: 'Source water entering (fixed)', min: 25, max: 95, step: 1, ...degF },
    { key: 'loadKW', label: 'Load asked this hour', min: 0, max: 600, step: 1, show: (v) => kwIP(v) },
    { group: 'The building (heating season)' },
    { key: 'designKW', label: 'Heat loss at the design temperature', min: 20, max: 1000, step: 5, show: (v) => kwIP(v) },
    { key: 'designOatC', label: 'Design outdoor temperature', min: -30, max: 30, step: 1, ...degF },
    { key: 'balanceC', label: 'Building balance temperature (no heat needed above)', min: 45, max: 70, step: 1, ...degF },
    { key: 'resetOn', label: 'Outdoor reset of the hot water', type: 'select', options: [['on', 'on: cooler water in mild weather'], ['off', 'off: same water temperature all year']] },
    { key: 'hotC', label: 'Hot water at design', min: 90, max: 160, step: 1, ...degF },
    { key: 'mildC', label: 'Hot water in mild weather', min: 80, max: 140, step: 1, ...degF },
    { group: 'The day and heat recovery' },
    { key: 'dayMinC', label: 'Day: low (05:00)', min: -30, max: 60, step: 1, ...degF },
    { key: 'dayMaxC', label: 'Day: high (15:00)', min: -20, max: 70, step: 1, ...degF },
    { key: 'hrCoolPct', label: 'Cooling wanted at the same time', min: 0, max: 150, step: 5, show: (v) => `${fmt(v)} % of the heating load` },
  ];
  // A slider tagged with a unit kind is written above in IP display units; here it takes the reader's units.
  for (const c of CONTROLS) {
    if (!c.kind) continue;
    const s = X.slider(c.kind, c.min, c.max, c.step), d = (String(s.step).split('.')[1] || '').length;
    Object.assign(c, { min: s.min, max: s.max, step: s.step, ui: s.ui, back: s.back });
    c.show = (v) => `${X.fmt(v, d)} ${X.sym(c.kind)}${c.both ? ` (${X.qOther(c.kind, c.back(v), c.digits || 0)})` : ''}`;
  }

  const aside = document.getElementById('controls');
  const inputs = {};
  const defaults = {};
  const uiVal = (c) => (c.type === 'select' ? p[c.key] : c.ui ? +c.ui(p[c.key]).toFixed(4) : p[c.key]);
  for (const c of CONTROLS) {
    if (c.group || c.type === 'select') continue;
    defaults[c.key] = { min: c.min, max: c.max, step: c.step };
    const k = custom[c.key];
    if (k && R.parseBound(k.min) < R.parseBound(k.max)) { c.min = +k.min; c.max = +k.max; c.step = +k.step || c.step; } else delete custom[c.key];
  }
  for (const c of CONTROLS) {
    if (c.group) { aside.insertAdjacentHTML('beforeend', `<h2>${c.group}</h2>`); continue; }
    const id = 'c-' + c.key;
    let v = uiVal(c);
    if (c.type !== 'select' && (v < c.min || v > c.max)) { v = R.clamp(v, c.min, c.max); p[c.key] = c.back ? c.back(v) : v; }
    const sc = c.shown || 1;
    const field = c.type === 'select'
      ? `<select id="${id}">${c.options.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${v}">`;
    const body = c.type === 'select' ? field
      : `<div class="rng"><input class="rb" id="${id}-min" value="${R.toShown(c.min, sc)}" aria-label="${c.label}: minimum" title="Click to change the minimum">${field}<input class="rb" id="${id}-max" value="${R.toShown(c.max, sc)}" aria-label="${c.label}: maximum" title="Click to change the maximum"></div>`;
    aside.insertAdjacentHTML('beforeend', `<div class="ctl" id="${id}-row"><label for="${id}">${c.label}<output id="${id}-o">${c.show ? c.show(+v) : ''}</output></label>${body}</div>`);
    const el = document.getElementById(id);
    inputs[c.key] = el;
    if (c.type !== 'select') wireBounds(c, el);
    let before = null, settle = null;
    el.addEventListener('input', () => {
      if (!before) before = { v: p[c.key], s: last };
      p[c.key] = c.type === 'select' ? el.value : c.back ? c.back(+el.value) : +el.value;
      if (c.show) document.getElementById(id + '-o').textContent = c.show(+el.value);
      syncEnabled();
      schedule();
      clearTimeout(settle);
      settle = setTimeout(() => { if (!before) return; const b = before; before = null; flush(); whatChanged(c, b.v, p[c.key], b.s, last); }, c.type === 'select' ? 50 : 600);
    });
  }
  // min/max fields: Enter or blur applies, Esc cancels; bad input flashes red and reverts (same as the ground loop screen)
  function wireBounds(c, el) {
    for (const which of ['min', 'max']) {
      const f = document.getElementById(`c-${c.key}-${which}`);
      let cancelled = false;
      const show = () => { f.value = R.toShown(c[which], c.shown || 1); };
      const apply = () => {
        const r2 = R.applyBound({ min: c.min, max: c.max, step: c.step }, which, String(R.fromShown(R.parseBound(f.value), c.shown || 1)), +el.value);
        if (!r2.ok) { show(); f.classList.add('bad'); setTimeout(() => f.classList.remove('bad'), 900); return; }
        c.min = r2.min; c.max = r2.max; c.step = r2.step;
        el.min = c.min; el.max = c.max; el.step = c.step;
        const changed = +el.value !== r2.value;
        el.value = r2.value;
        document.getElementById(`c-${c.key}-min`).value = R.toShown(c.min, c.shown || 1);
        document.getElementById(`c-${c.key}-max`).value = R.toShown(c.max, c.shown || 1);
        const d = defaults[c.key];
        if (c.min === d.min && c.max === d.max) delete custom[c.key]; else custom[c.key] = { min: c.min, max: c.max, step: c.step };
        saveRanges(); syncReset();
        if (changed) el.dispatchEvent(new Event('input'));
      };
      f.addEventListener('focus', () => f.select());
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); else if (e.key === 'Escape') { cancelled = true; show(); f.blur(); } });
      f.addEventListener('blur', () => { if (cancelled) { cancelled = false; return; } if (R.parseBound(f.value) !== R.toShown(c[which], c.shown || 1)) apply(); else show(); });
    }
  }
  aside.insertAdjacentHTML('beforeend', '<p class="rreset"><a href="#" id="reset-ranges">reset ranges</a></p>');
  const resetLink = document.getElementById('reset-ranges');
  function syncReset() { resetLink.hidden = !Object.keys(custom).length; }
  resetLink.addEventListener('click', (e) => {
    e.preventDefault();
    for (const c of CONTROLS) {
      if (c.group || c.type === 'select') continue;
      const d = defaults[c.key], el = inputs[c.key];
      Object.assign(c, d);
      el.min = d.min; el.max = d.max; el.step = d.step;
      document.getElementById(`c-${c.key}-min`).value = R.toShown(d.min, c.shown || 1);
      document.getElementById(`c-${c.key}-max`).value = R.toShown(d.max, c.shown || 1);
      const cl = R.clamp(+el.value, d.min, d.max);
      if (cl !== +el.value) { el.value = cl; el.dispatchEvent(new Event('input')); }
    }
    custom = {}; saveRanges(); syncReset();
  });
  syncReset();
  function syncEnabled() {
    const air = p.source === 'air', heat = p.mode === 'heat';
    const dim = (k, off) => { const row = document.getElementById(`c-${k}-row`); if (row) row.classList.toggle('off', off); }; // style.css .ctl.off (grey ink, not opacity: polish r7)
    dim('rh', !air); dim('srcC', p.source !== 'water'); dim('lwtC', !heat); dim('chwC', heat); dim('climate', !air);
    dim('mildC', p.resetOn !== 'on');
  }
  syncEnabled();

  // ---------- the model for these settings ----------
  function specOf() {
    const s = H.defaultSpec(p.source === 'air' ? 'air' : 'water');
    s.nominalKW = p.nominalKW; s.minSpeed = p.minSpeed; s.maxLwtC = p.maxLwtC;
    if (p.climate === 'cold') { s.boost = 1.3; s.minOatC = -30; s.prMax = 12; } // vapour injection: wider envelope
    return s;
  }
  const heating = () => p.mode === 'heat';
  const designFlow = (spec) => spec.nominalKW / (CP * spec.designDeltaT);
  const resetCfg = () => ({ on: p.resetOn === 'on', hotC: p.hotC, mildC: p.mildC, coldOatC: p.designOatC, warmOatC: p.balanceC });
  const building = (srcC) => ({ designKW: p.designKW, designOatC: p.designOatC, balanceC: p.balanceC, sourceC: srcC });

  // Ground loop: the Ground loop screen's saved field, asked for the heat this unit pulls out (or pushes in).
  let groundSaved = {};
  try { groundSaved = JSON.parse(localStorage.getItem('ground-loop-params') || '{}') || {}; } catch (e) { groundSaved = {}; }
  function groundEwt(srcKW, mode) {
    if (!window.GroundSim) return { ewt: 10, note: 'ground-sim.js not loaded' };
    const g = window.GroundSim.run(Object.assign({}, groundSaved, { mode: (mode || p.mode) === 'heat' ? 'heating' : 'cooling', heatKw: Math.max(1, srcKW), coolKw: Math.max(1, srcKW) }));
    return { ewt: g.design.tout, lwt: g.design.tin, N: g.N, L: g.L, freeze: g.design.freezeRisk };
  }

  function inputFor(spec, srcC) {
    const flow = designFlow(spec);
    if (heating()) return { mode: 'heat', loadKW: p.loadKW, oatC: p.oatC, rh: p.rh, flowKgS: flow, leavingSetpointC: p.lwtC, enteringWaterC: p.lwtC - p.loadKW / (flow * CP), sourceEnteringC: srcC };
    return { mode: 'cool', loadKW: p.loadKW, oatC: p.oatC, rh: p.rh, flowKgS: flow, leavingSetpointC: p.chwC, enteringWaterC: p.chwC + p.loadKW / (flow * CP), sourceEnteringC: srcC };
  }

  let res = null, last = null, sheet = null, timer = null, openId = null;
  function compute() {
    const spec = specOf();
    let srcC = p.source === 'water' ? p.srcC : null, ground = null;
    let r = null;
    if (p.source === 'ground') {
      // the field's EWT depends on the heat this unit trades with it; two passes settle it
      let q = p.loadKW * 0.75;
      for (let i = 0; i < 3; i++) {
        ground = groundEwt(q); srcC = ground.ewt;
        r = H.simulate(spec, inputFor(spec, srcC));
        q = heating() ? r.detail.sourceKW || q : r.rejectKW || q;
      }
    } else r = H.simulate(spec, inputFor(spec, srcC));
    const inp = inputFor(spec, srcC);
    // the heating-season pictures (balance point, the day) always use the WINTER source water, whatever mode this hour is in
    const srcHeat = p.source !== 'ground' ? srcC : heating() ? srcC : groundEwt(p.designKW * 0.7, 'heat').ewt;
    const bal = H.balancePoint(spec, building(srcHeat), resetCfg(), p.rh);
    const designLwt = H.resetLwt(p.designOatC, resetCfg());
    const designCap = H.capacityKW(spec, { mode: 'heat', oatC: p.designOatC, rh: p.rh, leavingSetpointC: designLwt, enteringWaterC: designLwt - spec.designDeltaT, sourceEnteringC: srcHeat });
    const dayRows = H.day(spec, { minC: p.dayMinC, maxC: p.dayMaxC, rh: p.rh, building: building(srcHeat), reset: resetCfg(), sourceC: srcHeat });
    const hr = H.heatRecovery(spec, { heatKW: p.loadKW, coolKW: (p.loadKW * p.hrCoolPct) / 100, hwLwtC: p.lwtC, chwEntC: p.chwC + 5 });
    return { spec, srcC, srcHeat, ground, r, inp, bal, designLwt, designCap, designBackup: Math.max(0, p.designKW - designCap), dayRows, hr };
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 60); }
  function flush() {
    clearTimeout(timer);
    res = compute();
    sheet = calcSheet(res);
    last = summary(res);
    render();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
  }
  function summary(x) {
    const d = x.r.detail, at = d.at;
    return { cop: x.r.efficiency, carnotW: d.carnotWater, eta2: d.secondLaw, cap: d.capKW, input: x.r.inputKW, tc: at ? at.tc : NaN, te: at ? at.te : NaN,
      pr: at ? at.pr : NaN, bal: x.bal.oatC, backup: x.designBackup, unmet: x.r.unmetKW, hr: x.hr.copTotal };
  }

  // ---------- calculation sheet: every number as formula, values, result, meaning ----------
  function calcSheet(x) {
    const { spec, r } = x, d = r.detail, at = d.at, full = d.full, heat = heating(), air = spec.source === 'air';
    const srcName = air ? 'outdoor air' : p.source === 'ground' ? 'ground-loop water' : 'source water';
    const src = air ? p.oatC : x.srcC;
    const lwt = r.leavingWaterC;
    const rows = [];
    const add = (id, group, label, formula, plug, value, meaning) => rows.push({ id, group, label, formula, plug, value, meaning });
    const K = (c) => fmt(c + 273.15, 2);
    if (x.ground) add('ground', 'Temperatures', 'Water back from the ground loop', 'Ground loop screen: finite line source + borehole resistance at the design hour',
      `${fmt(x.ground.N)} bores, ${X.q('len', x.ground.L)} of bore in all, ${kw(heat ? d.sourceKW || 0 : r.rejectKW || 0)} traded with the ground`, tFC(x.srcC),
      'This is the entering source water the heat pump sees on the coldest (or hottest) design hour. Change the field on the Ground loop screen and this moves.');
    const tHot = heat ? lwt : src, tCold = heat ? src : lwt;
    add('carnotW', 'Carnot', `Carnot COP between the ${heat ? 'hot water and the ' + srcName : srcName + ' and the chilled water'}`,
      heat ? 'COP<sub>Carnot</sub> = T<sub>hot</sub> / (T<sub>hot</sub> − T<sub>cold</sub>), in kelvin' : 'COP<sub>Carnot</sub> = T<sub>cold</sub> / (T<sub>hot</sub> − T<sub>cold</sub>), in kelvin',
      `T<sub>hot</sub> = ${K(tHot)} K (${tF(tHot)}), T<sub>cold</sub> = ${K(tCold)} K (${tF(tCold)})`, fmt(d.carnotWater || H.carnot(p.mode, tHot, tCold), 2),
      'The best any machine could ever do between these two temperatures. It falls as the lift (hot minus cold) grows, and it is why warm source water and cool hot water both help.');
    if (at) {
      const s = at.s;
      add('tc', 'Refrigerant', 'Condensing temperature (refrigerant, hot side)',
        heat ? 'T<sub>c</sub> = LWT + approach<sub>cond</sub> × speed' : (air ? 'T<sub>c</sub> = outdoor air + approach<sub>coil</sub> × speed' : 'T<sub>c</sub> = source water leaving + approach × speed'),
        heat ? `${fmt(lwt, 1)} + ${spec.appCond} × ${fmt(s, 2)}` : `${fmt(air ? src : at.srcOutC, 1)} + ${air ? spec.appCondAir : spec.appCond} × ${fmt(s, 2)}`,
        `${tFC(at.tc)}, ${psig(H.psatKPa(at.tc))}`,
        'Heat only flows downhill, so the refrigerant must be hotter than the water it heats. The gap (approach) grows with how hard the exchanger works: half speed, half the gap.');
      add('te', 'Refrigerant', 'Evaporating temperature (refrigerant, cold side)',
        heat ? (air ? 'T<sub>e</sub> = outdoor air − approach<sub>coil</sub> × speed' : 'T<sub>e</sub> = source water leaving − approach × speed') : 'T<sub>e</sub> = chilled water leaving − approach × speed',
        heat ? `${fmt(air ? src : at.srcOutC, 1)} − ${air ? spec.appEvapAir : spec.appEvapWater} × ${fmt(s, 2)}` : `${fmt(lwt, 1)} − ${spec.appEvapWater} × ${fmt(s, 2)}`,
        `${tFC(at.te)}, ${psig(H.psatKPa(at.te))}`,
        'The refrigerant must be colder than what it takes heat from. An air coil needs a bigger gap than a water plate exchanger, so air-source units start a few degrees behind.');
      if (!air) add('srcOut', 'Refrigerant', 'Source water leaving', heat ? 'T<sub>src,out</sub> = T<sub>src,in</sub> − Q<sub>evap</sub> / (ṁ·c<sub>p</sub>)' : 'T<sub>src,out</sub> = T<sub>src,in</sub> + Q<sub>reject</sub> / (ṁ·c<sub>p</sub>)',
        `${fmt(src, 2)} ${heat ? '−' : '+'} ${fmt(at.qSrc, 1)} / (${fmt(at.mSrc, 2)} × ${CP})`, tFC(at.srcOutC),
        'The source water warms or cools as the heat pump trades heat with it; the refrigerant sees the leaving water, so a small source flow costs efficiency. Solved by iteration because each depends on the other.');
      add('pr', 'Refrigerant', 'Pressure ratio the compressor must make', 'PR = p<sub>sat</sub>(T<sub>c</sub>) / p<sub>sat</sub>(T<sub>e</sub>), p<sub>sat</sub> = 799 kPa · exp(−2367 (1/T − 1/273.15))',
        `${fmt(H.psatKPa(at.tc), 0)} kPa / ${fmt(H.psatKPa(at.te), 0)} kPa`, fmt(at.pr, 2),
        'Temperature lift becomes a pressure ratio. A compressor has a ratio it likes best (about 2.5 here); far from it, leakage and over- or under-compression waste work.');
      add('carnotR', 'Carnot', 'Carnot COP between the refrigerant temperatures', heat ? 'T<sub>c</sub> / (T<sub>c</sub> − T<sub>e</sub>)' : 'T<sub>e</sub> / (T<sub>c</sub> − T<sub>e</sub>)',
        `${K(at.tc)} K and ${K(at.te)} K`, fmt(at.copCarnotRef, 2),
        'Lower than the Carnot COP of the water temperatures: the approaches stretch the lift the compressor really sees. This gap is the price of finite heat exchangers.');
      add('eta', 'Real machine', 'Compressor isentropic efficiency', at.pr >= spec.prOpt ? 'η = η<sub>peak</sub> · (1 − s · (PR − PR<sub>opt</sub>))' : 'η = η<sub>peak</sub> · (1 − s · (PR − PR<sub>opt</sub>)²)',
        `${spec.etaPeak} × (1 − ${spec.etaSlope} × (${fmt(at.pr, 2)} − ${spec.prOpt})${at.pr >= spec.prOpt ? '' : '²'})`, fmt(at.eta, 3),
        'How close the compressor comes to an ideal, frictionless squeeze. Scrolls are built for one pressure ratio (about 2.5 here); far from it, leakage and over- or under-compression waste work.');
      add('flash', 'Real machine', 'Flash gas: heat picked up per kg, as a fraction', 'f = 1 − c<sub>p,liq</sub>·(T<sub>c</sub> − T<sub>e</sub>) / h<sub>fg</sub>',
        `1 − 1.6 × ${fmt(at.tc - at.te, 1)} / 221`, fmt(at.fl, 3),
        'Hot liquid entering the valve partly boils just to cool itself down; that vapour picks up no heat. Bigger lift, more flash, less capacity per kg.');
      add('ve', 'Real machine', 'Volumetric efficiency', 'η<sub>v</sub> = 1 − c · (PR<sup>1/1.1</sup> − 1)', `1 − ${spec.clearance} × (${fmt(at.pr, 2)}<sup>0.909</sup> − 1)`, fmt(at.ve, 3),
        'Gas left in the cylinder (or scroll pocket) re-expands before new gas can come in, so a high pressure ratio pumps less gas per turn.');
      add('dens', 'Real machine', `Suction gas density (vs ${tF(0)} saturated)`, 'ρ/ρ<sub>0</sub> = [p<sub>sat</sub>(T<sub>e</sub>)/p<sub>sat</sub>(0 °C)] · [273.15 / T<sub>e</sub>]',
        `${fmt(H.psatKPa(at.te), 0)}/799 × 273.15/${K(at.te)}`, fmt(H.rhoRel(at.te), 3),
        'The compressor moves a fixed volume per turn. Cold suction gas is thin, so less refrigerant mass flows and capacity drops in the cold: the main reason a heat pump weakens as it gets colder outside.');
      add('work', 'Real machine', 'Compressor work (per volume of gas, relative)', 'w ∝ p<sub>suction</sub> · n/(n − 1) · (PR<sup>(n−1)/n</sup> − 1) · η<sub>v</sub> / η<sub>is</sub>, n = 1.15',
        `${fmt(H.psatKPa(at.te), 0)} kPa · 7.67 · (${fmt(at.pr, 2)}<sup>0.130</sup> − 1) · ${fmt(at.ve, 3)} / ${fmt(at.eta, 3)}, scaled → ${kw(at.w, 2)}`, kw(at.w, 2),
        'Squeezing gas takes work in proportion to how much gas there is (suction pressure) and how hard it is squeezed (pressure ratio). In the cold the ratio climbs but the gas thins, so the power stops rising and then falls: capacity falls faster than power, and COP drops.');
      add('secondRef', 'Real machine', 'Share of the refrigerant Carnot COP', 'COP<sub>compressor</sub> / COP<sub>Carnot,refrigerant</sub>', `${fmt(at.cop, 2)} / ${fmt(at.copCarnotRef, 2)}`, `${fmt(100 * at.secondRef, 0)} %`,
        'What is lost inside the cycle: the compressor’s inefficiency, throttling at the expansion valve (flash gas) and discharge superheat. Not imposed: it falls out of the capacity and power above.');
    }
    add('cap', 'Capacity', `${heat ? 'Heating' : 'Cooling'} capacity available now (full speed${d.sMax > 1 ? ', boosted' : ''})`,
      heat ? 'Q = k · speed · (ρ/ρ<sub>0</sub>) · η<sub>v</sub> · f · COP/(COP − 1) × frost multiplier' : 'Q = k · speed · (ρ/ρ<sub>0</sub>) · η<sub>v</sub> · f',
      full ? `speed ${fmt(d.sMax, 2)}, ρ/ρ<sub>0</sub> ${fmt(H.rhoRel(full.te), 3)}, η<sub>v</sub> ${fmt(full.ve, 3)}, f ${fmt(full.fl, 3)}, k set so the rating point gives ${kw(spec.nominalKW, 0)}` : 'locked out',
      kwIP(d.capKW), `k is the compressor's size, fixed so that full speed at ${air ? 'A7/W35' : 'B0/W35'} gives the nominal ${kw(spec.nominalKW, 0)}. Everything else is how conditions bend it.`);
    if (at && at.df.active && heat) {
      const df = at.df;
      add('defrost', 'Frost', 'Lost to defrost (frost band)', 'capacity × (1 − 0.10·band·humidity), power × (1 − 0.015·band·humidity); band: 0 at 17 °F, 1 at 35 °F, 0 at 45 °F; humidity = ΔW / ΔW<sub>35 °F test</sub>, ΔW = W<sub>out</sub> − W<sub>sat</sub>(0.82·T<sub>out</sub> − 8.589 °C)',
        `band ${fmt(df.tri, 2)}, T<sub>coil</sub> = ${fmt(df.tCoilC, 1)} °C, W<sub>out</sub> = ${fmt(df.wOut * 1000, 2)} g/kg, W<sub>sat</sub> = ${fmt(df.wSat * 1000, 2)} g/kg, humidity × ${fmt(df.scale, 2)}`,
        `${fmt(100 * (1 - df.capMult), 0)} % of capacity`, 'Water in the outdoor air freezes on the coil when the coil is below freezing and below the air’s dew point; the unit must stop and melt it. The AHRI rating standard puts the worst of it at 35 °F (10 % of capacity); colder air holds little water and warmer air leaves the coil above freezing, so the penalty fades both ways. The humidity scaling is ours.');
    }
    if (at) add('speed', 'Part load', d.cycling ? 'Cycling (below the lowest inverter speed)' : 'Inverter speed', d.cycling ? 'run fraction x = Q / Q<sub>min</sub>; PLF = 1 − C<sub>D</sub>·(1 − x)' : 'speed found so that Q(speed) = load',
      d.cycling ? `x = ${fmt(d.runFrac, 3)}, C<sub>D</sub> = ${spec.cd}` : `load ${kw(r.outputKW)}`, d.cycling ? `PLF ${fmt(d.plf, 3)}` : `${fmt(100 * at.s, 0)} %`,
      d.cycling ? 'Every start wastes the first minutes making pressure. Below the lowest speed the unit turns on and off and pays that loss.' : 'Slower means smaller approaches, so a less-than-full inverter usually beats full load on COP.');
    add('input', 'The meter', 'Electric power in', air ? 'P = P<sub>compressor</sub> × frost power multiplier + P<sub>fan</sub>' : 'P = P<sub>compressor</sub>',
      at ? `${kw(at.wNet, 2)} compressor + ${kw(at.fanKW, 2)} fan${d.cycling ? `, × run fraction / PLF` : ''}` : '–', kw(r.inputKW, 2),
      'What the electric meter sees. A fan runs on air-source units; the water-source unit\'s pump is on the loop (Ground loop screen).');
    add('cop', 'The meter', `Real COP (${heat ? 'heating' : 'cooling'})`, 'COP = Q delivered / P electric', `${kw(r.outputKW)} / ${kw(r.inputKW, 2)}`, fmt(r.efficiency, 2),
      `Every 1 kW of electricity moves ${fmt(r.efficiency, 1)} kW of heat. Electric resistance heat is COP 1.`);
    add('eta2', 'The meter', 'Second-law efficiency (real ÷ Carnot of the water)', 'η<sub>II</sub> = COP / COP<sub>Carnot,water</sub>', `${fmt(r.efficiency, 2)} / ${fmt(d.carnotWater, 2)}`, `${fmt(100 * d.secondLaw, 0)} %`,
      'How much of the possible the machine gets. It moves because the approaches, the pressure ratio, flash gas, defrost and cycling each take a share, and each share changes with the weather and the load.');
    if (!heat && r.rejectKW != null) add('reject', 'The meter', `Heat rejected to the ${air ? 'outdoor air' : 'ground loop'}`, 'Q<sub>reject</sub> = Q<sub>cooling</sub> + P', `${kw(r.outputKW)} + ${kw(r.inputKW, 2)}`, kw(r.rejectKW),
      'Energy is conserved: everything the compressor uses ends up as heat in the condenser.');
    const bal = x.bal;
    add('bal', 'Building', 'Balance point (heat pump alone stops being enough)', 'find T where capacity(T, reset water) = design load × (T<sub>bal</sub> − T)/(T<sub>bal</sub> − T<sub>design</sub>)',
      `design ${kw(p.designKW, 0)} at ${tF(p.designOatC)}, zero at ${tF(p.balanceC)}`, bal.oatC == null ? (bal.coversAll ? 'never: it covers the whole range' : 'always short') : tFC(bal.oatC),
      'Above this outdoor temperature the heat pump carries the building alone; below it, backup (a boiler or electric resistance) makes up the difference.');
    add('backup', 'Building', 'Backup needed at the design temperature', 'backup = design load − capacity(T<sub>design</sub>)', `${kw(p.designKW, 0)} − ${kw(x.designCap)}`, kwIP(x.designBackup),
      'Sizes the backup. A bigger heat pump, a cold-climate compressor, cooler design water or a ground source all shrink it.');
    const h = x.hr;
    add('hr', 'Heat recovery', 'Heat recovery: total COP (heating + cooling both useful)', 'COP<sub>total</sub> = (Q<sub>heat</sub> + Q<sub>cool</sub>) / P = 2·COP<sub>heat</sub> − 1',
      `${kw(h.heatKW)} + ${kw(h.coolKW)} over ${kw(h.inputKW, 2)}`, fmt(h.copTotal, 2),
      'Lifting heat from the chilled-water return straight into the hot-water supply: the same kilowatt-hour does two jobs, which is why a building that needs both at once is the best place for a heat pump.');
    return rows;
  }

  // ---------- tiles ----------
  function tiles() {
    const x = res, r = x.r, d = r.detail, at = d.at, heat = heating();
    const T = (c) => X.qs('T', c, [0, 1]);
    const list = [
      { id: 'cop', v: `${fmt(r.efficiency, 2)}<small>${fmt(r.outputKW, 1)} kW out</small>`, k: `Real COP (${heat ? 'heating' : 'cooling'})`, bad: r.outputKW <= 0 && p.loadKW > 0 },
      { id: 'carnotW', v: `${fmt(d.carnotWater, 2)}<small>the ceiling</small>`, k: 'Carnot COP at these water/air temps' },
      { id: 'eta2', v: `${fmt(100 * d.secondLaw, 0)} %<small>real ÷ Carnot</small>`, k: 'Second-law efficiency' },
      { id: 'cap', v: `${fmt(d.capKW, 0)} kW<small>${fmt(U.tons(d.capKW), 1)} tons · ${fmt(U.mbh(d.capKW), 0)} MBH</small>`, k: 'Capacity available now', bad: r.unmetKW > 0.05 },
      { id: 'input', v: `${fmt(r.inputKW, 1)} kW<small>electric</small>`, k: 'Power in' },
      at && { id: 'tc', v: T(at.tc), k: 'Condensing (refrigerant hot side)' },
      at && { id: 'te', v: T(at.te), k: 'Evaporating (refrigerant cold side)' },
      at && { id: 'pr', v: `${fmt(at.pr, 2)}<small>η ${fmt(at.eta, 2)}</small>`, k: 'Pressure ratio' },
      at && at.df.active && heat && { id: 'defrost', v: `${fmt(100 * (1 - at.df.capMult), 0)} %<small>of capacity</small>`, k: 'Lost to defrost', bad: true },
      x.ground && { id: 'ground', v: T(x.srcC), k: 'Water back from the ground loop', bad: x.ground.freeze },
      { id: 'bal', v: x.bal.oatC == null ? (x.bal.coversAll ? 'none<small>covers it all</small>' : 'always short') : T(x.bal.oatC), k: 'Balance point (backup below)' },
      { id: 'backup', v: `${fmt(x.designBackup, 0)} kW<small>${fmt(U.mbh(x.designBackup), 0)} MBH</small>`, k: `Backup at ${tF(p.designOatC)}`, bad: x.designBackup > 0 },
      { id: 'hr', v: `${fmt(x.hr.copTotal, 2)}<small>heat + cool</small>`, k: 'Heat-recovery COP' },
    ].filter(Boolean);
    document.getElementById('tiles').innerHTML = list.map((t) =>
      `<button class="tile${t.bad ? ' bad' : ''}${t.id === openId ? ' open' : ''}" data-calc="${t.id}"><div class="v">${t.v}</div><div class="k">${t.k}</div></button>`).join('');
  }
  document.getElementById('tiles').addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc); });
  document.getElementById('sheet').addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc, true); });

  function openMath(id, scroll) {
    const s = sheet.find((x) => x.id === id);
    if (!s) return;
    openId = id;
    const box = document.getElementById('math');
    box.innerHTML = `<b>${s.label}</b> <span class="muted">(${s.group})</span>
      <div class="eq"><span class="muted">formula</span> ${s.formula}</div>
      <div class="eq"><span class="muted">values</span> ${s.plug}</div>
      <div class="eq"><span class="muted">result</span> <b>${s.value}</b></div>
      <p>${s.meaning}</p>`;
    document.querySelectorAll('[data-calc]').forEach((el) => { el.classList.toggle('open', el.dataset.calc === id); });
    if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function renderSheet() {
    document.getElementById('sheet').innerHTML = '<table class="sheet"><thead><tr><th>Step</th><th>Formula</th><th>Result</th></tr></thead><tbody>' +
      sheet.map((s) => `<tr data-calc="${s.id}"><td>${s.label}<br><span class="muted">${s.group}</span></td><td>${s.formula}</td><td><b>${s.value}</b></td></tr>`).join('') + '</tbody></table>';
  }

  function warnings() {
    const x = res, r = x.r, w = [];
    r.notes.filter((n) => /locked out|tops out|too big|Short/.test(n)).forEach((n) => { w.push(n); });
    if (x.ground && x.ground.freeze) w.push(`Ground loop freeze risk: water leaving the heat pump toward the field is ${tF(x.ground.lwt, 1)}. Add glycol or bore on the Ground loop screen.`);
    if (p.mildC > p.hotC && p.resetOn === 'on') w.push('Outdoor reset is upside down: the mild-weather water is hotter than the design water.');
    const el = document.getElementById('warn');
    el.hidden = !w.length;
    el.innerHTML = w.map((s) => `<p>${s}</p>`).join('');
  }

  // ---------- what changed ----------
  const MET = [
    { k: 'cop', label: 'Real COP', f: (v) => fmt(v, 2) },
    { k: 'carnotW', label: 'Carnot COP', f: (v) => fmt(v, 2) },
    { k: 'eta2', label: 'Second-law efficiency', f: (v) => `${fmt(100 * v, 0)} %` },
    { k: 'cap', label: 'Capacity now', f: (v) => kw(v, 0) },
    { k: 'input', label: 'Power in', f: (v) => kw(v, 1) },
    { k: 'tc', label: 'Condensing', f: (v) => tF(v) },
    { k: 'te', label: 'Evaporating', f: (v) => tF(v) },
    { k: 'pr', label: 'Pressure ratio', f: (v) => fmt(v, 2) },
    { k: 'bal', label: 'Balance point', f: (v) => tF(v) },
    { k: 'backup', label: 'Backup at design', f: (v) => kw(v, 0) },
    { k: 'hr', label: 'Heat-recovery COP', f: (v) => fmt(v, 2) },
  ];
  function whatChanged(c, vOld, vNew, sOld, sNew) {
    if (!sOld || vOld === vNew) return;
    const show = (v) => (c.type === 'select' ? (c.options.find(([k]) => String(k) === String(v)) || [0, v])[1] : c.show(c.ui ? c.ui(v) : v));
    const rows = [];
    for (const m of MET) {
      const a = sOld[m.k], b = sNew[m.k];
      if (!isFinite(a) || !isFinite(b) || m.f(a) === m.f(b)) continue;
      rows.push(`<li>${m.label}: ${m.f(a)} → <b>${m.f(b)}</b></li>`);
    }
    document.getElementById('changed').innerHTML = `<b>What changed:</b> ${c.label} ${show(vOld)} → <b>${show(vNew)}</b>` +
      (rows.length ? `<ul>${rows.join('')}</ul>` : '<p class="muted">Nothing moved much.</p>');
  }

  // ---------- charts ----------
  const range = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  function perfSpecs() {
    const x = res, spec = x.spec, heat = heating(), air = spec.source === 'air';
    const flow = designFlow(spec);
    // x axis: outdoor air (air-source) or source water (water-source), °F
    const xsF = air ? (heat ? range(-20, 65, 86) : range(60, 115, 56)) : range(20, 90, 71);
    const xsC = xsF.map(U.C);
    const at = (srcC, lwtC, load) => {
      const inp = heat ? { mode: 'heat', loadKW: load, oatC: srcC, rh: p.rh, flowKgS: flow, leavingSetpointC: lwtC, enteringWaterC: lwtC - spec.designDeltaT, sourceEnteringC: srcC }
        : { mode: 'cool', loadKW: load, oatC: srcC, rh: p.rh, flowKgS: flow, leavingSetpointC: lwtC, enteringWaterC: lwtC + spec.designDeltaT, sourceEnteringC: srcC };
      return H.simulate(spec, inp);
    };
    const lwts = heat ? [35, 45, 55] : [5, 7, 10];
    const colors = ['--s1', '--s7', '--s2'];
    const half = spec.nominalKW * 0.5;
    const curSrc = air ? p.oatC : x.srcC;
    const marks = [{ x: tv(curSrc), label: `now ${tF(curSrc)}`, color: '--ink', width: 2 }];
    const xLabel = air ? `outdoor air (${Ts})` : `source water entering (${Ts})`;
    const hxFmt = (v) => X.qq('T', X.back('T', v), [0, 1]);
    const xsT = xsC.map(tv); // the grid stays in whole °F; shown in the reader's units
    const curLwt = heat ? p.lwtC : p.chwC;
    const sweepNow = xsC.map((t) => at(t, curLwt, half));
    const A = { title: `COP as the ${air ? 'weather' : 'source water'} changes`, note: 'half load, three water temperatures', unit: 'COP', x: xsT, xLabel, group: 'perf', marks, hxFmt,
      series: lwts.map((l, i) => ({ name: `${heat ? 'hot' : 'chilled'} water ${tF(l)}`, color: colors[i], data: xsC.map((t) => { const r = at(t, l, half); return r.outputKW > 0 ? r.efficiency : NaN; }) })), yMin: 0 };
    const B = { title: 'Carnot vs the real machine', note: `water at ${tF(curLwt)}`, unit: 'COP', x: xsT, xLabel, group: 'perf', marks, hxFmt, yMin: 0,
      series: [
        { name: 'Carnot, water temps', color: '--ink2', dash: true, data: sweepNow.map((r, i) => (r.outputKW > 0 ? Math.min(r.detail.carnotWater, 25) : NaN)) },
        { name: 'Carnot, refrigerant temps', color: '--s7', data: sweepNow.map((r) => (r.detail.at ? Math.min(r.detail.at.copCarnotRef, 25) : NaN)) },
        { name: 'real COP', color: '--s1', data: sweepNow.map((r) => (r.outputKW > 0 ? r.efficiency : NaN)) },
      ] };
    const C = { title: 'Why the real share moves', note: 'second-law efficiency and its pieces', unit: '%', x: xsT, xLabel, group: 'perf', marks, hxFmt, yMin: 0,
      series: [
        { name: 'real ÷ Carnot (water)', color: '--s1', data: sweepNow.map((r) => (r.outputKW > 0 ? 100 * r.detail.secondLaw : NaN)) },
        { name: 'share of refrigerant Carnot', color: '--s6', data: sweepNow.map((r) => (r.detail.at ? 100 * r.detail.at.secondRef : NaN)) },
        { name: 'approach loss (Carnot ref ÷ water)', color: '--s4', data: sweepNow.map((r) => (r.detail.at ? (100 * r.detail.at.copCarnotRef) / r.detail.carnotWater : NaN)) },
      ] };
    const out = [A, B, C];
    if (air && heat) {
      const fx = range(-20, 50, 71);
      out.push({ title: 'The frost band', note: 'capacity lost to defrost', unit: '%', x: fx.map((f) => tv(U.C(f))), xLabel: `outdoor air (${Ts})`, hxFmt, yMin: 0, marks: [marks[0]],
        series: [[0.5, '--s3'], [p.rh, '--s1'], [0.95, '--s7']].map(([rh, col]) => ({ name: `${fmt(100 * rh)} % RH`, color: col, data: fx.map((f) => 100 * (1 - H.defrost(spec, U.C(f), rh).capMult)) })) });
    }
    // part load at this hour's conditions
    const capNow = x.r.detail.capKW;
    const lf = range(0.03, 1, 60);
    const plCop = lf.map((f) => { const inp = Object.assign({}, x.inp, { loadKW: f * capNow }); inp.enteringWaterC = heat ? inp.leavingSetpointC - inp.loadKW / (flow * CP) : inp.leavingSetpointC + inp.loadKW / (flow * CP); const r = H.simulate(spec, inp); return r.outputKW > 0 ? r.efficiency : NaN; });
    const lowest = capNow > 0 ? H.pointAt(spec, { mode: p.mode, lwtC: curLwt, sourceC: air ? p.oatC : x.srcC, rh: p.rh }, Math.min(spec.minSpeed, x.r.detail.sMax)).qNet / capNow : 0;
    out.push({ title: 'Part load: COP as the load drops', note: 'this hour’s temperatures', unit: 'COP', x: lf.map((f) => 100 * f), xLabel: 'load, % of capacity now', hxFmt: (v) => `${fmt(v, 0)} % load`, yMin: 0,
      marks: [capNow > 0 && { x: (100 * Math.min(p.loadKW, capNow)) / capNow, label: 'this hour', color: '--ink', width: 2 }, lowest > 0 && { x: 100 * lowest, label: 'below: cycling', color: '--s8', dash: true }].filter(Boolean),
      series: [{ name: 'COP', color: '--s1', data: plCop }] });
    return out;
  }
  function balSpecs() {
    const x = res, spec = x.spec;
    const fx = range(-25, 70, 96), cx = fx.map(U.C);
    const rc = resetCfg();
    const cap = cx.map((t) => { const l = H.resetLwt(t, rc); return H.capacityKW(spec, { mode: 'heat', oatC: t, rh: p.rh, leavingSetpointC: l, enteringWaterC: l - spec.designDeltaT, sourceEnteringC: x.srcHeat }); });
    const load = cx.map((t) => H.loadLine(t, building(x.srcHeat)));
    const hp = cap.map((c, i) => Math.min(c, load[i]));
    const backup = cap.map((c, i) => Math.max(0, load[i] - c));
    const bF = x.bal.oatC == null ? null : tv(x.bal.oatC);
    const marks = [bF != null && { x: bF, label: `balance point ${tF(x.bal.oatC)} (backup below)`, color: '--s8', dash: true }, { x: tv(p.designOatC), label: 'design', color: '--ink2', dash: true }].filter(Boolean);
    const common = { x: cx.map(tv), xLabel: `outdoor air (${Ts})`, group: 'bal', marks, hxFmt: (v) => X.qq('T', X.back('T', v), [0, 1]), vFmt: (v) => `${fmt(v, 0)} kW`, yMin: 0 };
    return [
      Object.assign({}, common, { title: 'Heat pump capacity vs the building', note: p.resetOn === 'on' ? 'water follows outdoor reset' : `water at ${tF(p.hotC)}`, unit: 'kW',
        series: [{ name: 'heat pump can give', color: '--s1', data: cap }, { name: 'building needs', color: '--s2', data: load }] }),
      Object.assign({}, common, { title: 'Who carries the load', note: 'heat pump first, backup takes the rest', unit: 'kW',
        series: [{ name: 'heat pump', color: '--s1', data: hp }, { name: 'backup', color: '--s8', data: backup }] }),
    ];
  }
  function daySpecs() {
    const d = res.dayRows, hx = d.map((r) => r.hour);
    const common = { x: hx, xLabel: 'hour of the day', group: 'day', hxFmt: (v) => `${String(Math.round(v)).padStart(2, '0')}:00`, xTicks: () => [0, 3, 6, 9, 12, 15, 18, 21, 23].map((h) => [h, String(h).padStart(2, '0')]) };
    return [
      Object.assign({}, common, { title: 'Heat each hour', unit: 'kW', yMin: 0, vFmt: (v) => `${fmt(v, 1)} kW`,
        series: [{ name: 'building needs', color: '--s2', data: d.map((r) => r.loadKW) }, { name: 'heat pump', color: '--s1', data: d.map((r) => r.hpKW) }, { name: 'backup', color: '--s8', data: d.map((r) => r.backupKW) }] }),
      Object.assign({}, common, { title: 'COP each hour', note: 'defrost hours dip', unit: 'COP', yMin: 0, vFmt: (v) => fmt(v, 2),
        series: [{ name: 'heat pump COP', color: '--s1', data: d.map((r) => r.cop) }, { name: 'whole system (backup at COP 1)', color: '--s7', dash: true, data: d.map((r) => (r.loadKW > 0 ? r.loadKW / (r.elecKW + r.backupKW) : NaN)) }] }),
      Object.assign({}, common, { title: 'Outdoor air and hot water', unit: Ts, vFmt: (v) => `${fmt(v, 0)} ${Ts}`,
        series: [{ name: 'outdoor air', color: '--s3', data: d.map((r) => tv(r.oatC)) }, { name: 'hot water supply', color: '--s2', data: d.map((r) => tv(r.lwtC)) }] }),
    ];
  }

  // ---------- plain sentences ----------
  function texts() {
    const x = res, r = x.r, d = r.detail, heat = heating();
    const air = x.spec.source === 'air';
    document.getElementById('verdict').innerHTML = r.outputKW > 0
      ? `Between ${air ? 'outdoor air at' : 'source water at'} <b>${tF(air ? p.oatC : x.srcC)}</b> and ${heat ? 'hot' : 'chilled'} water at <b>${tF(r.leavingWaterC)}</b>, a perfect machine would get COP <b>${fmt(d.carnotWater, 1)}</b>.
        This one gets <b>${fmt(r.efficiency, 2)}</b>, ${fmt(100 * d.secondLaw, 0)} % of that: the heat exchangers stretch the lift from ${dTq((heat ? r.leavingWaterC : (air ? p.oatC : x.srcC)) - (heat ? (air ? p.oatC : x.srcC) : r.leavingWaterC))} to ${dTq(d.at.tc - d.at.te)},
        and the cycle itself (compressor, valve, superheat) gets ${fmt(100 * d.at.secondRef, 0)} % of what is left.`
      : `The heat pump is not running this hour. ${r.notes.join(' ')}`;
    const bal = x.bal;
    document.getElementById('balance').innerHTML = bal.oatC == null
      ? (bal.coversAll ? `The heat pump covers the building all the way down; no backup is needed at ${tF(p.designOatC)}.` : 'The heat pump never covers this building on its own: it needs to be bigger.')
      : x.designBackup < 0.5 ? `The heat pump carries the building alone down to <b>${tFC(bal.oatC)}</b>, at or below the design ${tF(p.designOatC)}: backup is only for colder-than-design hours.`
      : `Above <b>${tFC(bal.oatC)}</b> the heat pump carries the building alone. Below that, backup fills the gap, up to <b>${kw(x.designBackup, 0)}</b> (${fmt(U.mbh(x.designBackup), 0)} MBH) at the design ${tF(p.designOatC)}.`;
    const dr = x.dayRows, sum = (k) => dr.reduce((s, h) => s + h[k], 0);
    const heatDay = sum('loadKW'), hpDay = sum('hpKW'), bkDay = sum('backupKW'), elDay = sum('elecKW');
    const def = dr.filter((h) => h.defrost).length;
    document.getElementById('daytext').innerHTML = heatDay > 0
      ? `Over a day from ${tF(p.dayMinC)} to ${tF(p.dayMaxC)} the building takes <b>${fmt(heatDay, 0)} kWh</b> of heat. The heat pump makes ${fmt((100 * hpDay) / heatDay, 0)} % of it for ${fmt(elDay, 0)} kWh of electricity
        (day COP ${fmt(hpDay / Math.max(elDay, 1e-9), 2)})${bkDay > 0.5 ? `; backup makes ${fmt(bkDay, 0)} kWh` : ''}.${def ? ` ${def} hours sit in the frost band.` : ''}`
      : 'The day is above the building’s balance temperature: no heat needed.';
    const h = x.hr;
    document.getElementById('hrtext').innerHTML = h.heatKW > 0
      ? `With <b>${kw(p.loadKW, 0)}</b> of heating and <b>${kw((p.loadKW * p.hrCoolPct) / 100, 0)}</b> of cooling wanted at once, a water-to-water unit lifting from ${tF(p.chwC + 5)} chilled-water return
        to ${tF(p.lwtC)} hot water makes <b>${kw(h.heatKW)}</b> of heat and <b>${kw(h.coolKW)}</b> of cooling from <b>${kw(h.inputKW, 1)}</b>: total COP <b>${fmt(h.copTotal, 2)}</b> (heating COP ${fmt(h.cop, 2)}).
        ${h.leftoverHeatKW > 0.5 ? `${kw(h.leftoverHeatKW, 0)} of heating is left for the normal heat pumps or boilers.` : ''} ${h.leftoverCoolKW > 0.5 ? `${kw(h.leftoverCoolKW, 0)} of cooling is left for the chillers.` : ''}`
      : 'No simultaneous cooling asked: heat recovery has nothing to pair with.';
  }

  const SURE = [
    ['Carnot, energy balance, Q = ṁ·c<sub>p</sub>·ΔT', 'Exact physics; tests check them to round-off.', 'high'],
    ['Refrigerant saturation line', 'Two-point Clausius-Clapeyron for an R-410A-like fluid; within 1 % of the reference equation from −4 to 99 °F. Other refrigerants (R-32, R-290, R-454B) sit close but not on it.', 'high'],
    ['Frost and defrost', 'The AHRI 210/240 frost band (17-45 °F, −10 % capacity at 35 °F) is the standard’s default when the frost test is not run. Our humidity scaling (EnergyPlus coil-temperature ΔW, normalised to the 35 °F test air) is an illustration of the trend, not a fit. Real units with demand defrost and good coils lose less.', 'medium-low'],
    ['Compressor (displacement, polytropic work, isentropic and volumetric efficiency), flash gas', 'Textbook shapes with typical numbers, calibrated at one point (A7/W35: nominal capacity, compressor COP 4.0) and landing inside generic published ranges elsewhere (A7/W55 about 2.4, A-7/W35 about 2.6 with the fan). A maker’s compressor map would move numbers by 10-20 %, not change the shapes.', 'medium-low'],
    ['Approaches scale with speed', 'Constant UA heat exchangers; ignores the refrigerant-side heat-transfer coefficient changing with mass flow.', 'medium'],
    ['Cycling loss', 'AHRI default C_D = 0.25; tested units are often 0.1-0.2.', 'medium'],
    ['Building load line, day shape', 'A straight line and a sine: invented, only to show the balance point and a day.', 'illustrative'],
  ];
  function renderSure() {
    document.getElementById('howsure').innerHTML = '<table class="sheet"><thead><tr><th>Model</th><th>How sure, and what it leaves out</th><th>Grade</th></tr></thead><tbody>' +
      SURE.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('') + '</tbody></table>';
  }

  // ---------- render ----------
  const groups = { perf: [], bal: [], day: [] };
  function fill(name, specs) {
    const host = document.getElementById(name);
    const arr = groups[name];
    if (arr.length !== specs.length) { host.innerHTML = ''; arr.length = 0; specs.forEach((s) => { arr.push(XY.make(host, s)); }); }
    else arr.forEach((c, i) => { c.update(specs[i]); });
  }
  function render() {
    tiles();
    warnings();
    texts();
    fill('perf', perfSpecs());
    fill('bal', balSpecs());
    fill('day', daySpecs());
    renderSheet();
    window.Machines.mount(document.getElementById('machine'), window.Machines.heatpump(Object.assign({}, res, { mode: p.mode, source: p.source, oatC: p.oatC })), (id) => openMath(id, true));
    if (openId && sheet.find((s) => s.id === openId)) openMath(openId); else if (openId) openMath('eta2');
    document.body.dataset.ready = '1';
    document.body.dataset.cop = res.r.efficiency.toFixed(3);
  }
  renderSure();
  flush();
  if (!openId) openMath('eta2');
  Export.screen({ id: 'heatpump', opts: () => ({ p, spec: res.spec, dayRows: res.dayRows, srcHeat: res.srcHeat }), title: 'Download the design day (24 hours) as a CSV file; units in the header',
    extra: [{ label: 'Export COP sweep CSV', kind: 'sweep' }, { label: 'Export balance-point CSV', kind: 'balance' }] });
})();
