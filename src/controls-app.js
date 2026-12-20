/* controls-app.js: the controls screen. Reads the `controls` block of src/config.js, lets the operator edit a working
 * copy (kept in localStorage until put back), previews a week before/after with engine/loads.js, and saves the changes as
 * a scenario (a diff against config.js) or as a controls block to paste into config.js. docs/help/controls.md.
 */
(function () {
  'use strict';
  const CFG = window.CampusConfig, C = Engine.controls, L = Engine.loads, W = Engine.weather;
  const STORE_WORK = 'campus-sim.controls.working.v1', STORE_SCEN = 'campus-sim.scenarios.v1', STORE_UNITS = 'campus-sim.controls.units';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const BASE = C.clone(CFG.controls);
  const NAMES = Object.fromEntries(CFG.buildings.map((b) => [b.id, b.name]));

  let work;
  try { const d = JSON.parse(localStorage.getItem(STORE_WORK) || 'null'); work = d ? C.apply({ controls: BASE }, d).controls : C.clone(BASE); } catch (e) { work = C.clone(BASE); }
  const state = { units: localStorage.getItem('plant-sim.units') || localStorage.getItem(STORE_UNITS) || CFG.instance.units || 'IP', sel: 'b:ALDER:schedule', wx: null };
  $('campusName').textContent = CFG.instance.campus;

  // ---------------------------------------------------------------- units (SI inside, IP shown on request)
  const U = {
    t: { IP: { to: (c) => c * 9 / 5 + 32, from: (f) => (f - 32) * 5 / 9, u: '°F', step: 0.5 }, SI: { to: (c) => c, from: (c) => c, u: '°C', step: 0.5 } },
    dt: { IP: { to: (k) => k * 1.8, from: (f) => f / 1.8, u: '°F', step: 0.1 }, SI: { to: (k) => k, from: (k) => k, u: 'K', step: 0.1 } },
    pa: { IP: { to: (p) => p / 249.0889, from: (i) => i * 249.0889, u: 'in. w.c.', step: 0.01 }, SI: { to: (p) => p, from: (p) => p, u: 'Pa', step: 1 } },
    kwh: { IP: { to: (k) => k * 3412.14 / 1e6, from: (x) => x * 1e6 / 3412.14, u: 'MMBtu', step: 0.01 }, SI: { to: (k) => k, from: (k) => k, u: 'kWh', step: 1 } },
  };
  const cv = (kind) => U[kind][state.units];
  const fmt = (v, d) => { if (v === null || v === undefined || !isFinite(v)) return '–'; const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v; return r.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }); };
  const num = (kind, v, d) => fmt(cv(kind).to(v), d === undefined ? 1 : d);

  // ---------------------------------------------------------------- saving the working copy
  function changed() { return C.diff({ controls: BASE }, { controls: work }); }
  function commit(why) {
    const d = changed();
    try { if (Object.keys(d).length) localStorage.setItem(STORE_WORK, JSON.stringify(d)); else localStorage.removeItem(STORE_WORK); } catch (e) { /* private mode */ }
    drawChanges();
    drawTree();
    if (why) $('status').textContent = why;
    schedulePreview();
  }

  // ---------------------------------------------------------------- the tree
  const items = () => {
    const out = [{ group: 'Campus', id: 'campus:holidays', label: 'Holidays' }, { group: 'Campus', id: 'campus:setpoints', label: 'Default setpoints' },
      { group: 'Campus', id: 'campus:optstart', label: 'Optimal start' }];
    for (const b of CFG.buildings) {
      out.push({ group: b.name, id: `b:${b.id}:schedule`, label: 'Schedule' });
      out.push({ group: b.name, id: `b:${b.id}:setpoints`, label: 'Setpoints' });
      out.push({ group: b.name, id: `b:${b.id}:override`, label: 'Override (priority)' });
    }
    out.push({ group: 'Plant', id: 'reset:hw', label: 'Hot water reset' }, { group: 'Plant', id: 'reset:chw', label: 'Chilled water reset' });
    out.push({ group: 'Air handlers', id: 'tr:dat', label: 'Discharge air T&R' }, { group: 'Air handlers', id: 'tr:static', label: 'Static pressure T&R' });
    work.loops.forEach((l, i) => out.push({ group: 'Loops (PI)', id: 'loop:' + i, label: l.label.split(' -> ')[0].replace(/^AHU /, '') }));
    return out;
  };
  function isChanged(id) {
    const d = Object.keys(changed());
    const [k, a, b] = id.split(':');
    const pre = k === 'b' ? (b === 'schedule' ? [`controls.buildings.${a}.week`, `controls.buildings.${a}.exceptions`] : b === 'setpoints' ? [`controls.buildings.${a}.setpoints`] : [`controls.buildings.${a}.overrides`])
      : k === 'campus' ? [{ holidays: 'controls.holidays', setpoints: 'controls.setpoints', optstart: 'controls.optimalStart' }[a]]
        : k === 'reset' || k === 'tr' ? ['controls.resets.' + a] : null;
    if (!pre) return JSON.stringify(work.loops[+a]) !== JSON.stringify(BASE.loops[+a]);
    return d.some((p) => pre.some((x) => p === x || p.startsWith(x + '.')));
  }
  function drawTree() {
    let html = '', group = null;
    for (const it of items()) {
      if (it.group !== group) { if (group !== null) html += '</details>'; group = it.group; html += `<details open><summary>${esc(group)}</summary>`; }
      html += `<button type="button" data-id="${it.id}" aria-current="${it.id === state.sel}">${esc(it.label)}${isChanged(it.id) ? '<span class="dot" title="changed"></span>' : ''}</button>`;
    }
    $('tree').innerHTML = html + '</details>';
  }
  $('tree').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    state.sel = b.dataset.id;
    const m = state.sel.match(/^b:([A-Z0-9_-]+):/);
    if (m) $('pvB').value = m[1];
    drawTree(); drawPanel(); schedulePreview();
  });

  // ---------------------------------------------------------------- small SVG chart
  function chart(svg, spec) {
    const Wd = 900, H = spec.h || 260, m = { l: 52, r: 14, t: 26, b: 26 };
    svg.setAttribute('viewBox', `0 0 ${Wd} ${H}`);
    const xs = spec.xs, xlo = spec.xlo !== undefined ? spec.xlo : xs[0], xhi = spec.xhi !== undefined ? spec.xhi : xs[xs.length - 1];
    let lo = Infinity, hi = -Infinity;
    for (const s of spec.series) for (const v of s.ys) if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (spec.ylo !== undefined) lo = spec.ylo; if (spec.yhi !== undefined) hi = spec.yhi;
    if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const X = (x) => m.l + (x - xlo) / (xhi - xlo) * (Wd - m.l - m.r), Y = (y) => H - m.b - (y - lo) / (hi - lo) * (H - m.t - m.b);
    let g = '';
    const step = Math.pow(10, Math.floor(Math.log10((hi - lo) / 4))); const st = [1, 2, 5, 10].map((k) => k * step).find((k) => (hi - lo) / k <= 6);
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) g += `<line class="gl" x1="${m.l}" x2="${Wd - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v, st < 1 ? 1 : 0)}</text>`;
    for (const t of spec.xticks || []) g += `<line class="gl" x1="${X(t.x)}" x2="${X(t.x)}" y1="${m.t}" y2="${H - m.b}"/><text x="${X(t.x)}" y="${H - 8}" text-anchor="middle">${esc(t.label)}</text>`;
    if (spec.ylabel) g += `<text x="6" y="12">${esc(spec.ylabel)}</text>`;
    for (const band of spec.bands || []) g += `<rect x="${X(band.x0)}" y="${m.t}" width="${Math.max(0, X(band.x1) - X(band.x0))}" height="${H - m.t - m.b}" fill="${band.color}" opacity="${band.op || 0.12}"/>`;
    for (const s of spec.series) {
      let d = '';
      s.ys.forEach((v, i) => { if (isFinite(v)) d += (d && isFinite(s.ys[i - 1]) ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1); });
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}><title>${esc(s.label)}</title></path>`;
    }
    for (const h of spec.handles || []) g += `<circle class="handle" data-h="${h.key}" cx="${X(h.x)}" cy="${Y(h.y)}" r="8" fill="${h.color}" stroke="#fff" stroke-width="2"><title>${esc(h.label)}</title></circle>`;
    let leg = '', lx = spec.ylabel ? 30 + spec.ylabel.length * 6.2 : m.l;
    for (const s of spec.series.filter((x) => x.label)) { leg += `<rect x="${lx}" y="7" width="14" height="3" fill="${s.color}"/><text x="${lx + 18}" y="12">${esc(s.label)}</text>`; lx += 26 + s.label.length * 6.2; }
    svg.innerHTML = g + leg;
    return { X, Y, inv: (px, py) => ({ x: xlo + (px - m.l) / (Wd - m.l - m.r) * (xhi - xlo), y: lo + (H - m.b - py) / (H - m.t - m.b) * (hi - lo) }), W: Wd, H };
  }
  const svgPoint = (svg, e) => { const r = svg.getBoundingClientRect(); const vb = svg.viewBox.baseVal; return { x: (e.clientX - r.left) / r.width * vb.width, y: (e.clientY - r.top) / r.height * vb.height }; };

  // ---------------------------------------------------------------- panels
  const P = $('panel');
  function drawPanel() {
    const [k, a, b] = state.sel.split(':');
    if (k === 'b' && b === 'schedule') return panelSchedule(a);
    if (k === 'b' && b === 'setpoints') return panelSetpoints(a);
    if (k === 'b' && b === 'override') return panelOverride(a);
    if (k === 'campus' && a === 'setpoints') return panelSetpoints(null);
    if (k === 'campus' && a === 'holidays') return panelHolidays();
    if (k === 'campus' && a === 'optstart') return panelOptStart();
    if (k === 'reset') return panelReset(a);
    if (k === 'tr') return panelTR(a);
    if (k === 'loop') return panelLoop(+a);
  }
  const own = (id) => { work.buildings[id] = work.buildings[id] || {}; return work.buildings[id]; };

  // --- schedule: week grid with drag
  const parseDay = (txt) => {
    const out = [];
    for (const part of txt.split(',').map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^(\d{1,2})(?::(\d\d))?\s*-\s*(\d{1,2})(?::(\d\d))?\s*(occ|standby)?$/i);
      if (!m) return null;
      out.push([+m[1] + (+m[2] || 0) / 60, +m[3] + (+m[4] || 0) / 60, (m[5] || 'occ').toLowerCase()]);
    }
    return out;
  };
  const dayText = (blocks) => blocks.map(([s, e, m]) => `${C.hhmm(s)}-${C.hhmm(e)} ${m}`).join(', ');
  function panelSchedule(id) {
    const bc = C.buildingCtl(work, id);
    const custom = !!(work.buildings[id] && work.buildings[id].week);
    let html = `<h2>${esc(NAMES[id])} · schedule</h2>
      <p class="muted">Drag a block to move it, drag its ends to stretch it (15-minute steps), click empty time to add two occupied hours,
      double-click a block to switch occupied ↔ standby, × to delete. Or type the day. Uncovered time is unoccupied (night setback).
      ${custom ? '' : '<b>Uses the campus default week</b>; any edit gives this building its own.'}</p>
      <div class="legend muted"><i style="background:var(--s1)"></i>occupied<i style="background:var(--s4)"></i>standby<i style="background:var(--grid)"></i>unoccupied</div>
      <div class="wk"><span></span><div class="axis">${[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => `<span style="left:${h / 24 * 100}%">${String(h).padStart(2, '0')}</span>`).join('')}</div><span class="muted txt">as text</span>`;
    bc.week.forEach((day, i) => {
      html += `<span class="day">${C.DAYS[i]}</span><div class="lane" data-day="${i}">${[3, 6, 9, 12, 15, 18, 21].map((h) => `<span class="tick" style="left:${h / 24 * 100}%"></span>`).join('')}${day.map((bk, j) =>
        `<div class="blk ${bk[2]}" data-j="${j}" style="left:${bk[0] / 24 * 100}%;width:${(bk[1] - bk[0]) / 24 * 100}%" title="${C.hhmm(bk[0])}-${C.hhmm(bk[1])} ${bk[2]}">${C.hhmm(bk[0])}–${C.hhmm(bk[1])}<span class="x" data-del="${j}" title="delete">×</span></div>`).join('')}</div>
        <span class="txt"><input data-dtxt="${i}" value="${esc(dayText(day))}" aria-label="${C.DAYS[i]} as text"></span>`;
    });
    html += `</div>
      <div class="row"><button type="button" id="copyMon">Copy Monday to Tue-Fri</button>${custom ? '<button type="button" id="useDefault">Use the campus default week</button>' : ''}
        <label><input type="checkbox" id="ignHol" ${bc.ignoreHolidays ? 'checked' : ''}> runs through holidays</label></div>
      <h3>Exceptions (this building only)</h3><div id="exList"></div>
      <div class="row"><input type="date" id="exDate" aria-label="Exception date" value="2029-03-15" min="2029-01-01" max="2029-12-31"><input id="exName" aria-label="Exception name" placeholder="name" value="open day">
        <input id="exTxt" aria-label="Exception hours, like 09:00-13:00 occ (empty = closed)" placeholder="09:00-13:00 occ (empty = closed)" value="09:00-13:00 occ"><button type="button" id="exAdd">Add exception</button></div>
      <h3>Check a moment</h3>
      <div class="row"><input type="date" id="qDate" aria-label="Date to check" value="2029-07-04" min="2029-01-01" max="2029-12-31"><input type="time" id="qTime" aria-label="Time to check" value="10:00"><span id="qOut"></span></div>
      <div class="warn">${esc(C.checkWeek(bc.week).join('; '))}</div>`;
    P.innerHTML = html;
    const ensureWeek = () => { const o = own(id); if (!o.week) o.week = C.clone(bc.week); return o.week; };
    const lanes = P.querySelectorAll('.lane');
    lanes.forEach((lane) => {
      lane.addEventListener('pointerdown', (e) => {
        const i = +lane.dataset.day, r = lane.getBoundingClientRect();
        const hAt = (x) => Math.round(Math.max(0, Math.min(24, (x - r.left) / r.width * 24)) * 4) / 4;
        if (e.target.dataset.del !== undefined) { ensureWeek()[i].splice(+e.target.dataset.del, 1); commit(`${C.DAYS[i]}: block deleted`); panelSchedule(id); return; }
        const blk = e.target.closest('.blk');
        if (!blk) { const h0 = Math.min(22, Math.floor(hAt(e.clientX))); ensureWeek()[i].push([h0, h0 + 2, 'occ']); commit(`${C.DAYS[i]}: added ${C.hhmm(h0)}-${C.hhmm(h0 + 2)}`); panelSchedule(id); return; }
        const j = +blk.dataset.j, wk = ensureWeek(), bk = wk[i][j], br = blk.getBoundingClientRect();
        const edge = e.clientX - br.left < 7 ? 'l' : br.right - e.clientX < 7 ? 'r' : 'm';
        const x0 = e.clientX, s0 = bk[0], e0 = bk[1];
        blk.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const dh = Math.round((ev.clientX - x0) / r.width * 24 * 4) / 4;
          if (edge === 'l') bk[0] = Math.min(e0 - 0.25, Math.max(0, s0 + dh));
          else if (edge === 'r') bk[1] = Math.max(s0 + 0.25, Math.min(24, e0 + dh));
          else { const len = e0 - s0; bk[0] = Math.max(0, Math.min(24 - len, s0 + dh)); bk[1] = bk[0] + len; }
          blk.style.left = bk[0] / 24 * 100 + '%'; blk.style.width = (bk[1] - bk[0]) / 24 * 100 + '%';
          blk.firstChild.textContent = `${C.hhmm(bk[0])}–${C.hhmm(bk[1])}`;
        };
        const up = () => { blk.removeEventListener('pointermove', move); blk.removeEventListener('pointerup', up);
          if (bk[0] !== s0 || bk[1] !== e0) { wk[i].sort((p, q) => p[0] - q[0]); commit(`${C.DAYS[i]}: ${C.hhmm(bk[0])}-${C.hhmm(bk[1])} ${bk[2]}`); } panelSchedule(id); };
        blk.addEventListener('pointermove', move); blk.addEventListener('pointerup', up);
      });
      lane.addEventListener('dblclick', (e) => {
        const blk = e.target.closest('.blk'); if (!blk) return;
        const i = +lane.dataset.day, bk = ensureWeek()[i][+blk.dataset.j];
        bk[2] = bk[2] === 'occ' ? 'standby' : 'occ'; commit(`${C.DAYS[i]}: block is now ${bk[2]}`); panelSchedule(id);
      });
    });
    P.querySelectorAll('[data-dtxt]').forEach((inp) => inp.addEventListener('change', () => {
      const b = parseDay(inp.value); const i = +inp.dataset.dtxt;
      if (!b) { $('status').textContent = `${C.DAYS[i]}: write it like 06:30-18:00 occ, 18:00-21:00 standby`; return; }
      ensureWeek()[i] = b; commit(`${C.DAYS[i]} typed`); panelSchedule(id);
    }));
    $('copyMon').onclick = () => { const wk = ensureWeek(); for (let i = 1; i < 5; i++) wk[i] = C.clone(wk[0]); commit('Monday copied to Tuesday-Friday'); panelSchedule(id); };
    if ($('useDefault')) $('useDefault').onclick = () => { delete own(id).week; commit('back to the campus default week'); panelSchedule(id); };
    $('ignHol').onchange = (e) => { if (e.target.checked) own(id).ignoreHolidays = true; else delete own(id).ignoreHolidays; commit('holidays ' + (e.target.checked ? 'ignored' : 'observed')); };
    const drawEx = () => {
      const ex = (work.buildings[id] && work.buildings[id].exceptions) || [];
      $('exList').innerHTML = ex.length ? ex.map((x, k) => `<div class="row"><span>${x.month}/${x.day} ${esc(x.name)}: ${esc(dayText(x.blocks) || 'closed')}</span><button type="button" data-exdel="${k}">remove</button></div>`).join('') : '<span class="muted">none</span>';
      $('exList').querySelectorAll('[data-exdel]').forEach((bt) => bt.onclick = () => { ex.splice(+bt.dataset.exdel, 1); if (!ex.length) delete own(id).exceptions; commit('exception removed'); drawEx(); });
    };
    drawEx();
    $('exAdd').onclick = () => {
      const [, mo, dd] = $('exDate').value.split('-').map(Number); const b = parseDay($('exTxt').value);
      if (!b) { $('status').textContent = 'exception: write the hours like 09:00-13:00 occ'; return; }
      const o = own(id); o.exceptions = (o.exceptions || []).filter((x) => !(x.month === mo && x.day === dd));
      o.exceptions.push({ month: mo, day: dd, name: $('exName').value || 'exception', blocks: b }); commit(`exception on ${mo}/${dd}`); drawEx();
    };
    const q = () => {
      const [, mo, dd] = $('qDate').value.split('-').map(Number); const [hh, mm] = $('qTime').value.split(':').map(Number);
      if (!mo) return;
      const r = C.modeAt(C.buildingCtl(work, id), work.holidays, mo, dd, hh + mm / 60);
      const hc = C.hourControl(work, id, { month: mo, day: dd, hourOfDay: hh, dow: C.dowOf(mo, dd), tdb: 0 }, { tZoneC: 21 });
      $('qOut').innerHTML = `<b>${r.mode}</b> from ${esc(r.source)} · in control: <b>${esc(hc.who)}</b>${hc.level ? ' (priority ' + hc.level + ')' : ''} · heat ${num('t', hc.heatSetC)} / cool ${num('t', hc.coolSetC)} ${cv('t').u}`;
    };
    $('qDate').onchange = q; $('qTime').onchange = q; q();
  }

  // --- setpoints table
  function panelSetpoints(id) {
    const sp = id ? C.buildingCtl(work, id).setpoints : work.setpoints;
    const ownSp = id ? (work.buildings[id] && work.buildings[id].setpoints) || {} : null;
    const t = cv('t'), d = cv('dt');
    const rows = [['occ', 'Occupied'], ['stby', 'Standby'], ['unocc', 'Unoccupied (night setback / setup)']];
    const k2 = (label) => rows.find((r) => r[1] === label)[0];
    let html = `<h2>${id ? esc(NAMES[id]) + ' · setpoints' : 'Campus default setpoints'}</h2>
      <p class="muted">${id ? 'A value typed here belongs to this building; the rest follow the campus defaults (orange = this building\u2019s own).' : 'Every building starts from these.'}
      Cooling is kept at least the dead band above heating.</p>
      <table class="t"><tr><th>Mode</th><th>Heat (${t.u})</th><th>Cool (${t.u})</th><th>Dead band</th></tr>`;
    for (const [k, label] of rows) {
      html += `<tr><td>${label}</td>` + ['Heat', 'Cool'].map((hc) => { const key = k + hc + 'C'; const mine = ownSp && key in ownSp;
        return `<td class="${mine ? 'changed' : ''}"><input type="number" step="${t.step}" data-key="${key}" value="${fmt(t.to(sp[key]), 1).replace(/,/g, '')}" aria-label="${label} ${hc.toLowerCase()}"></td>`; }).join('') +
        `<td>${fmt(d.to(sp[k + 'CoolC'] - sp[k + 'HeatC']), 1)} ${d.u}</td></tr>`;
    }
    html += `<tr><td>Minimum dead band</td><td colspan="2"><input type="number" step="${d.step}" data-key="deadbandMinK" data-dt="1" value="${fmt(d.to(sp.deadbandMinK), 1)}"> ${d.u}</td><td></td></tr></table>
      ${id && Object.keys(ownSp).length ? '<div class="row"><button type="button" id="spClear">Use the campus defaults</button></div>' : ''}
      <div class="warn">${esc(rows.filter(([k]) => sp[k + 'CoolC'] - sp[k + 'HeatC'] < sp.deadbandMinK).map(([, label]) =>
        `${label}: cooling ${num('t', sp[k2(label) + 'CoolC'])} is less than ${num('dt', sp.deadbandMinK)} ${d.u} above heating ${num('t', sp[k2(label) + 'HeatC'])} ${t.u}; the controller will hold cooling at ${num('t', C.setpointsFor(sp, k2(label) === 'stby' ? 'standby' : k2(label)).coolC)} ${t.u}`).join('. '))}\
