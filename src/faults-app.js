/* faults-app.js: the Troubleshooting screen. Engine: engine/faults.js (pure). This file is the workstation: alarms, equipment
 * screens, trends, field readings, the call and the debrief. Units follow the site switch (src/units.js: °F/°C, in. w.c./Pa,
 * psi/kPa, cfm/m³/s, MBH/kW) and redraw in place; the engine's own words (tickets, physics, clue texts, the gauge reading)
 * stay as written. Everything is invented.
 * URL: faults.html?seed=1234&level=medium starts that challenge (a share link); ?fault=<id> forces one (for screenshots/tests).
 */
(function () {
  'use strict';
  const Fz = window.Engine.faults, X = window.Engine.exports;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---------------------------------------------------------------- units (the site switch, src/units.js; polish r5)
  // A point kind that has units maps to a units.js kind and digits [IP, SI]; the rest (%, on/off, kW electric, mode, count)
  // read the same in both systems.
  const UK = { t: ['T', [1, 1]], dt: ['dT', [1, 1]], pa: ['pa', [2, 0]], kpa: ['kpa', [1, 0]], flowA: ['air', [0, 2]] };
  const SHOW = {
    pct: (v) => `${v.toFixed(0)} %`, bin: (v) => (v ? 'ON' : 'OFF'), kw: (v) => `${v.toFixed(1)} kW`,
    mode: (v) => ['unoccupied', 'occupied', 'night cycle'][Math.round(v)] || String(v), n: (v) => Math.round(v).toLocaleString('en-US'),
  };
  for (const k of Object.keys(UK)) SHOW[k] = (v) => Units.q(UK[k][0], v, UK[k][1]);
  const UNIT = { pct: '%', bin: 'on/off', kw: 'kW', mode: 'mode', n: 'count' };
  const unit = (kind) => (UK[kind] ? Units.sym(UK[kind][0]) : UNIT[kind]);
  const pt = (id) => Fz.POINTS[Fz.PIDX[id]];
  const ax = (kind, v) => (UK[kind] ? Units.v(UK[kind][0], v) : v);
  const clock = (min) => { const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = Math.floor(min % 60); return `${DAYS[((d % 7) + 7) % 7]} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- state
  let S = null; // { sc, r, h, f, steps, seen: Set, trend: [ids], readings: [], done, guess }
  const params = new URLSearchParams(location.search);
  const randomSeed = () => 1 + Math.floor(Math.random() * 999998);

  function start(seed, level, force) {
    const sc = Fz.scenario(seed, level, force && Fz.byId(force) ? force : undefined);
    const r = Fz.run(sc);
    S = { sc, r, h: null, f: Fz.byId(sc.fault), steps: 0, seen: new Set(), trend: [], readings: [], done: false, guess: null, tab: 'alarms' };
    $('fx-seed').value = sc.seed; $('fx-level').value = sc.level;
    const url = new URL(location.href); url.search = `?seed=${sc.seed}&level=${sc.level}`; history.replaceState(null, '', url);
    $('fx-share').href = url.toString();
    $('fx-play').hidden = false; $('fx-debrief').hidden = true; $('fx-debrief').innerHTML = '';
    $('fx-wo').textContent = `Work order #${sc.seed} · ${sc.level === 'random' ? 'random difficulty' : sc.level}`;
    $('fx-ticket').textContent = '“' + S.f.ticket + '”';
    setTab('alarms'); drawAll();
  }
  function drawNow() {
    const sc = S.sc, r = S.r, oat = r.data[Fz.PIDX['CAMPUS/WEATHER/OAT']][r.n - 1];
    $('fx-now').textContent = `It is ${clock(sc.endMin)}, ${MONTHS[sc.month - 1]} ${sc.day}. You can see the BAS history back to ${clock(sc.startMin)}. ` +
      (S.f.id === 'oat-open' ? 'It feels mild outside.' : `Outdoor air on the BAS: ${SHOW.t(oat)}.`);
  }
  function spend(key, cost) { if (S.done || S.seen.has(key)) return; S.seen.add(key); S.steps += cost; $('fx-steps').textContent = S.steps; }

  // ---------------------------------------------------------------- tabs
  function setTab(t) {
    S.tab = t;
    for (const b of document.querySelectorAll('.fx-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
    for (const k of ['alarms', 'screens', 'trend', 'field', 'call']) $('fx-tab-' + k).hidden = k !== t;
  }
  document.querySelector('.fx-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b && S) { setTab(b.dataset.tab); drawAll(); } });

  function drawAll() { drawNow(); drawAlarms(); drawScreens(); drawTrend(); drawField(); drawCall(); document.body.dataset.ready = '1'; }

  // ---------------------------------------------------------------- alarms (free)
  function drawAlarms() {
    const a = S.r.alarms;
    $('fx-tab-alarms').innerHTML = `<h3>Alarm history</h3>` + (a.length ? `<table class="sheet fx-alarms" data-sort="fault-alarms"><thead><tr><th>When</th><th>Alarm</th><th>Point</th><th>Cleared</th></tr></thead><tbody>${a.slice().reverse().map((x) =>
      `<tr><td>${clock(x.t)}</td><td>${esc(x.text)}</td><td><code>${esc(x.point)}</code></td><td class="${x.cleared === null ? '' : 'cleared'}">${x.cleared === null ? '<b>active</b>' : clock(x.cleared)}</td></tr>`).join('')}</tbody></table>`
      : '<p>No alarms in the history. (That is a clue too: some faults never raise one.)</p>');
  }

  // ---------------------------------------------------------------- equipment screens (1 step the first time)
  const nowV = (id) => S.r.data[Fz.PIDX[id]][S.r.n - 1];
  function table(ids) {
    return `<table class="sheet"><tbody>${ids.map((id) => { const p = pt(id); return `<tr><td>${esc(p.label)} <code class="muted">${esc(id.split('/').slice(1).join('/'))}</code></td><td>${SHOW[p.kind](nowV(id))}</td><td><button type="button" data-add="${esc(id)}">trend</button></td></tr>`; }).join('')}</tbody></table>`;
  }
  const SCREEN_BODY = {
    ahu: () => table(Fz.POINTS.filter((p) => p.screen === 'ahu').map((p) => p.id)),
    hw: () => table(Fz.POINTS.filter((p) => p.screen === 'hw').map((p) => p.id)),
    chw: () => table(['PLANT/CHW/CHWS_T', 'PLANT/CHW/CHWR_T', 'PLANT/CH-1/S', 'PLANT/CH-1/KW']) + `<p class="muted">Chilled water setpoint ${SHOW.t(Fz.BLD.chw.spC)}; the chiller is locked out below ${SHOW.t(Fz.BLD.chw.lockoutC)} outdoor air.</p>`,
    panel: () => table(Fz.POINTS.filter((p) => p.screen === 'panel').map((p) => p.id)) + `<p class="muted">Integration points from the chiller's own controller. Refrigerant R-134a.</p>`,
    sched: () => {
      const n = S.r.now, wk = Fz.BLD.sched;
      const rows = [];
      for (let l = 1; l <= 16; l++) {
        const v = l === 8 && n.override ? 'occupied (manual operator)' : l === 16 ? (n.sch ? 'occupied' : 'unoccupied') + ' (schedule)' : '';
        if (v) rows.push(`<tr><td>Priority ${l}</td><td>${esc(v)}</td></tr>`);
      }
      return `<p>Weekly schedule: ${DAYS.filter((d, i) => wk.days.includes(i)).join(', ')} ${String(wk.occStartH).padStart(2, '0')}:00-${wk.occEndH}:00 occupied; other times unoccupied (night setback ${SHOW.t(Fz.BLD.sp.unoccHeat)} / setup ${SHOW.t(Fz.BLD.sp.unoccCool)}).</p>
        <p>Occupancy command now: <b>${n.occ ? 'occupied' : 'unoccupied'}</b>, in control: <b>${esc(n.who)}</b>.</p>
        <table class="sheet"><thead><tr><th>Priority array (AHU-1 occupancy)</th><th>Value</th></tr></thead><tbody>${rows.join('')}</tbody></table>` +
        table(['CAMPUS/AHU-1/OCC', 'CAMPUS/ZONE-1/ZN_HTG_SP', 'CAMPUS/ZONE-1/ZN_CLG_SP']);
    },
    setup: () => {
      const n = S.r.now, B = Fz.BLD.boiler;
      return `<table class="sheet"><tbody><tr><td>Burner output</td><td>${Units.q('P', B.outKW, 0)}, turndown ${B.turndown}:1 (min fire ${(100 / B.turndown).toFixed(0)} %)</td></tr>
        <tr><td>On/off differential</td><td>${SHOW.dt(n.diff)}</td></tr><tr><td>Anti-short-cycle (minimum on + off)</td><td>${n.minCyc ? n.minCyc + ' min' : '<b>disabled</b>'}</td></tr>
        <tr><td>Hot water reset</td><td>${SHOW.t(Fz.BLD.hw.reset.hwsHi)} at ${SHOW.t(Fz.BLD.hw.reset.oatLo)} OA → ${SHOW.t(Fz.BLD.hw.reset.hwsLo)} at ${SHOW.t(Fz.BLD.hw.reset.oatHi)} OA; off above ${SHOW.t(Fz.BLD.hw.wwsdC)}</td></tr></tbody></table>`;
    },
  };
  function drawScreens() {
    let html = '<div class="fx-row">' + Fz.SCREENS.map((s) => `<button type="button" data-screen="${s.id}">${esc(s.label)}${S.seen.has('scr:' + s.id) ? '' : ' <span class="fx-cost">+' + s.cost + '</span>'}</button>`).join('') + '</div>';
    if (S.screen) html += `<h3>${esc(Fz.SCREENS.find((s) => s.id === S.screen).label)} <span class="muted">at ${clock(S.sc.endMin)}</span></h3>` + SCREEN_BODY[S.screen]();
    else html += '<p class="muted">Open an equipment screen to see its points right now.</p>';
    $('fx-tab-screens').innerHTML = html;
  }
  $('fx-tab-screens').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-screen]');
    if (b) { const s = Fz.SCREENS.find((x) => x.id === b.dataset.screen); spend('scr:' + s.id, s.cost); S.screen = s.id; drawScreens(); }
  });

  // ---------------------------------------------------------------- trends (1 step a point)
  function addTrend(id) { if (!S.trend.includes(id)) { spend('pt:' + id, 1); S.trend.push(id); } }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-add]');
    if (b && S) { addTrend(b.dataset.add); setTab('trend'); drawAll(); }
  });
  /** One small chart per point, a shared time axis. o: { windows: [[i0,i1]], onset: minute index, healthy: Float32Array, upto: index } */
  function chartSVG(r, id, o) {
    o = o || {};
    const p = pt(id), d = r.data[Fz.PIDX[id]], W = 720, H = p.kind === 'bin' || p.kind === 'mode' ? 70 : 120, L = 58, R = 10, T = 18, B = 20;
    const upto = o.upto === undefined ? r.n - 1 : o.upto;
    let lo = Infinity, hi = -Infinity;
    const scan = (arr) => { for (let i = 0; i < r.n; i++) { const v = ax(p.kind, arr[i]); if (v < lo) lo = v; if (v > hi) hi = v; } };
    scan(d); if (o.healthy) scan(o.healthy);
    if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const Xp = (i) => L + (W - L - R) * i / (r.n - 1), Y = (v) => T + (H - T - B) * (1 - (ax(p.kind, v) - lo) / (hi - lo));
    const path = (arr, last) => { let s = ''; const step = Math.max(1, Math.floor(r.n / 900)); for (let i = 0; i <= last; i += step) s += (s ? 'L' : 'M') + Xp(i).toFixed(1) + ' ' + Y(arr[i]).toFixed(1); return s; };
    const yv = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    let g = '';
    for (const w of o.windows || []) g += `<rect class="fx-clue" x="${Xp(w[0]).toFixed(1)}" y="${T}" width="${Math.max(2, Xp(w[1]) - Xp(w[0])).toFixed(1)}" height="${H - T - B}"/>`;
    for (let i = 0; i < r.n; i++) if ((r.t0 + i) % 360 === 0) { const x = Xp(i).toFixed(1), mm = r.t0 + i; g += `<line class="grid" x1="${x}" x2="${x}" y1="${T}" y2="${H - B}"/>` + ((mm % 1440 === 0 || mm % 1440 === 720) ? `<text class="tick" x="${x}" y="${H - 6}" text-anchor="middle">${mm % 1440 === 0 ? DAYS[Math.floor(mm / 1440) % 7] : '12:00'}</text>` : ''); }
    for (const v of [lo + pad, hi - pad]) g += `<text class="tick" x="${L - 4}" y="${(yv(v) + 3).toFixed(1)}" text-anchor="end">${p.kind === 'bin' ? (v > 0.5 ? 'on' : 'off') : v.toFixed(Math.abs(hi - lo) < 5 ? 1 : 0)}</text>`;
    if (o.onset !== undefined && o.onset >= 0 && o.onset < r.n) g += `<line class="fx-onset" x1="${Xp(o.onset).toFixed(1)}" x2="${Xp(o.onset).toFixed(1)}" y1="${T}" y2="${H - B}"/><text class="tick" x="${(Xp(o.onset) + 3).toFixed(1)}" y="${T + 9}">fault starts</text>`;
    if (o.healthy) g += `<path d="${path(o.healthy, upto)}" fill="none" stroke="var(--ink2)" stroke-width="1.2" stroke-dasharray="3 3"/>`;
    g += `<path d="${path(d, upto)}" fill="none" stroke="var(--s1)" stroke-width="1.6"/>`;
    const label = `${p.label} (${unit(p.kind)})`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><text class="lbl" x="${L}" y="12">${esc(label)} <tspan class="tick">${esc(id)}</tspan></text>${g}</svg>`;
  }
  function drawTrend() {
    const groups = { ahu: 'AHU-1 and zone', sched: 'Schedule', hw: 'Hot water plant', chw: 'Chilled water plant', panel: 'Chiller panel' };
    const opts = Object.keys(groups).map((g) => `<optgroup label="${groups[g]}">${Fz.POINTS.filter((p) => p.screen === g).map((p) => `<option value="${esc(p.id)}" ${S.trend.includes(p.id) ? 'disabled' : ''}>${esc(p.label)}</option>`).join('')}</optgroup>`).join('');
    $('fx-tab-trend').innerHTML = `<div class="fx-row"><label for="fx-pick">Add a point</label><select id="fx-pick">${opts}</select><button type="button" id="fx-addpt">Add to trend <span class="fx-cost">+1</span></button><span id="fx-csv"></span></div>` +
      (S.trend.length ? S.trend.map((id) => chartSVG(S.r, id)).join('') : '<p class="muted">No points on the trend yet. Pick one above, or press "trend" next to a value on an equipment screen.</p>');
    $('fx-addpt').onclick = () => { addTrend($('fx-pick').value); drawAll(); };
    if (S.trend.length) window.Export.button($('fx-csv'), { label: 'Export CSV', bom: false, get: () => X.make('faults', 'build', { run: S.r, ids: S.trend }) });
  }

  // ---------------------------------------------------------------- field readings (2 steps each)
  function drawField() {
    const rd = S.readings.map((x) => {
      const v = x.v;
      // the gauges reading carries its SI numbers (v.si), so it follows the switch; the engine's own `say` (kPa, K) stays for tests
      const gauges = v.si && v.si.suct !== undefined ? `Suction <b>${Units.q('kpa', v.si.suct, [1, 0])}</b> gauge, superheat <b>${Units.q('dT', v.si.sh, 1)}</b>, subcooling <b>${Units.q('dT', v.si.sc, 1)}</b>.` : null;
      const body = v.t !== undefined ? `${esc(v.text)}: <b>${SHOW.t(v.t)}</b>` : v.pct !== undefined ? `${esc(v.text)}: <b>${(Math.round(v.pct / 5) * 5).toFixed(0)} %</b>` : gauges || esc(v.say);
      return `<li>${body}</li>`;
    }).join('');
    $('fx-tab-field').innerHTML = `<p class="muted">Walk out with a meter. What you find here is the real thing, not what the BAS reads.</p><div class="fx-row">` +
      Fz.READINGS.map((x) => `<button type="button" data-read="${x.id}" ${S.seen.has('rd:' + x.id) ? 'disabled' : ''}>${esc(x.label)} <span class="fx-cost">+${x.cost}</span></button>`).join('') + '</div>' +
      (rd ? `<h3>What you found (at ${clock(S.sc.endMin)})</h3><ul class="fx-readings">${rd}</ul>` : '');
  }
  $('fx-tab-field').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-read]');
    if (!b) return;
    const x = Fz.READINGS.find((y) => y.id === b.dataset.read);
    spend('rd:' + x.id, x.cost); S.readings.push({ id: x.id, v: x.read(S.r) }); drawField();
  });

  // ---------------------------------------------------------------- the call
  function drawCall() {
    if (S.done) { $('fx-tab-call').innerHTML = '<p>Your call is in. The debrief is below.</p>'; return; }
    const groups = {};
    for (const c of Fz.ALL_CHOICES) { const k = c.equip || 'Other'; if (!groups[k]) groups[k] = []; groups[k].push(c); }
    $('fx-tab-call').innerHTML = `<p>What is wrong? One call, no take-backs. You have used <b>${S.steps}</b> steps.</p><div class="fx-choices">` +
      Object.keys(groups).map((g) => groups[g].map((c) => `<label><input type="radio" name="fx-guess" value="${c.id}"> ${esc(c.name)} <span class="muted">${esc(g)}</span></label>`).join('')).join('') +
      `</div><button type="button" id="fx-submit">Make the call</button>`;
    $('fx-submit').onclick = () => { const v = document.querySelector('input[name="fx-guess"]:checked'); if (!v) { alert('Pick one first.'); return; } submit(v.value); };
  }

  // ---------------------------------------------------------------- debrief
  function submit(guess) {
    S.done = true; S.guess = guess; S.h = S.h || Fz.healthy(S.sc);
    drawCall();
    drawDebrief();
    $('fx-debrief').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // The debrief from S (guess, steps, the healthy twin): drawn by submit and again on a units switch.
  let replayTimer = null;
  function drawDebrief() {
    clearTimeout(replayTimer);
    const guess = S.guess;
    const sc = Fz.score(S.f.id, guess, S.steps);
    const g = Fz.ALL_CHOICES.find((c) => c.id === guess), decoy = Fz.DECOYS.find((d) => d.id === guess);
    const tempt = S.f.tempting.find((t) => t[0] === guess);
    const clues = Fz.clues(S.r, S.h);
    const onset = S.sc.onsetMin - S.r.t0;
    const D = $('fx-debrief');
    D.hidden = false;
    D.innerHTML = `<h2 class="sec">Debrief</h2>
      <div class="fx-card"><p class="fx-verdict ${sc.right ? 'right' : 'wrong'}" style="font-size:1.3rem;margin:0"><b>${sc.right ? 'Right.' : 'Not this time.'}</b> It was: <b>${esc(S.f.name)}</b>.</p>
      <p>Score <b>${sc.score}</b> / 100 · your steps ${sc.steps}, a good tech's ${sc.par}${sc.right ? '' : ` · you called: ${esc(g ? g.name : guess)}`}</p>
      ${!sc.right && (tempt || decoy) ? `<p><b>Why that call is tempting, and why it does not fit here:</b> ${esc(tempt ? tempt[1] : decoy.why)}</p>` : ''}</div>
      <h3>What was wrong</h3><p>${esc(S.f.physics)}</p>
      <h3>What a tech would see</h3><ul>${S.f.symptoms.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
      <h3>Where the clues were <button type="button" id="fx-replay">Replay the trend</button></h3>
      <p class="muted">Blue: what the BAS read in this challenge. Grey dashes: the same days with nothing wrong (the healthy twin). Shaded: where the clue shows. Red dashes: when the fault started.</p>
      <div class="fx-trend" id="fx-clue-charts"></div>
      <h3>The usual wrong guesses</h3><ul>${S.f.tempting.map(([id, why]) => `<li><b>${esc((Fz.ALL_CHOICES.find((c) => c.id === id) || { name: id }).name)}</b>: ${esc(why)}</li>`).join('')}</ul>
      <h3>How sure is this?</h3><p><b>Source:</b> ${esc(S.f.source)}</p><p><b>Simplified:</b> ${esc(S.f.simplified)}</p>
      <div class="fx-row"><button type="button" id="fx-again">Another challenge</button><a href="${esc($('fx-share').href)}">Link to this challenge</a></div>`;
    const draw = (upto) => {
      $('fx-clue-charts').innerHTML = clues.map((c) => `<p><b>${esc(c.text)}</b></p>` + chartSVG(S.r, c.point, { windows: upto === undefined ? c.windows : c.windows.filter((w) => w[0] <= upto), onset, healthy: S.h.data[Fz.PIDX[c.point]], upto })).join('');
    };
    draw();
    $('fx-replay').onclick = () => {
      let i = 0; const n = S.r.n, stepN = Math.ceil(n / 120);
      const tick = () => { i = Math.min(n - 1, i + stepN); draw(i); if (i < n - 1) replayTimer = setTimeout(tick, 50); };
      clearTimeout(replayTimer); tick();
    };
    $('fx-again').onclick = () => start(randomSeed(), $('fx-level').value);
  }

  // ---------------------------------------------------------------- start
  $('fx-new').onclick = () => start(randomSeed(), $('fx-level').value);
  $('fx-start').onclick = () => start(Math.max(1, parseInt($('fx-seed').value, 10) || randomSeed()), $('fx-level').value);
  $('fx-share').onclick = (e) => { e.preventDefault(); if (!S) return; const u = $('fx-share').href; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => { $('fx-share-note').textContent = 'Link copied: ' + u; }, () => { $('fx-share-note').textContent = u; }); };
  // The units switch redraws in place: the open challenge, its steps, trend and readings stay (no reload).
  Units.onChange(() => { if (!S) return; drawAll(); if (S.done) drawDebrief(); });
  const seed0 = parseInt(params.get('seed') || '', 10);
  if (seed0 > 0) start(seed0, params.get('level') || 'random', params.get('fault'));
  else { $('fx-seed').value = randomSeed(); document.body.dataset.ready = '1'; }
  window.FaultsPage = { start, submit, addTrend, get state() { return S; } };
})();
