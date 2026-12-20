/* boiler page: sliders -> Engine.boiler (pure physics) -> tiles, opened maths, why-charts, loss bars, day view, season table.
 * Units: the engine is SI; the page shows the reader's pick (units.js: IP °F / MBH / gpm, or SI) with the other beside
 * where it helps. Sliders are written below in IP display units and shown through Units.slider. Everything is invented.
 */
(function () {
  'use strict';
  const B = window.Engine.boiler, K = window.Engine.contract, U = K.U, R = window.Ranges;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const fmt = (v, d = 0) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const KEY = 'boiler-params', RKEY = window.Units.rangeKey('boiler-ranges');
  const D = B.DEFAULTS, DP = D.plant;
  const CFG = window.CampusConfig || null, CW = CFG && CFG.weather;
  const campus = CFG && CFG.instance ? CFG.instance.campus : 'the made-up campus';
  document.getElementById('campus-name').textContent = CFG && CFG.instance ? `${campus}, central heating plant. ` : '';
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  const X = window.Units;
  const tF = (c) => X.q('T', c, 0);
  const tFC = (c) => X.qq('T', c, 1);
  const mbh = (kw) => X.q('P', kw, 0);
  const tv = (c) => X.v('T', c), Ts = () => X.sym('T'); // chart axes
  const pct = (f, d = 1) => `${fmt(100 * f, d)} %`;

  // ---------- page parameters: SI, flat, seeded from the engine's DEFAULTS (one place) ----------
  function defaultParams() {
    const c = D.condensing;
    return {
      type: DP.boilerType, count: DP.count, inputKW: c.ratedInputKW, turndown: c.turndown, o2FullPct: c.o2FullPct, o2LowPct: c.o2LowPct,
      approachFullK: c.approachFullK, jacketPct: 100 * c.jacketFrac, cycleWaterKg: c.cycleWaterKg, diffK: c.diffK, cd: c.cdCycling,
      piping: DP.piping, valves: DP.valves, staging: DP.staging, secMinPct: 100 * DP.secMinFrac,
      designLoadKW: DP.designLoadKW, designOatC: DP.designOatC, supplyC: DP.emitter.designSupplyC, returnC: DP.emitter.designReturnC, n: DP.emitter.n,
      resetOatLoC: DP.reset.oatLoC, resetHwsHiC: DP.reset.hwsHiC, resetOatHiC: DP.reset.oatHiC, resetHwsLoC: DP.reset.hwsLoC,
      oatC: U.C(30), gasPrice: DP.prices.gasPerTherm,
      climateMeanC: CW ? CW.meanC : U.C(48), climateSwingK: CW ? CW.seasonAmpC : U.dC(24),
    };
  }
  const p = defaultParams();
  if (!/[?&]reset/.test(location.search)) { try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ } }
  let custom = {};
  if (!/[?&]reset/.test(location.search)) { try { custom = JSON.parse(localStorage.getItem(RKEY) || '{}') || {}; } catch (e) { custom = {}; } }
  const saveRanges = () => { try { localStorage.setItem(RKEY, JSON.stringify(custom)); } catch (e) { /* private mode */ } };

  // page parameters -> engine spec + plant (the only place the two meet)
  function boilerSpec(q) {
    const base = B.spec(q.type);
    const typeDefault = D[q.type === 'noncondensing' ? 'noncondensing' : 'condensing'];
    const scaleA = q.approachFullK / D.condensing.approachFullK;
    return Object.assign(base, {
      ratedInputKW: q.inputKW, turndown: q.turndown, o2FullPct: q.o2FullPct, o2LowPct: Math.max(q.o2LowPct, q.o2FullPct),
      // the slider sets the full-fire approach; low fire keeps the type's ratio to it
      approachFullK: q.type === 'noncondensing' ? typeDefault.approachFullK * scaleA : q.approachFullK,
      approachLowK: q.type === 'noncondensing' ? typeDefault.approachLowK * scaleA : typeDefault.approachLowK * scaleA,
      jacketFrac: q.jacketPct / 100, cycleWaterKg: q.cycleWaterKg, diffK: q.diffK, cdCycling: q.cd,
    });
  }
  function plant(q) {
    return Object.assign({}, DP, {
      boilerType: q.type, count: q.count, piping: q.piping, valves: q.valves, staging: q.staging, secMinFrac: q.secMinPct / 100,
      designLoadKW: q.designLoadKW, designOatC: q.designOatC,
      reset: { oatLoC: q.resetOatLoC, hwsHiC: q.resetHwsHiC, oatHiC: q.resetOatHiC, hwsLoC: q.resetHwsLoC },
      emitter: Object.assign({}, DP.emitter, { designSupplyC: q.supplyC, designReturnC: Math.min(q.returnC, q.supplyC - 1), n: q.n }),
      prices: { gasPerTherm: q.gasPrice },
    });
  }

  // ---------- climate: the campus weather engine (config's town) with the two climate sliders as overrides ----------
  let yearCache = { key: null, oats: null };
  function yearOat(q) {
    const W = window.Engine.weather;
    const key = `${q.climateMeanC}|${q.climateSwingK}`;
    if (yearCache.key === key) return yearCache.oats;
    if (W && typeof W.year === 'function') {
      try { yearCache = { key, oats: W.year({ meanC: q.climateMeanC, seasonAmpC: q.climateSwingK }).map((r) => r.tdb) }; return yearCache.oats; } catch (e) { /* fall back */ }
    }
    const out = [];
    for (let d = 0; d < 365; d++) for (let h = 0; h < 24; h++) {
      const season = -q.climateSwingK * Math.cos((2 * Math.PI * (d - 15)) / 365);
      const fronts = U.dC(5) * Math.sin((2 * Math.PI * d) / 7.3) + U.dC(3) * Math.sin((2 * Math.PI * d) / 3.1 + 1);
      const daily = -U.dC(4.5) * Math.cos((2 * Math.PI * (h - 5)) / 24);
      out.push(q.climateMeanC + season + fronts + daily);
    }
    return out;
  }
  function bins(oats) {
    const m = new Map();
    for (const t of oats) { const b = Math.round(U.F(t) / 2) * 2; m.set(b, (m.get(b) || 0) + 1); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([f, n]) => ({ oatC: U.C(f), hours: n, oatF: f }));
  }

  // ---------- controls ----------
  const CONTROLS = [
    { group: 'The hour to look at' },
    { key: 'oatC', label: 'Outdoor air', min: -20, max: 65, step: 1, kind: 'T', both: true, digits: [0, 1] },
    { group: 'Boilers' },
    { key: 'type', label: 'Boiler type', type: 'select', options: [['condensing', 'condensing (stainless, low mass of flue)'], ['noncondensing', 'non-condensing (cast iron / steel)']] },
    { key: 'count', label: 'How many boilers', min: 1, max: 6, step: 1, show: (v) => fmt(v) },
    { key: 'inputKW', label: 'Size of each (input)', min: 500, max: 6000, step: 100, kind: 'P', both: true },
    { key: 'turndown', label: 'Turndown (max ÷ min fire)', min: 1, max: 25, step: 1, show: (v) => `${fmt(v)} : 1 (min fire ${fmt(100 / v)} %)` },
    { key: 'o2FullPct', label: 'Flue O₂ at full fire (dry)', min: 1, max: 9, step: 0.1, show: (v) => `${fmt(v, 1)} % (${fmt(100 * (B.lambdaFromO2(v / 100) - 1))} % excess air)` },
    { key: 'o2LowPct', label: 'Flue O₂ at low fire (dry)', min: 1, max: 12, step: 0.1, show: (v) => `${fmt(v, 1)} % (${fmt(100 * (B.lambdaFromO2(v / 100) - 1))} % excess air)` },
    { key: 'approachFullK', label: 'Flue above entering water, full fire', min: 2, max: 40, step: 0.5, kind: 'dT', both: true, digits: 1 },
    { key: 'jacketPct', label: 'Jacket loss (of rated input, hot)', min: 0, max: 3, step: 0.1, show: (v) => `${fmt(v, 1)} %` },
    { key: 'cycleWaterKg', label: 'Water heated between on and off', min: 20, max: 2000, step: 10, kind: 'vol', both: true },
    { key: 'diffK', label: 'On/off differential', min: 2, max: 30, step: 1, kind: 'dT', both: true, digits: [0, 1] },
    { key: 'cd', label: 'Cycling degradation C_D (start-up losses)', min: 0, max: 0.4, step: 0.01, show: (v) => `${fmt(v, 2)}${v >= 0.15 && v <= 0.25 ? ' (inside the book range 0.15-0.25)' : v === 0 ? ' (purge only)' : ''}` },
    { group: 'Piping and staging' },
    { key: 'piping', label: 'Piping', type: 'select', options: [['primary-secondary', 'primary/secondary (decoupler)'], ['variable-primary', 'variable primary (no decoupler)']] },
    { key: 'staging', label: 'Staging', type: 'select', options: [['leadLag', 'few at high fire (lead/lag)'], ['manyLowFire', 'many at low fire']] },
    { key: 'valves', label: 'Coil valves', type: 'select', options: [['two-way', 'two-way (flow follows load)'], ['three-way', 'three-way (constant flow, bypass)']] },
    { key: 'secMinPct', label: 'Building pump minimum flow', min: 0, max: 60, step: 5, show: (v) => `${fmt(v)} % of design` },
    { group: 'Buildings' },
    { key: 'designLoadKW', label: 'Heating load on the design day', min: 500, max: 20000, step: 100, kind: 'P', both: true },
    { key: 'designOatC', label: 'Design outdoor air', min: -30, max: 30, step: 1, kind: 'T' },
    { key: 'supplyC', label: 'Radiators designed for supply', min: 100, max: 200, step: 1, kind: 'T' },
    { key: 'returnC', label: '… and return', min: 70, max: 190, step: 1, kind: 'T' },
    { key: 'n', label: 'Emitter exponent n', min: 1, max: 1.6, step: 0.05, show: (v) => `${fmt(v, 2)} (radiators ≈ 1.3, floors ≈ 1.1)` },
    { group: 'Reset schedule' },
    { key: 'resetOatLoC', label: 'Cold end: at outdoor', min: -20, max: 40, step: 1, kind: 'T' },
    { key: 'resetHwsHiC', label: '… supply', min: 100, max: 200, step: 1, kind: 'T' },
    { key: 'resetOatHiC', label: 'Mild end: at outdoor', min: 30, max: 70, step: 1, kind: 'T' },
    { key: 'resetHwsLoC', label: 'Supply at mild weather', min: 80, max: 200, step: 1, kind: 'T' },
    { group: 'Season and money' },
    { key: 'climateMeanC', label: 'Made-up climate: yearly mean', min: 20, max: 70, step: 1, kind: 'T' },
    { key: 'climateSwingK', label: '… summer-winter swing (±)', min: 5, max: 40, step: 1, kind: 'dT', pre: '±' },
    { key: 'gasPrice', label: 'Gas price', min: 0.3, max: 4, step: 0.05, show: (v) => `$${fmt(v, 2)} per therm` },
  ];

  // A slider tagged with a unit kind is written above in IP display units; here it takes the reader's units.
  for (const c of CONTROLS) {
    if (!c.kind) continue;
    const s = X.slider(c.kind, c.min, c.max, c.step), d = (String(s.step).split('.')[1] || '').length;
    Object.assign(c, { min: s.min, max: s.max, step: s.step, ui: s.ui, back: s.back });
    c.show = (v) => `${c.pre || ''}${X.fmt(v, d)} ${X.sym(c.kind)}${c.both ? ` (${X.qOther(c.kind, c.back(v), c.digits || 0)})` : ''}`;
  }
  const aside = document.getElementById('controls');
  const inputs = {}, defaults = {};
  const uiVal = (c) => (c.type === 'select' ? p[c.key] : c.ui ? +c.ui(p[c.key]).toFixed(4) : p[c.key]);
  for (const c of CONTROLS) {
    if (c.group || c.type === 'select') continue;
    defaults[c.key] = { min: c.min, max: c.max, step: c.step };
    const k = custom[c.key];
    if (k && R.parseBound(k.min) < R.parseBound(k.max)) { c.min = +k.min; c.max = +k.max; c.step = +k.step || c.step; } else delete custom[c.key];
  }
  let last = null;
  for (const c of CONTROLS) {
    if (c.group) { aside.insertAdjacentHTML('beforeend', `<h2>${c.group}</h2>`); continue; }
    const id = 'c-' + c.key;
    let v = uiVal(c);
    if (c.type !== 'select' && (v < c.min || v > c.max)) { v = R.clamp(v, c.min, c.max); p[c.key] = c.back ? c.back(v) : v; }
    const field = c.type === 'select'
      ? `<select id="${id}">${c.options.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${v}">`;
    const body = c.type === 'select' ? field
      : `<div class="rng"><input class="rb" id="${id}-min" value="${c.min}" aria-label="${c.label}: minimum" title="Click to change the minimum">${field}<input class="rb" id="${id}-max" value="${c.max}" aria-label="${c.label}: maximum" title="Click to change the maximum"></div>`;
    aside.insertAdjacentHTML('beforeend', `<div class="ctl"><label for="${id}">${c.label}<output id="${id}-o">${c.show ? c.show(+v) : ''}</output></label>${body}</div>`);
    const el = document.getElementById(id);
    inputs[c.key] = el;
    if (c.type !== 'select') wireBounds(c, el);
    let before = null, settle = null;
    el.addEventListener('input', () => {
      if (!before) before = { v: p[c.key], s: last };
      p[c.key] = c.type === 'select' ? el.value : c.back ? c.back(+el.value) : +el.value;
      if (c.show) document.getElementById(id + '-o').textContent = c.show(+el.value);
      schedule();
      clearTimeout(settle);
      settle = setTimeout(() => { if (!before) return; const b = before; before = null; flush(); whatChanged(c, b.v, p[c.key], b.s, last); }, c.type === 'select' ? 50 : 600);
    });
  }
  function wireBounds(c, el) {
    for (const which of ['min', 'max']) {
      const f = document.getElementById(`c-${c.key}-${which}`);
      let cancelled = false;
      const show = () => { f.value = c[which]; };
      const apply = () => {
        const r2 = R.applyBound({ min: c.min, max: c.max, step: c.step }, which, f.value, +el.value);
        if (!r2.ok) { show(); f.classList.add('bad'); setTimeout(() => f.classList.remove('bad'), 900); return; }
        c.min = r2.min; c.max = r2.max; c.step = r2.step;
        el.min = c.min; el.max = c.max; el.step = c.step;
        const changed = +el.value !== r2.value;
        el.value = r2.value;
        document.getElementById(`c-${c.key}-min`).value = c.min;
        document.getElementById(`c-${c.key}-max`).value = c.max;
        const d = defaults[c.key];
        if (c.min === d.min && c.max === d.max) delete custom[c.key]; else custom[c.key] = { min: c.min, max: c.max, step: c.step };
        saveRanges(); syncReset();
        if (changed) el.dispatchEvent(new Event('input'));
      };
      f.addEventListener('focus', () => f.select());
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); else if (e.key === 'Escape') { cancelled = true; show(); f.blur(); } });
      f.addEventListener('blur', () => { if (cancelled) { cancelled = false; return; } if (R.parseBound(f.value) !== c[which]) apply(); else show(); });
    }
  }
  aside.insertAdjacentHTML('beforeend', '<p class="rreset"><a href="#" id="reset-ranges">reset ranges</a> · <a href="?reset" id="reset-all">reset everything</a></p>');
  const resetLink = document.getElementById('reset-ranges');
  function syncReset() { resetLink.hidden = !Object.keys(custom).length; }
  resetLink.addEventListener('click', (e) => {
    e.preventDefault();
    for (const c of CONTROLS) {
      if (c.group || c.type === 'select') continue;
      const d = defaults[c.key], el = inputs[c.key];
      Object.assign(c, d); el.min = d.min; el.max = d.max; el.step = d.step;
      document.getElementById(`c-${c.key}-min`).value = d.min;
      document.getElementById(`c-${c.key}-max`).value = d.max;
      const cl = R.clamp(+el.value, d.min, d.max);
      if (cl !== +el.value) { el.value = cl; el.dispatchEvent(new Event('input')); }
    }
    custom = {}; saveRanges(); syncReset();
  });
  document.getElementById('reset-all').addEventListener('click', () => { try { localStorage.removeItem(KEY); localStorage.removeItem(RKEY); } catch (e) { /* ignore */ } });
  syncReset();

  // ---------- run ----------
  let S = null, P = null, hr = null, day = null, season = null, sheet = null, timer = null, openId = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 80); }
  function flush() {
    clearTimeout(timer);
    S = boilerSpec(p); P = plant(p);
    hr = B.plantHour(P, { oatC: p.oatC }, S);
    day = Array.from({ length: 24 }, (_, h) => ({ h, r: B.plantHour(P, { oatC: p.oatC - U.dC(9) * Math.cos((2 * Math.PI * (h - 5)) / 24) / 2 }, S) }));
    season = runSeason();
    sheet = calcSheet();
    last = summary();
    render();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
  }
  function runSeason() {
    const yb = bins(yearOat(p));
    const hi = p.resetHwsHiC;
    const schedules = [
      { id: 'none', name: `No reset: ${tF(hi)} all year`, reset: { hwsLoC: hi } },
      { id: 'gentle', name: `Gentle: ${tF(hi)} → ${tF(hi - U.dC(20))}`, reset: { hwsLoC: hi - U.dC(20) } },
      { id: 'yours', name: `Yours: ${tF(hi)} → ${tF(p.resetHwsLoC)}`, reset: {} },
      { id: 'deep', name: `Deep: ${tF(hi)} → ${tF(Math.max(U.C(90), p.resetHwsLoC - U.dC(25)))}`, reset: { hwsLoC: Math.max(U.C(90), p.resetHwsLoC - U.dC(25)) } },
    ];
    const rows = schedules.map((s) => {
      const pp = Object.assign({}, P, { reset: Object.assign({}, P.reset, s.reset) });
      return Object.assign({ totals: B.seasonRun(pp, yb, S).totals }, s);
    });
    // sweep: seasonal efficiency vs supply at mild weather, for both pipings
    const xs = []; for (let f = 90; f <= U.F(hi) + 0.1; f += 10) xs.push(f);
    const sweep = ['primary-secondary', 'variable-primary'].map((pip) => xs.map((f) => {
      const pp = Object.assign({}, P, { piping: pip, reset: Object.assign({}, P.reset, { hwsLoC: U.C(f) }) });
      return B.seasonRun(pp, yb, S).totals;
    }));
    return { bins: yb, rows, xs, sweep, yours: rows[2].totals };
  }
  function summary() {
    const u = hr.units[0];
    return { load: hr.loadKW, ts: hr.setpointC, tr: hr.building.returnC, tin: hr.decoupler.boilerInC, eff: hr.efficiency, n: hr.boilersOn,
      fire: hr.firing, flue: u ? u.flueC : NaN, dew: u ? u.dewPointC : NaN, therms: hr.gasThermsH, cyc: hr.cyclesPerHour,
      sEff: season.yours.seasonalEff, sCost: season.yours.cost, sCond: season.yours.hoursCondensing / Math.max(1, season.yours.hoursOn) };
  }

  // ---------- show-the-math: every number on the page comes from one of these rows ----------
  function calcSheet() {
    const r = hr, bld = r.building, dec = r.decoupler, u = r.units[0], e = P.emitter, rs = P.reset, rows = [];
    const add = (id, group, label, formula, plug, value, meaning) => rows.push({ id, group, label, formula, plug, value, meaning });
    const qd = P.designLoadKW, tb = P.balanceOatC;
    add('load', 'Weather → load', 'Heating load this hour', 'Q = Q<sub>design</sub> · (T<sub>balance</sub> − T<sub>out</sub>) / (T<sub>balance</sub> − T<sub>design</sub>)',
      `${mbh(qd)} · (${tF(tb)} − ${tF(r.oatC)}) / (${tF(tb)} − ${tF(P.designOatC)})`, X.qq('P', r.loadKW),
      'The campus loses heat in proportion to how far the outdoor air is below the temperature where the buildings heat themselves (lights, people, sun). Off above ' + tF(P.lockoutOatC) + '.');
    add('ts', 'Weather → load', 'Supply setpoint (reset)', 'T<sub>s</sub> = T<sub>hi</sub> + (T<sub>lo</sub> − T<sub>hi</sub>) · (T<sub>out</sub> − OAT<sub>cold</sub>) / (OAT<sub>mild</sub> − OAT<sub>cold</sub>), held flat outside',
      `${tF(rs.hwsHiC)} + (${tF(rs.hwsLoC)} − ${tF(rs.hwsHiC)}) · (${tF(r.oatC)} − ${tF(rs.oatLoC)}) / (${tF(rs.oatHiC)} − ${tF(rs.oatLoC)})`, tFC(r.setpointC),
      'Milder weather needs less heat, so the water can be cooler; cooler supply means cooler return, and cooler return is what lets a condensing boiler condense.');
    const dTmD = (e.designSupplyC + e.designReturnC) / 2 - e.roomC;
    add('trcoil', 'Buildings', 'Water leaving the coils', 'Q = Q<sub>design</sub> · ((T<sub>s</sub> + T<sub>r</sub>)/2 − T<sub>room</sub>)<sup>n</sup> / ΔT<sub>m,design</sub><sup>n</sup> and Q = ṁ c<sub>p</sub> (T<sub>s</sub> − T<sub>r</sub>), solved for T<sub>r</sub> and ṁ',
      `Q ${mbh(r.loadKW)}, T<sub>s</sub> ${tF(r.setpointC)}, room ${tF(e.roomC)}, design mean ${X.q('dT', dTmD, 0)} above room, n = ${fmt(e.n, 2)}; flow ${X.q('flow', bld.coilKgS)}`,
      tFC(bld.trCoilC),
      bld.unmetKW > 1 ? `The supply is too cool for the radiators to put out this load even at full flow: ${mbh(bld.unmetKW)} short.` :
        'A radiator gives off heat in proportion to how far its average water temperature is above the room (to the power n). The valve throttles the flow until that matches the load; the slower the water, the colder it leaves.');
    add('tr', 'Buildings', 'Back from the buildings', P.valves === 'three-way' ? 'T<sub>ret</sub> = (ṁ<sub>coil</sub> T<sub>r</sub> + (ṁ<sub>design</sub> − ṁ<sub>coil</sub>) T<sub>s</sub>) / ṁ<sub>design</sub>' : 'T<sub>ret</sub> = (ṁ<sub>coil</sub> T<sub>r</sub> + (ṁ<sub>pump</sub> − ṁ<sub>coil</sub>) T<sub>s</sub>) / ṁ<sub>pump</sub>, ṁ<sub>pump</sub> = max(ṁ<sub>coil</sub>, min flow)',
      `coil ${X.q('flow', bld.coilKgS)} at ${tF(bld.trCoilC)}, pump ${X.q('flow', bld.secKgS)}, bypass ${X.q('flow', bld.secKgS - bld.coilKgS)} at ${tF(r.setpointC)}`, tFC(bld.returnC),
      P.valves === 'three-way' ? 'Three-way valves send the water the coil does not need straight back, still hot: it mixes into the return and warms it.' : 'Two-way valves only pass what the coils need; any bypass is the pump keeping its minimum flow, and that water comes back hot.');
    add('n', 'Plant', 'Boilers running', P.staging === 'manyLowFire' ? 'n = most boilers that each stay above min fire (at least enough for the load)' : 'n = fewest boilers whose capacity covers the load',
      `load ${mbh(bld.deliveredKW)}, each ${mbh(B.capacityKW(S, { enteringWaterC: bld.returnC }))} at full fire, min fire ${mbh(B.capacityKW(S, { enteringWaterC: bld.returnC }) / S.turndown)}, ${P.count} installed`,
      `${r.boilersOn} of ${P.count}${r.stagedForFlow ? ' (one more for flow)' : ''}`, r.stagedForFlow ? 'Load alone needed fewer, but their pumps would move less water than the buildings pull, and return water would run backward up the common pipe into the supply. So another boiler (and its pump) comes on for flow.' : P.staging === 'manyLowFire' ? 'Spreading the load keeps each burner gentle: the flue gas spends longer in the heat exchanger and leaves colder.' : 'Lead/lag: run one until it cannot keep up, then add the next. Fewer boilers, each working harder.');
    add('tin', 'Plant', 'Into the boiler (after the decoupler)', dec.direction === 'supply→return' ? 'T<sub>in</sub> = (F<sub>s</sub> T<sub>ret</sub> + (F<sub>p</sub> − F<sub>s</sub>) T<sub>s</sub>) / F<sub>p</sub>' : 'T<sub>in</sub> = T<sub>ret</sub> (return water runs up the common pipe instead)',
      `primary F<sub>p</sub> ${X.q('flow', r.primaryKgS)} (${P.piping === 'variable-primary' ? 'follows the buildings, boiler minimum kept' : `${r.boilersOn} boiler pump(s) at ${X.q('flow', B.designFlow(S))}`}), secondary F<sub>s</sub> ${X.q('flow', bld.secKgS)}, return ${tF(bld.returnC)}, supply ${tF(r.setpointC)}`,
      tFC(dec.boilerInC), dec.commonKgS > 1e-6 && dec.direction === 'supply→return' ? `The boiler pumps move ${X.q('flow', dec.commonKgS)} more than the buildings take. That extra hot water runs through the common pipe and warms the boiler's inlet by ${X.q('dT', dec.boilerInC - bld.returnC, 1)}.` :
        dec.direction === 'return→supply' ? 'The buildings pull more than the boilers push: return water runs up the common pipe and cools the supply.' : 'No blending: the boiler sees the buildings\' return water.');
    if (!u) {
      add('eff', 'Boiler', 'Efficiency', '—', 'no boiler running', '–', r.loadKW > 0 ? 'Nothing is firing.' : 'Warm enough that the plant is off.');
      return rows;
    }
    const lam = 1 + u.excessAir, comb = B.combustion(lam);
    add('fire', 'Boiler', 'Firing rate', 'firing = fuel in / rated input (below min fire the burner cycles at min fire)',
      `${fmt(u.inputKW)} kW in, ${fmt(S.ratedInputKW)} kW rated, min fire ${pct(1 / S.turndown, 0)}`, `${pct(u.firing, 0)}${u.cyclesPerHour > 0 ? `, on ${pct(u.onFraction, 0)} of the hour` : ''}`,
      'Modern burners turn down: the fan and gas valve slow together. Lower fire means less flue gas through the same heat exchanger.');
    add('ea', 'Combustion', 'Excess air', 'λ = (2 − O₂) / (2 − 9.52·O₂), excess air = λ − 1 (dry flue O₂ as a fraction)',
      `O₂ ${fmt(u.o2Pct, 2)} % (between ${fmt(S.o2LowPct, 1)} % at low fire and ${fmt(S.o2FullPct, 1)} % at full fire)`, `${pct(u.excessAir, 0)} excess air`,
      'Burners need some extra air to burn every bit of gas. The extra oxygen and nitrogen ride along, dilute the water vapour, and carry heat up the flue.');
    add('dew', 'Combustion', 'Flue gas dew point', 'x<sub>H₂O</sub> = 2 / (1 + 2 + 2(λ−1) + 7.52λ); p<sub>v</sub> = x · 101.3 kPa; T<sub>dp</sub> = T<sub>sat</sub>(p<sub>v</sub>) (IAPWS-IF97)',
      `x = 2 / ${fmt(comb.wet, 2)} = ${fmt(comb.h2oWetPct, 1)} %; p<sub>v</sub> = ${fmt(comb.pvKPa, 2)} kPa`, tFC(u.dewPointC),
      'Burning methane makes two molecules of water for every one of CO₂. If the flue gas is cooled below this temperature, that water condenses and gives back its latent heat (about 10 % of the fuel).');
    add('flue', 'Combustion', 'Flue gas leaving', 'T<sub>flue</sub> = T<sub>in</sub> + approach(firing)', `${tF(dec.boilerInC)} + ${X.q('dT', u.flueC - dec.boilerInC, 1)} (typical: ${X.q('dT', S.approachLowK, 0)} at min fire to ${X.q('dT', S.approachFullK, 0)} at full fire)`,
      tFC(u.flueC), 'The flue gas leaves near the coldest water it touches, which is the water coming in. That is why return temperature, not supply, decides condensing.');
    add('cond', 'Combustion', 'Water vapour condensed', 'n<sub>vapour</sub> = n<sub>dry</sub> · x<sub>sat</sub> / (1 − x<sub>sat</sub>), x<sub>sat</sub> = p<sub>sat</sub>(T<sub>flue</sub>) / P; condensed = 1 − n<sub>vapour</sub>/2',
      S.type === 'noncondensing' ? 'non-condensing heat exchanger: no condensate credit' : `p<sub>sat</sub>(${tF(u.flueC)}) = ${fmt(B.psatKPa(u.flueC), 2)} kPa`, pct(u.condensedFrac, 0),
      u.condensedFrac > 0 ? `About ${X.q('vol', u.condensateKgH, 1)} of water an hour run down the drain (slightly acidic: it needs a neutraliser).` : 'Flue above its dew point: all the water vapour leaves as steam, with its latent heat.');
    const L = u.losses, inn = u.inputKW;
    add('comb', 'Combustion', 'Combustion efficiency (flue and drain)', 'η<sub>comb</sub> = 1 − (dry gas + latent + vapour + condensate) / HHV',
      `dry ${pct(L.dry / inn)} + latent ${pct(L.latent / inn)} + vapour ${pct(L.vapour / inn)} + condensate ${pct(L.condensate / inn, 2)}`, pct(u.combustionEff),
      'Everything the flue gas and condensate carry out, measured against the fuel\'s higher heating value (the one gas is sold on).');
    add('jacket', 'Boiler', 'Jacket and purge losses', 'jacket = f · input<sub>rated</sub> · (T<sub>water</sub> − T<sub>room</sub>) / 50 K; purge = cycles · ṁ<sub>air</sub> c<sub>p</sub> (T<sub>water</sub> − T<sub>room</sub>) · t<sub>purge</sub>',
      `jacket ${fmt(L.jacket, 2)} kW, purge ${fmt(L.purge, 2)} kW${u.cyclesPerHour > 0 ? ` (${fmt(u.cyclesPerHour, 1)} cycles/h)` : ''}`, `${pct((L.jacket + L.purge) / inn)} of the fuel`,
      'The casing loses heat all hour whether the burner is working hard or idling, so it matters most at low load. Every restart blows room air through the hot boiler to clear it.');
    add('cyc', 'Boiler', 'Cycles per hour', 'cycles/h = 3600 · Q<sub>min</sub> / (C · ΔT<sub>diff</sub>) · f (1 − f), f = Q / Q<sub>min</sub>',
      `Q<sub>min</sub> ${fmt(S.ratedInputKW / S.turndown * u.combustionEff)} kW, C = ${X.q('vol', S.cycleWaterKg)} of water, ΔT ${X.q('dT', S.diffK)}`, u.cyclesPerHour > 0 ? fmt(u.cyclesPerHour, 1) : '0 (modulating)',
      u.cyclesPerHour > 0 ? 'The load is under what the burner can turn down to, so it heats the water past setpoint, shuts off, and waits. Most cycles happen at half the min-fire load.' : 'The load is inside the burner\'s range, so it modulates instead of switching on and off.');
    add('eff', 'Boiler', 'Boiler efficiency this hour', 'η = heat to water / fuel in (HHV)', `${fmt(r.outputKW)} kW ÷ ${fmt(r.gasKW)} kW (all boilers)`, pct(r.efficiency),
      'What you pay for and what the water gets. Rated efficiency is measured at 80 °F in, 180 °F out (DOE / AHRI 1500); real plants rarely return water that cold.');
    add('gas', 'Meter', 'Gas and CO₂ this hour', 'therms = kWh ÷ 29.307; CO₂ = therms × 0.1 MMBtu × 53.06 kg (EPA)', `${fmt(r.gasKW)} kWh of gas`, `${fmt(r.gasThermsH, 1)} therms, ${fmt(r.co2KgH)} kg CO₂, $${fmt(r.gasThermsH * p.gasPrice, 2)}`,
      'A therm is 100,000 Btu of gas. The CO₂ follows the carbon in the fuel, not the efficiency: saving fuel is the only way to cut it here.');
    const t = season.yours;
    add('season', 'Season', 'Season efficiency (your settings)', 'η<sub>season</sub> = Σ (hours × heat out) / Σ (hours × fuel in), over ' + X.q('dT', U.dC(2), [0, 1]) + ' bins of a made-up year',
      `${fmt(t.outKWh / 1000)} MWh out ÷ ${fmt(t.gasKWh / 1000)} MWh of gas; condensing ${fmt(t.hoursCondensing)} of ${fmt(t.hoursOn)} hours`, pct(t.seasonalEff),
      'One cold-day efficiency tells you little; the season is mostly mild hours at low load, where reset, piping and cycling decide.');
    return rows;
  }

  // ---------- tiles ----------
  function tiles() {
    const r = hr, u = r.units[0];
    const T = (c) => X.qs('T', c, 1);
    const list = [
      { id: 'load', v: X.qs('P', r.loadKW), k: 'Heating load', bad: r.unmetKW > 1 },
      { id: 'ts', v: T(r.setpointC), k: 'Supply setpoint (reset)' },
      { id: 'tr', v: T(r.building.returnC), k: 'Back from the buildings' },
      { id: 'tin', v: T(r.decoupler.boilerInC), k: 'Into the boiler', bad: u && u.flueC > u.dewPointC && S.type === 'condensing' },
      { id: 'flue', v: u ? `${X.q('T', u.flueC, 0)}<small>dew point ${X.q('T', u.dewPointC, 0)}</small>` : '–', k: 'Flue gas vs its dew point' },
      { id: 'n', v: `${r.boilersOn} on<small>at ${pct(r.firing, 0)} fire</small>`, k: 'Boilers running' },
      { id: 'eff', v: u ? `${pct(r.efficiency)}<small>combustion ${pct(u.combustionEff)}</small>` : '–', k: 'Efficiency (HHV)' },
      { id: 'gas', v: `${fmt(r.gasThermsH, 1)} therms/h<small>${fmt(r.co2KgH)} kg CO₂/h</small>`, k: 'Gas and CO₂' },
      { id: 'cyc', v: `${fmt(r.cyclesPerHour, 1)}<small>${r.cyclesPerHour > 0 ? 'cycling under min fire' : 'modulating'}</small>`, k: 'Cycles per hour', bad: r.cyclesPerHour > 4 },
      { id: 'season', v: `${pct(season.yours.seasonalEff)}<small>$${fmt(season.yours.cost)} a year</small>`, k: 'Season efficiency' },
    ];
    document.getElementById('tiles').innerHTML = list.map((t) =>
      `<button class="tile${t.bad ? ' bad' : ''}${t.id === openId ? ' open' : ''}" data-calc="${t.id}"><div class="v">${t.v}</div><div class="k">${t.k}</div></button>`).join('');
    const ln = document.getElementById('hourline');
    ln.innerHTML = r.loadKW > 0 ? `At <b>${tF(r.oatC)}</b> outside the campus needs <b>${mbh(r.loadKW)}</b>. ${r.boilersOn} boiler${r.boilersOn === 1 ? '' : 's'} at ${pct(r.firing, 0)} fire, water in at ${tF(r.decoupler.boilerInC)}: ${u && u.condensedFrac > 0 ? `<b>condensing</b> (${pct(u.condensedFrac, 0)} of the vapour)` : '<b>not condensing</b>'}, ${pct(r.efficiency)} efficient.`
      : `At ${tF(r.oatC)} outside the plant is off (warm-weather shutdown at ${tF(P.lockoutOatC)}).`;
  }
  const clickCalc = (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc, e.currentTarget.id === 'sheet'); };
  document.getElementById('tiles').addEventListener('click', clickCalc);
  document.getElementById('sheet').addEventListener('click', clickCalc);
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
  function sheetTable() {
    document.getElementById('sheet').innerHTML = `<table class="sheet"><thead><tr><th>Step</th><th>Quantity</th><th>Result</th></tr></thead><tbody>${
      sheet.map((s) => `<tr data-calc="${s.id}" class="${s.id === openId ? 'open' : ''}"><td class="muted">${s.group}</td><td>${s.label}</td><td>${s.value}</td></tr>`).join('')}</tbody></table>`;
  }

  function warnings() {
    const r = hr, w = [];
    if (r.unmetKW > 1) w.push(`Short by ${mbh(r.unmetKW)}: ${r.building.unmetKW > 1 ? 'the supply water is too cool for the radiators at this outdoor temperature (raise the cold end of the reset, or the radiators\u2019 design supply is higher than the reset gives).' : 'not enough boiler capacity running (or the decoupler is pulling return water into the supply).'}`);
    for (const n of (r.units[0] || { notes: [] }).notes) if (/corrosion|minimum/.test(n)) w.push(n);
    if (r.decoupler.direction === 'return→supply' && r.decoupler.commonKgS > 0.01) w.push(`The buildings pull ${X.q('flow', r.decoupler.commonKgS)} more than the boiler pumps push: return water runs backward through the common pipe and cools the supply to ${tF(r.decoupler.supplyC)}.`);
    if (season.yours.unmetKWh > 1) {
      const below = season.bins.filter((b) => b.oatC < P.designOatC - 0.5).reduce((a, b) => a + b.hours, 0);
      const allShort = season.rows.every((r) => r.totals.unmetKWh > 1);
      w.push(`Over the season ${X.q('energy', season.yours.unmetKWh, 1)} of heat is not delivered. ` + (allShort && below > 0
        ? `The year has ${fmt(below)} hours colder than the design day (${tF(P.designOatC)}); radiators sized for the design day cannot keep up below it, whatever the reset. That is what a 99.6 % design means.`
        : 'Your reset schedule leaves the radiators too cool on some hours: raise its cold end or check the boiler count.'));
    }
    const el = document.getElementById('warn');
    el.hidden = !w.length;
    el.innerHTML = w.map((x) => `<p>${x}</p>`).join('');
  }

  // ---------- what changed ----------
  const MET = [
    { k: 'load', label: 'Load', f: (v) => mbh(v) }, { k: 'ts', label: 'Supply', f: (v) => tF(v) }, { k: 'tr', label: 'Return', f: (v) => tF(v) },
    { k: 'tin', label: 'Into boiler', f: (v) => tF(v) }, { k: 'n', label: 'Boilers on', f: (v) => fmt(v) }, { k: 'fire', label: 'Firing', f: (v) => pct(v, 0) },
    { k: 'flue', label: 'Flue', f: (v) => tF(v) }, { k: 'dew', label: 'Dew point', f: (v) => tF(v) }, { k: 'eff', label: 'Efficiency', f: (v) => pct(v) },
    { k: 'therms', label: 'Gas', f: (v) => `${fmt(v, 2)} therms/h` }, { k: 'cyc', label: 'Cycles/h', f: (v) => fmt(v, 1) },
    { k: 'sEff', label: 'Season efficiency', f: (v) => pct(v) }, { k: 'sCost', label: 'Season gas cost', f: (v) => `$${fmt(v)}` }, { k: 'sCond', label: 'Season hours condensing', f: (v) => pct(v, 0) },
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

  // ---------- xy charts (canvas, no library; same look as the ground-loop page) ----------
  const charts = [];
  let hoverX = null;
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) hi = lo + 1;
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(8));
    return out;
  }
  function chart(host, spec) {
    const box = document.createElement('div');
    box.className = 'chart';
    box.innerHTML = '<h3><span class="t"></span><span class="n"></span></h3><div class="legend"></div><canvas role="img"></canvas><div class="read muted"></div>';
    host.appendChild(box);
    const c = { box, canvas: box.querySelector('canvas'), spec };
    c.canvas.style.height = (spec.height || 210) + 'px';
    c.update = (sp) => { c.spec = sp; head(c); draw(c); };
    c.canvas.addEventListener('mousemove', (e) => {
      if (!c.geom) return;
      const rct = c.canvas.getBoundingClientRect();
      const x = c.geom.inv(e.clientX - rct.left);
      if (c.spec.group) { hoverX = { g: c.spec.group, x }; charts.filter((o) => o.spec.group === c.spec.group).forEach(draw); } else { c.hx = x; draw(c); }
    });
    c.canvas.addEventListener('mouseleave', () => { hoverX = null; c.hx = null; charts.forEach(draw); });
    charts.push(c);
    head(c); draw(c);
    return c;
  }
  function head(c) {
    const sp = c.spec;
    c.box.querySelector('.t').textContent = sp.title;
    c.box.querySelector('.n').textContent = sp.note || '';
    c.canvas.setAttribute('aria-label', sp.title);
    c.box.querySelector('.legend').innerHTML = sp.series.map((s) =>
      `<span><i class="${s.dash ? 'dash' : ''}" style="background-color:${s.dash ? 'transparent' : css(s.color)};color:${css(s.color)}"></i>${s.name}</span>`).join('');
  }
  function draw(c) {
    const { canvas, spec } = c;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, chh = canvas.clientHeight;
    if (!cw) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(chh * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(chh * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, chh);
    const pad = { l: 52, r: 12, t: 10, b: 30 };
    const w = cw - pad.l - pad.r, h = chh - pad.t - pad.b;
    let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
    for (const s of spec.series) {
      const xs = s.x || spec.x;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v)) continue;
        xLo = Math.min(xLo, xs[i]); xHi = Math.max(xHi, xs[i]); yLo = Math.min(yLo, v); yHi = Math.max(yHi, v);
      }
    }
    if (spec.xRange) [xLo, xHi] = spec.xRange;
    if (spec.yMin !== undefined) yLo = Math.min(yLo, spec.yMin);
    if (spec.yMax !== undefined) yHi = Math.max(yHi, spec.yMax);
    for (const m of spec.hlines || []) { yLo = Math.min(yLo, m.y); yHi = Math.max(yHi, m.y); }
    if (!isFinite(yLo)) { yLo = 0; yHi = 1; }
    const span = yHi - yLo || 1;
    const yt = niceTicks(yLo - 0.04 * span, yHi + 0.04 * span, 4);
    yLo = Math.min(yLo, yt[0]); yHi = Math.max(yHi, yt[yt.length - 1]);
    const X = (v) => pad.l + ((v - xLo) / (xHi - xLo || 1)) * w;
    const Y = (v) => pad.t + h - ((v - yLo) / (yHi - yLo)) * h;
    c.geom = { inv: (px) => xLo + ((px - pad.l) / w) * (xHi - xLo) };
    g.font = '11px system-ui, sans-serif';
    for (const b of spec.bands || []) {
      const a = Math.max(xLo, b.from), z = Math.min(xHi, b.to);
      if (z <= a) continue;
      g.fillStyle = css(b.color); g.globalAlpha = b.alpha || 0.12; g.fillRect(X(a), pad.t, X(z) - X(a), h); g.globalAlpha = 1;
      g.fillStyle = css('--ink2'); g.textAlign = 'left'; g.textBaseline = 'top';
      if (X(z) - X(a) > 40) g.fillText(b.label, X(a) + 4, pad.t + 2);
    }
    g.lineWidth = 1; g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2'); g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of yt) { g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(pad.l + w, Y(v)); g.stroke(); g.fillText(spec.yFmt ? spec.yFmt(v) : v.toLocaleString('en-US'), pad.l - 6, Y(v)); }
    g.save(); g.translate(11, pad.t + h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(spec.unit, 0, 0); g.restore();
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const v of niceTicks(xLo, xHi, 7)) { if (v < xLo - 1e-9 || v > xHi + 1e-9) continue; g.fillText(spec.xFmt ? spec.xFmt(v) : v.toLocaleString('en-US'), X(v), pad.t + h + 5); }
    g.fillText(spec.xLabel || '', pad.l + w / 2, pad.t + h + 17);
    for (const m of spec.hlines || []) {
      g.strokeStyle = css(m.color || '--ink2'); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(pad.l, Y(m.y)); g.lineTo(pad.l + w, Y(m.y)); g.stroke(); g.setLineDash([]);
      g.fillStyle = css(m.color || '--ink2'); g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText(m.label, pad.l + w - 2, Y(m.y) - 1);
    }
    g.save(); g.beginPath(); g.rect(pad.l, pad.t, w, h); g.clip();
    for (const s of spec.series) {
      const xs = s.x || spec.x;
      g.strokeStyle = css(s.color); g.lineWidth = s.width || 2; g.setLineDash(s.dash ? [5, 4] : []);
      g.beginPath();
      let pen = false;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v)) { pen = false; continue; }
        const x = X(xs[i]), y = Y(v);
        if (s.step && pen) { g.lineTo(x, Y(s.data[i - 1])); }
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke(); g.setLineDash([]);
    }
    for (const pt of spec.points || []) {
      if (!isFinite(pt.x) || !isFinite(pt.y)) continue;
      g.fillStyle = css(pt.color || '--ink'); g.strokeStyle = css('--surface'); g.lineWidth = 2;
      g.beginPath(); g.arc(X(pt.x), Y(pt.y), 5, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = css('--ink'); g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText(pt.label || '', X(pt.x) + 7, Y(pt.y) - 3);
    }
    g.restore();
    let row = 0;
    for (const m of spec.marks || []) {
      if (!isFinite(m.x) || m.x < xLo || m.x > xHi) continue;
      g.strokeStyle = css(m.color); g.lineWidth = m.width || 1.5; g.setLineDash(m.dash ? [3, 3] : []);
      g.beginPath(); g.moveTo(X(m.x), pad.t); g.lineTo(X(m.x), pad.t + h); g.stroke(); g.setLineDash([]);
      g.fillStyle = css(m.color); g.textBaseline = 'top';
      const right = X(m.x) > pad.l + w - 90;
      g.textAlign = right ? 'right' : 'left';
      g.fillText(m.label, X(m.x) + (right ? -3 : 3), pad.t + 12 + 12 * (row++ % 3));
    }
    const hx = spec.group ? (hoverX && hoverX.g === spec.group ? hoverX.x : null) : c.hx;
    const read = c.box.querySelector('.read');
    if (hx !== null && hx !== undefined && hx >= xLo && hx <= xHi) {
      const parts = [];
      g.strokeStyle = css('--ink2'); g.lineWidth = 1; g.beginPath(); g.moveTo(X(hx), pad.t); g.lineTo(X(hx), pad.t + h); g.stroke();
      for (const s of spec.series) {
        const xs = s.x || spec.x;
        let bi = -1, bd = Infinity;
        for (let i = 0; i < xs.length; i++) { const dd = Math.abs(xs[i] - hx); if (dd < bd && isFinite(s.data[i])) { bd = dd; bi = i; } }
        if (bi < 0) continue;
        const v = s.data[bi];
        g.fillStyle = css(s.color); g.strokeStyle = css('--surface'); g.lineWidth = 2;
        g.beginPath(); g.arc(X(xs[bi]), Y(v), 4, 0, Math.PI * 2); g.fill(); g.stroke();
        parts.push(`${s.name} ${spec.vFmt ? spec.vFmt(v) : fmt(v, 1)}`);
      }
      read.textContent = `${spec.hxFmt ? spec.hxFmt(hx) : fmt(hx, 1)} · ${parts.join(' · ')}`;
    } else read.textContent = '\u00a0';
  }
  window.addEventListener('resize', () => charts.forEach(draw));

  // ---------- the "why" charts ----------
  const FIRES = [[0, '--s1', 'min fire'], [0.25, '--s3', '25 %'], [0.5, '--s4', '50 %'], [1, '--s2', 'full fire']];
  function whySpecs() {
    const xC = []; for (let f = 60; f <= 200; f += 2) xC.push(U.C(f)); // the grid stays every 2 °F; shown in the reader's units
    const x = xC.map(tv);
    const u = hr.units[0];
    const effAt = (fire, ewtC) => {
      const fr = Math.max(fire, 1 / S.turndown);
      const ce = B.combustionEff(S, fr, ewtC);
      return 100 * (ce.eff - B.jacketKW(S, ewtC + 5, D.airC) / (S.ratedInputKW * fr));
    };
    const dewFull = B.combustion(B.lambdaFromO2(S.o2FullPct / 100)).dewPointC;
    const effChart = {
      title: 'Efficiency vs water into the boiler', note: `${S.type === 'noncondensing' ? 'non-condensing' : 'condensing'}, at four firing rates`, unit: '% (HHV)', x, xLabel: `water into the boiler (${Ts()})`,
      series: FIRES.map(([f, col, name]) => ({ name: f === 0 ? `min fire (${fmt(100 / S.turndown)} %)` : name, color: col, data: xC.map((c) => effAt(f, c)) })),
      marks: [{ x: tv(dewFull - S.approachFullK), label: `condensing starts (full fire) ${tF(dewFull - S.approachFullK)}`, color: '--s8', dash: true },
        { x: tv(U.C(80)), label: `rating test: ${tF(U.C(80))} in`, color: '--ink2', dash: true }],
      points: u ? [{ x: tv(hr.decoupler.boilerInC), y: 100 * hr.efficiency, label: 'this hour', color: '--ink' }] : [],
      vFmt: (v) => `${fmt(v, 1)} %`, hxFmt: (v) => `${fmt(v)} ${Ts()} in`,
    };
    const ox = []; for (let o = 0; o <= 10.01; o += 0.25) ox.push(o);
    const dewChart = {
      title: 'Flue gas dew point vs excess air', note: 'more air dilutes the water vapour', unit: Ts(), x: ox, xLabel: 'flue O₂, dry (%)',
      series: [{ name: 'dew point', color: '--s7', data: ox.map((o) => tv(B.combustion(B.lambdaFromO2(o / 100)).dewPointC)) }],
      hlines: u ? [{ y: tv(u.flueC), label: `flue this hour ${X.q('T', u.flueC)}`, color: '--s2' }] : [],
      marks: u ? [{ x: u.o2Pct, label: `O₂ this hour ${fmt(u.o2Pct, 1)} %`, color: '--ink' }] : [],
      vFmt: (v) => fmt(v, 1), hxFmt: (v) => `O₂ ${fmt(v, 2)} % = ${fmt(100 * (B.lambdaFromO2(v / 100) - 1))} % excess air`,
    };
    return [effChart, dewChart];
  }
  // Why short-cycling wastes fuel (improvement 8; book check 11 % at run fraction 0.5, C_D 0.2: 1/(1 − 0.2·0.5) − 1): one boiler's efficiency across low loads, with and without the C_D lump.
  function cycleSpec() {
    const lx = []; for (let p = 1; p <= 40; p += 0.5) lx.push(p);
    const ewt = hr.units[0] ? hr.decoupler.boilerInC : U.C(120);
    const effAtLoad = (sp, pct) => {
      const r = B.simulate(sp, { mode: 'heat', loadKW: sp.ratedInputKW * pct / 100, enteringWaterC: ewt, leavingSetpointC: ewt + 11, oatC: 5 });
      return r.inputKW > 0 ? 100 * r.efficiency : NaN;
    };
    const s0 = Object.assign({}, S, { cdCycling: 0 }), sHi = Object.assign({}, S, { cdCycling: 0.25 });
    return {
      title: 'Efficiency vs load on one boiler', note: `water in ${X.q('T', ewt)}; below min fire the burner cycles`, unit: '% (HHV)', x: lx,
      xLabel: 'load (% of one boiler\u2019s rated input)',
      series: [{ name: 'purge only (C_D 0)', color: '--s3', data: lx.map((p) => effAtLoad(s0, p)) },
        { name: `this page (C_D ${fmt(S.cdCycling || 0, 2)})`, color: '--s2', data: lx.map((p) => effAtLoad(S, p)) },
        { name: 'C_D 0.25 (top of the range)', color: '--s8', data: lx.map((p) => effAtLoad(sHi, p)) }],
      marks: [{ x: 100 / S.turndown, label: `min fire ${fmt(100 / S.turndown)} %: cycling below`, color: '--ink2', dash: true }],
      vFmt: (v) => `${fmt(v, 1)} %`, hxFmt: (v) => `${fmt(v, 1)} % load`,
    };
  }
  function whyLine() {
    const u = hr.units[0];
    const el = document.getElementById('why');
    if (!u) { el.textContent = 'No boiler is firing at this hour.'; return; }
    el.innerHTML = `Burning methane makes 2 molecules of water per molecule of CO₂. At ${fmt(u.o2Pct, 1)} % O₂ that vapour is ${fmt(B.combustion(1 + u.excessAir).h2oWetPct, 1)} % of the flue gas, so it
      condenses below <b>${tF(u.dewPointC)}</b>. The flue leaves about ${X.q('dT', u.flueC - hr.decoupler.boilerInC)} above the water coming in (${tF(hr.decoupler.boilerInC)}), at <b>${tF(u.flueC)}</b>:
      ${u.flueC < u.dewPointC && S.type !== 'noncondensing' ? `below the dew point, so ${pct(u.condensedFrac, 0)} of the vapour gives back its latent heat.` : 'above the dew point, so the latent heat (about a tenth of the fuel) goes up the flue.'}`;
  }
  function lossBars() {
    const L = { heat: hr.outputKW, dry: 0, latent: 0, vapour: 0, condensate: 0, jacket: 0, purge: 0, startup: 0 };
    for (const u of hr.units) for (const k of Object.keys(u.losses)) L[k] += u.losses[k];
    const tot = hr.gasKW, host = document.getElementById('losses');
    if (!(tot > 0)) { host.innerHTML = '<p class="muted">No fuel burned this hour.</p>'; return; }
    const parts = [['heat', 'into the water', '--s6'], ['latent', 'latent heat of vapour not condensed', '--s7'], ['dry', 'hot dry flue gas', '--s2'],
      ['vapour', 'sensible heat of vapour', '--s4'], ['condensate', 'warm condensate', '--s1'], ['jacket', 'jacket (casing)', '--s5'], ['purge', 'purge air on restarts', '--s8'], ['startup', 'other start-up losses (C_D)', '--s7']];
    host.innerHTML = parts.map(([k, name, col]) => `<div class="lb"><span class="lbn">${name}</span><span class="lbb"><i style="width:${(100 * L[k]) / tot}%;background:${css(col)}"></i></span><span class="lbv">${pct(L[k] / tot)} · ${X.q('P', L[k])}</span></div>`).join('');
    document.getElementById('loss-note').textContent = `${X.q('P', tot)} of gas (HHV)`;
  }

  // ---------- day view ----------
  function daySpecs() {
    const x = day.map((d) => d.h), R = day.map((d) => d.r);
    const common = { x, group: 'day', xLabel: 'hour of day', hxFmt: (v) => `${String(Math.round(v)).padStart(2, '0')}:00`, height: 190 };
    return [
      Object.assign({}, common, { title: 'Water and outdoor temperatures', unit: Ts(), vFmt: (v) => `${fmt(v)} ${Ts()}`, series: [
        { name: 'supply', color: '--s2', data: R.map((r) => tv(r.setpointC)) },
        { name: 'into boiler', color: '--s4', data: R.map((r) => tv(r.decoupler.boilerInC)) },
        { name: 'back from buildings', color: '--s1', data: R.map((r) => tv(r.building.returnC)) },
        { name: 'flue dew point', color: '--s7', dash: true, data: R.map((r) => (r.units[0] ? tv(r.units[0].dewPointC) : NaN)) },
        { name: 'outdoor', color: '--ink2', dash: true, data: R.map((r) => tv(r.oatC)) }] }),
      Object.assign({}, common, { title: 'Efficiency and firing', unit: '%', yMin: 0, yMax: 100, vFmt: (v) => `${fmt(v, 1)} %`, series: [
        { name: 'efficiency', color: '--s6', data: R.map((r) => 100 * r.efficiency) },
        { name: 'firing rate', color: '--s2', data: R.map((r) => 100 * r.firing) },
        { name: 'burner on (share of hour)', color: '--s1', dash: true, data: R.map((r) => 100 * r.onFraction) }] }),
      Object.assign({}, common, { title: 'Load, boilers on, cycles', unit: `${X.sym('P')} ÷ 100 · count`, yMin: 0, vFmt: (v) => fmt(v, 1), series: [
        { name: `load (${X.sym('P')} ÷ 100)`, color: '--s1', data: R.map((r) => X.v('P', r.loadKW) / 100) },
        { name: 'boilers on', color: '--s2', step: true, data: R.map((r) => r.boilersOn) },
        { name: 'cycles / hour', color: '--s8', data: R.map((r) => r.cyclesPerHour) }] }),
      Object.assign({}, common, { title: 'Gas', unit: 'therms/h', yMin: 0, vFmt: (v) => `${fmt(v, 2)} therms/h`, series: [
        { name: 'gas', color: '--s5', data: R.map((r) => r.gasThermsH) }] }),
    ];
  }

  // ---------- season ----------
  function seasonTable() {
    const rows = season.rows;
    const best = Math.max(...rows.map((r) => r.totals.seasonalEff));
    document.getElementById('season-table').innerHTML = `<table class="sheet" data-sort="boiler-season"><thead><tr><th>Reset schedule</th><th>Season efficiency</th><th>Hours condensing</th><th>Gas</th><th>Cost</th><th>CO₂</th><th>Heat not delivered</th></tr></thead><tbody>${
      rows.map((r) => { const t = r.totals; return `<tr class="${r.id === 'yours' ? 'open' : ''}"><td>${r.name}</td><td>${t.seasonalEff === best ? '<b>' : ''}${pct(t.seasonalEff)}${t.seasonalEff === best ? '</b>' : ''}</td><td>${pct(t.hoursCondensing / Math.max(1, t.hoursOn), 0)}</td><td>${fmt(t.therms)} therms</td><td>$${fmt(t.cost)}</td><td>${fmt(t.co2Kg / 1000, 1)} t</td><td>${t.unmetKWh > 1 ? `<b>${X.q('energy', t.unmetKWh, 1)}</b>` : '0'}</td></tr>`; }).join('')}</tbody></table>`;
    const a = rows[0].totals, y = season.yours;
    document.getElementById('season-line').innerHTML = `Over a made-up year (${fmt(y.hoursOn)} heating hours), your reset runs at <b>${pct(y.seasonalEff)}</b> and condenses ${pct(y.hoursCondensing / Math.max(1, y.hoursOn), 0)} of the hours.
      Against no reset that is ${y.therms <= a.therms ? `<b>${fmt(a.therms - y.therms)} therms</b> ($${fmt(a.cost - y.cost)}, ${fmt((a.co2Kg - y.co2Kg) / 1000, 1)} t CO₂) saved` : `${fmt(y.therms - a.therms)} therms more`}.`;
  }
  function seasonSpecs() {
    const x = season.xs.map((f) => tv(U.C(f)));
    const bx = season.bins.map((b) => tv(b.oatC));
    return [
      { title: 'Season efficiency vs supply at mild weather', note: `cold end held at ${tF(p.resetHwsHiC)}`, unit: '% (HHV)', x, xLabel: `reset: supply at mild weather (${Ts()})`,
        series: [{ name: 'primary/secondary', color: '--s2', data: season.sweep[0].map((t) => 100 * t.seasonalEff) },
          { name: 'variable primary', color: '--s1', data: season.sweep[1].map((t) => 100 * t.seasonalEff) }],
        marks: [{ x: tv(p.resetHwsLoC), label: `yours ${X.q('T', p.resetHwsLoC)}`, color: '--ink' }], vFmt: (v) => `${fmt(v, 1)} %`, hxFmt: (v) => `mild-weather supply ${fmt(v)} ${Ts()}` },
      { title: `Hours in each ${X.q('dT', U.dC(2), [0, 1])} outdoor bin`, note: 'the made-up climate', unit: 'hours', x: bx, xLabel: `outdoor air (${Ts()})`, yMin: 0,
        series: [{ name: 'hours', color: '--s3', step: true, data: season.bins.map((b) => b.hours) }],
        marks: [{ x: tv(p.oatC), label: 'your hour', color: '--ink' }, { x: tv(P.lockoutOatC), label: 'plant off above', color: '--ink2', dash: true }],
        vFmt: (v) => `${fmt(v)} h`, hxFmt: (v) => `${fmt(v)} ${Ts()}` },
    ];
  }

  // ---------- how sure ----------
  function howSure() {
    const rows = [
      ['Combustion and dew point', 'methane stoichiometry; IAPWS-IF97', 'gas = pure methane (real gas has a little ethane: dew point ~1 °F higher); dry combustion air', 'Purdue ME 418 table within ±0.75 pt; IF97 tables exact', 'high'],
      ['Efficiency by losses', 'heat-loss (indirect) method, HHV basis', 'mean heat capacities; no CO or unburned gas; flue leaves a "typical" approach above the inlet water', 'Purdue table; rated point lands mid-90s %', 'high for the shape, medium for any one product'],
      ['Approach vs firing rate', 'linear from min to full fire (typical)', 'real heat exchangers are not linear; no fouling', 'none: labelled typical', 'low-medium'],
      ['Cycling', 'on/off thermostat with a differential, anti-short-cycle cap, purge at full-fire airflow, plus a C_D part-load factor (0.2) for the other start-up losses', 'one lumped water mass; C_D is one number for every burner', 'energy closes to 1e-6; PLF pinned to the book formula (Wijeysundera 2016 p. 642)', 'medium'],
      ['Radiators and coils', 'Q ∝ ΔT_mean^n, valves throttle flow', 'every coil identical; no air-side or night setback', 'design hour returns the design return', 'medium'],
      ['Decoupler, staging', 'mixing at the common pipe; identical boilers', 'no pump curves; boiler pumps at fixed design flow', 'mass and energy close', 'high for the mixing, medium for the plant'],
      ['Season', 'bin method over a made-up climate', 'load depends on outdoor air only (no sun, people, schedule)', 'bins sum to 8,760 h', 'medium'],
    ];
    document.getElementById('howsure').innerHTML = `<table class="sheet"><thead><tr><th>Piece</th><th>Model</th><th>Leaves out</th><th>Checked against</th><th>Confidence</th></tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  // ---------- render ----------
  const hosts = { why: document.getElementById('why-charts'), cyc: document.getElementById('cycle-chart'), day: document.getElementById('day'), season: document.getElementById('season-charts') };
  let whyC = null, dayC = null, seasonC = null, cycC = null;
  function render() {
    tiles(); warnings(); whyLine(); lossBars(); seasonTable(); sheetTable();
    window.Machines.mount(document.getElementById('machine'), window.Machines.boiler(hr, P.count), (id) => openMath(id, true));
    const ws = whySpecs(), ds = daySpecs(), ss = seasonSpecs();
    if (!cycC) cycC = chart(hosts.cyc, cycleSpec()); else cycC.update(cycleSpec());
    if (!whyC) { whyC = ws.map((s) => chart(hosts.why, s)); dayC = ds.map((s) => chart(hosts.day, s)); seasonC = ss.map((s) => chart(hosts.season, s)); howSure(); }
    else { ws.forEach((s, i) => { whyC[i].update(s); }); ds.forEach((s, i) => { dayC[i].update(s); }); ss.forEach((s, i) => { seasonC[i].update(s); }); }
    if (openId) openMath(openId);
    document.body.dataset.ready = '1';
  }
  flush();
  Export.screen({ id: 'boiler', opts: () => ({ S, P, oatC: p.oatC, day, season }), title: 'Download the day (24 hours) as a CSV file; units in the header',
    extra: [{ label: 'Export efficiency sweep CSV', kind: 'sweep' }, { label: 'Export season table CSV', kind: 'season' }, { label: 'Export supply-reset sweep CSV', kind: 'supply' }] });
  window.BoilerPage = { p, flush, get hour() { return hr; }, get season() { return season; } };
})();
