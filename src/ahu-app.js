/* ahu page: pick a unit, a day and an hour -> Engine.ahu -> tiles, schematic, psychrometric chart, fan curves,
 * the day's outdoor air and coils, the boxes, what goes to the plants and meters. Every number opens its maths. */
(function () {
  'use strict';
  const CFG = window.CampusConfig, E = window.Engine, A = E.ahu, W = E.weather, P = E.psychro, U = E.contract.U, R = window.Ranges;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const fmt = (v, d = 0) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  // Named Xu here, not X: this file's chart code already uses X/Y for its pixel maps.
  const Xu = window.Units;
  const tv = (c) => Xu.v('T', c), Ts = () => Xu.sym('T'), IP = () => Xu.mode() === 'IP';
  const KEY = 'ahu-params', RKEY = Xu.rangeKey('ahu-ranges'); // 'ahu-ranges' in IP, 'ahu-ranges-si' in SI
  const fresh = /[?&]reset/.test(location.search);
  const INWC = 249.0889; // Pa per in. w.c.

  document.getElementById('sub').textContent = `Ventilation, coils and fans for the air handlers of ${CFG.instance.campus}, hour by hour: outdoor air, economizer, energy recovery, coils, fans and VAV boxes. Everything here is invented.`;
  document.getElementById('foot').textContent = `${CFG.instance.campus} and ${CFG.town.name} are made up; so are these units. Methods: ASHRAE Fundamentals (psychrometrics), ASHRAE 62.1 (ventilation rate procedure), 90.1-style economizer limits ("typical").`;

  // ---------- settings ----------
  const unitOf = (i) => CFG.ahus[i];
  const perUnit = (i) => { const c = unitOf(i); return { econ: c.econ || 'none', erv: c.erv || 'none', ervEps: c.erv ? A.DEFAULTS.erv[c.erv].epsS : 0.7, boxMin: c.boxMinFrac !== undefined ? c.boxMinFrac : A.DEFAULTS.boxMinFrac }; };
  const D = A.DEFAULTS;
  const p = Object.assign({ unit: 0, day: 'cool', date: '2029-04-20', hour: 14, satLowC: D.satLowC, satHighC: D.satHighC, econDryBulbC: D.econDryBulbC,
    spReset: 'on', spMinPa: D.spMinPa, spDesignPa: D.spDesignPa, fanPeakEff: D.fanPeakEff, chwC: D.chwC, bypass: D.bypass }, perUnit(0));
  if (!fresh) { try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ } }
  if (!(p.unit >= 0 && p.unit < CFG.ahus.length)) p.unit = 0;
  let custom = {};
  if (!fresh) { try { custom = JSON.parse(localStorage.getItem(RKEY) || '{}') || {}; } catch (e) { custom = {}; } }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(p)); localStorage.setItem(RKEY, JSON.stringify(custom)); } catch (e) { /* private mode */ } };

  const bName = (id) => (CFG.buildings.find((b) => b.id === id) || { name: id }).name;
  const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? ' am' : ' pm'}`;
  const CONTROLS = [
    { group: 'Unit and hour' },
    { key: 'unit', label: 'Air handler', type: 'select', options: CFG.ahus.map((c, i) => [i, `${bName(c.building)} · ${c.id} (${A.DEFAULTS.kinds[c.kind].label})`]) },
    { key: 'day', label: 'Day', type: 'select', options: [['cool', 'cooling design day (hot, humid)'], ['heat', 'heating design day (coldest)'], ['date', 'a day from the weather year']] },
    { key: 'date', label: 'Date (weather year)', type: 'date' },
    { key: 'hour', label: 'Hour', min: 0, max: 23, step: 1, fixed: true, show: (v) => `${hourLabel(v)}` },
    { group: 'Supply air temperature reset' },
    { key: 'satLowC', label: 'Supply air, warm weather', min: 50, max: 60, step: 0.5, kind: 'T', both: true, digits: 1 },
    { key: 'satHighC', label: 'Supply air, cool weather', min: 53, max: 65, step: 0.5, kind: 'T', both: true, digits: 1 },
    { group: 'Economizer' },
    { key: 'econ', label: 'Economizer', type: 'select', options: [['drybulb', 'fixed dry bulb'], ['enthalpy', `differential enthalpy + ${Xu.q('T', U.C(75), 0)}`], ['none', 'none']] },
    { key: 'econDryBulbC', label: 'Dry-bulb high limit', min: 55, max: 80, step: 1, kind: 'T', both: true, digits: [0, 1] },
    { group: 'Energy recovery' },
    { key: 'erv', label: 'Device', type: 'select', options: [['none', 'none'], ['wheel', 'enthalpy wheel'], ['plate', 'fixed plate'], ['runaround', 'run-around glycol coils']] },
    { key: 'ervEps', label: 'Sensible effectiveness', min: 0.3, max: 0.9, step: 0.01, shown: 100, show: (v) => `${fmt(100 * v)} %` },
    { group: 'Fans and boxes' },
    { key: 'spReset', label: 'Duct static pressure reset', type: 'select', options: [['on', 'on (trim from the widest box)'], ['off', 'off (fixed setpoint)']] },
    { key: 'spMinPa', label: 'Static setpoint, lowest', min: 0.1, max: 1.0, step: 0.05, kind: 'pa', both: true, digits: [2, 0] },
    { key: 'spDesignPa', label: 'Static setpoint, design', min: 0.75, max: 2.5, step: 0.05, kind: 'pa', both: true, digits: [2, 0] },
    { key: 'fanPeakEff', label: 'Fan peak efficiency', min: 0.45, max: 0.85, step: 0.01, shown: 100, show: (v) => `${fmt(100 * v)} %` },
    { key: 'boxMin', label: 'VAV box minimum', min: 0.1, max: 0.6, step: 0.01, shown: 100, show: (v) => `${fmt(100 * v)} % of max` },
    { group: 'Coils' },
    { key: 'chwC', label: 'Chilled water supply', min: 40, max: 55, step: 0.5, kind: 'T', both: true, digits: 1 },
    { key: 'bypass', label: 'Cooling coil bypass factor', min: 0.02, max: 0.25, step: 0.01, show: (v) => `${fmt(v, 2)} (${v <= 0.05 ? 'deep coil' : v >= 0.15 ? 'shallow coil' : 'about 6 rows'})` },
  ];
  // A slider tagged with a unit kind is written above in IP display units; here it takes the reader's units.
  for (const c of CONTROLS) {
    if (!c.kind) continue;
    const s = Xu.slider(c.kind, c.min, c.max, c.step), d = (String(s.step).split('.')[1] || '').length;
    Object.assign(c, { min: s.min, max: s.max, step: s.step, ui: s.ui, back: s.back });
    c.show = (v) => `${c.pre || ''}${Xu.fmt(v, d)} ${Xu.sym(c.kind)}${c.both ? ` (${Xu.qOther(c.kind, c.back(v), c.digits || 0)})` : ''}`;
  }

  const aside = document.getElementById('controls');
  const inputs = {}, defaults = {};
  const uiVal = (c) => (c.type ? p[c.key] : c.ui ? +c.ui(p[c.key]).toFixed(4) : p[c.key]);
  for (const c of CONTROLS) if (!c.group && !c.type) {
    defaults[c.key] = { min: c.min, max: c.max, step: c.step };
    const k = custom[c.key];
    if (!c.fixed && k && R.parseBound(k.min) < R.parseBound(k.max)) { c.min = +k.min; c.max = +k.max; c.step = +k.step || c.step; } else delete custom[c.key];
  }
  for (const c of CONTROLS) {
    if (c.group) { aside.insertAdjacentHTML('beforeend', `<h2>${c.group}</h2>`); continue; }
    const id = 'c-' + c.key;
    let v = uiVal(c);
    if (!c.type && (v < c.min || v > c.max)) { v = R.clamp(v, c.min, c.max); p[c.key] = c.back ? c.back(v) : v; }
    const sc = c.shown || 1;
    let field;
    if (c.type === 'select') field = `<select id="${id}">${c.options.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    else if (c.type === 'date') field = `<input id="${id}" type="date" min="2029-01-01" max="2029-12-31" value="${v}">`;
    else {
      const range = `<input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${v}">`;
      field = c.fixed ? range : `<div class="rng"><input class="rb" id="${id}-min" value="${R.toShown(c.min, sc)}" aria-label="${c.label}: minimum" title="Click to change the minimum">${range}<input class="rb" id="${id}-max" value="${R.toShown(c.max, sc)}" aria-label="${c.label}: maximum" title="Click to change the maximum"></div>`;
    }
    aside.insertAdjacentHTML('beforeend', `<div class="ctl" id="w-${c.key}"><label for="${id}">${c.label}<output id="${id}-o">${c.show ? c.show(+v) : ''}</output></label>${field}</div>`);
    const el = document.getElementById(id);
    inputs[c.key] = el;
    if (!c.type && !c.fixed) wireBounds(c, el);
    el.addEventListener(c.type === 'date' ? 'change' : 'input', () => {
      p[c.key] = c.type === 'select' ? (c.key === 'unit' ? +el.value : el.value) : c.type === 'date' ? el.value : c.back ? c.back(+el.value) : +el.value;
      if (c.show) document.getElementById(id + '-o').textContent = c.show(+el.value);
      if (c.key === 'unit') { Object.assign(p, perUnit(p.unit)); for (const k of ['econ', 'erv', 'ervEps', 'boxMin']) setInput(k); }
      sync(); schedule();
    });
  }
  function setInput(key) {
    const c = CONTROLS.find((x) => x.key === key), el = inputs[key];
    el.value = uiVal(c);
    if (c.show) document.getElementById('c-' + key + '-o').textContent = c.show(+el.value);
  }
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
        save(); syncReset();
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
      if (c.group || c.type || c.fixed) continue;
      const d = defaults[c.key], el = inputs[c.key];
      Object.assign(c, d);
      el.min = d.min; el.max = d.max; el.step = d.step;
      document.getElementById(`c-${c.key}-min`).value = R.toShown(d.min, c.shown || 1);
      document.getElementById(`c-${c.key}-max`).value = R.toShown(d.max, c.shown || 1);
      const cl = R.clamp(+el.value, d.min, d.max);
      if (cl !== +el.value) { el.value = cl; el.dispatchEvent(new Event('input')); }
    }
    custom = {}; save(); syncReset();
  });
  syncReset();
  function sync() {
    document.getElementById('w-date').hidden = p.day !== 'date';
    document.getElementById('w-econDryBulbC').hidden = p.econ !== 'drybulb';
    document.getElementById('w-ervEps').hidden = p.erv === 'none';
    document.getElementById('w-spMinPa').hidden = p.spReset !== 'on';
    const k = unitOf(p.unit).kind;
    document.getElementById('w-econ').hidden = k === 'oa100';
    document.getElementById('w-econDryBulbC').hidden = k === 'oa100' || p.econ !== 'drybulb';
    document.getElementById('w-boxMin').hidden = k !== 'vav';
    document.getElementById('w-spMinPa').hidden = k === 'cv' || p.spReset !== 'on';
    document.getElementById('w-spReset').hidden = k === 'cv';
    document.getElementById('w-spDesignPa').hidden = k === 'cv';
  }
  sync();

  // ---------- run ----------
  let year = null, spec = null, hours = null, r = null, sheet = null, timer = null, openId = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 40); }
  function flush() {
    const base = unitOf(p.unit);
    const cfg = Object.assign({}, base, { econ: p.econ, erv: p.erv === 'none' ? null : p.erv, boxMinFrac: p.boxMin });
    if (cfg.erv) cfg.ervOver = { epsS: p.ervEps, epsL: Math.min(A.DEFAULTS.erv[cfg.erv].epsL, p.ervEps) };
    const over = { satLowC: p.satLowC, satHighC: Math.max(p.satHighC, p.satLowC), econDryBulbC: p.econDryBulbC, spReset: p.spReset === 'on',
      spMinPa: Math.min(p.spMinPa, p.spDesignPa), spDesignPa: p.spDesignPa, fanPeakEff: p.fanPeakEff, chwC: p.chwC, bypass: p.bypass };
    spec = A.makeSpec(cfg, over);
    if (p.day === 'cool') hours = A.designDay(spec, W.designDay('cooling'));
    else if (p.day === 'heat') hours = A.designDay(spec, W.designDay('heating'));
    else {
      if (!year) year = W.year();
      const d = new Date(p.date + 'T00:00:00Z');
      const doy = Math.min(364, Math.max(0, Math.round((d - Date.UTC(2029, 0, 1)) / 864e5)));
      hours = A.day(spec, year, 24 * doy);
    }
    r = hours[p.hour];
    sheet = A.calcSheet(spec, r);
    render();
    save();
    document.body.dataset.ready = '1';
  }

  // ---------- tiles, notes, maths ----------
  const MODES = { off: 'Off', vent: 'Ventilating', heat: 'Heating', econ: 'Free cooling', 'econ+mech': 'Free + mechanical cooling', mech: 'Mechanical cooling', dehum: 'Dehumidifying' };
  const modeClass = (m) => (m === 'econ' || m === 'econ+mech' ? 'econ' : m === 'mech' ? 'mech' : m === 'heat' ? 'heat' : m === 'dehum' ? 'dehum' : 'off');
  function render() {
    const c = r.coils, f = r.fans;
    const md = document.getElementById('mode');
    md.textContent = MODES[r.mode] || r.mode; md.className = 'mode ' + modeClass(r.mode);
    // status badge beside the words (graphics from an earlier project of ours; polish 2026-12-18)
    const ICON = { off: 'off', vent: 'vent', heat: 'heat', econ: 'econ', 'econ+mech': 'econ', mech: 'cool', dehum: 'cool' };
    md.insertAdjacentHTML('afterbegin', `<img class="badge" src="img/status/mode-${ICON[r.mode] || 'vent'}.svg" alt="" width="18" height="18">`);
    const T = (v) => Xu.qs('T', v, 1);
    const tiles = [
      { id: 'sat', v: r.on ? T(r.satC) : 'off', k: 'Supply air' },
      { id: 'ma', v: r.on ? T(r.matC) : '–', k: 'Mixed air' },
      { id: 'oafrac', v: `${fmt(100 * r.oaFrac)} %<small>${Xu.q('air', r.oaM3s, [0, 2])}</small>`, k: 'Outdoor air' },
      { id: 'vot', v: `${Xu.q('air', spec.minOaM3s, [0, 2])}<small>E_v ${spec.vrpDesign.Ev}</small>`, k: 'Minimum outdoor air (62.1)' },
      { id: 'sf', v: `${fmt(r.fanKW, 1)} kW<small>${Xu.q('air', r.supplyM3s, [0, 2])}, ${fmt(100 * f.supply.N)} % speed</small>`, k: 'Fans' },
      { id: 'cc', v: `${Xu.q('cool', c.coolKW, [1, 0])}<small>${Xu.qOther('cool', c.coolKW, [1, 0])}${c.coolKW > 0 ? `, SHR ${fmt(c.coolSensKW / c.coolKW, 2)}` : ''}</small>`, k: 'Cooling coil', bad: c.chw && c.chw.limited },
      { id: 'hw', v: Xu.qs('P', c.hwKW), k: 'Hot water (coils + boxes)' },
      { id: 'chw', v: `${Xu.q('flow', c.chw.flowKgS, [0, 1])}<small>ΔT ${Xu.q('dT', c.chw.dT, 1)}</small>`, k: 'Chilled water' },
      { id: 'reheat', v: Xu.qs('P', c.reheatKW), k: 'Box reheat' },
      { id: 'bal', v: r.on ? (Math.abs(r.balance.energyErr) < 0.005 ? 'closes' : 'OFF') : '–', k: 'Energy + water balance' },
    ];
    document.getElementById('tiles').innerHTML = tiles.map((t) =>
      `<button class="tile${t.bad ? ' bad' : ''}${t.id === openId ? ' open' : ''}" data-calc="${t.id}"><div class="v">${t.v}</div><div class="k">${t.k}</div></button>`).join('');
    document.getElementById('warn').innerHTML = r.notes.length ? `<div class="warn">${r.notes.map((n) => `<p>${n}</p>`).join('')}</div>` : '';
    document.getElementById('schem-sub').textContent = `${spec.buildingName} ${spec.id}: ${spec.kindLabel}, ${hourLabel(p.hour)}, outdoor ${Xu.q('T', r.oatC, 0)}`;
    schematic(); psychro(); fanChart(); dayChart(); coilChart(); zonesTable(); handoff();
    if (openId && !sheet.find((s) => s.id === openId)) openId = null;
    if (openId) openMath(openId);
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc || b.getAttribute('data-calc'), true); });
  function openMath(id, scroll) {
    const s = sheet.find((x) => x.id === id) || (id === 'off' ? sheet[0] : null);
    if (!s) return;
    openId = id;
    const box = document.getElementById('math');
    box.innerHTML = `<b>${s.label}</b> <span class="muted">(${s.group})</span>
      <div class="eq"><span class="muted">formula</span> ${s.formula}</div>
      <div class="eq"><span class="muted">values</span> ${s.plug}</div>
      <div class="eq"><span class="muted">result</span> <b>${s.value}</b></div>
      <p>${s.meaning}</p>`;
    document.querySelectorAll('[data-calc]').forEach((el) => { el.classList.toggle('open', el.getAttribute('data-calc') === id); });
    if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- schematic (our own plain drawing) ----------
  function schematic() {
    const s = r.states, c = r.coils, f = r.fans, k = spec.kind;
    const hasErv = !!spec.erv, ervOn = r.erv && r.erv.on;
    const o = [];
    const tv = (x, y, text, id, anchor) => o.push(`<text x="${x}" y="${y}" class="val" data-calc="${id}" text-anchor="${anchor || 'middle'}">${text}</text>`);
    const tl = (x, y, text, anchor) => o.push(`<text x="${x}" y="${y}" class="lbl" text-anchor="${anchor || 'middle'}">${text}</text>`);
    const box = (x, y, w, h, on, label) => { o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" class="box${on ? ' on' : ''}"/>`); if (label) tl(x + w / 2, y - 4, label); };
    const F = (t) => (isFinite(t) ? `${Xu.q('T', t, 0)}` : '–');
    const yS = 70, yR = 205;
    // ducts
    o.push(`<path class="duct" d="M10 ${yS} H700 M790 ${yS} H820 M820 ${yR} H${k === 'oa100' ? 200 : 290}"/>`);
    o.push(`<path class="duct" d="M${k === 'oa100' ? 200 : 220} ${yR} H10"/>`);
    if (r.on) {
      o.push(`<path class="flow" d="M10 ${yS} H700"/>`);
      o.push(`<path class="flow ret" d="M820 ${yR} H${k === 'oa100' ? 200 : 290}"/>`);
      if (r.reliefM3s > 0 || k === 'oa100') o.push(`<path class="flow ret" d="M${k === 'oa100' ? 200 : 220} ${yR} H10"/>`);
    }
    // outdoor air + relief
    tl(14, yS - 22, 'Outdoor air', 'start'); tv(14, yS + 22, F(s.oa.t), 'oa', 'start'); tl(14, yS + 36, `${Xu.q('air', r.oaM3s, [0, 2])}`, 'start');
    tl(14, yR - 12, k === 'oa100' ? 'Exhaust' : 'Relief', 'start'); tl(14, yR + 22, `${Xu.q('air', k === 'oa100' ? r.returnM3s : r.reliefM3s, [0, 2])}`, 'start');
    if (c.preheatKW > 0) { box(78, yS - 18, 30, 36, true, 'Preheat'); tv(93, yS + 34, `${Xu.q('P', c.preheatKW)}`, 'ph'); }
    if (hasErv) {
      box(120, yS - 30, 60, yR - yS + 60, ervOn, spec.erv.label.replace('run-around glycol coils', 'run-around'));
      o.push(`<path d="M120 ${yS - 30} L180 ${yR + 30} M180 ${yS - 30} L120 ${yR + 30}" stroke="var(--line)" fill="none"/>`);
      tv(150, (yS + yR) / 2 + 4, ervOn ? `${Xu.q('P', r.erv.recoveredKW)}` : 'bypassed', 'erv');
      if (s.erv) tv(150, yS + 40, F(s.erv.t), 'erv');
    }
    // mixing box
    box(210, yS - 30, 90, yR - yS + 60, false, 'Mixing box');
    o.push(`<line x1="214" y1="${yS - 10}" x2="214" y2="${yS + 10}" stroke="var(--s3)" stroke-width="3"/>`); // OA damper
    if (k !== 'oa100') {
      o.push(`<path class="duct" d="M255 ${yR} V${yS + 14}"/>`);
      if (r.on && r.oaFrac < 0.999) o.push(`<path class="flow ret" d="M255 ${yR} V${yS + 14}"/>`);
      tl(262, (yS + yR) / 2 - 6, 'return', 'start'); tl(262, (yS + yR) / 2 + 8, `${fmt(100 - 100 * r.oaFrac)} %`, 'start');
    } else tl(255, (yS + yR) / 2, '100 % OA', 'middle');
    tv(255, yS - 8, `${fmt(100 * r.oaFrac)} % OA`, 'oafrac'); tv(255, yS + 30, F(r.matC), 'ma');
    // coils
    let x = 318;
    const coil = (label, kw, id, col, on) => { box(x, yS - 22, 36, 44, on, label); o.push(`<path d="M${x + 6} ${yS - 16} l8 8 l-8 8 l8 8 l-8 8" stroke="${col}" fill="none"/>`); tv(x + 18, yS + 38, kw, id); x += 52; };
    const Pn = (kw) => fmt(Xu.v('P', kw)); // a bare heat number (MBH | kW), as the drawing had it
    coil('Heat', Pn(c.heatKW), 'hc', 'var(--s2)', c.heatKW > 0);
    coil('Cool', IP() ? `${fmt(U.tons(c.coolKW), 1)} t` : `${fmt(c.coolKW)} kW`, 'cc', 'var(--s1)', c.coolKW > 0);
    if (spec.dehum) coil('Reheat', Pn(c.dehumReheatKW), 'hc', 'var(--s2)', c.dehumReheatKW > 0);
    if (spec.humidify) { box(x, yS - 22, 30, 44, c.humidKW > 0, 'Steam'); tv(x + 15, yS + 38, `${fmt(c.steamKgS * 3600)} kg/h`, 'hum'); x += 46; }
    tl(x - 8, yS + 54, c.coolKW > 0 ? `coil leaving ${F(s.cc.t)}` : '', 'end');
    // supply fan
    const sfx = Math.max(x + 30, 600);
    o.push(`<circle cx="${sfx}" cy="${yS}" r="22" class="box${r.on ? ' on' : ''}"/>`); tl(sfx, yS - 28, 'Supply fan');
    tv(sfx, yS + 4, `${fmt(100 * f.supply.N)} %`, 'sf'); tv(sfx, yS + 40, `${fmt(f.supply.elecKW, 1)} kW`, 'sf');
    tv(660, yS - 8, F(r.satC), 'sat', 'start');
    // boxes + rooms
    box(700, yS - 28, 90, 56, r.on, `VAV boxes ×${spec.zones.length}`);
    tv(745, yS - 6, `${Xu.q('air', r.supplyM3s, [0, 2])}`, 'sf'); tv(745, yS + 12, `reheat ${Pn(c.reheatKW)}`, 'reheat');
    box(820, yS - 30, 92, yR - yS + 60, false, 'Rooms');
    tv(866, (yS + yR) / 2 - 6, F(r.tZoneC), 'ra'); tl(866, (yS + yR) / 2 + 10, `${fmt(100 * (s.ra.rh || 0))} % RH`);
    // return fan
    o.push(`<circle cx="640" cy="${yR}" r="18" class="box${r.on ? ' on' : ''}"/>`); tl(640, yR - 24, r.fans.retLabel);
    tv(640, yR + 4, `${fmt(100 * f.ret.N)} %`, 'rf'); tv(640, yR + 36, `${fmt(f.ret.elecKW, 1)} kW`, 'rf');
    tv(500, yR - 8, F(s.ra.t), 'ra'); tl(500, yR + 18, `${Xu.q('air', r.returnM3s, [0, 2])}`);
    // water connections
    tv(370, 250, `CHW ${Xu.q('flow', c.chw.flowKgS, [0, 1])}, ${F(c.chw.ewt)} → ${F(c.chw.lwt)}`, 'chw', 'start');
    tv(370, 266, `HW ${Xu.q('flow', c.hw.flowKgS, [0, 1])}`, 'hw', 'start');
    document.getElementById('schem').innerHTML = o.join('');
  }

  // ---------- canvas helpers ----------
  function setup(id) {
    const cv = document.getElementById(id), dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 400, h = cv.clientHeight || 260;
    cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.font = '11px system-ui, sans-serif';
    return { cv, g, w, h };
  }
  function axes(g, box, xs, ys, xl, yl, y2) {
    g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2'); g.lineWidth = 1;
    for (const [v, t] of xs) { const X = box.x(v); g.beginPath(); g.moveTo(X, box.t); g.lineTo(X, box.b); g.stroke(); g.textAlign = 'center'; g.fillText(t, X, box.b + 13); }
    for (const [v, t] of ys) { const Y = box.y(v); g.beginPath(); g.moveTo(box.l, Y); g.lineTo(box.r, Y); g.stroke(); g.textAlign = 'right'; g.fillText(t, box.l - 4, Y + 3); }
    if (y2) for (const [v, t] of y2.ticks) { g.textAlign = 'left'; g.fillText(t, box.r + 4, y2.y(v) + 3); }
    g.textAlign = 'center'; g.fillText(xl, (box.l + box.r) / 2, box.b + 26);
    g.save(); g.translate(11, (box.t + box.b) / 2); g.rotate(-Math.PI / 2); g.fillText(yl, 0, 0); g.restore();
    if (y2) { g.save(); g.translate(box.r + 36, (box.t + box.b) / 2); g.rotate(Math.PI / 2); g.fillText(y2.label, 0, 0); g.restore(); }
  }
  const scale = (a, b, A0, B0) => (v) => A0 + (v - a) * (B0 - A0) / (b - a);
  const legend = (id, items) => { document.getElementById(id).innerHTML = items.map(([c, t, dash]) => `<span><i${dash ? ' class="dash"' : ''} style="background:${dash ? 'none' : c};color:${c}"></i>${t}</span>`).join(''); };

  // ---------- psychrometric chart ----------
  let psyMap = null;
  function psychro() {
    const { g, w, h } = setup('psy');
    const pAtm = P.pAlt(CFG.town.elevM);
    const pts = Object.entries(r.states).filter(([, s]) => s && isFinite(s.t));
    const tMin = Math.min(-10, ...pts.map(([, s]) => s.t - 3)), tMax = Math.max(40, ...pts.map(([, s]) => s.t + 3));
    const wMax = Math.max(0.022, ...pts.map(([, s]) => s.w + 0.002));
    const box = { l: 40, r: w - 44, t: 8, b: h - 32 };
    // drawn in the reader's units: dry bulb °F | °C across, moisture gr/lb | g/kg up, the other moisture unit on the right
    const wd = (wv) => Xu.v('grains', wv), ip = IP();
    box.x = scale(tv(tMin), tv(tMax), box.l, box.r); box.y = scale(0, wd(wMax), box.b, box.t);
    const X = (t) => box.x(tv(t)), Y = (wv) => box.y(wd(wv));
    const tStep = ip ? 20 : 10, wStep = ip ? 20 : 4;
    const xs = []; for (let f = Math.ceil(tv(tMin) / tStep) * tStep; f <= tv(tMax); f += tStep) xs.push([f, `${f}`]);
    const ys = []; for (let gr = 0; gr <= wd(wMax); gr += wStep) ys.push([gr, `${gr}`]);
    axes(g, box, xs, ys, `dry bulb ${Ts()}`, ip ? 'grains / lb' : 'g / kg',
      { y: box.y, ticks: ys.map(([gr]) => [gr, ip ? `${fmt(gr / 7, 1)}` : `${fmt(gr * 7)}`]), label: ip ? 'g / kg' : 'grains / lb' });
    const L = A.chartLines(pAtm, tMin, tMax);
    g.save(); g.beginPath(); g.rect(box.l, box.t, box.r - box.l, box.b - box.t); g.clip();
    g.strokeStyle = css('--grid'); g.setLineDash([3, 3]);
    for (const hl of L.h) { g.beginPath(); hl.pts.forEach(([t, wv], i) => { if (i) g.lineTo(X(t), Y(wv)); else g.moveTo(X(t), Y(wv)); }); g.stroke(); }
    g.setLineDash([]);
    for (const line of L.rh) {
      g.strokeStyle = line.rh === 1 ? css('--ink') : css('--line'); g.lineWidth = line.rh === 1 ? 1.5 : 1;
      g.beginPath(); line.pts.forEach(([t, wv], i) => { if (i) g.lineTo(X(t), Y(wv)); else g.moveTo(X(t), Y(wv)); }); g.stroke();
      const lp = line.pts.filter(([, wv]) => wv < wMax * 0.92).pop();
      if (lp && line.rh < 1) { g.fillStyle = css('--ink2'); g.fillText(`${line.rh * 100}%`, X(lp[0]) - 12, Y(lp[1]) - 2); }
    }
    // the process
    const seq = r.process.map(([k, lab]) => [k, lab, r.states[k]]).filter(([, , s]) => s);
    const col = css('--s1');
    if (r.on && s0(r.states.ra)) {
      const src = r.states.erv || r.states.ph || r.states.oa;
      g.strokeStyle = css('--s2'); g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(X(src.t), Y(src.w)); g.lineTo(X(r.states.ra.t), Y(r.states.ra.w)); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(X(r.states.sa.t), Y(r.states.sa.w)); g.lineTo(X(r.states.ra.t), Y(r.states.ra.w)); g.strokeStyle = css('--s5'); g.stroke();
    }
    g.strokeStyle = col; g.lineWidth = 2;
    g.beginPath(); seq.forEach(([, , s], i) => { if (i) g.lineTo(X(s.t), Y(s.w)); else g.moveTo(X(s.t), Y(s.w)); }); g.stroke();
    if (r.coils.chw && isFinite(r.coils.chw.adp) && r.coils.coolKW > 0) {
      const ad = r.coils.chw.adp, aw = P.satW(ad, pAtm);
      g.setLineDash([2, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(X(r.states.cc.t), Y(r.states.cc.w)); g.lineTo(X(ad), Y(aw)); g.stroke(); g.setLineDash([]);
      g.fillStyle = col; g.beginPath(); g.arc(X(ad), Y(aw), 3, 0, 7); g.fill(); g.fillText('ADP', X(ad) - 30, Y(aw) + 3);
    }
    g.lineWidth = 1;
    const marks = seq.concat(r.on ? [['ra', 'Return air', r.states.ra]] : []);
    marks.forEach(([k, lab, s], i) => {
      g.fillStyle = k === 'ra' ? css('--s2') : col; g.beginPath(); g.arc(X(s.t), Y(s.w), 4, 0, 7); g.fill();
      g.fillStyle = css('--ink'); g.fillText(k === 'ra' ? 'R' : String(i + 1), X(s.t) + (i % 2 ? -12 : 6), Y(s.w) + (i % 2 ? 12 : -5));
    });
    g.restore();
    psyMap = { X, Y, box, pAtm, tMin, tMax, wMax };
    legend('psy-leg', marks.map(([k, lab], i) => [k === 'ra' ? css('--s2') : col, `${k === 'ra' ? 'R' : i + 1} ${lab}`]).concat([[css('--s2'), 'mixing line', true], [css('--s5'), 'room line (supply → return)']]));
  }
  const s0 = (s) => s && isFinite(s.t);
  document.getElementById('psy').addEventListener('mousemove', (e) => {
    if (!psyMap) return;
    const b = e.target.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, m = psyMap;
    if (x < m.box.l || x > m.box.r || y < m.box.t || y > m.box.b) return;
    const tFv = tv(m.tMin) + (x - m.box.l) * (tv(m.tMax) - tv(m.tMin)) / (m.box.r - m.box.l); // shown units
    const gr = (m.box.b - y) / (m.box.b - m.box.t) * Xu.v('grains', m.wMax);
    const t = Xu.back('T', tFv), wv = Xu.back('grains', gr), rh = P.rhFromW(t, wv, m.pAtm), hh = P.enthalpy(t, wv);
    document.getElementById('psy-read').textContent = `${fmt(tFv, 1)} ${Ts()}, ${fmt(gr, IP() ? 0 : 1)} ${Xu.sym('grains')}, ${wv > P.satW(t, m.pAtm) ? 'past saturation (fog)' : `${fmt(100 * rh)} % RH`}, h ${Xu.q('enth', hh, 1)} (${Xu.qOther('enth', hh, 1)})`;
  });

  // ---------- fan curves ----------
  function fanChart() {
    const { g, w, h } = setup('fan');
    const fan = spec.fan, f = r.fans.supply, qMax = 1.25 * fan.Qd, pMax = fan.p0 * 1.05;
    const box = { l: 40, r: w - 10, t: 8, b: h - 32 };
    // drawn in the reader's units: cfm | m³/s across, in. w.c. | Pa up
    const ip = IP(), qd = (q) => Xu.v('air', q), pd = (pa) => Xu.v('pa', pa);
    box.x = scale(0, qd(qMax), box.l, box.r); box.y = scale(0, pd(pMax), box.b, box.t);
    const X = (q) => box.x(qd(q)), Y = (pa) => box.y(pd(pa));
    const step = ip ? (qd(qMax) > 40000 ? 10000 : 5000) : (qd(qMax) > 20 ? 5 : qd(qMax) > 8 ? 2 : 1);
    const xs = []; for (let c = 0; c <= qd(qMax) + 1e-9; c += step) xs.push([c, ip ? `${fmt(c / 1000)}k` : `${fmt(c)}`]);
    const pStep = ip ? 1 : 250;
    const ys = []; for (let v = 0; v <= pd(pMax); v += pStep) ys.push([v, `${v}`]);
    axes(g, box, xs, ys, `airflow, ${Xu.sym('air')}`, Xu.sym('pa'));
    const dpTxt = (pa) => (ip ? `${fmt(pa / INWC, 2)} in.` : `${fmt(pa)} Pa`);
    g.save(); g.beginPath(); g.rect(box.l, box.t, box.r - box.l, box.b - box.t); g.clip();
    for (let N = 0.4; N <= 1.001; N += 0.1) {
      g.strokeStyle = css('--line'); g.lineWidth = 1; g.beginPath();
      for (let i = 0; i <= 60; i++) { const q = qMax * i / 60, dp = A.fanCurve(fan, q, N); if (dp < 0) break; i ? g.lineTo(X(q), Y(dp)) : g.moveTo(X(q), Y(dp)); }
      g.stroke(); g.fillStyle = css('--ink2'); g.fillText(`${Math.round(N * 100)}%`, X(0.06 * qMax) + 2, Y(A.fanCurve(fan, 0.06 * qMax, N)) - 4);
    }
    if (r.on) {
      g.strokeStyle = css('--s1'); g.lineWidth = 2; g.beginPath();
      for (let i = 0; i <= 60; i++) { const q = qMax * i / 60, dp = A.fanCurve(fan, q, f.N); if (dp < 0) break; i ? g.lineTo(X(q), Y(dp)) : g.moveTo(X(q), Y(dp)); }
      g.stroke();
    }
    const sysLine = (sp, col, dash) => { g.strokeStyle = col; g.lineWidth = 2; g.setLineDash(dash ? [5, 4] : []); g.beginPath(); for (let i = 0; i <= 60; i++) { const q = qMax * i / 60, dp = A.sysCurve({ sp, k: spec.sysK }, q); i ? g.lineTo(X(q), Y(dp)) : g.moveTo(X(q), Y(dp)); } g.stroke(); g.setLineDash([]); };
    if (spec.kind !== 'cv') sysLine(spec.spDesignPa, css('--ink2'), true);
    sysLine(r.on ? f.sp : (spec.kind === 'cv' ? 0 : spec.spDesignPa), css('--s2'), false);
    if (r.on) { g.fillStyle = css('--s8'); g.beginPath(); g.arc(X(f.Q), Y(f.dp), 5, 0, 7); g.fill(); g.fillStyle = css('--ink'); g.fillText(`${Xu.q('air', f.Q, [0, 2])}, ${dpTxt(f.dp)},${fmt(f.elecKW, 1)} kW`, Math.min(X(f.Q) + 8, box.r - 190), Y(f.dp) - 8); }
    g.fillStyle = css('--s3'); g.beginPath(); g.arc(X(fan.Qd), Y(fan.Pd), 3, 0, 7); g.fill();
    g.restore();
    legend('fan-leg', [[css('--line'), 'fan at 40-100 % speed'], [css('--s1'), 'fan at this hour\u2019s speed'], [css('--s2'), `system curve${spec.kind === 'cv' ? '' : ` (static setpoint ${dpTxt(f.sp)})`}`]]
      .concat(spec.kind === 'cv' ? [] : [[css('--ink2'), 'system curve at the design setpoint', true]]).concat([[css('--s8'), 'operating point'], [css('--s3'), 'design point']]));
  }

  // ---------- day charts ----------
  function dayFrame(id) {
    const s = setup(id); const box = { l: 40, r: s.w - 44, t: 8, b: s.h - 32 };
    box.x = scale(-0.5, 23.5, box.l, box.r);
    s.box = box;
    // mode bands + the chosen hour
    const bandCol = { econ: '--s3', 'econ+mech': '--s3', mech: '--s1', heat: '--s2', dehum: '--s7' };
    hours.forEach((hr, i) => { const c = bandCol[hr.mode]; if (!c) return; s.g.globalAlpha = 0.12; s.g.fillStyle = css(c); s.g.fillRect(box.x(i - 0.5), box.t, box.x(i + 0.5) - box.x(i - 0.5), box.b - box.t); s.g.globalAlpha = 1; });
    s.g.strokeStyle = css('--ink'); s.g.setLineDash([2, 2]); s.g.beginPath(); s.g.moveTo(box.x(p.hour), box.t); s.g.lineTo(box.x(p.hour), box.b); s.g.stroke(); s.g.setLineDash([]);
    return s;
  }
  const xsHours = [0, 3, 6, 9, 12, 15, 18, 21].map((hh) => [hh, hourLabel(hh)]);
  function line(g, box, ys, ymap, col, width, dash) {
    g.strokeStyle = col; g.lineWidth = width || 2; g.setLineDash(dash ? [5, 4] : []); g.beginPath();
    let pen = false; ys.forEach((v, i) => { if (!isFinite(v)) { pen = false; return; } const X = box.x(i), Y = ymap(v); pen ? g.lineTo(X, Y) : g.moveTo(X, Y); pen = true; }); g.stroke(); g.setLineDash([]);
  }
  function dayChart() {
    const { g, box } = dayFrame('day');
    const oat = hours.map((hr) => tv(hr.oatC));
    const st = IP() ? 10 : 5;
    const lo = Math.floor(Math.min(...oat) / st) * st - st, hi = Math.ceil(Math.max(...oat) / st) * st + st;
    box.y = scale(lo, hi, box.b, box.t);
    const y2 = scale(0, 100, box.b, box.t);
    const ys = []; for (let v = lo; v <= hi; v += st) ys.push([v, `${v}`]);
    axes(g, box, xsHours, ys, 'hour of the day', `outdoor ${Ts()}`, { y: y2, ticks: [0, 25, 50, 75, 100].map((v) => [v, `${v}%`]), label: 'outdoor air %' });
    line(g, box, oat, box.y, css('--s2'), 2);
    line(g, box, hours.map((hr) => (hr.on ? 100 * hr.oaFrac : NaN)), y2, css('--s3'), 2.5);
    line(g, box, hours.map((hr) => (hr.on ? 100 * hr.minOaM3s / Math.max(1e-9, hr.supplyM3s) : NaN)), y2, css('--ink2'), 1, true);
    legend('day-leg', [[css('--s2'), `outdoor air ${Ts()}`], [css('--s3'), 'outdoor air fraction'], [css('--ink2'), 'minimum (62.1)', true], [css('--s3'), 'band: economizer'], [css('--s1'), 'band: mechanical cooling'], [css('--s2'), 'band: heating']]);
  }
  function coilChart() {
    const { g, box } = dayFrame('coils');
    const ser = [['coolKW', 'cooling coil', css('--s1')], ['heatAll', 'AHU heating + preheat', css('--s2')], ['reheatKW', 'box reheat', css('--s5')], ['fanKW', 'fans (electric)', css('--s4')]];
    const val = (hr, k) => (k === 'fanKW' ? hr.fanKW : k === 'heatAll' ? hr.coils.heatKW + hr.coils.preheatKW + hr.coils.dehumReheatKW : hr.coils[k]);
    const max = Math.max(10, ...hours.flatMap((hr) => ser.map(([k]) => val(hr, k))));
    const stepK = max > 800 ? 200 : max > 400 ? 100 : max > 100 ? 50 : 10;
    box.y = scale(0, Math.ceil(max / stepK) * stepK, box.b, box.t);
    const ys = []; for (let v = 0; v <= Math.ceil(max / stepK) * stepK; v += stepK) ys.push([v, `${v}`]);
    axes(g, box, xsHours, ys, 'hour of the day', 'kW');
    for (const [k, , c] of ser) line(g, box, hours.map((hr) => val(hr, k)), box.y, c, 2);
    legend('coils-leg', ser.map(([, l, c]) => [c, l]).concat([[css('--ink'), '1 ton = 3.517 kW, 1 kW = 3.412 MBH']]));
  }
  for (const id of ['day', 'coils']) {
    document.getElementById(id).addEventListener('click', (e) => {
      const b = e.target.getBoundingClientRect(), x = e.clientX - b.left, l = 40, rr = b.width - 44;
      const hh = Math.round(-0.5 + (x - l) / (rr - l) * 24);
      if (hh >= 0 && hh <= 23) { p.hour = hh; inputs.hour.value = hh; document.getElementById('c-hour-o').textContent = hourLabel(hh); schedule(); }
    });
  }

  // ---------- boxes, hand-off ----------
  function zonesTable() {
    const Pn = (kw) => fmt(Xu.v('P', kw)), Ps = Xu.sym('P');
    const rows = r.zones.map((z) => `<tr data-calc="reheat"><td>${z.name}</td><td>${Pn(z.loadKW)}</td><td>${fmt(Xu.v('air', z.m3s), IP() ? 0 : 3)}</td><td>${fmt(100 * z.frac)} %</td><td>${Pn(z.reheatKW)}</td><td>${isFinite(z.dischargeC) ? fmt(tv(z.dischargeC), 1) : '–'}</td><td>${z.unmetKW > 0.05 ? Pn(z.unmetKW) : ''}</td></tr>`).join('');
    document.getElementById('zones').innerHTML = `<table class="z" data-sort="ahu-zones"><thead><tr><th>Zone</th><th>Load ${Ps} (+ cool)</th><th>${Xu.sym('air')}</th><th>of max</th><th>Reheat ${Ps}</th><th>Discharge ${Ts()}</th><th>Unmet ${Ps}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  function handoff() {
    const hd = A.handoff(r), sum = (k) => hours.reduce((t, hr) => t + k(hr), 0);
    document.getElementById('hand').innerHTML = `<b>What this unit asks of the plants and meters</b>
      <p>Chilled-water plant: <b>${Xu.q('cool', hd.chw.loadKW, 1)}</b> at <b>${Xu.q('flow', hd.chw.flowKgS, [0, 1])}</b>, supplied ${Xu.q('T', hd.chw.supplyC, 1)}, back at ${Xu.q('T', hd.chw.returnC, 1)}.
      Hot-water plant: <b>${Xu.q('P', hd.hw.loadKW)}</b> at <b>${Xu.q('flow', hd.hw.flowKgS, [0, 1])}</b>${hd.hw.flowKgS > 0 ? `, supplied ${Xu.q('T', hd.hw.supplyC, 0)}, back at ${Xu.q('T', hd.hw.returnC, 0)}` : ''}.
      Electric meter: fans <b>${fmt(hd.fanElecKW, 1)} kW</b>${hd.humidElecKW > 0 ? `, steam humidifier <b>${fmt(hd.humidElecKW, 1)} kW</b>` : ''}.</p>
      <p>This day: fans ${fmt(sum((hr) => hr.fanKW))} kWh, ${IP() ? `cooling ${fmt(U.tons(sum((hr) => hr.coils.coolKW)))} ton-hours, hot water ${fmt(U.mbh(sum((hr) => hr.coils.hwKW)))} MBH-hours` : `cooling ${fmt(sum((hr) => hr.coils.coolKW))} kWh, hot water ${fmt(sum((hr) => hr.coils.hwKW))} kWh`}.</p>
      <p class="muted">Trend points (docs/POINTS.md): ${A.points(spec).map(([, id]) => `<code>${id}</code>`).join(' ')}</p>`;
  }

  window.addEventListener('resize', () => { if (r) { psychro(); fanChart(); dayChart(); coilChart(); } });
  window.AhuApp = { get state() { return { p, spec, hours, r, sheet }; }, set: (k, v) => { p[k] = v; if (inputs[k]) setInput(k); if (k === 'unit') { Object.assign(p, perUnit(v)); for (const x of ['econ', 'erv', 'ervEps', 'boxMin']) setInput(x); } sync(); flush(); }, openMath };
  flush();
})();
