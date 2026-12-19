/* ground-loop page: sliders -> GroundSim.run -> tiles, opened maths, sweep charts, pictures, long run, calc sheet. */
(function () {
  'use strict';
  const S = window.GroundSim;
  const U = S.U;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const fmt = (v, d = 0) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const KEY = 'ground-loop-params';

  const R = window.Ranges;
  const RKEY = 'ground-loop-ranges';
  const p = S.defaultParams();
  if (!/[?&]reset/.test(location.search)) { try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ } }

  // custom slider ranges (display units), remembered next to the other settings
  let custom = {};
  if (!/[?&]reset/.test(location.search)) { try { custom = JSON.parse(localStorage.getItem(RKEY) || '{}') || {}; } catch (e) { custom = {}; } }
  const saveRanges = () => { try { localStorage.setItem(RKEY, JSON.stringify(custom)); } catch (e) { /* private mode */ } };

  // ---------- controls: each slider moves in a natural unit and shows the other system beside it ----------
  const tC = (c) => `${fmt(U.F(c), 0)} °F (${fmt(c, 1)} °C)`;
  const CONTROLS = [
    { group: 'Well field' },
    { key: 'rows', label: 'Rows of bores', min: 1, max: 10, step: 1, show: (v) => fmt(v) },
    { key: 'cols', label: 'Bores per row', min: 1, max: 10, step: 1, show: (v) => fmt(v) },
    { key: 'depthM', label: 'Bore depth', min: 150, max: 650, step: 10, ui: U.ft, back: U.m, show: (v) => `${fmt(v)} ft (${fmt(U.m(v))} m)` },
    { key: 'spacingM', label: 'Spacing between bores', min: 10, max: 40, step: 1, ui: U.ft, back: U.m, show: (v) => `${fmt(v)} ft (${fmt(U.m(v), 1)} m)` },
    { group: 'In the bore' },
    { key: 'boreDiaM', label: 'Bore diameter', min: 4.5, max: 8, step: 0.25, ui: (m) => m * 39.3701, back: (i) => i / 39.3701, show: (v) => `${fmt(v, 2)} in (${fmt(v * 25.4)} mm)` },
    { key: 'pipe', label: 'U-tube (HDPE SDR-11)', type: 'select', options: Object.entries(S.PIPES).map(([k, v]) => [k, v.label + ' nominal']) },
    { key: 'uType', label: 'U-tubes per bore', type: 'select', options: [['single', 'single U'], ['double', 'double U (2 in parallel)']] },
    { key: 'shank', label: 'Where the pipes sit', type: 'select', options: Object.entries(S.SHANK) },
    { key: 'groutK', label: 'Grout conductivity', min: 0.6, max: 2.6, step: 0.05, show: (v) => `${fmt(v, 2)} W/m·K (${fmt(U.kIP(v), 2)} Btu/h·ft·°F)` },
    { group: 'Ground' },
    { key: 'soilK', label: 'Soil/rock conductivity', min: 0.8, max: 4, step: 0.05, show: (v) => `${fmt(v, 2)} W/m·K (${fmt(U.kIP(v), 2)} Btu/h·ft·°F)` },
    { key: 'soilCMJ', label: 'Soil heat capacity', min: 1.5, max: 3.5, step: 0.1, show: (v) => `${fmt(v, 1)} MJ/m³·K (${fmt(v * 14.911, 0)} Btu/ft³·°F)` },
    { key: 'tgC', label: 'Undisturbed ground temp', min: 40, max: 70, step: 1, ui: U.F, back: U.C, show: (v) => `${fmt(v)} °F (${fmt(U.C(v), 1)} °C)` },
    { group: 'Fluid and flow' },
    { key: 'fluid', label: 'Fluid', type: 'select', options: [['water', 'water'], ['pg', 'propylene glycol + water']] },
    { key: 'glycolPct', label: 'Glycol (by mass)', min: 0, max: 50, step: 5, show: (v) => `${fmt(v)} %` },
    { key: 'flowGpm', label: 'Flow per bore', min: 0.5, max: 25, step: 0.1, show: (v) => `${fmt(v, 1)} gpm (${fmt(v * 0.0630902, 3)} L/s)` },
    { group: 'Load at the ground (heat pump side)' },
    { key: 'mode', label: 'Design hour to show', type: 'select', options: [['heating', 'heating peak (winter)'], ['cooling', 'cooling peak (summer)']] },
    { key: 'heatKw', label: 'Peak heat taken from ground', min: 0, max: 400, step: 5, show: (v) => `${fmt(v)} kW (${fmt(U.tons(v * 1000), 1)} tons, ${fmt(U.btuh(v), 0)} kBtu/h)` },
    { key: 'coolKw', label: 'Peak heat put into ground', min: 0, max: 400, step: 5, show: (v) => `${fmt(v)} kW (${fmt(U.tons(v * 1000), 1)} tons, ${fmt(U.btuh(v), 0)} kBtu/h)` },
    { key: 'peakH', label: 'Peak lasts', min: 1, max: 12, step: 1, show: (v) => `${fmt(v)} h` },
    { key: 'heatEflh', label: 'Heating full-load hours a year', min: 0, max: 3000, step: 50, show: (v) => `${fmt(v)} h` },
    { key: 'coolEflh', label: 'Cooling full-load hours a year', min: 0, max: 3000, step: 50, show: (v) => `${fmt(v)} h` },
    { key: 'years', label: 'Years to look ahead', min: 1, max: 30, step: 1, show: (v) => `${fmt(v)} yr` },
    { group: 'Pumping' },
    { key: 'leadM', label: 'Run from bore to header (each way)', min: 10, max: 200, step: 5, ui: U.ft, back: U.m, show: (v) => `${fmt(v)} ft (${fmt(U.m(v))} m)` },
    { key: 'otherHeadFt', label: 'Other loop head (mains, heat-pump coil)', min: 0, max: 60, step: 1, show: (v) => `${fmt(v)} ft (${fmt(v * 2.989, 0)} kPa)` },
    { key: 'pumpEff', label: 'Pump wire-to-water efficiency', min: 0.3, max: 0.8, step: 0.01, ui: (x) => x, shown: 100, show: (v) => `${fmt(100 * v)} %` },
  ];

  const aside = document.getElementById('controls');
  const inputs = {};
  const uiVal = (c) => (c.type === 'select' ? p[c.key] : c.ui ? +c.ui(p[c.key]).toFixed(4) : p[c.key]);
  const defaults = {};
  for (const c of CONTROLS) {
    if (c.group) { continue; }
    if (c.type !== 'select') {
      defaults[c.key] = { min: c.min, max: c.max, step: c.step };
      const k = custom[c.key];
      if (k && R.parseBound(k.min) < R.parseBound(k.max)) { c.min = +k.min; c.max = +k.max; c.step = +k.step || c.step; } else delete custom[c.key];
    }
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
    aside.insertAdjacentHTML('beforeend', `<div class="ctl"><label for="${id}">${c.label}<output id="${id}-o">${c.show ? c.show(+v) : ''}</output></label>${body}</div>`);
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
  // min/max fields: Enter or blur applies, Esc cancels; bad input flashes red and reverts
  function wireBounds(c, el) {
    for (const which of ['min', 'max']) {
      const f = document.getElementById(`c-${c.key}-${which}`);
      let cancelled = false;
      const show = () => { f.value = R.toShown(c[which], c.shown || 1); };
      const apply = () => {
        // typed in shown units (e.g. %), worked in slider units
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
      f.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') f.blur();
        else if (e.key === 'Escape') { cancelled = true; show(); f.blur(); }
      });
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
  function syncEnabled() { inputs.glycolPct.disabled = p.fluid !== 'pg'; }
  syncEnabled();

  // ---------- run ----------
  let res = null, last = null, sheet = null, timer = null, openId = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 60); }
  function flush() {
    clearTimeout(timer);
    res = S.run(p);
    sheet = S.calcSheet(res);
    last = summary(res);
    render();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
  }
  function summary(r) {
    const d = r.design, b = d.bore;
    return { ewt: d.tout, lwt: d.tin, dT: Math.abs(d.dT), Re: b.Re, RbStar: b.RbStar, qp: Math.abs(d.qPk), pumpW: d.pumpW, total: d.pumpW + d.compW,
      gpt: d.gpmPerTon, drift: r.drift, best: r.best.gpm };
  }

  // ---------- tiles ----------
  const heating = () => p.mode === 'heating';
  function tiles() {
    const r = res, d = r.design, b = d.bore;
    const T = (c) => `${fmt(U.F(c), 1)} °F<small>${fmt(c, 1)} °C</small>`;
    const list = [
      { id: 'tout', v: T(d.tout), k: 'Water back to the heat pump (EWT)' },
      { id: 'tin', v: T(d.tin), k: heating() ? 'Coldest water (into the field)' : 'Hottest water (into the field)', bad: d.freezeRisk },
      { id: 'dT', v: `${fmt(U.dF(Math.abs(d.dT)), 1)} °F<small>${fmt(Math.abs(d.dT), 2)} K</small>`, k: 'ΔT through each bore' },
      { id: 'Re', v: `${fmt(b.Re)}<small>${b.regime}</small>`, k: 'Reynolds number in the pipe' },
      { id: 'RbStar', v: `${fmt(b.RbStar, 3)}<small>${fmt(U.rIP(b.RbStar), 3)} h·ft·°F/Btu</small>`, k: 'R_b* fluid → wall (m·K/W)' },
      { id: 'qp', v: `${fmt(U.btuhFt(Math.abs(d.qPk)), 1)} Btu/h·ft<small>${fmt(Math.abs(d.qPk), 1)} W/m</small>`, k: 'Heat per length of bore, peak' },
      { id: 'pump', v: `${fmt(d.pumpW / 1000, 2)} kW<small>${fmt(U.hp(d.pumpW), 1)} hp</small>`, k: 'Pump power' },
      { id: 'rule', v: `${fmt(d.gpmPerTon, 2)} gpm/ton<small>${fmt(d.hpPer100Tons, 1)} hp/100 tons</small>`, k: 'Flow per ton · pump grade' },
      { id: 'tbMonth', v: `${r.drift >= 0 ? '+' : ''}${fmt(U.dF(r.drift), 1)} °F<small>${r.drift >= 0 ? '+' : ''}${fmt(r.drift, 2)} K</small>`, k: `Ground drift, year 1 → ${p.years}` },
    ];
    document.getElementById('tiles').innerHTML = list.map((t) =>
      `<button class="tile${t.bad ? ' bad' : ''}${t.id === openId ? ' open' : ''}" data-calc="${t.id}"><div class="v">${t.v}</div><div class="k">${t.k}</div></button>`).join('');
  }
  document.getElementById('tiles').addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc); });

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

  function warnings() {
    const r = res, d = r.design, b = d.bore, w = [];
    if (!b.layout.ok) w.push('The pipes do not fit in this bore: make the bore wider or the pipe smaller.');
    if (heating() && d.freezeRisk) w.push(`Freeze risk: the water leaving the heat pump is ${fmt(U.F(d.tin), 1)} °F (${fmt(d.tin, 1)} °C), within 1.5 K of where this fluid freezes (${fmt(U.F(b.fp.freezeC), 1)} °F). Add glycol, more bore, or more flow.`);
    if (!heating() && d.tin > 35) w.push(`Hot loop: ${fmt(U.F(d.tin), 0)} °F leaving the heat pump is past what most water-source heat pumps accept (about 95–110 °F).`);
    if (r.capped) w.push('Some months asked for more full-load hours than the month has; those months were capped at 730 h.');
    if (b.vel > 3) w.push(`Velocity ${fmt(U.ft(b.vel), 1)} ft/s is high (noise, erosion, pump cost); 2–6 ft/s is the usual range.`);
    const el = document.getElementById('warn');
    el.hidden = !w.length;
    el.innerHTML = w.map((x) => `<p>${x}</p>`).join('');
  }

  // ---------- what changed ----------
  const MET = [
    { k: 'ewt', label: 'Water back to heat pump', f: (v) => `${fmt(U.F(v), 1)} °F` },
    { k: 'lwt', label: 'Water into the field', f: (v) => `${fmt(U.F(v), 1)} °F` },
    { k: 'dT', label: 'ΔT through the bore', f: (v) => `${fmt(U.dF(v), 1)} °F` },
    { k: 'Re', label: 'Reynolds number', f: (v) => fmt(v) },
    { k: 'RbStar', label: 'R_b*', f: (v) => `${fmt(v, 3)} m·K/W` },
    { k: 'pumpW', label: 'Pump power', f: (v) => `${fmt(v / 1000, 2)} kW` },
    { k: 'total', label: 'Heat pump + pump power', f: (v) => `${fmt(v / 1000, 1)} kW` },
    { k: 'gpt', label: 'gpm per ton', f: (v) => fmt(v, 2) },
    { k: 'best', label: 'Best flow (lowest total power)', f: (v) => `${fmt(v, 1)} gpm/bore` },
    { k: 'drift', label: 'Ground drift', f: (v) => `${fmt(U.dF(v), 2)} °F` },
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

  // ---------- xy charts (canvas, no library) ----------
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
    box.innerHTML = `<h3><span class="t"></span><span class="n"></span></h3><div class="legend"></div><canvas role="img"></canvas><div class="read muted"></div>`;
    host.appendChild(box);
    const c = { box, canvas: box.querySelector('canvas'), spec };
    c.canvas.style.height = (spec.height || 200) + 'px';
    c.update = (sp) => { c.spec = sp; head(c); draw(c); };
    c.canvas.addEventListener('mousemove', (e) => {
      if (!c.geom) return;
      const rct = c.canvas.getBoundingClientRect();
      const x = c.geom.inv(e.clientX - rct.left);
      if (c.spec.group) { hoverX = { g: c.spec.group, x }; charts.filter((o) => o.spec.group === c.spec.group).forEach(draw); }
      else { c.hx = x; draw(c); }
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
    const lx = spec.logX ? Math.log10 : (v) => v, ly = spec.logY ? Math.log10 : (v) => v;
    let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
    for (const s of spec.series) {
      const xs = s.x || spec.x;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v) || (spec.logY && v <= 0)) continue;
        if (spec.clipY && (v < spec.clipY[0] || v > spec.clipY[1])) continue;
        xLo = Math.min(xLo, xs[i]); xHi = Math.max(xHi, xs[i]);
        yLo = Math.min(yLo, v); yHi = Math.max(yHi, v);
      }
    }
    if (spec.xRange) [xLo, xHi] = spec.xRange;
    if (spec.yMin !== undefined) yLo = Math.min(yLo, spec.yMin);
    if (spec.yMax !== undefined) yHi = Math.max(yHi, spec.yMax);
    for (const m of spec.hlines || []) { yLo = Math.min(yLo, m.y); yHi = Math.max(yHi, m.y); }
    if (!isFinite(yLo)) { yLo = 0; yHi = 1; }
    let yt;
    if (spec.logY) {
      const a = Math.floor(Math.log10(yLo)), b = Math.ceil(Math.log10(yHi));
      yt = []; for (let k = a; k <= b; k++) yt.push(Math.pow(10, k));
      yLo = yt[0]; yHi = yt[yt.length - 1];
    } else {
      const span = yHi - yLo || 1;
      yt = niceTicks(yLo - 0.04 * span, yHi + 0.04 * span, 4);
      yLo = Math.min(yLo, yt[0]); yHi = Math.max(yHi, yt[yt.length - 1]);
    }
    const X = (v) => pad.l + ((lx(v) - lx(xLo)) / (lx(xHi) - lx(xLo))) * w;
    const Y = (v) => pad.t + h - ((ly(v) - ly(yLo)) / (ly(yHi) - ly(yLo))) * h;
    c.geom = { inv: (px) => { const f = (px - pad.l) / w; const u = lx(xLo) + f * (lx(xHi) - lx(xLo)); return spec.logX ? Math.pow(10, u) : u; } };
    g.font = '11px system-ui, sans-serif';
    // bands (e.g. laminar flow)
    for (const b of spec.bands || []) {
      const a = Math.max(xLo, b.from), z = Math.min(xHi, b.to);
      if (z <= a) continue;
      g.fillStyle = css(b.color); g.globalAlpha = b.alpha || 0.12;
      g.fillRect(X(a), pad.t, X(z) - X(a), h);
      g.globalAlpha = 1; g.fillStyle = css('--ink2'); g.textAlign = 'left'; g.textBaseline = 'top';
      if (X(z) - X(a) > 40) g.fillText(b.label, X(a) + 4, pad.t + 2);
    }
    g.lineWidth = 1; g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2');
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of yt) {
      g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(pad.l + w, Y(v)); g.stroke();
      g.fillText(spec.yFmt ? spec.yFmt(v) : v.toLocaleString('en-US'), pad.l - 6, Y(v));
    }
    g.save(); g.translate(11, pad.t + h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(spec.unit, 0, 0); g.restore();
    g.textAlign = 'center'; g.textBaseline = 'top';
    const xt = spec.xTicks ? spec.xTicks(xLo, xHi) : niceTicks(xLo, xHi, 7).map((v) => [v, v.toLocaleString('en-US')]);
    for (const [v, lab] of xt) { if (v < xLo - 1e-9 || v > xHi + 1e-9) continue; g.fillText(lab, X(v), pad.t + h + 5); }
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
        if (!isFinite(v) || (spec.logY && v <= 0)) { pen = false; continue; }
        const x = X(xs[i]), y = Y(v);
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke(); g.setLineDash([]);
    }
    g.restore();
    // vertical marks: the chosen flow, the knee, the best flow
    let markRow = 0;
    for (const m of spec.marks || []) {
      if (!isFinite(m.x) || m.x < xLo || m.x > xHi) continue;
      g.strokeStyle = css(m.color); g.lineWidth = m.width || 1.5; g.setLineDash(m.dash ? [3, 3] : []);
      g.beginPath(); g.moveTo(X(m.x), pad.t); g.lineTo(X(m.x), pad.t + h); g.stroke(); g.setLineDash([]);
      g.fillStyle = css(m.color); g.textBaseline = 'top';
      const right = X(m.x) > pad.l + w - 70;
      g.textAlign = right ? 'right' : 'left';
      g.fillText(m.label, X(m.x) + (right ? -3 : 3), pad.t + 12 + 12 * (markRow++ % 3));
    }
    // hover
    const hx = spec.group ? (hoverX && hoverX.g === spec.group ? hoverX.x : null) : c.hx;
    const read = c.box.querySelector('.read');
    if (hx !== null && hx !== undefined && hx >= xLo && hx <= xHi) {
      const parts = [];
      g.strokeStyle = css('--ink2'); g.lineWidth = 1;
      g.beginPath(); g.moveTo(X(hx), pad.t); g.lineTo(X(hx), pad.t + h); g.stroke();
      for (const s of spec.series) {
        const xs = s.x || spec.x;
        let bi = -1, bd = Infinity;
        for (let i = 0; i < xs.length; i++) { const dd = Math.abs(lx(xs[i]) - lx(hx)); if (dd < bd && isFinite(s.data[i])) { bd = dd; bi = i; } }
        if (bi < 0) continue;
        const v = s.data[bi];
        if (!(spec.logY && v <= 0) && v >= yLo && v <= yHi) {
          g.fillStyle = css(s.color); g.strokeStyle = css('--surface'); g.lineWidth = 2;
          g.beginPath(); g.arc(X(xs[bi]), Y(v), 4, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        parts.push(`${s.name} ${spec.vFmt ? spec.vFmt(v) : fmt(v, 2)}`);
      }
      read.textContent = `${spec.hxFmt ? spec.hxFmt(hx) : fmt(hx, 2)} · ${parts.join(' · ')}`;
      if (spec.group === 'sweep') onSweepHover(hx);
    } else read.textContent = '\u00a0';
  }
  window.addEventListener('resize', () => charts.forEach(draw));

  // ---------- sweep ----------
  const sweepCharts = [];
  const tU = (c) => U.F(c);
  function sweepSpecs() {
    const r = res, sw = r.sweep, d = r.design, b = d.bore;
    const x = sw.map((s) => s.gpm);
    const lamTo = r.turbAt || x[x.length - 1], turbFrom = r.fullTurbAt || x[x.length - 1] + 1;
    const bands = [
      { from: x[0], to: lamTo, color: '--s8', alpha: 0.1, label: 'laminar' },
      { from: lamTo, to: turbFrom, color: '--s4', alpha: 0.1, label: 'transition' },
    ];
    const marks = [
      { x: p.flowGpm, label: `your flow ${fmt(p.flowGpm, 1)}`, color: '--ink', width: 2 },
      r.knee && { x: r.knee.gpm, label: `knee ${fmt(r.knee.gpm, 1)}`, color: '--s7', dash: true },
      { x: r.best.gpm, label: `lowest total power ${fmt(r.best.gpm, 1)}`, color: '--s6', dash: true },
    ].filter(Boolean);
    const common = { x, group: 'sweep', bands, marks, xLabel: 'flow per bore (gpm)', hxFmt: (v) => `${fmt(v, 1)} gpm/bore`, height: 190 };
    const frz = b.fp.freezeC;
    const lo = heating() ? frz - 6 : -50, hi = heating() ? 200 : 60;
    const clipT = (a) => a.map((v) => (v < lo || v > hi ? NaN : tU(v)));
    const sign = heating() ? 1 : -1;
    return [
      Object.assign({}, common, { title: `Heat the field can move`, note: `water in held at ${fmt(U.F(d.tin), 1)} °F`, unit: 'kW', yMin: 0,
        series: [{ name: 'heat moved', color: '--s1', data: sw.map((s) => (sign * s.QA) / 1000) }], vFmt: (v) => `${fmt(v, 1)} kW (${fmt(U.tons(v * 1000), 1)} tons)` }),
      Object.assign({}, common, { title: 'Water temperatures', note: 'with the building load held', unit: '°F',
        series: [
          { name: 'back to heat pump (EWT)', color: '--s2', data: clipT(sw.map((s) => s.ewtB)) },
          { name: heating() ? 'into field (coldest)' : 'into field (hottest)', color: '--s1', data: clipT(sw.map((s) => s.lwtB)) },
          { name: 'borehole wall', color: '--ink2', dash: true, data: sw.map(() => tU(d.tbDesign)) },
        ],
        hlines: heating() ? [{ y: tU(frz), label: `fluid freezes ${fmt(tU(frz), 0)} °F`, color: '--s8' }] : [], vFmt: (v) => `${fmt(v, 1)} °F` }),
      Object.assign({}, common, { title: 'Resistance from fluid to borehole wall', note: 'lower = the water feels the ground better', unit: 'm·K/W', yMin: 0,
        series: [{ name: 'R_b (pipe + film + grout)', color: '--s3', data: sw.map((s) => s.Rb) }, { name: 'R_b* (with leg-to-leg leak)', color: '--s7', data: sw.map((s) => s.RbStar) }],
        clipY: [0, 0.6], vFmt: (v) => fmt(v, 3) }),
      Object.assign({}, common, { title: 'Reynolds number in each pipe', note: 'laminar < 2300 < transition < 10 000 < turbulent', unit: 'Re', yMin: 0,
        series: [{ name: 'Re', color: '--s5', data: sw.map((s) => s.Re) }], hlines: [{ y: 2300, label: '2300' }, { y: 10000, label: '10 000' }], vFmt: (v) => fmt(v) }),
      Object.assign({}, common, { title: 'Power: heat pump + pump', note: 'simple heat pump (0.5 × Carnot)', unit: 'kW', yMin: 0,
        series: [
          { name: 'total', color: '--ink', data: sw.map((s) => s.totalB / 1000) },
          { name: 'compressor', color: '--s2', data: sw.map((s) => s.compB / 1000) },
          { name: 'pump', color: '--s1', data: sw.map((s) => s.pumpB / 1000) },
        ], clipY: [0, Math.max(3 * res.best.totalB / 1000, 5)], vFmt: (v) => `${fmt(v, 2)} kW` }),
      Object.assign({}, common, { title: 'Heat moved per watt of pumping', note: 'log scale; falls fast once turbulent', unit: 'W per W', logY: true,
        series: [{ name: 'heat ÷ pump power', color: '--s6', data: sw.map((s) => s.perPumpW) }], vFmt: (v) => fmt(v, 0) }),
    ];
  }
  function onSweepHover(gpm) {
    const sw = res.sweep;
    let s = sw[0]; for (const q of sw) if (Math.abs(q.gpm - gpm) < Math.abs(s.gpm - gpm)) s = q;
    document.getElementById('cursor').textContent = `${fmt(s.gpm, 1)} gpm/bore (${fmt(s.gpm * res.N, 0)} gpm total) · Re ${fmt(s.Re)} ${s.regime} · R_b* ${fmt(s.RbStar, 3)} · EWT ${fmt(U.F(s.ewtB), 1)} °F · ΔT ${fmt(U.dF(Math.abs(s.dTB)), 1)} °F · pump ${fmt(s.pumpB / 1000, 2)} kW · heat pump ${fmt(s.compB / 1000, 1)} kW (COP ${fmt(s.copB, 2)}) · head ${fmt(s.headFt, 0)} ft`;
  }
  function verdict() {
    const r = res, d = r.design;
    const best = r.best, tons = U.tons(d.Qbldg);
    const bestGpt = (best.gpm * r.N) / tons;
    const parts = [];
    parts.push(`With ${p.fluid === 'pg' ? `${p.glycolPct} % glycol` : 'water'} in ${S.PIPES[p.pipe].label} pipe, the flow turns turbulent (Re 2300) at about <b>${fmt(r.turbAt, 1)} gpm per bore</b>` +
      (r.fullTurbAt ? ` and is fully turbulent (Re 10 000) by ${fmt(r.fullTurbAt, 1)} gpm.` : ' and never reaches fully turbulent (Re 10 000) in this range.'));
    if (r.knee) parts.push(`Past about <b>${fmt(r.knee.gpm, 1)} gpm</b> (the knee), 10 % more flow buys less than 2 % more heat while pump power keeps climbing roughly with flow³.`);
    const flat = r.sweep.filter((s) => s.totalB <= best.totalB * 1.02);
    const band = `Anything from ${fmt(flat[0].gpm, 1)} to ${fmt(flat[flat.length - 1].gpm, 1)} gpm is within 2 % of that: the bottom of the bowl is ${flat[flat.length - 1].gpm - flat[0].gpm > 3 ? 'wide and flat, so the exact number matters less than staying out of the steep sides' : 'narrow, so the flow setting matters here'}.`;
    const why = best.Re < S.RE_LAM
      ? `The best flow is still laminar: getting past the cliff (about ${fmt(r.turbAt, 1)} gpm with this fluid and pipe) costs more pump power than the warmer water saves.`
      : bestGpt < 2 ? 'Pumping is expensive here (long runs, small pipe, high head or a weak pump), so it pays to move less water.'
        : bestGpt > 3.5 ? 'The laminar cliff sits high here (thick fluid or big pipe), so it takes more flow to get past it.'
          : 'That sits on the rule of thumb (2.25–3 gpm/ton): the rule works because it lands just past the laminar cliff without paying for much more.';
    parts.push(`Counting heat pump and pump together, the lowest total power is at <b>${fmt(best.gpm, 1)} gpm per bore</b>, which is ${fmt(bestGpt, 2)} gpm per ton of building load. ${why} ${band}`);
    parts.push(`You are at ${fmt(p.flowGpm, 1)} gpm per bore (${fmt(d.gpmPerTon, 2)} gpm/ton): total ${fmt((d.pumpW + d.compW) / 1000, 1)} kW against ${fmt(best.totalB / 1000, 1)} kW at the best flow.`);
    document.getElementById('verdict').innerHTML = parts.join(' ');
  }

  // ---------- pictures ----------
  function crossSection() {
    const b = res.design.bore, lay = b.layout, g = b.geom, d = res.design;
    const size = 280, rb = p.boreDiaM / 2, scale = (size / 2 - 34) / rb, c = size / 2;
    const hot = heating() ? '--s2' : '--s1', cold = heating() ? '--s1' : '--s2';
    const pipes = lay.pos.map(([x, y], i) => {
      const isDown = lay.down.includes(i);
      const col = css(isDown ? (heating() ? cold : hot) : (heating() ? hot : cold));
      return `<circle cx="${c + x * scale}" cy="${c - y * scale}" r="${g.ro * scale}" fill="${css('--surface')}" stroke="${col}" stroke-width="${Math.max(2, g.t * scale)}"/>` +
        `<circle cx="${c + x * scale}" cy="${c - y * scale}" r="${g.ri * scale - 1}" fill="${col}" opacity="0.35"/>` +
        `<text x="${c + x * scale}" y="${c - y * scale + 4}" text-anchor="middle" font-size="11" fill="${css('--ink')}">${isDown ? '↓' : '↑'}</text>`;
    }).join('');
    const T = (v) => `${fmt(U.F(v), 1)} °F`;
    document.getElementById('xsec').innerHTML = `<svg viewBox="0 0 ${size + 200} ${size}" width="100%" style="max-height:${size}px" role="img" aria-label="Cross-section of one bore">
      <circle cx="${c}" cy="${c}" r="${size / 2 - 4}" fill="${css('--s4')}" opacity="0.18"/>
      <circle cx="${c}" cy="${c}" r="${rb * scale}" fill="${css('--grid')}" stroke="${css('--line')}"/>
      ${pipes}
      <line x1="${c - rb * scale}" y1="${size - 14}" x2="${c + rb * scale}" y2="${size - 14}" stroke="${css('--ink2')}"/>
      <text x="${c}" y="${size - 2}" text-anchor="middle" font-size="11" fill="${css('--ink2')}">${fmt(p.boreDiaM * 39.37, 2)} in bore</text>
      <g font-size="12" fill="${css('--ink')}">
        <text x="${size + 4}" y="30">soil / rock: k ${fmt(p.soilK, 2)}</text>
        <text x="${size + 4}" y="48">grout: k ${fmt(p.groutK, 2)} W/m·K</text>
        <text x="${size + 4}" y="66">pipe: ${S.PIPES[p.pipe].label} SDR-11</text>
        <text x="${size + 4}" y="84">OD ${fmt(g.ro * 2 * 1000, 1)} mm, ID ${fmt(g.di * 1000, 1)} mm</text>
        <text x="${size + 4}" y="102">${fmt(lay.D * 1000, 0)} mm off centre</text>
        <text x="${size + 4}" y="130"><tspan fill="${css(heating() ? cold : hot)}">↓</tspan> in: ${T(d.tin)}</text>
        <text x="${size + 4}" y="148"><tspan fill="${css(heating() ? hot : cold)}">↑</tspan> out: ${T(d.tout)}</text>
        <text x="${size + 4}" y="166" fill="${css('--ink2')}">wall: ${T(d.tbDesign)}</text>
        <text x="${size + 4}" y="194">R_b ${fmt(b.Rb, 3)} → R_b* ${fmt(b.RbStar, 3)}</text>
      </g></svg>`;
    document.getElementById('xs-note').textContent = 'to scale';
  }
  function plan() {
    const N = res.N, B = U.ft(p.spacingM);
    const w = 320, h = 200, m = 26;
    const sx = (w - 2 * m) / Math.max(1, p.cols - 1), sy = (h - 2 * m) / Math.max(1, p.rows - 1);
    const s = Math.min(sx, sy, 34);
    const ox = (w - s * (p.cols - 1)) / 2, oy = (h - s * (p.rows - 1)) / 2;
    let dots = '';
    for (let i = 0; i < p.rows; i++) for (let j = 0; j < p.cols; j++) dots += `<circle cx="${ox + j * s}" cy="${oy + i * s}" r="${Math.max(2.5, Math.min(6, s / 5))}" fill="${css('--s1')}"/>`;
    const dim = p.cols > 1 ? `<line x1="${ox}" y1="${oy - 12}" x2="${ox + s}" y2="${oy - 12}" stroke="${css('--ink2')}"/><text x="${ox + s / 2}" y="${oy - 16}" text-anchor="middle" font-size="11" fill="${css('--ink2')}">${fmt(B)} ft</text>` : '';
    document.getElementById('plan').innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-height:${h}px" role="img" aria-label="Plan of the bores">${dots}${dim}</svg>`;
    document.getElementById('plan-note').textContent = `${N} bores × ${fmt(U.ft(p.depthM))} ft = ${fmt(U.ft(res.L))} ft of bore`;
  }

  // ---------- other charts ----------
  let depthChart = null, gChart = null, longChart = null;
  function depthSpec() {
    const d = res.design, pr = d.profile;
    const z = pr.map((q) => -U.ft(q.z));
    return { title: 'Water temperature down and back up one bore', note: 'design hour', unit: 'depth (ft)', xLabel: 'temperature (°F)', height: 260,
      series: [
        { name: 'down leg', color: heating() ? '--s1' : '--s2', data: z, x: pr.map((q) => U.F(q.down)) },
        { name: 'up leg', color: heating() ? '--s2' : '--s1', data: z, x: pr.map((q) => U.F(q.up)) },
        { name: 'borehole wall', color: '--ink2', dash: true, data: [0, -U.ft(p.depthM)], x: [U.F(d.tbDesign), U.F(d.tbDesign)] },
        { name: 'undisturbed ground', color: '--s3', dash: true, data: [0, -U.ft(p.depthM)], x: [U.F(p.tgC), U.F(p.tgC)] },
      ],
      yFmt: (v) => fmt(Math.abs(v)), hxFmt: (v) => `${fmt(v, 1)} °F`, vFmt: (v) => `${fmt(Math.abs(v))} ft`,
      xRange: (() => { const all = [...pr.map((q) => q.down), ...pr.map((q) => q.up), d.tbDesign, p.tgC].map(U.F); const lo = Math.min(...all), hi = Math.max(...all); return [Math.floor(lo - 1), Math.ceil(hi + 1)]; })() };
  }
  function gSpec() {
    const gt = res.gt;
    const hrs = gt.ts.map((t) => t / 3600);
    const ticks = [[1, '1 h'], [24, '1 day'], [24 * 30, '1 mo'], [8760, '1 yr'], [87600, '10 yr']];
    return { title: 'How the ground answers a steady load', note: 'g: wall rise = q′·g / 2πk', unit: 'g', xLabel: 'time since the load started', logX: true, height: 260,
      series: [
        { name: 'your field (all bores)', color: '--s2', data: gt.gs, x: hrs },
        { name: 'one bore alone (finite line)', color: '--s1', data: gt.g1, x: hrs },
        { name: 'infinite line source', color: '--ink2', dash: true, data: gt.gi, x: hrs },
      ],
      marks: [{ x: p.peakH, label: 'peak', color: '--s7', dash: true }],
      xTicks: () => ticks, hxFmt: (v) => (v < 48 ? `${fmt(v, 1)} h` : v < 24 * 60 ? `${fmt(v / 24, 1)} days` : `${fmt(v / 8760, 2)} years`), vFmt: (v) => fmt(v, 2) };
  }
  function longSpec() {
    const ms = res.months;
    const x = ms.map((m) => m.yr);
    const frz = res.design.bore.fp.freezeC;
    return { title: `Temperatures over ${p.years} years`, note: 'monthly; peak-hour water temperatures in the months that heat or cool', unit: '°F', xLabel: 'years', height: 230,
      x, series: [
        { name: 'undisturbed ground', color: '--s3', dash: true, data: x.map(() => U.F(p.tgC)) },
        { name: 'borehole wall (month)', color: '--ink2', data: ms.map((m) => U.F(m.tb)) },
        { name: 'coldest water, heating peak', color: '--s1', data: ms.map((m) => (m.heat ? U.F(m.heat.lwt) : NaN)) },
        { name: 'hottest water, cooling peak', color: '--s2', data: ms.map((m) => (m.cool ? U.F(m.cool.lwt) : NaN)) },
      ],
      hlines: p.heatKw > 0 ? [{ y: U.F(frz), label: `fluid freezes ${fmt(U.F(frz), 0)} °F`, color: '--s8' }] : [],
      hxFmt: (v) => `year ${fmt(v, 2)}`, vFmt: (v) => `${fmt(v, 1)} °F` };
  }
  function longText() {
    const r = res;
    const net = r.netMWhYr;
    const kind = Math.abs(net) < 0.05 * (p.heatKw * p.heatEflh + p.coolKw * p.coolEflh) / 1000 ? 'about balanced' : net > 0 ? 'cooling-dominant (more heat goes in than comes out)' : 'heating-dominant (more heat comes out than goes in)';
    document.getElementById('longrun').innerHTML = `Each year this building puts <b>${fmt(Math.abs(net), 0)} MWh</b> (${fmt(Math.abs(net) * 3.412, 0)} MMBtu) net ${net >= 0 ? 'into' : 'out of'} the ground: ${kind}. ` +
      `The ground around the bores ${r.drift >= 0 ? 'warms' : 'cools'} by <b>${fmt(Math.abs(U.dF(r.drift)), 1)} °F</b> between year 1 and year ${p.years}; ` +
      `the change slows but does not stop, because the far-off ground can only feed back heat slowly. Wider spacing or balanced loads keep it flat.`;
  }

  // ---------- calc sheet + how sure ----------
  function renderSheet() {
    let html = '<table class="sheet"><thead><tr><th>Step</th><th>Formula</th><th>Values</th><th>Result</th></tr></thead><tbody>';
    let grp = null;
    for (const s of sheet) {
      if (s.group !== grp) { grp = s.group; html += `<tr class="grp"><td colspan="4">${grp}</td></tr>`; }
      html += `<tr data-calc="${s.id}" class="${s.id === openId ? 'open' : ''}"><td>${s.label}</td><td>${s.formula}</td><td>${s.plug}</td><td><b>${s.value}</b></td></tr>`;
    }
    document.getElementById('sheet').innerHTML = html + '</tbody></table>';
  }
  document.getElementById('sheet').addEventListener('click', (e) => { const t = e.target.closest('[data-calc]'); if (t) openMath(t.dataset.calc, true); });

  const SURE = [
    ['Water properties', 'Within ~1 % of IAPWS tables, 0–40 °C (tested).', 'high'],
    ['Glycol properties', 'Our fits to typical handbook values: viscosity ±15 %, the rest ±3 %. Real products differ by inhibitor package; use the maker\'s sheet for design.', 'medium'],
    ['Film coefficient (Nu, h)', 'Laminar and turbulent: within 1–2 % of pygfunction (tested). Transition (Re 2300–10 000) is genuinely uncertain in any model: ±20–30 % there. We blend to 10 000 (Gnielinski 2013); pygfunction blends to 4000, so it reads higher in the band.', 'high outside the band'],
    ['Borehole resistance R_b', 'Line-source (order-0 multipole): identical to pygfunction at J=0; vs the full multipole (J=3) within 5 % for single U, up to 14 % high for double U in poor grout. Errs on the safe side (overstates R_b). Pipes assumed exactly where you put them; real pipes wander.', 'medium-high'],
    ['R_b* and the depth profile', 'Exact solution of the two-leg equations (identical to pygfunction J=0, energy balance closes to 1e-5). Assumes the borehole wall is one temperature top to bottom and the ground has no temperature gradient with depth.', 'high for the model'],
    ['Ground response (g-function)', 'Finite line source, uniform heat rate in every bore: matches pygfunction (UHTR) to 0.1 % (tested). Real fields share heat unevenly (uniform wall temperature): this reads a little hot or cold at the centre of big fields, ~5–10 % on g after decades.', 'high for the model'],
    ['Loads and the long run', 'Monthly steps with a stated split of full-load hours, plus one peak pulse (the ASHRAE 3-pulse idea, two pulses here). No hourly weather, no groundwater flow (which would wash the drift away).', 'teaching grade'],
    ['Pumping', 'Darcy–Weisbach with stated allowances (K = 4 per circuit, your "other head" scaling with flow²). Pump efficiency fixed across flows; real pumps have curves.', 'medium'],
    ['Heat pump', '0.5 × Carnot with 3 K approach: only there to show the trade-off. A real unit\'s catalogue curve would move the best flow by a little, not change the shape.', 'low (illustrative)'],
  ];
  function renderSure() {
    document.getElementById('howsure').innerHTML = '<table class="sheet"><thead><tr><th>Model</th><th>How sure, and what it leaves out</th><th>Grade</th></tr></thead><tbody>' +
      SURE.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('') + '</tbody></table>';
  }

  // ---------- render ----------
  function render() {
    tiles();
    warnings();
    verdict();
    window.Machines.mount(document.getElementById('machine'), window.Machines.wellField(res, p), (id) => openMath(id, true));
    const sp = sweepSpecs();
    if (!sweepCharts.length) { const host = document.getElementById('sweep'); sp.forEach((s) => { sweepCharts.push(chart(host, s)); }); }
    else sweepCharts.forEach((c, i) => { c.update(sp[i]); });
    crossSection();
    plan();
    if (!depthChart) depthChart = chart(document.getElementById('depth-host'), depthSpec()); else depthChart.update(depthSpec());
    if (!gChart) gChart = chart(document.getElementById('g-host'), gSpec()); else gChart.update(gSpec());
    if (!longChart) longChart = chart(document.getElementById('long'), longSpec()); else longChart.update(longSpec());
    longText();
    renderSheet();
    if (openId) openMath(openId);
    document.body.dataset.ready = '1';
    document.body.dataset.ewt = res.design.tout.toFixed(3);
  }
  renderSure();
  flush();
  if (!openId) openMath('RbStar');
  Export.screen({ id: 'ground', opts: () => ({ p, res }), title: 'Download the long run (one row per month of the field\u2019s life) as a CSV file; units in the header',
    extra: [{ label: 'Export best-flow sweep CSV', kind: 'sweep' }] });
})();