${sp.unoccHeatC > sp.occHeatC ? ' Night setback heating is above occupied heating.' : ''}${sp.unoccCoolC < sp.occCoolC ? ' Night setup cooling is below occupied cooling.' : ''}</div>`;
    P.innerHTML = html;
    P.querySelectorAll('input[data-key]').forEach((inp) => inp.addEventListener('change', () => {
      const v = (inp.dataset.dt ? d : t).from(parseFloat(inp.value));
      if (!isFinite(v)) return;
      const target = id ? (own(id).setpoints = own(id).setpoints || {}) : work.setpoints;
      target[inp.dataset.key] = Math.round(v * 100) / 100;
      commit(`${id || 'campus'} ${inp.dataset.key} = ${inp.value} ${inp.dataset.dt ? d.u : t.u}`); panelSetpoints(id);
    }));
    if ($('spClear')) $('spClear').onclick = () => { delete own(id).setpoints; commit(id + ': back to campus setpoints'); panelSetpoints(id); };
  }

  // --- override / priority array
  function panelOverride(id) {
    const ov = (work.buildings[id] && work.buildings[id].overrides) || [];
    const modeOv = ov.find((x) => x.point === 'mode');
    const now = { month: 1, day: 6, hourOfDay: 12, dow: 5, tdb: 0 };
    const entries = [{ level: 16, value: C.modeAt(C.buildingCtl(work, id), work.holidays, 1, 6, 12.5).mode, who: 'schedule' }].concat(ov.filter((x) => x.point === 'mode').map((x) => ({ level: x.level, value: x.value, who: x.who })));
    const table = C.priorityTable(entries);
    const hc = C.hourControl(work, id, now, { tZoneC: 21 });
    P.innerHTML = `<h2>${esc(NAMES[id])} · override (priority array)</h2>
      <p class="muted">Like a BAS command priority: 16 slots, 1 is the strongest. The schedule writes at 16; an operator override at 8 beats it
      until you release it. The lowest filled slot is in control. (Shown for Saturday 6 Jan, noon.)</p>
      <div class="row"><label for="ovMode">Operator override (priority 8)</label>
        <select id="ovMode"><option value="">none (released)</option><option value="occ">occupied</option><option value="standby">standby</option><option value="unocc">unoccupied</option></select>
        <label for="ovLvl">at priority</label><select id="ovLvl">${[1, 2, 5, 6, 8, 10, 12].map((l) => `<option${l === (modeOv ? modeOv.level : 8) ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <p>In control now: <b>${esc(hc.who)}</b>${hc.level ? ' at priority ' + hc.level : ''} → <b>${esc(hc.mode)}</b>, heat ${num('t', hc.heatSetC)} / cool ${num('t', hc.coolSetC)} ${cv('t').u}</p>
      <table class="t"><tr><th>Priority</th><th>Meaning</th><th>Value</th></tr>${table.map((e, i) => `<tr${hc.level === i + 1 ? ' style="font-weight:650"' : ''}><td>${i + 1}</td><td>${esc(C.PRIORITY_NAMES[i + 1] || '')}</td><td>${e ? esc(e.value) : '<span class="muted">NULL</span>'}</td></tr>`).join('')}</table>
      <p class="muted">An override stays in the config until released: a forgotten override at 8 is the classic "why is this building running all weekend".</p>`;
    $('ovMode').value = modeOv ? modeOv.value : '';
    const set = () => {
      const o = own(id); o.overrides = (o.overrides || []).filter((x) => x.point !== 'mode');
      if ($('ovMode').value) o.overrides.push({ point: 'mode', level: +$('ovLvl').value, value: $('ovMode').value, who: 'operator' });
      if (!o.overrides.length) delete o.overrides;
      commit(`${id}: override ${$('ovMode').value || 'released'}`); panelOverride(id);
    };
    $('ovMode').onchange = set; $('ovLvl').onchange = set;
  }

  // --- holidays
  function panelHolidays() {
    P.innerHTML = `<h2>Campus holidays</h2><p class="muted">On these dates every building is unoccupied, unless it runs through holidays (the residence hall) or has its own exception.</p>
      <table class="t" id="holT"></table>
      <div class="row"><input type="date" id="hDate" value="2029-04-13" min="2029-01-01" max="2029-12-31"><input id="hName" placeholder="name" value="Founders day"><button type="button" id="hAdd">Add holiday</button></div>`;
    const draw = () => {
      $('holT').innerHTML = '<tr><th>Date</th><th>Day</th><th>Name</th><th>Remove</th></tr>' + work.holidays.map((h, k) => `<tr><td>${h.month}/${h.day}</td><td>${C.DAYS[C.dowOf(h.month, h.day)]}</td><td>${esc(h.name)}</td><td><button type="button" data-k="${k}">remove</button></td></tr>`).join('');
      $('holT').querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { const h = work.holidays.splice(+b.dataset.k, 1)[0]; commit(`holiday removed: ${h.name}`); draw(); });
    };
    draw();
    $('hAdd').onclick = () => { const [, mo, dd] = $('hDate').value.split('-').map(Number); work.holidays.push({ month: mo, day: dd, name: $('hName').value || 'holiday' });
      work.holidays.sort((a, b) => C.doyOf(a.month, a.day) - C.doyOf(b.month, b.day)); commit(`holiday added ${mo}/${dd}`); draw(); };
  }

  // --- optimal start
  function panelOptStart() {
    const o = work.optimalStart, t = cv('t');
    const tau = {};
    for (const b of L.campus()) tau[b.id] = L.derive(b).tauH;
    P.innerHTML = `<h2>Optimal start (warm-up / cool-down)</h2>
      <p class="muted">Before an occupied block the building recovers from night setback with full heat and no outdoor air. How early to start:
      t = τ · ln((T<sub>eq</sub> − T<sub>0</sub>) / (T<sub>eq</sub> − T<sub>set</sub>)), where T<sub>eq</sub> = T<sub>out</sub> + oversize × (design indoor − design outdoor)
      is where full heat would take the room. τ starts at the building's own time constant and is learned from each morning (simple first-order method;
      real adaptive optimal start fits a few more terms).</p>
      <div class="row"><label><input type="checkbox" id="osOn" ${o.on ? 'checked' : ''}> on</label>
        <label for="osMax">latest start (h before)</label><input id="osMax" type="number" step="0.5" min="0" max="12" value="${o.maxH}">
        <label for="osOver">plant oversize</label><input id="osOver" type="number" step="0.05" min="0.5" max="3" value="${o.oversize}"></div>
      <svg id="osChart" class="ch" role="img" aria-label="Start time against outdoor temperature"></svg>
      <table class="t"><tr><th>Building</th><th>τ from the model (h)</th><th>Start before occupancy at ${num('t', -10, 0)} ${t.u} outdoors</th></tr>
      ${CFG.buildings.map((b) => { const h = C.recoveryHours({ mode: 'heat', t0C: work.setpoints.unoccHeatC, tSpC: work.setpoints.occHeatC, tOutC: -10, tauH: tau[b.id], oversize: o.oversize, designInC: o.designInC, designOutC: o.designOutC });
        return `<tr><td>${esc(b.name)}</td><td>${fmt(tau[b.id], 0)}</td><td>${h === null ? 'never makes it' : fmt(Math.min(h, o.maxH), 1) + ' h' + (h > o.maxH ? ' (capped)' : '')}</td></tr>`; }).join('')}</table>`;
    const xs = []; for (let x = -30; x <= 15; x += 0.5) xs.push(x);
    const colors = [css('--s1'), css('--s2'), css('--s3'), css('--s5'), css('--s7')];
    chart($('osChart'), { xs: xs.map(t.to), ylabel: 'hours before occupancy', h: 220, ylo: 0,
      xticks: [-30, -20, -10, 0, 10].map((c) => ({ x: t.to(c), label: fmt(t.to(c), 0) + ' ' + t.u })),
      series: CFG.buildings.map((b, i) => ({ label: b.name, color: colors[i % 5], ys: xs.map((x) => { const h = C.recoveryHours({ mode: 'heat', t0C: work.setpoints.unoccHeatC, tSpC: work.setpoints.occHeatC, tOutC: x, tauH: tau[b.id], oversize: o.oversize, designInC: o.designInC, designOutC: o.designOutC }); return h === null ? o.maxH : Math.min(o.maxH, h); }) })) });
    $('osOn').onchange = (e) => { o.on = e.target.checked; commit('optimal start ' + (o.on ? 'on' : 'off')); panelOptStart(); };
    $('osMax').onchange = (e) => { o.maxH = +e.target.value; commit('latest start ' + o.maxH + ' h'); panelOptStart(); };
    $('osOver').onchange = (e) => { o.oversize = +e.target.value; commit('oversize ' + o.oversize); panelOptStart(); };
  }

  // --- reset line with draggable ends
  function panelReset(key) {
    const r = work.resets[key], t = cv('t');
    P.innerHTML = `<h2>${esc(r.label)}</h2>
      <p class="muted">A straight line between two points, flat beyond them. Drag either end, or type it. ${key === 'hw' ? 'Colder outdoors → hotter water.' : 'Hotter outdoors → colder water; mild days get warmer chilled water and an easier chiller.'}</p>
      <div class="row">${[1, 2].map((n) => `<label>point ${n}: outdoor</label><input type="number" step="${t.step}" data-p="x${n}" value="${fmt(t.to(r['x' + n]), 1).replace(/,/g, '')}"><label>→ supply</label><input type="number" step="${t.step}" data-p="y${n}" value="${fmt(t.to(r['y' + n]), 1).replace(/,/g, '')}"> ${t.u}`).join('<span style="width:16px"></span>')}</div>
      <svg id="rsChart" class="ch" role="img" aria-label="Reset schedule"></svg>
      <p class="muted" id="rsNote"></p>`;
    const draw = () => {
      const xlo = Math.min(-30, r.x1, r.x2) - 3, xhi = Math.max(38, r.x1, r.x2) + 3;
      const xs = []; for (let x = xlo; x <= xhi; x += 0.5) xs.push(x);
      const ys = xs.map((x) => C.line(r, x));
      const base = BASE.resets[key];
      const series = [{ label: 'supply setpoint', color: css('--s1'), w: 3, ys: ys.map(t.to) }];
      if (JSON.stringify(base) !== JSON.stringify(r)) series.push({ label: 'config.js', color: css('--ink2'), dash: '5 4', ys: xs.map((x) => t.to(C.line(base, x))) });
      const ch = chart($('rsChart'), { xs: xs.map(t.to), series, ylabel: 'supply ' + t.u, ylo: t.to(Math.min(r.y1, r.y2) - 6), yhi: t.to(Math.max(r.y1, r.y2) + 6),
        xticks: [-30, -20, -10, 0, 10, 20, 30].map((c) => ({ x: t.to(c), label: fmt(t.to(c), 0) + ' ' + t.u })),
        handles: [1, 2].map((n) => ({ key: n, x: t.to(r['x' + n]), y: t.to(r['y' + n]), color: css(n === 1 ? '--s2' : '--s3'), label: 'point ' + n })) });
      const svg = $('rsChart');
      svg.onpointerdown = (e) => {
        const n = e.target.dataset && e.target.dataset.h; if (!n) return;
        svg.setPointerCapture(e.pointerId);
        svg.onpointermove = (ev) => { const p = ch.inv(svgPoint(svg, ev).x, svgPoint(svg, ev).y); r['x' + n] = Math.round(t.from(p.x) * 2) / 2; r['y' + n] = Math.round(t.from(p.y) * 2) / 2; draw(); };
        svg.onpointerup = () => { svg.onpointermove = null; svg.onpointerup = null; commit(`${key} reset point ${n}: ${num('t', r['x' + n])} → ${num('t', r['y' + n])} ${t.u}`); panelReset(key); };
      };
      $('rsNote').textContent = `At ${num('t', 0, 0)} ${t.u} outdoors: ${num('t', C.line(r, 0))} ${t.u}. At ${num('t', -23, 0)} ${t.u}: ${num('t', C.line(r, -23))} ${t.u}.`;
    };
    draw();
    P.querySelectorAll('input[data-p]').forEach((inp) => inp.onchange = () => { const v = t.from(parseFloat(inp.value)); if (!isFinite(v)) return; r[inp.dataset.p] = Math.round(v * 100) / 100; commit(`${key} reset ${inp.dataset.p} = ${inp.value} ${t.u}`); draw(); });
  }

  // --- trim and respond
  function panelTR(key) {
    const p = work.resets[key];
    const kind = p.unit === 'Pa' ? 'pa' : 't', dk = p.unit === 'Pa' ? 'pa' : 'dt';
    const u = cv(kind), du = cv(dk);
    // a made-up day of requests, one every 2 minutes: quiet night, a morning rush, a hot afternoon, evening calm
    const req = []; for (let i = 0; i < 720; i++) { const h = i * 2 / 60; req.push(h < 6 ? 0 : h < 8 ? 4 : h < 12 ? 2 : h < 16 ? 6 + Math.round(2 * Math.sin(i / 7)) : h < 19 ? 3 : 0); }
    const fields = [['init', 'start', kind], ['spMin', 'minimum', kind], ['spMax', 'maximum', kind], ['trim', 'trim each period', dk], ['res', 'respond per request', dk], ['resMax', 'largest respond', dk]];
    P.innerHTML = `<h2>${esc(p.label)}</h2>
      <p class="muted">Trim and respond, ASHRAE Guideline 36 style (typical values, not any site's): every ${p.periodMin} minutes, count the zones asking (requests).
      Ignore the first ${p.ignore}. None left → trim a little; some → respond by requests × respond, capped. The setpoint finds the lowest pressure
      (or warmest air) that keeps the neediest zones happy.</p>
      <div class="row">${fields.map(([f, l, k]) => `<label>${l}</label><input type="number" step="${cv(k).step}" data-f="${f}" data-k="${k}" value="${fmt(cv(k).to(p[f]), k === 'pa' && state.units === 'IP' ? 2 : 1).replace(/,/g, '')}">`).join('')}
        <label>ignore</label><input type="number" step="1" min="0" data-f="ignore" value="${p.ignore}"> <span class="muted">${u.u} / ${du.u}</span></div>
      <svg id="trChart" class="ch" role="img" aria-label="Trim and respond over a made-up day"></svg>
      <svg id="trReq" class="ch" role="img" aria-label="Requests"></svg>`;
    const s = C.trimRespondSeries(p, req), xs = req.map((_, i) => i * 2 / 60);
    const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => ({ x: h, label: String(h).padStart(2, '0') + ':00' }));
    chart($('trChart'), { xs, xlo: 0, xhi: 24, h: 220, xticks: ticks, ylabel: 'setpoint ' + u.u, series: [{ label: 'setpoint', color: css('--s1'), ys: s.map((x) => u.to(x.sp)) }] });
    chart($('trReq'), { xs, xlo: 0, xhi: 24, h: 120, xticks: ticks, ylabel: 'requests', ylo: 0, series: [{ label: 'requests (made up)', color: css('--s4'), ys: req }, { label: 'ignored', color: css('--ink2'), dash: '4 4', ys: req.map(() => p.ignore) }] });
    P.querySelectorAll('input[data-f]').forEach((inp) => inp.onchange = () => {
      const v = inp.dataset.k ? cv(inp.dataset.k).from(parseFloat(inp.value)) : parseInt(inp.value, 10);
      if (!isFinite(v)) return; p[inp.dataset.f] = Math.round(v * 1000) / 1000; commit(`${key} ${inp.dataset.f} = ${inp.value}`); panelTR(key);
    });
  }

  // --- PI playground
  // Step-test settings live on the page only (a test, not a config change): step size and the anti-windup switch per loop.
  const loopTest = {};
  const stepOf = (i) => (loopTest[i] && loopTest[i].step) || 1;
  const awOf = (i) => !(loopTest[i] && loopTest[i].aw === false);
  function panelLoop(i) {
    const l = work.loops[i], base = BASE.loops[i];
    P.innerHTML = `<h2>${esc(l.label)}</h2>
      <p class="muted">A PI loop on a made-up first-order process with dead time (gain K, time constant τ, dead time θ). Push the gain up or the
      integral time down and watch it hunt; SIMC (Skogestad 2003) gives a safe starting point.</p>
      <div class="two"><div>
        <div class="row"><label for="kp">P gain (%/${esc(l.unit)})</label><input id="kp" type="range" min="-2" max="2.5" step="0.01" value="${Math.log10(l.kp / base.kp)}" style="flex:1"><output id="kpO"></output></div>
        <div class="row"><label for="ti">Integral time (s)</label><input id="ti" type="range" min="-1.5" max="1.5" step="0.01" value="${Math.log10(l.tiS / base.tiS)}" style="flex:1"><output id="tiO"></output></div>
        <div class="row"><label>process K</label><input id="pK" type="number" step="0.01" value="${l.process.K}"><label>τ (s)</label><input id="pT" type="number" step="1" value="${l.process.tauS}"><label>θ (s)</label><input id="pD" type="number" step="0.5" value="${l.process.deadS}"></div>
        <div class="row"><button type="button" id="simc">SIMC gains</button><button type="button" id="hunt">Make it hunt</button><button type="button" id="back">config.js gains</button></div>
        <div class="row"><label for="stepSz">Step size (${esc(l.unit)})</label><input id="stepSz" type="number" step="0.1" min="0.1" value="${fmt(stepOf(i), 2).replace(/,/g, '')}">
          <label><input type="checkbox" id="aw" ${awOf(i) ? 'checked' : ''}> anti-windup</label> <label for="stuck">valve stuck for (s)</label><input id="stuck" type="number" step="10" min="0" value="${(loopTest[i] && loopTest[i].stuck) || 0}"><button type="button" id="wtest">Windup test</button></div>
      </div><div><p>Verdict: <span class="verdict" id="vd"></span></p><p id="mt" class="muted"></p></div></div>
      <svg id="loopPV" class="ch" role="img" aria-label="Step response"></svg>
      <svg id="loopOut" class="ch" role="img" aria-label="Controller output"></svg>
      <details class="why" id="whyWindup" ${loopTest[i] && loopTest[i].why ? "open" : ""}><summary>Why a pinned valve makes a loop overshoot (integrator windup)</summary>
        <p>A valve cannot open past 100 %. Ask for a big change and the output hits its limit; the process climbs as fast as it can,
        but the error is still there, so the integral keeps adding. By the time the process reaches the setpoint the integral holds
        far more than the steady output needs, and it has to unwind (the error has to go the other way for a while) before the valve
        comes off its stop. That unwinding is the overshoot.</p>
        <p>Try it: press <b>Windup test</b>: a setpoint step while the valve is stuck for a while (the controller cannot tell), then the valve frees. Anti-windup goes off. The grey line is the
        same loop with anti-windup on. In the field this looks like a discharge air temperature that sails past setpoint every
        morning after warm-up, or a loop that "kicks" after a valve was stuck or an override was released.</p>
        <p class="muted">The cure here is conditional integration: stop integrating while the output is pinned and the error would
        push it further. Source: Åström &amp; Hägglund, <i>Advanced PID Control</i> (ISA 2006), §3.5 Integrator Windup, p. 76.
        Simplified: one first-order-plus-dead-time process, no rate limit on the actuator, no back-calculation variant.</p></details>`;
    let timer = null;
    const draw = (save) => {
      $('kpO').textContent = fmt(l.kp, 3); $('tiO').textContent = fmt(l.tiS, 0) + ' s';
      const secs = Math.max(600, Math.min(7200, 12 * (l.process.tauS + l.process.deadS)));
      const so = { seconds: secs, dt: Math.max(0.25, secs / 2400), stepSize: stepOf(i), stuckS: (loopTest[i] && loopTest[i].stuck) || 0 };
      const r = C.stepResponse(l, Object.assign({ antiWindup: awOf(i) }, so));
      // Anti-windup off: the grey line is THIS loop with it on, so the difference is windup alone.
      const ref = awOf(i) ? C.stepResponse(base, so) : C.stepResponse(l, so);
      const m = r.metrics;
      $('vd').textContent = m.verdict; $('vd').className = 'verdict ' + m.verdict.split(' ')[0];
      $('mt').textContent = `overshoot ${fmt(m.overshootPct, 0)} %, settles (±5 %) ${m.settleS === null ? 'never in this window' : 'in ' + fmt(m.settleS, 0) + ' s'}, crosses the setpoint ${m.crossings} times, decay ratio ${fmt(m.decayRatio, 2)} (¼ is the old textbook target).`;
      const ticks = []; for (let k = 0; k <= 6; k++) ticks.push({ x: secs * k / 6, label: fmt(secs * k / 6, 0) + ' s' });
      chart($('loopPV'), { xs: r.t, h: 220, xticks: ticks, ylabel: `process (step of ${fmt(stepOf(i), 2)} ${l.unit})`, series: [{ label: 'setpoint', color: css('--ink2'), dash: '4 4', ys: r.sp.map((v) => v - r.y0) }, { label: awOf(i) ? 'config.js gains' : 'same loop, anti-windup on', color: css('--grid'), w: 3, ys: ref.pv.map((v) => v - ref.y0) }, { label: 'process value', color: css('--s1'), ys: r.pv.map((v) => v - r.y0) }] });
      chart($('loopOut'), { xs: r.t, h: 130, xticks: ticks, ylabel: 'output %', ylo: 0, yhi: 100, series: [{ label: 'controller output', color: css('--s2'), ys: r.out }] });
      if (!awOf(i)) $('mt').textContent += ` Anti-windup is OFF: overshoot ${fmt(m.overshootPct, 0)} % against ${fmt(ref.metrics.overshootPct, 0)} % with it on.`;
      if (save) { clearTimeout(timer); timer = setTimeout(() => commit(`${l.id}: kp ${fmt(l.kp, 3)}, Ti ${fmt(l.tiS, 0)} s`), 500); }
    };
    $('kp').oninput = (e) => { l.kp = +(base.kp * Math.pow(10, +e.target.value)).toPrecision(3); draw(true); };
    $('ti').oninput = (e) => { l.tiS = +(base.tiS * Math.pow(10, +e.target.value)).toPrecision(3); draw(true); };
    for (const [id, f] of [['pK', 'K'], ['pT', 'tauS'], ['pD', 'deadS']]) $(id).onchange = (e) => { const v = parseFloat(e.target.value); if (v > 0 || (f === 'deadS' && v >= 0)) { l.process[f] = v; draw(true); } };
    const setG = (g) => { l.kp = +g.kp.toPrecision(3); l.tiS = +g.tiS.toPrecision(3); panelLoop(i); commit(`${l.id}: kp ${l.kp}, Ti ${l.tiS} s`); };
    $('simc').onclick = () => setG(C.simc(l.process));
    $('hunt').onclick = () => { const g = C.simc(l.process); setG({ kp: g.kp * 6, tiS: g.tiS / 4 }); };
    $('back').onclick = () => { work.loops[i] = C.clone(base); panelLoop(i); commit(`${l.id}: back to config.js`); };
    const lt = () => (loopTest[i] = loopTest[i] || {});
    $('stepSz').onchange = (e) => { const v = parseFloat(e.target.value); if (v > 0) { lt().step = v; draw(false); } };
    $('aw').onchange = (e) => { lt().aw = e.target.checked; draw(false); };
    $('stuck').onchange = (e) => { const v = parseFloat(e.target.value); if (v >= 0) { lt().stuck = v; draw(false); } };
    $('wtest').onclick = () => { const wt = C.windupTest(l); lt().step = +wt.stepSize.toPrecision(2); lt().stuck = Math.round(wt.stuckS); lt().aw = false; lt().why = true; panelLoop(i); };
    draw(false);
  }

  // ---------------------------------------------------------------- preview: one building, one week, before / after
  let weatherYear = null, pvTimer = null, lastPv = null;
  function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(runPreview, 250); }
  function runPreview() {
    weatherYear = weatherYear || W.year();
    const id = $('pvB').value, b = L.campus().find((x) => x.id === id);
    const [, mo, dd] = $('pvD').value.split('-').map(Number);
    const start = (C.doyOf(mo || 1, dd || 15) - 1) * 24;
    const warm = Math.min(start, 24 * 14);
    const recs = weatherYear.slice(start - warm, Math.min(8760, start + 24 * 7));
    const tau = { [id]: L.derive(b).tauH };
    const go = (ctl) => { const hours = L.run(b, recs, { ctl: C.loadsHook(ctl, tau), tm0: b.heatC, cycles: 1 }).hours.slice(warm); return hours; };
    const before = go(BASE), after = go(work);
    const k = (hs) => {
      let heat = 0, cool = 0, peak = 0, unmet = 0, warmup = 0, occH = 0;
      for (const r of hs) {
        heat += r.heatKW; cool += r.coolKW; peak = Math.max(peak, r.heatKW);
        if (r.mode === 'occ') { occH++; if (r.tZoneC < r.heatSetC - 0.3 || r.tZoneC > r.coolSetC + 0.3) unmet++; }
        if (r.mode === 'warmup') warmup++;
      }
      return { heat, cool, peak, unmet, warmup, occH };
    };
    const kb = k(before), ka = k(after), t = cv('t'), e = cv('kwh');
    const xs = before.map((_, i) => i);
    const bands = []; let s0 = null;
    after.forEach((r, i) => { const on = r.mode === 'occ' || r.mode === 'warmup'; if (on && s0 === null) s0 = i; if ((!on || i === after.length - 1) && s0 !== null) { bands.push({ x0: s0, x1: on ? i + 1 : i, color: css('--s1'), op: 0.08 }); s0 = null; } });
    chart($('pvChart'), { xs, bands, ylabel: 'zone ' + t.u, xticks: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ x: d * 24 + 12, label: C.DAYS[(C.dowOf(mo || 1, dd || 15) + d) % 7] })),
      series: [{ label: 'outdoor', color: css('--s7'), w: 1, ys: before.map((r) => t.to(r.tOutC)), dash: '2 3' }, { label: 'before', color: css('--ink2'), w: 2, ys: before.map((r) => t.to(r.tZoneC)), dash: '5 4' },
        { label: 'after', color: css('--s1'), w: 2, ys: after.map((r) => t.to(r.tZoneC)) }, { label: 'heat setpoint after', color: css('--s2'), w: 1, ys: after.map((r) => t.to(r.heatSetC)) }] });
    const row = (label, a, b2, d, unit, lowerIsBetter) => {
      const dl = Math.abs(b2 - a) < 0.5 * Math.pow(10, -d) ? 0 : b2 - a, cls = dl === 0 ? '' : (dl < 0) === lowerIsBetter ? 'd-good' : 'd-bad';
      return `<tr><td>${label}</td><td>${fmt(a, d)}</td><td>${fmt(b2, d)}</td><td class="${cls}">${dl > 0 ? '+' : ''}${fmt(dl, d)}${a ? ` (${dl > 0 ? '+' : ''}${fmt(dl / a * 100, 0)} %)` : ''}</td><td class="muted">${unit}</td></tr>`;
    };
    $('pvTable').innerHTML = `<table class="t"><tr><th>${esc(NAMES[id])}, 7 days</th><th>before (config.js)</th><th>after (your changes)</th><th>change</th><th>unit</th></tr>
      ${row('Heating delivered', e.to(kb.heat), e.to(ka.heat), state.units === 'IP' ? 1 : 0, e.u, true)}
      ${row('Cooling delivered', e.to(kb.cool), e.to(ka.cool), state.units === 'IP' ? 1 : 0, e.u, true)}
      ${row('Peak heating', state.units === 'IP' ? kb.peak * 3.41214 : kb.peak, state.units === 'IP' ? ka.peak * 3.41214 : ka.peak, 0, state.units === 'IP' ? 'MBH' : 'kW', true)}
      ${row('Occupied hours', kb.occH, ka.occH, 0, 'h', true)}
      ${row('Warm-up hours', kb.warmup, ka.warmup, 0, 'h', true)}
      ${row('Occupied hours off setpoint', kb.unmet, ka.unmet, 0, 'h', true)}</table>
      <p class="muted">Green = less energy, fewer hours off setpoint; red = more. Shaded = occupied or warming up after your changes. A quick re-run of the building model, not the whole campus.</p>`;
    $('pvNote').textContent = '';
    lastPv = { before, after };
    document.body.dataset.ready = '1';
  }
  $('pvB').innerHTML = CFG.buildings.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  $('pvRun').onclick = runPreview; $('pvB').onchange = schedulePreview; $('pvD').onchange = schedulePreview;

  // ---------------------------------------------------------------- changes list, scenario, config text
  function drawChanges() {
    const d = changed(), keys = Object.keys(d);
    $('changes').innerHTML = keys.length ? keys.map((k) => `<li>${esc(k.replace(/^controls\./, ''))} = ${esc(JSON.stringify(d[k]).slice(0, 140))}</li>`).join('') : '<li class="muted">none: this is config.js as served</li>';
  }
  $('scSave').onclick = () => {
    const name = $('scName').value.trim();
    if (!name) { $('status').textContent = 'Give the scenario a name first.'; return; }
    if (!Object.keys(changed()).length) { $('status').textContent = 'Nothing changed yet: a scenario is the difference from config.js.'; return; }
    let list = []; try { list = JSON.parse(localStorage.getItem(STORE_SCEN) || '[]'); } catch (e) { list = []; }
    list = list.filter((s) => s.name !== name); list.push(C.scenario(name, BASE, work));
    try { localStorage.setItem(STORE_SCEN, JSON.stringify(list)); $('status').textContent = `Saved scenario "${name}" (${Object.keys(changed()).length} changes). The scenarios screen reads ${STORE_SCEN}.`; } catch (e) { $('status').textContent = 'Could not save: ' + e.message; }
  };
  $('cfgCopy').onclick = async () => {
    const txt = '    controls: ' + JSON.stringify(work, null, 2).split('\n').join('\n    ') + ',';
    $('cfgOut').style.display = 'block'; $('cfgOut').value = txt;
    try { await navigator.clipboard.writeText(txt); $('status').textContent = 'Copied. Paste it over the controls block in src/config.js to make these the campus defaults.'; } catch (e) { $('status').textContent = 'Select the text below and copy it into src/config.js (controls block).'; }
  };
  $('undoAll').onclick = () => { work = C.clone(BASE); commit('Everything back to config.js.'); drawPanel(); };

  // Units (polish r4 2026-12-19): the panel's IP/SI buttons and the shell's switch are one pick (units.js); either redraws in place.
  function showUnits(u) { state.units = u; try { localStorage.setItem(STORE_UNITS, u); } catch (e) { /* ignore */ } $('uIP').setAttribute('aria-pressed', String(u === 'IP')); $('uSI').setAttribute('aria-pressed', String(u === 'SI')); drawPanel(); runPreview(); }
  function setUnits(u) { if (window.Units) window.Units.set(u); else showUnits(u); }
  if (window.Units) window.Units.onChange(showUnits);
  $('uIP').onclick = () => setUnits('IP'); $('uSI').onclick = () => setUnits('SI');

  const m = location.hash.match(/^#(.+)$/);
  if (m && items().some((x) => x.id === decodeURIComponent(m[1]))) state.sel = decodeURIComponent(m[1]);
  $('uIP').setAttribute('aria-pressed', String(state.units === 'IP')); $('uSI').setAttribute('aria-pressed', String(state.units === 'SI'));
  drawTree(); drawPanel(); drawChanges(); runPreview();
  Export.screen({ id: 'controls', opts: () => ({ before: lastPv.before, after: lastPv.after, units: state.units, base: BASE, work }), extra: [{ label: 'Export settings CSV', title: 'Download every control setting, as served and as edited, as a CSV file' }] });
})();
