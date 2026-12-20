/* scenarios-app.js: the scenarios screen. All data comes from Engine.scenarios; this file only draws and wires.
 * Scenario names and notes can come from an imported file, so they are only ever put on the page as text (never as HTML). */
(function () {
  'use strict';
  const E = window.Engine.scenarios, T = window.Engine.trends;
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const k in attrs || {}) { if (k === 'class') n.className = attrs[k]; else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]); }
    for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  };
  const SYS = 'IP';
  const MAXSEL = 4;
  const DASH = ['', '8 5', '2 4', '10 3 2 3'];
  const COLOR = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s7)'];
  const SELKEY = 'campus-scenarios-selected', PERKEY = 'campus-scenarios-period', PTKEY = 'campus-scenarios-point';

  const lib = E.createLibrary(window.localStorage);
  const base = E.baseSettings();
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } } };
  let selected = store.get(SELKEY, ['base', 'hotter-reset', 'small-ghp']).filter((id) => lib.get(id)).slice(0, MAXSEL);
  if (!selected.length) selected = ['base'];
  let period = E.PERIODS[store.get(PERKEY, 'week')] ? store.get(PERKEY, 'week') : 'week';
  let pointId = store.get(PTKEY, E.DEFAULT_POINTS[0]);
  let editing = null;
  const cache = new Map(); // key -> result
  let runToken = 0, busyDone = null;

  // ---------- running: a small pool of workers, main thread if there are none ----------
  let workers = null, nextMsg = 1;
  const pending = new Map();
  function startWorkers() {
    if (workers) return workers;
    workers = [];
    try {
      for (let i = 0; i < MAXSEL; i++) {
        const w = new Worker('scenarios-worker.js');
        w.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.result); };
        w.onerror = () => { workers = []; for (const p of pending.values()) p.reject(new Error('worker failed')); pending.clear(); };
        workers.push(w);
      }
    } catch (e) { workers = []; }
    return workers;
  }
  let rr = 0;
  function runner(settings, opts) {
    const ws = startWorkers();
    if (!ws.length) return new Promise((res, rej) => setTimeout(() => { try { res(E.runOne(settings, opts)); } catch (e) { rej(e); } }, 0));
    return new Promise((resolve, reject) => {
      const id = nextMsg++;
      pending.set(id, { resolve, reject });
      ws[rr++ % ws.length].postMessage({ id, settings, opts });
    }).catch(() => E.runOne(settings, opts)); // a failed worker: do it here
  }
  const keyOf = (s) => `${period}|${JSON.stringify(s.diff, Object.keys(s.diff).sort())}`;

  async function refresh() {
    const token = ++runToken;
    const scs = selected.map((id) => lib.get(id)).filter(Boolean);
    const todo = scs.filter((s) => !cache.has(keyOf(s)));
    // the shell's one busy line (polish r5 2026-12-19): in the bar's status slot, the comparison table marked aria-busy
    if (busyDone) { busyDone(); busyDone = null; }
    const sh = window.CampusShell;
    if (todo.length && sh && sh.busy) busyDone = sh.busy($('cmp'), `Running ${todo.length} scenario${todo.length > 1 ? 's' : ''}\u2026`, { status: $('prog') });
    else $('prog').textContent = todo.length ? `running ${todo.length} scenario${todo.length > 1 ? 's' : ''}\u2026` : '';
    try {
      await Promise.all(todo.map(async (s) => {
        const k = keyOf(s);
        const r = await runner(E.apply(base, s.diff), { period, withPoints: true });
        cache.set(k, Object.assign({ id: s.id, name: s.name }, r));
      }));
    } finally { if (token === runToken && busyDone) { busyDone(); busyDone = null; } }
    if (token !== runToken) return;
    $('prog').textContent = '';
    render(scs);
    document.body.dataset.ready = '1';
  }

  // ---------- drawing ----------
  function renderLibrary() {
    const box = $('lib'); box.textContent = '';
    for (const s of lib.list()) {
      const on = selected.includes(s.id);
      const cb = el('input', { type: 'checkbox', checked: on, 'aria-label': `Compare ${s.name}`, onchange: (e) => {
        if (e.target.checked) { if (selected.length >= MAXSEL) { e.target.checked = false; say(`At most ${MAXSEL} at a time: untick one first.`); return; } selected.push(s.id); }
        else selected = selected.filter((x) => x !== s.id);
        store.set(SELKEY, selected); refresh(); renderLibrary();
      } });
      const acts = el('span', { class: 'acts' });
      if (s.id !== E.BASE_ID) {
        acts.append(el('button', { type: 'button', onclick: () => openEditor(s.id) }, 'Edit'),
          el('button', { type: 'button', onclick: () => { const n = window.prompt('New name', s.name); if (n) { lib.rename(s.id, n); renderLibrary(); refresh(); } } }, 'Rename'),
          el('button', { type: 'button', onclick: () => { const c = lib.duplicate(s.id); if (c) { renderLibrary(); openEditor(c.id); } } }, 'Duplicate'),
          el('button', { type: 'button', onclick: () => { if (window.confirm(`Delete "${s.name}"?`)) { lib.remove(s.id); selected = selected.filter((x) => x !== s.id); if (!selected.length) selected = ['base']; store.set(SELKEY, selected); if (editing === s.id) closeEditor(); renderLibrary(); refresh(); } } }, 'Delete'));
      } else acts.append(el('button', { type: 'button', onclick: () => { const c = lib.duplicate('base'); if (c) { c.name = 'New scenario'; lib.put(c); renderLibrary(); openEditor(c.id); } } }, 'Duplicate'));
      const flag = Object.keys(s.diff).some((k) => E.SETTING[k] && E.SETTING[k].modeled === false) ? el('span', { class: 'tag', title: 'Changes a setting the simulator does not model yet' }, 'not modeled yet') : null;
      box.append(el('div', {}, el('label', {}, cb, el('span', { class: 'nm' }, s.name), flag), acts));
    }
  }
  const say = (m) => { $('problems').textContent = m || ''; };

  function render(scs) {
    const results = scs.map((s) => cache.get(keyOf(s)));
    if (!results.length || results.some((r) => !r)) return;
    const cmp = E.compare(results, 0);
    const t = $('cmp'); t.textContent = '';
    const head = el('tr', {}, el('th', { scope: 'col' }, 'Scenario'));
    scs.forEach((s, i) => head.append(el('th', { scope: 'col' }, el('span', { class: 'swatch', style: `border-top-color:${COLOR[i]};border-top-style:${i % 4 === 1 ? 'dashed' : i % 4 === 2 ? 'dotted' : i % 4 === 3 ? 'double' : 'solid'}` }), s.name, i === 0 ? el('span', { class: 'tag' }, 'base for changes') : null)));
    t.append(el('thead', {}, head));
    const body = el('tbody');
    // what's different row: only the changed settings, against the instance base
    const dr = el('tr', { class: 'diffrow' }, el('th', { scope: 'row' }, 'What\u2019s different from the instance base'));
    scs.forEach((s) => {
      const d = E.describeDiff(base, s.diff);
      dr.append(el('td', {}, d.length ? el('ul', { class: 'diffs' }, d.map((x) => el('li', {}, x.text, x.notModeled ? el('span', { class: 'tag' }, 'not modeled yet') : null))) : el('span', { class: 'muted' }, 'nothing: this is the base')));
    });
    body.append(dr);
    for (const k of E.KPIS) {
      const tr = el('tr', {}, el('th', { scope: 'row' }, k.label, k.unit && k.unit !== '$' ? el('span', { class: 'muted' }, ` (${k.unit})`) : null));
      results.forEach((r, i) => {
        const c = cmp[i][k.key];
        const word = c.verdict === 'better' ? '\u25bc\u25b2'.charAt(c.abs > 0 ? 1 : 0) + ' better' : c.verdict === 'worse' ? '\u25bc\u25b2'.charAt(c.abs > 0 ? 1 : 0) + ' worse' : '';
        const dtxt = i === 0 ? '' : E.fmtDelta(k, c);
        tr.append(el('td', {}, el('span', { class: 'val' }, E.fmtKpi(k, c.value)), i === 0 || !dtxt ? null : el('span', { class: 'dl ' + c.verdict }, dtxt, word ? ` \u00b7 ${word}` : '')));
      });
      body.append(tr);
    }
    t.append(body);

    renderStd(scs, results);

    const w = $('whys'); w.textContent = '';
    w.append(el('b', {}, 'Why'));
    scs.forEach((s, i) => { if (i > 0) w.append(el('div', { class: 'why' }, E.why(s, results[i], cmp[i], base))); });
    if (scs.length < 2) w.append(el('div', { class: 'muted' }, 'Tick a second scenario to compare.'));

    renderChart(scs, results);
  }

  // the standard scores (engine/kpi.js): plain name, BOPTEST name, unit; value per scenario, change against the first, a word
  const PLAIN = { tdis_tot: 'how far rooms drift outside the comfort band while people are in, summed over the hours, per building',
    ener_tot: 'all site energy (electricity and gas) per m² of floor', cost_tot: 'the energy bill per m² of floor',
    emis_tot: 'carbon per m² of floor', pele_tot: 'the highest hour of electric demand per m² of floor' };
  function renderStd(scs, results) {
    const K = window.Engine.kpi, t = $('stdTable');
    t.textContent = '';
    if (!K || !results.every((r) => r.boptest)) { $('std').hidden = true; return; }
    $('std').hidden = false;
    const head = el('tr', {}, el('th', { scope: 'col' }, 'Score'));
    for (const s of scs) head.append(el('th', { scope: 'col' }, s.name));
    const body = el('tbody');
    for (const k of K.KPIS) {
      const tr = el('tr', {}, el('th', { scope: 'row' }, k.label, el('span', { class: 'muted' }, ` (${k.unit})`),
        el('span', { class: 'dl neutral' }, el('code', {}, k.key), ' \u00b7 ', PLAIN[k.key])));
      results.forEach((r, i) => {
        const v = r.boptest[k.key];
        const val = el('span', { class: 'val' }, v.toLocaleString('en-US', { minimumFractionDigits: k.fmt, maximumFractionDigits: k.fmt }));
        if (i === 0) { tr.append(el('td', {}, val)); return; }
        const c = K.compare(results[0].boptest, r.boptest)[k.key];
        const pct = c.pct === null ? '' : ` (${c.pct >= 0 ? '+' : '\u2212'}${Math.abs(c.pct).toFixed(Math.abs(c.pct) < 10 ? 1 : 0)}%)`;
        const txt = c.verdict === 'same' ? 'same' : `${c.delta >= 0 ? '+' : '\u2212'}${Math.abs(c.delta).toLocaleString('en-US', { maximumFractionDigits: k.fmt })}${pct} \u00b7 ${c.verdict}`;
        tr.append(el('td', {}, val, el('span', { class: 'dl ' + c.verdict }, txt)));
      });
      body.append(tr);
    }
    t.append(el('thead', {}, head), body);
    // where the discomfort is, by building, so a number never stands alone
    const names = Object.fromEntries((window.CampusConfig.buildings || []).map((b) => [b.id, b.name]));
    const parts = scs.map((s, i) => {
      const z = Object.entries(results[i].boptest.tdis_zones).filter(([, v]) => v >= 0.05);
      const short = results[i].kpis.unmetHeatKWh + results[i].kpis.unmetCoolKWh;
      // the score cannot see a short plant (unmet heat does not cool the rooms in this model), so say it beside the score
      const note = short >= 1 ? ` (but the plant fell ${Math.round(short).toLocaleString('en-US')} kWh short, which this score does not see)` : '';
      return `${s.name}: ${z.length ? z.map(([id, v]) => `${names[id] || id} ${v.toFixed(1)} K\u00b7h`).join(', ') : 'every building inside the band'}${note}`;
    });
    $('stdZones').textContent = 'Discomfort by building. ' + parts.join('. ') + '.';
  }

  function renderPointPicker() {
    const sel = $('pt'); sel.textContent = '';
    const all = E.pointList();
    const first = E.DEFAULT_POINTS.map((id) => E.registry().get(id)).filter(Boolean);
    const rest = all.filter((d) => !E.DEFAULT_POINTS.includes(d.id));
    for (const d of first.concat(rest)) sel.append(el('option', { value: d.id }, `${d.id}${first.includes(d) ? '' : ''}`));
    if (!E.registry().has(pointId)) pointId = E.DEFAULT_POINTS[0];
    sel.value = pointId;
  }

  function renderChart(scs, results) {
    const svg = $('chart'); svg.textContent = '';
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, a, txt) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); if (txt != null) n.textContent = txt; return n; };
    const def = E.registry().get(pointId);
    $('ptDesc').textContent = def ? `${def.desc} (${T.pretty(T.unitOf(def, SYS))}, ${period === 'year' ? 'daily' : 'hourly'} average)` : '';
    const L = 64, R = 1080, TOP = 14, B = 280;
    const series = results.map((r) => (r.series && r.series.cols[pointId]) ? Array.from(r.series.cols[pointId], (v) => (Number.isFinite(v) ? T.convert(def, v, SYS) : NaN)) : null);
    const vals = series.flat().filter(Number.isFinite);
    if (!vals.length) { svg.append(mk('text', { x: 20, y: 40, fill: 'currentColor' }, 'No data for this point in this period (for example a machine that is off the whole time).')); $('legend').textContent = ''; return; }
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const n = Math.max(...results.map((r) => r.series.times.length));
    const X = (i) => L + ((R - L) * i) / Math.max(1, n - 1), Y = (v) => B - ((B - TOP) * (v - lo)) / (hi - lo);
    for (let g = 0; g <= 4; g++) {
      const v = lo + ((hi - lo) * g) / 4;
      svg.append(mk('line', { x1: L, x2: R, y1: Y(v), y2: Y(v), stroke: 'var(--grid)' }), mk('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', fill: 'var(--ink2)', 'font-size': 12 }, Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)));
    }
    const stepMin = results[0].series.stepMin || 60, perDay = 1440 / stepMin, days = n / perDay;
    const step = days > 8 ? 7 : days > 2 ? 1 : 0.25;
    if (days > 300) {
      const MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      let d0 = 0;
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].forEach((m, k) => { svg.append(mk('text', { x: X((d0 + MD[k] / 2) * perDay), y: B + 18, 'text-anchor': 'middle', fill: 'var(--ink2)', 'font-size': 12 }, m)); d0 += MD[k]; });
      svg.append(mk('text', { x: L, y: B + 36, fill: 'var(--ink2)', 'font-size': 12 }, 'daily average'));
    } else {
      for (let d = 0; d * perDay <= n; d += step) svg.append(mk('text', { x: X(d * perDay), y: B + 18, 'text-anchor': 'middle', fill: 'var(--ink2)', 'font-size': 12 }, step < 1 ? `${Math.round(d * 24)}:00` : `day ${d + 1}`));
    }
    series.forEach((s, i) => {
      if (!s) return;
      let d = '', pen = false;
      s.forEach((v, k) => { if (Number.isFinite(v)) { d += `${pen ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; } else pen = false; });
      svg.append(mk('path', { d, fill: 'none', stroke: COLOR[i], 'stroke-width': 2.2, 'stroke-dasharray': DASH[i % 4] }));
    });
    const lg = $('legend'); lg.textContent = '';
    scs.forEach((s, i) => lg.append(el('span', {}, document.createElementNS(NS, 'svg'), s.name)));
    lg.querySelectorAll('svg').forEach((s, i) => { s.setAttribute('width', 34); s.setAttribute('height', 10); s.setAttribute('aria-hidden', 'true'); s.style.marginRight = '6px'; const p = document.createElementNS(NS, 'line'); p.setAttribute('x1', 0); p.setAttribute('x2', 34); p.setAttribute('y1', 5); p.setAttribute('y2', 5); p.setAttribute('stroke', COLOR[i]); p.setAttribute('stroke-width', 2.5); p.setAttribute('stroke-dasharray', DASH[i % 4]); s.append(p); });
  }

  // ---------- editor ----------
  function closeEditor() { editing = null; $('editor').hidden = true; }
  function openEditor(id) {
    const s = lib.get(id); if (!s || id === E.BASE_ID) return;
    editing = id;
    const box = $('editor'); box.hidden = false; box.textContent = '';
    box.append(el('div', { class: 'bar' }, el('b', {}, `Edit: ${s.name}`), el('button', { type: 'button', onclick: closeEditor }, 'Close')),
      el('p', { class: 'muted' }, 'Only the settings you change are kept. A highlighted row differs from the base; the small button puts it back.'));
    const note = el('input', { type: 'text', value: s.note, 'aria-label': 'Note', style: 'width:100%;font:inherit', onchange: (e) => { const c = lib.get(id); c.note = e.target.value; lib.put(c); } });
    box.append(el('label', {}, 'Note ', note));
    const grid = el('div', { class: 'ed' });
    let group = null;
    for (const st of E.SETTINGS) {
      if (st.group !== group) { group = st.group; grid.append(el('h4', {}, group)); }
      const cur = st.key in s.diff ? s.diff[st.key] : base[st.key];
      const idOf = 'f-' + st.key.replace(/\./g, '_');
      const row = el('div', { class: 'f' + (st.key in s.diff ? ' chg' : '') });
      const apply = (v) => {
        const c = lib.get(id);
        if (v === undefined || same(v, base[st.key])) delete c.diff[st.key]; else c.diff[st.key] = v;
        const bad = E.checkDiff({ [st.key]: c.diff[st.key] === undefined ? base[st.key] : c.diff[st.key] });
        if (bad.length) { say(bad[0]); return; }
        say(''); lib.put(c); openEditor(id); renderLibrary(); refresh();
      };
      const inp = st.kind === 'bool'
        ? el('input', { type: 'checkbox', checked: !!cur, id: idOf, onchange: (e) => apply(e.target.checked) })
        : el('input', { type: 'number', value: E.uiRound(st, E.toUi(st, cur)), min: E.toUi(st, st.min), max: E.toUi(st, st.max), step: st.step * (st.temp ? 1.8 : 1), title: st.hint || '', id: idOf, onchange: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) apply(Math.round(E.fromUi(st, v) * 1e4) / 1e4); else say(`${st.label}: type a number`); } });
      row.append(el('label', { for: idOf }, st.label, E.uiUnit(st) && st.kind !== 'bool' ? el('span', { class: 'muted' }, ` (${E.uiUnit(st)})`) : null, st.modeled === false ? el('span', { class: 'tag', title: st.pending }, 'not modeled yet') : null),
        inp, el('button', { type: 'button', title: 'Back to the base value', onclick: () => apply(undefined) }, 'reset'));
      grid.append(row);
    }
    box.append(grid);
    box.scrollIntoView({ block: 'nearest' });
  }
  const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);

  // ---------- file in and out ----------
  function download(name, text, type) {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('exp').addEventListener('click', () => download('campus-scenarios.json', E.exportJSON(lib.list()), 'application/json'));
  $('csv').addEventListener('click', () => {
    const scs = selected.map((id) => lib.get(id)).filter(Boolean); const results = scs.map((s) => cache.get(keyOf(s)));
    if (results.some((r) => !r)) { say('Still running: try again in a moment.'); return; }
    // same pattern as every other screen's CSV: <campus>-<screen>-<part>-<date>.csv (engine/exports.js fileName; polish 2026-12-18)
    const inst = (((window.CampusConfig || {}).instance || {}).id || 'campus').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    download(`${inst}-scenarios-${period}-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.csv`, E.comparisonCSV(scs, results, base, { pointId, system: SYS }), 'text/csv');
  });
  $('imp').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 2e6) { say('That file is too big for a scenarios file.'); return; }
    const r = E.importJSON(await f.text(), { existing: lib.list().map((s) => s.id) });
    r.scenarios.forEach((s) => lib.put(s));
    say(r.scenarios.length ? `Imported ${r.scenarios.length}.${r.problems.length ? ' Notes: ' + r.problems.join('; ') : ''}` : r.problems.join('; '));
    renderLibrary();
  });
  $('new').addEventListener('click', () => { const c = lib.put(E.makeScenario('New scenario', {})); renderLibrary(); openEditor(c.id); });
  $('starters').addEventListener('click', () => { lib.restoreStarters(); renderLibrary(); });

  // ---------- start ----------
  for (const [k, p] of Object.entries(E.PERIODS)) $('period').append(el('option', { value: k }, p.label));
  $('period').value = period;
  const note = () => { $('periodNote').textContent = E.PERIODS[period].note; };
  note();
  $('period').addEventListener('change', (e) => { period = e.target.value; store.set(PERKEY, period); note(); refresh(); });
  renderPointPicker();
  $('pt').addEventListener('change', (e) => { pointId = e.target.value; store.set(PTKEY, pointId); refresh(); });
  renderLibrary();
  refresh();
})();
