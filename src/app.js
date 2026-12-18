/* plant-sim page: sliders -> PlantSim.run -> tiles, "what changed", charts. */
(function () {
  'use strict';
  const S = window.PlantSim;
  const p = S.defaultParams();
  try { Object.assign(p, JSON.parse(localStorage.getItem('plant-sim-params') || '{}')); } catch (e) { /* ignore */ }

  const CONTROLS = [
    { group: 'Weather (one week)' },
    { key: 'preset', label: 'Pattern', type: 'select', options: Object.entries(S.PRESETS).map(([k, v]) => [k, v.label]) },
    { key: 'meanF', label: 'Average outdoor temp', min: -10, max: 60, step: 1, unit: '°F' },
    { key: 'swingF', label: 'Day-night swing (±)', min: 0, max: 20, step: 1, unit: '°F' },
    { group: 'Hot-water loop' },
    { key: 'resetOn', label: 'Outdoor reset', type: 'select', options: [['1', 'on'], ['0', 'off (fixed at the cold-end value)']] },
    { key: 'swtMaxF', label: 'Supply temp when 0 °F out', min: 110, max: 180, step: 1, unit: '°F' },
    { key: 'swtMinF', label: 'Supply temp when 60 °F out', min: 90, max: 160, step: 1, unit: '°F' },
    { group: 'Heat pumps (2 × 500 MBH)' },
    { key: 'hpChangeoverF', label: 'Heat pumps off below', min: -5, max: 50, step: 1, unit: '°F' },
    { group: 'Boilers (2 × 1,500 MBH)' },
    { key: 'boilerLockoutF', label: 'Boilers off above', min: 10, max: 65, step: 1, unit: '°F' },
    { group: 'Buildings' },
    { key: 'occSetF', label: 'Occupied setpoint', min: 64, max: 75, step: 0.5, unit: '°F' },
    { key: 'unoccSetF', label: 'Night/weekend setback', min: 50, max: 72, step: 0.5, unit: '°F' },
    { key: 'warmupH', label: 'Morning warm-up starts', min: 0, max: 6, step: 0.5, unit: ' h early' },
    { key: 'occupancyPct', label: 'Occupancy (people, lights, plug loads)', min: 0, max: 150, step: 5, unit: '%' },
    { group: 'Prices' },
    { key: 'gasPerTherm', label: 'Gas', min: 0.4, max: 3, step: 0.05, unit: ' $/therm' },
    { key: 'elecPerKWh', label: 'Electricity', min: 0.05, max: 0.4, step: 0.01, unit: ' $/kWh' },
  ];

  const fmt = (v, d = 0) => (isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const showVal = (c, v) => (c.type === 'select' ? '' : fmt(+v, c.step < 1 ? (c.step < 0.1 ? 2 : 1) : 0) + c.unit);

  // ---------- controls ----------
  const aside = document.getElementById('controls');
  const inputs = {};
  for (const c of CONTROLS) {
    if (c.group) { aside.insertAdjacentHTML('beforeend', `<h2>${c.group}</h2>`); continue; }
    const id = 'c-' + c.key;
    const val = c.key === 'resetOn' ? (p.resetOn ? '1' : '0') : p[c.key];
    const field = c.type === 'select'
      ? `<select id="${id}">${c.options.map(([v, l]) => `<option value="${v}"${String(v) === String(val) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${val}">`;
    aside.insertAdjacentHTML('beforeend', `<div class="ctl"><label for="${id}">${c.label}<output id="${id}-o">${showVal(c, val)}</output></label>${field}</div>`);
    const el = document.getElementById(id);
    inputs[c.key] = el;
    let before = null;
    const read = () => (c.key === 'preset' ? el.value : c.key === 'resetOn' ? el.value === '1' : +el.value);
    el.addEventListener('pointerdown', () => { before = before || { v: p[c.key], s: last }; });
    el.addEventListener('input', () => {
      if (!before) before = { v: p[c.key], s: last };
      p[c.key] = read();
      if (c.key === 'preset') {
        const pr = S.PRESETS[p.preset];
        p.meanF = pr.meanF; p.swingF = pr.swingF;
        for (const k of ['meanF', 'swingF']) { inputs[k].value = p[k]; document.getElementById('c-' + k + '-o').textContent = showVal(CONTROLS.find((x) => x.key === k), p[k]); }
      }
      document.getElementById(id + '-o').textContent = showVal(c, p[c.key]);
      schedule();
    });
    // one gesture (a drag, or a run of arrow-key presses) = one "what changed" entry:
    // commit after the control has been still for a moment
    let settle = null;
    const commit = () => {
      if (!before) return;
      const b = before; before = null;
      flush();
      whatChanged(c, b.v, p[c.key], b.s, last);
    };
    el.addEventListener('input', () => { clearTimeout(settle); settle = setTimeout(commit, 700); });
    el.addEventListener('change', () => { clearTimeout(settle); settle = setTimeout(commit, 400); });
  }

  // ---------- run + render ----------
  let last = null, res = null, timer = null;
  window.PlantApp = { get state() { return { res }; } }; // the CSV export reads the run on screen
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 40); }
  function flush() {
    clearTimeout(timer); res = S.run(p); last = S.summarize(res); render();
    try { localStorage.setItem('plant-sim-params', JSON.stringify(p)); } catch (e) { /* private mode */ }
  }

  const METRICS = [
    { k: 'cost', label: 'Energy cost, week', f: (v) => '$' + fmt(v), better: -1 },
    { k: 'therms', label: 'Gas', f: (v) => fmt(v) + ' therms', better: -1 },
    { k: 'kWh', label: 'Electricity (heat pumps)', f: (v) => fmt(v) + ' kWh', better: -1 },
    { k: 'hpSharePct', label: 'Heat from heat pumps', f: (v) => fmt(v) + ' %', better: 0 },
    { k: 'seasonalCop', label: 'Heat-pump average COP', f: (v) => fmt(v, 2), better: 1 },
    { k: 'boilerSeasonalEff', label: 'Boiler average efficiency', f: (v) => fmt(100 * v, 1) + ' %', better: 1 },
    { k: 'co2Lb', label: 'CO₂', f: (v) => fmt(v / 2000, 1) + ' tons', better: -1 },
    { k: 'unmetH', label: 'Cold occupied hours (> 1 °F under)', f: (v) => fmt(v, 1) + ' h', better: -1 },
  ];

  function render() {
    document.getElementById('tiles').innerHTML = METRICS.map((m) => `<div class="tile"><div class="v">${m.f(last[m.k])}</div><div class="k">${m.label}</div></div>`).join('');
    drawCharts();
    document.body.dataset.ready = '1';
    document.body.dataset.cost = last.cost.toFixed(2);
  }

  function whatChanged(c, vOld, vNew, sOld, sNew) {
    if (!sOld || vOld === vNew) return;
    const name = c.label;
    const shown = (v) => (c.type === 'select' ? (c.options.find(([k]) => String(k) === String(v === true ? '1' : v === false ? '0' : v)) || [0, v])[1] : showVal(c, v));
    const rows = [];
    let biggest = null;
    for (const m of METRICS) {
      const a = sOld[m.k], b = sNew[m.k];
      if (!isFinite(a) && !isFinite(b)) continue;
      const rel = isFinite(a) && Math.abs(a) > 1e-9 ? (b - a) / Math.abs(a) : (b !== a ? 1 : 0);
      if (Math.abs(rel) < 0.005 && Math.abs(b - a) < 0.05) continue;
      const pct = isFinite(rel) && Math.abs(a) > 1e-9 ? ` (${rel > 0 ? '+' : ''}${fmt(100 * rel)} %)` : '';
      rows.push(`<li>${m.label}: ${m.f(a)} → <b>${m.f(b)}</b>${pct}</li>`);
      if (m.k !== 'hpSharePct' && (!biggest || Math.abs(rel) > Math.abs(biggest.rel))) biggest = { m, rel };
    }
    const box = document.getElementById('changed');
    box.innerHTML = `<b>What changed:</b> ${name} ${shown(vOld)} → <b>${shown(vNew)}</b>` +
      (rows.length ? `<ul>${rows.join('')}</ul>` : '<p class="muted">Nothing moved much. Try a bigger step, or a colder week.</p>');
  }

  // ---------- charts ----------
  let ch = null;
  function specs() {
    const r = res.rec;
    const B = res.buildings;
    const toM = (a) => Array.from(a, (v) => v / 1000);
    const cum = (a, f) => { let s = 0; return Array.from(a, (v) => (s += v * res.dtH * f)); };
    const elec = Array.from(r.hpKw[0], (v, i) => v + r.hpKw[1][i]);
    const gas = Array.from(r.boilerGas[0], (v, i) => v + r.boilerGas[1][i]);
    const x = r.tH;
    return [
      { title: 'Temperatures', unit: '°F', x, series: [
        { name: 'Outdoor air', color: '--s1', data: r.oat },
        { name: 'Supply setpoint (reset)', color: '--s7', data: r.swtSp, dash: true },
        { name: 'Supply', color: '--s2', data: r.supply },
        { name: 'Leaving heat pumps', color: '--s3', data: r.hpLwt },
        { name: 'Return', color: '--s4', data: r.ret },
      ] },
      { title: 'What each unit puts out', unit: 'MBH', x, note: 'heat into the loop, 1 MBH = 1,000 Btu/h', series: [
        { name: 'Heat pump 1', color: '--s3', data: toM(r.hp[0]) },
        { name: 'Heat pump 2', color: '--s6', data: toM(r.hp[1]) },
        { name: 'Boiler 1', color: '--s2', data: toM(r.boiler[0]) },
        { name: 'Boiler 2', color: '--s8', data: toM(r.boiler[1]) },
      ] },
      { title: 'Heat-pump COP vs outdoor air', unit: 'COP', kind: 'scatter', xUnit: '°F', yMin: 1, note: 'one dot per 5 minutes the heat pumps ran', series: [
        { name: 'COP while running', color: '--s3', data: r.hpCop, x: r.oat },
      ] },
      { title: 'Running cost', unit: '$', x, note: 'cumulative over the week', series: [
        { name: 'Gas (boilers)', color: '--s2', data: cum(gas, p.gasPerTherm / S.BTU_PER_THERM) },
        { name: 'Electricity (heat pumps)', color: '--s1', data: cum(elec, p.elecPerKWh) },
      ] },
      { title: 'Comfort: room temperature in each building', unit: '°F', x, note: 'dashed = occupied setpoint', series: [
        ...B.map((b, j) => ({ name: b.name, color: ['--s1', '--s2', '--s3', '--s4'][j], data: r.zone[j] })),
        { name: 'Occupied setpoint', color: '--s7', data: Array.from(x, () => p.occSetF), dash: true },
      ] },
    ];
  }
  function drawCharts() {
    const sp = specs();
    if (!ch) { const host = document.getElementById('charts'); ch = sp.map((s) => Charts.make(host, s)); }
    else ch.forEach((c, i) => { c.update(sp[i]); });
  }

  window.onChartHover = (i) => {
    const el = document.getElementById('cursor');
    if (i === null || !res) { el.textContent = 'Hover a chart to read a moment.'; return; }
    const r = res.rec;
    const h = r.tH[i];
    const hh = String(Math.floor(h % 24)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');
    const hp = (r.hp[0][i] + r.hp[1][i]) / 1000, bo = (r.boiler[0][i] + r.boiler[1][i]) / 1000;
    el.textContent = `${Charts.DAYS[Math.floor(h / 24) % 7]} ${hh} · outdoor ${fmt(r.oat[i])} °F · supply ${fmt(r.supply[i])} °F` +
      (isFinite(r.swtSp[i]) ? ` (setpoint ${fmt(r.swtSp[i])})` : ' (plant off)') +
      ` · heat pumps ${fmt(hp)} MBH` + (isFinite(r.hpCop[i]) ? ` at COP ${fmt(r.hpCop[i], 2)}` : '') +
      ` · boilers ${fmt(bo)} MBH` + ' · ' + res.buildings.map((b, j) => `${b.name.split(' ')[0]} ${fmt(r.zone[j][i], 1)}°`).join(', ');
  };

  flush();
})();
