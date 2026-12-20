/* trends-app.js: the trend screen. Pick a run, log it, pick points, read the chart, export CSV.
 * Data lives in Engine.trends (engine/trends.js); points come from the shared registry (docs/POINTS.md).
 * Relative URLs only; all instance settings are in CFG below (src/config.js will own them later). */
(function () {
  'use strict';
  const T = window.Engine.trends;
  const TP = window.Engine.trendsPoints;

  // ---------- instance settings: ONE place ----------
  const CFG = {
    prefix: 'campus-trends',            // key prefix for saved settings and the saved log (one per instance)
    units: 'IP',                        // first-load unit system: 'IP' or 'SI'
    firstRun: { source: 'weather-year', days: 365, startDay: 0 }, // what is logged when the page opens with nothing saved
    defaultPoints: ['CAMPUS/WEATHER/OAT', 'CAMPUS/WEATHER/RH'],
    maxRows: 1600,                      // 'auto' interval keeps the chart under about this many rows
    saveLogMaxMB: 40,
  };

  const reg = T.shared;
  TP.install(reg, T.sources);
  const $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = T.createStore();
  const state = { units: CFG.units, sel: [], view: null, interval: 'auto', agg: 'auto', run: null, hover: null };
  const KEY = CFG.prefix + ':settings';
  try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}'), { hover: null }); } catch (e) { /* private window */ }
  try { const u = localStorage.getItem('plant-sim.units'); if (u === 'IP' || u === 'SI') state.units = u; } catch (e) { /* ignore */ } // shared with Controls (polish 2026-12-18)
  state.sel = (state.sel || []).filter((s) => reg.has(s.id));
  if (!state.sel.length) state.sel = CFG.defaultPoints.map((id) => ({ id, axis: 'L' }));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ units: state.units, sel: state.sel, interval: state.interval, agg: state.agg })); } catch (e) { /* ignore */ } };

  // ---------- the saved log (IndexedDB, best effort) ----------
  const idb = {
    open: () => new Promise((ok, no) => { const r = indexedDB.open(CFG.prefix, 1); r.onupgradeneeded = () => r.result.createObjectStore('log'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }),
    async put(v) { const db = await this.open(); return new Promise((ok, no) => { const t = db.transaction('log', 'readwrite'); t.objectStore('log').put(v, 'last'); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); },
    async get() { const db = await this.open(); return new Promise((ok, no) => { const q = db.transaction('log').objectStore('log').get('last'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); },
  };
  async function saveLog() {
    try { if (store.bytes() < CFG.saveLogMaxMB * 1e6) await idb.put({ dump: store.dump(), run: state.run }); } catch (e) { /* no storage: fine */ }
  }

  // ---------- run panel ----------
  const srcSel = $('src');
  T.sources.forEach((s) => srcSel.insertAdjacentHTML('beforeend', `<option value="${s.id}">${esc(s.label)}</option>`));
  const LENS = [['1 day', 1], ['1 week', 7], ['1 month', 30], ['1 year', 365]];
  let lenDays = 7;
  const curSource = () => T.sources.find((s) => s.id === srcSel.value);
  function drawRunPanel() {
    const s = curSource();
    $('srcdesc').textContent = s.desc;
    $('lens').innerHTML = '<label>Length</label>' + LENS.filter(([, d]) => d <= s.maxDays).map(([l, d]) => `<button type="button" data-d="${d}" aria-pressed="${d === lenDays}">${l}</button>`).join('');
    if (lenDays > s.maxDays) lenDays = LENS.filter(([, d]) => d <= s.maxDays).pop()[1];
    $('lens').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { lenDays = +b.dataset.d; drawRunPanel(); }));
    $('lens').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.d === lenDays)));
    $('srcopts').innerHTML = (s.options || []).map((o) => `<label for="o-${o.key}">${esc(o.label)}</label><select id="o-${o.key}" data-key="${o.key}">${o.choices.map(([v, l]) => `<option value="${v}"${v === o.default ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`).join('');
  }
  srcSel.addEventListener('change', drawRunPanel);
  const dayOfYear = (iso) => Math.max(0, Math.min(364, Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - T.EPOCH_MS) / 86400000)));

  let running = false;
  async function runSource(src, opts) {
    if (running) return;
    running = true;
    $('run').disabled = true;
    const prog = $('prog');
    prog.hidden = false; prog.value = 0;
    const sh = window.CampusShell; // the shell's one busy line (polish r5 2026-12-19): the chart is marked aria-busy while it runs
    let busyDone = () => {};
    if (sh && sh.busy) busyDone = sh.busy($('chart'), 'Running and logging…', { status: $('runstatus') });
    else $('runstatus').textContent = 'Running…';
    try {
      store.clear();
      const rec = T.createRecorder(reg, { store, ids: src.points });
      const t0 = performance.now();
      const info = await src.run(opts, rec, async (f) => { prog.value = f; await new Promise((r) => setTimeout(r, 0)); });
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      state.run = { source: src.id, label: src.label, days: opts.days, from: info.fromMin, to: info.toMin, samples: info.samples, note: info.note, secs };
      state.view = { from: info.fromMin, to: info.toMin - src.stepMin };
      $('runstatus').textContent = runLine();
      saveLog(); // best effort, never blocks the screen
    } catch (e) {
      $('runstatus').textContent = 'The run failed: ' + e.message;
    } finally {
      busyDone(); prog.hidden = true; running = false; $('run').disabled = false;
      drawPoints(); redraw();
    }
  }
  function runLine() {
    const r = state.run;
    return r ? `Logged ${r.samples.toLocaleString()} samples (${r.label}), ${T.isoOf(r.from).slice(0, 10)} to ${T.isoOf(r.to - 1).slice(0, 10)}, in ${r.secs} s. ${r.note || ''}` : 'Nothing logged yet.';
  }
  $('run').addEventListener('click', () => {
    const s = curSource();
    const o = { days: Math.min(lenDays, s.maxDays), startDay: dayOfYear($('start').value) };
    if (s.snapStartDays > 1) o.startDay = Math.floor(o.startDay / s.snapStartDays) * s.snapStartDays;
    $('srcopts').querySelectorAll('select').forEach((el) => { o[el.dataset.key] = el.value; });
    $('start').value = T.isoOf(o.startDay * 1440).slice(0, 10);
    runSource(s, o);
  });

  // ---------- points panel ----------
  const colorOf = (i) => css('--s' + ((i % 8) + 1));
  const isSel = (id) => state.sel.some((s) => s.id === id);
  function toggle(id) {
    if (isSel(id)) state.sel = state.sel.filter((s) => s.id !== id);
    else { if (state.sel.length >= 8) { $('runstatus').textContent = 'Eight points at a time is the most the chart can show clearly.'; return; } state.sel.push({ id, axis: 'L' }); }
    save(); drawPoints(); redraw();
  }
  const unitLabel = (d) => T.pretty(T.unitOf(d, state.units));
  function leaf(d) {
    const logged = store.has(d.id);
    return `<label title="${esc(d.id + ': ' + d.desc)}"><input type="checkbox" data-id="${d.id}"${isSel(d.id) ? ' checked' : ''}><span class="${logged ? '' : 'off'}">${esc(d.name)}${logged ? '' : ' (not in this log)'}</span><span class="u">${esc(unitLabel(d))}</span></label>`;
  }
  function treeHTML(node, depth, open) {
    return Object.keys(node).sort().map((k) => {
      const v = node[k];
      return v && v.id && typeof v.read !== 'undefined' ? leaf(v) : `<details${open || depth === 0 ? ' open' : ''}><summary>${esc(k)}</summary>${treeHTML(v, depth + 1, open)}</details>`;
    }).join('');
  }
  function drawPoints() {
    const q = $('q').value.trim();
    $('tree').innerHTML = q ? (reg.search(q).map(leaf).join('') || '<p class="muted">No point matches.</p>') : treeHTML(reg.tree(), 0, false);
    $('tree').querySelectorAll('input[data-id]').forEach((el) => el.addEventListener('change', () => toggle(el.dataset.id)));
    $('picked').innerHTML = state.sel.map((s, i) => { const d = reg.get(s.id); const lane = d.kind !== 'analog'; return `<div class="chip"><i style="background:${colorOf(i)}"></i><b title="${esc(s.id)}">${esc(s.id)}</b>${lane ? '<span class="muted">lane</span>' : `<button type="button" class="ax" data-ax="${s.id}" title="Which y-axis">${s.axis}</button>`}<button type="button" data-rm="${s.id}" aria-label="Remove ${esc(s.id)}">×</button></div>`; }).join('');
    $('picked').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => toggle(b.dataset.rm)));
    $('picked').querySelectorAll('[data-ax]').forEach((b) => b.addEventListener('click', () => { const s = state.sel.find((x) => x.id === b.dataset.ax); s.axis = s.axis === 'L' ? 'R' : 'L'; save(); drawPoints(); redraw(); }));
    drawOA();
  }
  $('q').addEventListener('input', drawPoints);

  // ---------- outdoor air panel ----------
  const OA = [['CAMPUS/WEATHER/OAT', 'Outdoor temp'], ['CAMPUS/WEATHER/RH', 'Humidity'], ['CAMPUS/WEATHER/WETBULB', 'Wet bulb'], ['CAMPUS/WEATHER/DEWPT', 'Dew point'], ['CAMPUS/WEATHER/ENTH', 'Enthalpy']];
  function drawOA() {
    const r = readRow();
    $('oa').innerHTML = OA.map(([id, label]) => {
      const d = reg.get(id);
      const v = r && store.has(id) ? T.convert(d, r[id], state.units) : NaN;
      return `<button type="button" data-oa="${id}" aria-pressed="${isSel(id)}"><span class="v">${Number.isFinite(v) ? fmt(v) : '–'} <small>${esc(unitLabel(d))}</small></span><span class="k">${label}${isSel(id) ? ' · shown' : ''}</span></button>`;
    }).join('');
    $('oa').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => toggle(b.dataset.oa)));
  }
  /** values at the hover time, else at the right edge of the view (raw samples) */
  function readRow() {
    if (!store.n || !state.view) return null;
    const t = state.hover !== null && state.hover !== undefined ? state.hover : state.view.to;
    const times = store.times;
    let lo = 0, hi = times.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (times[m] <= t) lo = m; else hi = m - 1; }
    const r = { t: times[lo] };
    for (const id of store.ids()) r[id] = store.col(id)[lo];
    return r;
  }
  const fmt = (v) => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m)));

  // ---------- interval + export ----------
  function autoInterval(span) {
    for (const iv of T.INTERVALS) {
      if (iv.min === 0) { const rows = span / (state.run ? stepOf() : 60); if (rows <= CFG.maxRows) return 0; continue; }
      if (span / iv.min <= CFG.maxRows && iv.min >= stepOf()) return iv.min;
    }
    return T.MIN_PER_DAY;
  }
  function stepOf() { const t = store.times; return t.length > 1 ? Math.max(1, t[1] - t[0]) : 60; }
  const ivSel = $('iv'), aggSel = $('agg');
  ivSel.innerHTML = '<option value="auto">auto</option>' + T.INTERVALS.map((i) => `<option value="${i.min}">${i.label}</option>`).join('');
  aggSel.innerHTML = '<option value="auto">average (on/off: last)</option>' + T.AGGS.map((a) => `<option value="${a}">${({ avg: 'average', min: 'minimum', max: 'maximum', last: 'last value', first: 'first value' })[a]}</option>`).join('');
  ivSel.value = state.interval; aggSel.value = state.agg;
  ivSel.addEventListener('change', () => { state.interval = ivSel.value; save(); redraw(); });
  aggSel.addEventListener('change', () => { state.agg = aggSel.value; save(); redraw(); });
  // Units (polish r4 2026-12-19): these buttons and the shell's switch are one pick (units.js); either redraws in place.
  function showUnits(u) { state.units = u; $('uSI').setAttribute('aria-pressed', String(u === 'SI')); $('uIP').setAttribute('aria-pressed', String(u === 'IP')); save(); drawPoints(); redraw(); }
  function setUnits(u) { if (window.Units) window.Units.set(u); else { try { localStorage.setItem('plant-sim.units', u); } catch (e) { /* ignore */ } showUnits(u); } }
  if (window.Units) window.Units.onChange(showUnits);
  $('uSI').addEventListener('click', () => setUnits('SI'));
  $('uIP').addEventListener('click', () => setUnits('IP'));

  const ids = () => state.sel.map((s) => s.id);
  function table(from, to) {
    const span = to - from;
    const iv = state.interval === 'auto' ? autoInterval(span) : +state.interval;
    return { iv, t: T.resample(store, ids().filter((id) => store.has(id)), { intervalMin: iv, agg: state.agg, registry: reg, from, to: to + 1e-6 }) };
  }
  function exportCSV() {
    if (!store.n) throw new Error('nothing is logged yet: run something first');
    const present = ids().filter((id) => store.has(id));
    if (!present.length) throw new Error('none of the shown points are in this log');
    const all = $('what').value === 'all';
    const [r0, r1] = store.range();
    const from = all ? r0 : state.view.from, to = all ? r1 : state.view.to;
    const iv = state.interval === 'auto' ? autoInterval(to - from) : +state.interval;
    const tab = T.resample(store, present, { intervalMin: iv, agg: state.agg, registry: reg, from, to: to + 1e-6 });
    return { filename: T.fileName(from, to + (iv || stepOf()), iv, state.units), text: T.toCSV(tab, present, { registry: reg, units: state.units, timeFormat: $('xl').checked ? 'excel' : 'iso' }) };
  }
  Export.button($('exp'), { label: 'Export CSV', title: 'Download the shown points as a CSV file', get: exportCSV, bom: false });

  // ---------- the chart ----------
  const canvas = $('chart');
  let geom = null, drawn = null;
  const LANE = 16;
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(8));
    return out;
  }
  const TSTEPS = [1, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 20160, 43200, 86400];
  function timeTicks(from, to, maxN) {
    const step = TSTEPS.find((s) => (to - from) / s <= maxN) || 129600;
    const out = [];
    for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
    return { step, ticks: out };
  }
  function tickLabel(t, step) {
    const l = T.labelOf(t); // 'Mon Jan 1 06:00'
    const p = l.split(' ');
    if (step >= 1440) return `${p[1]} ${p[2]}`;
    return p[3] === '00:00' ? `${p[0]} ${p[1]} ${p[2]}` : p[3];
  }

  function redraw() {
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth || 800;
    const picked = state.sel.map((s, i) => ({ s, i, d: reg.get(s.id) })).filter((x) => store.has(x.s.id));
    const lanes = picked.filter((x) => x.d.kind !== 'analog');
    const lines = picked.filter((x) => x.d.kind === 'analog');
    const ch = 380 + lanes.length * LANE;
    canvas.style.height = ch + 'px';
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.font = '12px system-ui, sans-serif';
    if (!store.n || !state.view) { g.fillStyle = css('--ink2'); g.fillText('Nothing logged yet: pick a run and press Run and log.', 20, 40); $('stats').innerHTML = ''; drawOA(); $('readout').textContent = ''; return; }
    const hasR = lines.some((x) => x.s.axis === 'R');
    const pad = { l: 58, r: hasR ? 58 : 12, t: 22, b: 22 + lanes.length * LANE };
    const x0 = pad.l, x1 = cw - pad.r, y0 = pad.t, y1 = ch - pad.b;
    const v = state.view;
    const { iv, t } = table(v.from, v.to);
    $('iv').title = `showing ${state.interval === 'auto' ? 'auto' : ''} ${iv ? iv + ' min' : 'every sample'}`;
    const X = (tt) => x0 + ((tt - v.from) / (v.to - v.from || 1)) * (x1 - x0);
    geom = { x0, x1, y0, y1, v, t, iv, cw, ch };
    // axes
    const ranges = {};
    for (const ax of ['L', 'R']) {
      let lo = Infinity, hi = -Infinity;
      for (const x of lines) if (x.s.axis === ax) { const a = t.cols[x.s.id]; for (let k = 0; k < a.length; k++) { const val = T.convert(x.d, a[k], state.units); if (val === val) { if (val < lo) lo = val; if (val > hi) hi = val; } } }
      if (lo <= hi) { const padv = (hi - lo) * 0.06 || 1; ranges[ax] = [lo - padv, hi + padv]; }
    }
    const Y = (ax, val) => y1 - ((val - ranges[ax][0]) / (ranges[ax][1] - ranges[ax][0])) * (y1 - y0);
    g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2'); g.lineWidth = 1;
    // time grid
    const tt = timeTicks(v.from, v.to, Math.max(3, Math.floor((x1 - x0) / 90)));
    g.textAlign = 'center';
    for (const tk of tt.ticks) { const x = X(tk); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1 + (lanes.length ? lanes.length * LANE : 0)); g.stroke(); g.fillText(tickLabel(tk, tt.step), x, ch - 6); }
    // y grids and labels
    const gridAx = ranges.L ? 'L' : ranges.R ? 'R' : null;
    for (const ax of ['L', 'R']) {
      if (!ranges[ax]) continue;
      const ticks = niceTicks(ranges[ax][0], ranges[ax][1], 6);
      const units = [...new Set(lines.filter((x) => x.s.axis === ax).map((x) => unitLabel(x.d)))].join(', ');
      g.textAlign = ax === 'L' ? 'right' : 'left';
      g.fillStyle = css('--ink2');
      g.fillText(units, ax === 'L' ? x0 : x1, 12);
      for (const tk of ticks) {
        const y = Y(ax, tk);
        if (ax === gridAx) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
        g.fillText(String(tk), ax === 'L' ? x0 - 6 : x1 + 6, y + 4);
      }
    }
    // lines
    g.lineWidth = 2; g.lineJoin = 'round';
    for (const x of lines) {
      if (!ranges[x.s.axis]) continue;
      g.strokeStyle = colorOf(x.i); g.setLineDash(x.s.axis === 'R' ? [6, 3] : []);
      g.beginPath();
      let pen = false;
      const a = t.cols[x.s.id];
      for (let k = 0; k < a.length; k++) {
        const val = T.convert(x.d, a[k], state.units);
        if (val !== val) { pen = false; continue; }
        const px = X(t.times[k]), py = Y(x.s.axis, val);
        if (pen) g.lineTo(px, py); else { g.moveTo(px, py); pen = true; }
      }
      g.stroke();
    }
    g.setLineDash([]);
    // binary / multistate lanes
    lanes.forEach((x, n) => {
      const top = y1 + 6 + n * LANE, hgt = LANE - 4;
      const a = t.cols[x.s.id], top1 = x.d.kind === 'binary' ? 1 : x.d.states.length - 1;
      g.strokeStyle = colorOf(x.i); g.fillStyle = colorOf(x.i); g.lineWidth = 1.5;
      g.globalAlpha = 0.18; g.fillRect(x0, top, x1 - x0, hgt); g.globalAlpha = 1;
      g.beginPath();
      let prev = null;
      for (let k = 0; k < a.length; k++) {
        if (a[k] !== a[k]) { prev = null; continue; }
        const px = X(t.times[k]), py = top + hgt - (a[k] / top1) * hgt;
        if (prev === null) g.moveTo(px, py); else { g.lineTo(px, prev); g.lineTo(px, py); }
        prev = py;
      }
      if (prev !== null) g.lineTo(X(t.times[a.length - 1] + (iv || stepOf())), prev);
      g.stroke();
      g.textAlign = 'left'; g.fillStyle = css('--ink'); g.fillText(x.s.id.split('/').slice(1).join('/'), x0 + 4, top + hgt - 2);
    });
    // hover line
    if (state.hover !== null && state.hover >= v.from && state.hover <= v.to) {
      const hx = X(state.hover);
      g.strokeStyle = css('--ink2'); g.lineWidth = 1; g.beginPath(); g.moveTo(hx, y0); g.lineTo(hx, y1 + lanes.length * LANE + 6); g.stroke();
    }
    g.strokeStyle = css('--line'); g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    drawn = { picked, t };
    drawReadout();
    drawStats(lines.concat(lanes));
    drawOA();
  }

  function drawReadout() {
    if (!drawn) return;
    const r = readRow();
    if (!r) return;
    const parts = state.sel.map((s, i) => {
      const d = reg.get(s.id);
      if (!store.has(s.id)) return '';
      const val = r[s.id];
      let txt = Number.isFinite(val) ? (d.kind === 'binary' ? (val ? 'on' : 'off') : d.kind === 'multistate' ? (d.states[val] || val) : fmt(T.convert(d, val, state.units)) + ' ' + unitLabel(d)) : 'no value';
      return `<span><i style="background:${colorOf(i)}"></i>${esc(s.id.split('/').slice(1).join('/'))} <b>${esc(txt)}</b></span>`;
    });
    $('readout').innerHTML = `<b>${T.labelOf(r.t)}</b> (${T.isoOf(r.t).slice(0, 10)}) &nbsp; ${parts.join('')}`;
  }

  function drawStats(items) {
    const v = state.view;
    const rows = items.map((x) => {
      const st = T.stats(store, x.s.id, v.from, v.to + 1e-6);
      const c = (val) => (Number.isFinite(val) ? fmt(T.convert(x.d, val, state.units)) : '–');
      const bin = x.d.kind === 'binary';
      return `<tr><td><i style="display:inline-block;width:10px;height:3px;background:${colorOf(x.i)};margin-right:6px"></i>${esc(x.s.id)}</td><td>${esc(unitLabel(x.d))}</td>` +
        (bin ? `<td colspan="2">${st.count ? 'on ' + Math.round(100 * st.mean) + ' % of the time' : '–'}</td><td></td>` : `<td>${c(st.min)}</td><td>${c(st.mean)}</td><td>${c(st.max)}</td>`) + `</tr>`;
    });
    $('stats').innerHTML = rows.length ? `<table class="stats" data-sort="trends-stats"><thead><tr><th>Point</th><th>Unit</th><th>Min</th><th>Average</th><th>Max</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '<p class="empty">Pick points on the left to see them here.</p>';
  }

  // zoom / pan / hover
  const fullRange = () => { const r = store.range(); return r ? [r[0], r[1]] : [0, 1]; };
  function setView(from, to) {
    const [r0, r1] = fullRange();
    const minSpan = Math.max(30, stepOf() * 3);
    let span = Math.max(minSpan, to - from);
    span = Math.min(span, Math.max(minSpan, r1 - r0));
    from = Math.max(r0, Math.min(from, r1 - span)); to = from + span;
    state.view = { from, to: Math.min(to, r1) };
    redraw();
  }
  function zoomAt(centre, factor) {
    const v = state.view; const f = (centre - v.from) / (v.to - v.from || 1);
    const span = (v.to - v.from) * factor;
    setView(centre - f * span, centre + (1 - f) * span);
  }
  const timeAt = (clientX) => { const r = canvas.getBoundingClientRect(); return geom.v.from + ((clientX - r.left - geom.x0) / (geom.x1 - geom.x0)) * (geom.v.to - geom.v.from); };
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (!geom) return; canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, from: state.view.from, to: state.view.to, moved: false }; });
  canvas.addEventListener('pointermove', (e) => {
    if (!geom) return;
    if (drag && Math.abs(e.clientX - drag.x) > 3) drag.moved = true;
    if (drag && drag.moved) {
      const dt = ((e.clientX - drag.x) / (geom.x1 - geom.x0)) * (drag.to - drag.from);
      setView(drag.from - dt, drag.to - dt);
      return;
    }
    state.hover = timeAt(e.clientX);
    redraw();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { if (!drag) { state.hover = null; redraw(); } });
  canvas.addEventListener('wheel', (e) => { if (!geom) return; e.preventDefault(); zoomAt(timeAt(e.clientX), e.deltaY < 0 ? 0.8 : 1.25); }, { passive: false });
  canvas.addEventListener('dblclick', () => { const [a, b] = fullRange(); setView(a, b); });
  $('zin').addEventListener('click', () => { const v = state.view; zoomAt((v.from + v.to) / 2, 0.5); });
  $('zout').addEventListener('click', () => { const v = state.view; zoomAt((v.from + v.to) / 2, 2); });
  $('zall').addEventListener('click', () => { const [a, b] = fullRange(); setView(a, b); });
  $('z1d').addEventListener('click', () => { const v = state.view; setView(v.from, v.from + 1440); });
  $('z1w').addEventListener('click', () => { const v = state.view; setView(v.from, v.from + 10080); });
  window.addEventListener('resize', () => redraw());

  // ---------- start ----------
  drawRunPanel();
  setUnits(state.units);
  (async function start() {
    let restored = false;
    try {
      const saved = await Promise.race([idb.get(), new Promise((r) => setTimeout(() => r(null), 1500))]);
      if (saved && saved.dump && saved.dump.times.length) { store.load(saved.dump); state.run = saved.run; const [a, b] = store.range(); state.view = { from: a, to: b }; $('runstatus').textContent = 'Restored your last log. ' + runLine(); restored = true; }
    } catch (e) { /* no saved log */ }
    if (!restored) {
      const f = CFG.firstRun, s = T.sources.find((x) => x.id === f.source);
      await runSource(s, { days: f.days, startDay: f.startDay });
    }
    drawPoints(); redraw();
    document.body.dataset.ready = '1';
  })();

  window.TrendsApp = { state, store, exportCSV, setView, redraw, runSource: (id, o) => runSource(T.sources.find((s) => s.id === id), o), CFG };
})();
