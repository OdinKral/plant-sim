/* campus-app.js: the Campus screen. Runs engine/campus.js (buildings -> AHUs -> loops -> plants -> meters) for a day and a year
 * and draws the site map, the hour, the day and the year. No storage: the view is in the URL
 * (?day=heating|cooling|<day of year>&hour=0-23&shift=<°F>&hold=<°F>), so a link or a screenshot shows the same thing.
 * Everything is invented. SI inside, IP shown (config.instance.units).
 */
(function () {
  'use strict';
  const E = window.Engine, C = E.campus, Wx = E.weather, K = E.contract, U = K.U;
  const { esc, fmt } = window.UI;
  const Plot = window.Plot;
  const CFG = window.CampusConfig;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const tons = (kw) => U.tons(kw);
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  // The URL keeps shift/hold in °F (old links still work); ui.js shows those sliders in the reader's units (kind:).
  const X = window.Units, IP = X.mode() === 'IP';
  const tv = (c) => X.v('T', c), Ts = X.sym('T'), P = (kw) => X.v('P', kw), Ps = X.sym('P');
  const Tq = (c, d) => X.q('T', c, d || 0), Pq = (kw) => X.q('P', kw), Cq = (kw) => X.q('cool', kw, [1, 0]);
  const fromF = (f) => (f - 32) / 1.8;
  // CO₂ (polish r6): the model counts lb (its factors are lb/kWh and lb/therm, kept as written in the maths boxes); tiles follow the switch
  const LB = 0.45359237, co2q = (lb, d) => X.q('mass', lb * LB, d), co2t = (lb) => X.q('tonne', (lb * LB) / 1000);
  const SCREENS = (window.CampusShell && window.CampusShell.SCREENS) || [];
  const KIND_SCREEN = { heatpump: 'heatpump', boiler: 'boiler', chiller: 'chiller' };

  // where a screen lives: its page if built, else its placeholder
  function hrefOf(id, params) {
    const s = SCREENS.find((x) => x.id === id);
    if (!s) return '#';
    if (!s.built) return `soon.html?s=${encodeURIComponent(id)}`;
    return s.href + (params ? '?' + params : '');
  }

  // ---------- state, from the URL ----------
  const q = new URLSearchParams(location.search);
  const dq = q.get('day');
  const state = {
    day: dq === 'heating' || dq === 'cooling' ? dq : dq && +dq >= 1 ? 'pick' : 'heating',
    doy: dq && +dq >= 1 && +dq <= 365 ? Math.round(+dq) : 21,
    shiftF: Number.isFinite(+q.get('shift')) ? Math.max(-20, Math.min(20, Math.round((+q.get('shift') || 0) * 100) / 100)) : 0, // °F; hundredths so an SI pick (1 K = 1.8 °F) survives the link
    hold: q.get('hold') !== null && Number.isFinite(+q.get('hold')),
    holdF: q.get('hold') !== null && Number.isFinite(+q.get('hold')) ? +q.get('hold') : 50,
    limitKW: Math.max(0, Math.min(3000, Math.round(+q.get('limit') || 0))),
  };
  let hour = Math.max(0, Math.min(23, Number.isFinite(+q.get('hour')) && q.get('hour') !== null ? Math.round(+q.get('hour')) : 8));

  const campus = C.build();
  const year = Wx.year();
  const heatDay = Wx.designDay('heating'), coolDay = Wx.designDay('cooling');
  const oat = () => (state.hold ? { fixedC: U.C(state.holdF) } : state.shiftF ? { shiftK: U.dC(state.shiftF) } : null);
  const oatKey = () => JSON.stringify([oat(), state.limitKW]);
  const runOpts = (more) => Object.assign({ oat: oat(), demandLimitKW: state.limitKW }, more);

  // ---------- controls ----------
  const dateOf = (d) => { const x = Wx.dateOf(d); return `${MON[x.month - 1]} ${x.day}`; };
  const spec = [
    { group: 'The day' },
    { id: 'day', label: 'Which day', type: 'select', value: state.day, options: [
      ['heating', `Heating design day (${Tq(CFG.design.heating.tdb)} all day)`],
      ['cooling', `Cooling design day (${Tq(CFG.design.cooling.tdb)} peak)`],
      ['pick', 'A day of the made-up year']] },
    { id: 'doy', label: 'Day of the year', min: 1, max: 365, step: 1, value: state.doy, fmt: dateOf },
    { group: 'Outdoor air' },
    { id: 'shiftF', label: 'Shift every hour by', min: -20, max: 20, step: 1, value: state.shiftF, unit: '°F', kind: 'dT' },
    { id: 'hold', label: 'Hold the outdoor air at one temperature', type: 'check', value: state.hold },
    { id: 'holdF', label: 'Held at', min: -20, max: 100, step: 1, value: state.holdF, unit: '°F', kind: 'T' },
    { group: 'Meter' },
    { id: 'limitKW', label: 'Electric demand limit (0 = off)', min: 0, max: 3000, step: 25, value: state.limitKW, unit: 'kW',
      hint: 'Above it the chillers give up cooling until the meter is under the limit: the peak drops, rooms run warm.' },
  ];
  let timer = null;
  window.UI.controls(document.getElementById('controls'), spec, state, (s, id) => {
    if (id === 'doy') state.day = 'pick', window.UI.setControl('day', 'pick');
    clearTimeout(timer);
    timer = setTimeout(recompute, id === 'day' || id === 'hold' ? 0 : 250);
  });

  // ---------- runs ----------
  // The day runs the full chain (real air handlers). The year runs twice: a quick estimate here with simplified air
  // handlers (about 2 s), then the full chain in a Web Worker (10 to 30 s), which replaces it when it lands.
  const quick = C.build({ ahu: false });
  let yearSum = null, yearFull = false, yearKey = null, dayRun = null, worker = null, ask = 0, askAt = 0, tookS = null;
  // while the full chain runs, the shell's one busy line sits above the year and counts the seconds (polish r5 2026-12-19;
  // it was this screen's own clock since 2026-12-18)
  let yearDone = null;
  const yearBusy = () => {
    if (yearDone) yearDone();
    const sh = window.CampusShell;
    yearDone = sh && sh.busy ? sh.busy(document.getElementById('year-scatter'), 'The full-chain year is running in the background and replaces the quick estimate below in 10 to 30 seconds.') : null;
  };
  const yearEnd = () => { if (yearDone) { yearDone(); yearDone = null; } };
  function runDay() {
    if (state.day === 'heating') return C.run(campus, heatDay, runOpts({ cycles: 10 }));
    if (state.day === 'cooling') return C.run(campus, coolDay, runOpts({ cycles: 10 }));
    const s = (state.doy - 1) * 24, n = 24 * 14;
    const warm = s >= n ? year.slice(s - n, s) : year.slice(year.length - (n - s)).concat(year.slice(0, s));
    return C.run(campus, year.slice(s, s + 24), runOpts({ warm }));
  }
  function runYear() {
    if (yearSum && yearKey === oatKey()) return;
    yearKey = oatKey();
    yearSum = C.summary(C.run(quick, year, runOpts({ warm: year.slice(-24 * 14) })));
    yearFull = false;
    if (!campus.ahus || !Object.keys(campus.ahus).length || typeof Worker === 'undefined') { yearFull = true; return; }
    try {
      if (!worker) {
        worker = new Worker('campus-worker.js');
        worker.onmessage = (e) => {
          if (e.data.id !== ask) return; // a newer setting is already on its way
          yearEnd();
          if (e.data.error) { document.getElementById('year-status').textContent = 'The full-chain year did not finish: ' + e.data.error; return; }
          yearSum = e.data.summary; yearFull = true; tookS = Math.round((Date.now() - askAt) / 1000); drawYear();
        };
      }
      ask += 1; askAt = Date.now();
      worker.postMessage({ id: ask, oat: oat(), demandLimitKW: state.limitKW });
      yearBusy();
    } catch (e) { yearEnd(); /* no worker (file: URL): the quick estimate stays */ }
  }
  // ---------- Export CSV (the day on screen) and "Download all (year, hourly)" (every trend point, worker) ----------
  const bar = window.Export.screen({ id: 'campus', title: 'Download the day on screen, hour by hour, as a CSV file (units in the header)',
    opts: () => ({ hours: dayRun && dayRun.hours, doy: doyNow() }) });
  window.Export.button(bar, { label: 'Download all (year, hourly)', bom: false,
    title: 'Every registered trend point for the whole made-up year, one row per hour, with the outdoor-air shift and demand limit above. Takes 10 to 30 seconds.',
    get: () => new Promise((ok, no) => {
      if (typeof Worker === 'undefined') { no(new Error('this browser cannot run the year in the background')); return; }
      const w = new Worker('campus-worker.js'), b = bar.lastChild, label = b.textContent;
      b.disabled = true; b.textContent = 'Running the year…';
      const sh = window.CampusShell, fin = sh && sh.busy ? sh.busy(bar, 'Running the whole year, hour by hour, for the download (10 to 30 seconds)…') : () => {};
      const end = () => { b.disabled = false; b.textContent = label; w.terminate(); fin(); };
      w.onmessage = (e) => { end(); if (e.data.error) no(new Error(e.data.error)); else ok({ filename: e.data.filename, text: e.data.text }); };
      w.onerror = (e) => { end(); no(new Error(e.message || 'the year did not finish')); };
      w.postMessage({ type: 'csv', id: 1, oat: oat(), demandLimitKW: state.limitKW });
    }) });

  function recompute() {
    document.getElementById('when').innerHTML = '<span class="busy">running…</span>';
    setTimeout(() => {
      dayRun = runDay();
      drawDay();
      drawHour();
      writeURL();
      setTimeout(() => { runYear(); drawYear(); document.body.dataset.ready = '1'; }, 0);
    }, 10);
  }
  function writeURL() {
    const p = new URLSearchParams();
    p.set('day', state.day === 'pick' ? String(state.doy) : state.day);
    p.set('hour', String(hour));
    if (state.hold) p.set('hold', String(+(+state.holdF).toFixed(2))); else if (state.shiftF) p.set('shift', String(+(+state.shiftF).toFixed(2)));
    if (state.limitKW) p.set('limit', String(state.limitKW));
    try { history.replaceState(null, '', '?' + p.toString()); } catch (e) { /* file: URLs */ }
  }
  const doyNow = () => (state.day === 'pick' ? state.doy : state.day === 'heating' ? 21 : Wx.dayOfYear(CFG.design.cooling.month, CFG.design.cooling.day));
  const screenParams = (extra) => `doy=${doyNow()}&hour=${hour}${extra ? '&' + extra : ''}`;

  // ---------- the hour ----------
  function drawHour() {
    const h = dayRun.hours[hour];
    const wx = h.wx;
    const label = state.day === 'heating' ? 'Heating design day' : state.day === 'cooling' ? 'Cooling design day' : `${DOW[wx.dow]} ${dateOf(state.doy)}`;
    document.getElementById('when').textContent = `${label}, ${String(hour).padStart(2, '0')}:00`;
    document.getElementById('hour').value = hour;
    document.body.dataset.hour = String(hour);
    drawSite(h);
    drawTiles(h);
    window.Machines.mount(document.getElementById('machine'), window.Machines.campusPlant(h, campus), (k) => {
      const b = document.querySelector(`#tiles button.tile[data-k="${k}"]`);
      if (b && !b.classList.contains('open')) b.click();
      if (b) b.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    drawBalanceHour(h);
    drawTables(h);
    // keep the day charts' hour mark in step
    drawDayLines();
  }

  // ---------- site map (our own simple drawing) ----------
  const SPOTS = [[24, 18], [24, 196], [506, 18], [506, 196], [265, 6], [150, 250], [380, 250]];
  // map-card text that fits a 112 px card: the warm-up flag alone, and an SVG squeeze for anything over ~16 characters
  const cardMode = (m) => (/warm-up/.test(m) ? 'warm-up' : m);
  const fit = (s, px) => (s.length > 16 ? ` textLength="${px}" lengthAdjust="spacingAndGlyphs"` : '');
  function drawSite(h) {
    const W = 640, H = 320, plant = { x: 240, y: 96, w: 160, h: 100 };
    const pc = [plant.x + plant.w / 2, plant.y + plant.h / 2];
    const maxHeat = Math.max(1, campus.heatPeakKW / campus.buildings.length), maxCool = Math.max(1, campus.coolPeakKW / campus.buildings.length);
    let pipes = '', boxes = '';
    h.buildings.forEach((b, i) => {
      const [x, y] = SPOTS[i % SPOTS.length], w = 112, hh = 60, cx = x + w / 2, cy = y + hh / 2;
      const hw = b.r.heatKW > 0 ? 1.5 + 7 * Math.min(1, b.r.heatKW / maxHeat) : 0;
      const cw = b.r.coolKW > 0 ? 1.5 + 7 * Math.min(1, b.r.coolKW / maxCool) : 0;
      if (hw) pipes += `<path class="pipe" d="M${pc[0] - 4} ${pc[1]} L${cx - 4} ${cy}" style="stroke:var(--s8);stroke-width:${hw.toFixed(1)}"/>`;
      if (cw) pipes += `<path class="pipe" d="M${pc[0] + 4} ${pc[1]} L${cx + 4} ${cy}" style="stroke:var(--s1);stroke-width:${cw.toFixed(1)}"/>`;
      const fill = b.r.heatKW > 0 ? '--s8' : b.r.coolKW > 0 ? '--s1' : '--line';
      const what = b.r.heatKW > 0 ? `heat ${Pq(b.r.heatKW)}` : b.r.coolKW > 0 ? `cool ${Cq(b.r.coolKW)}` : b.ahu.mode;
      boxes += `<a href="${hrefOf('buildings', `bldg=${encodeURIComponent(b.id)}&${screenParams()}`)}">` + // named by its own three text lines, no aria-label (axe label-content-name-mismatch, polish r7)
        `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="6" style="fill:var(--surface)"/>` +
        `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="6" style="fill:var(${fill});fill-opacity:.16;stroke:var(${fill === '--line' ? '--ink2' : fill});stroke-width:1.5"/>` +
        `<text class="bl" x="${x + 8}" y="${y + 18}">${esc(b.name)}</text>` +
        `<text class="bv" x="${x + 8}" y="${y + 35}">${esc(what)}</text>` +
        // polish r2 (2026-12-18): "heating (warm-up)" ran out of the card; say "warm-up", and squeeze anything still too long
        `<text class="bv" x="${x + 8}" y="${y + 51}"${fit(`${fmt(b.elec.totalKW)} kW · ${cardMode(b.ahu.mode)}`, w - 14)}>${esc(`${fmt(b.elec.totalKW)} kW · ${cardMode(b.ahu.mode)}`)}</text></a>`;
    });
    // the plant and its machines
    const units = [].concat(
      campus.plant.heatpumps.map((u, i) => [u, h.plant.hp.units[i]]),
      campus.plant.boilers.map((u, i) => [u, h.plant.boilers.units[i]]),
      campus.plant.chillers.map((u, i) => [u, h.plant.chillers.units[i]]));
    let chips = '';
    const cols = 4, cw = 36, ch = 22;
    units.forEach(([u, r], i) => {
      const x = plant.x + 6 + (i % cols) * (cw + 3), y = plant.y + 24 + Math.floor(i / cols) * (ch + 4);
      const on = r && !r.off && r.outputKW > 0;
      const col = u.kind === 'chiller' ? '--s1' : u.kind === 'boiler' ? '--s2' : '--s7';
      const tip = on ? `${u.id}: ${u.kind === 'chiller' ? Cq(r.outputKW) : Pq(r.outputKW)}` : `${u.id}: off`;
      chips += `<a href="${hrefOf(KIND_SCREEN[u.kind], screenParams('unit=' + encodeURIComponent(u.id)))}" aria-label="${esc(tip)}"><title>${esc(tip)}</title>` +
        `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="3" style="fill:var(${on ? col : '--surface'});stroke:var(${col});stroke-width:1.5"/>` +
        `<text class="bv" x="${x + cw / 2}" y="${y + 15}" text-anchor="middle" style="fill:var(${on ? '--on-' + col.slice(2) : '--ink2'});font-size:10px">${esc(u.id)}</text></a>`;
    });
    const plantBox = `<rect x="${plant.x}" y="${plant.y}" width="${plant.w}" height="${plant.h}" rx="8" style="fill:var(--surface);stroke:var(--ink2);stroke-width:1.5"/>` +
      `<text class="bl" x="${plant.x + 8}" y="${plant.y + 16}">Central plant</text>` + chips;
    // the well field: a grid of bores under the lawn
    const wf = { x: 262, y: 222, n: 6, m: 3, gap: 20 };
    let bores = '';
    for (let i = 0; i < wf.n; i++) for (let j = 0; j < wf.m; j++) bores += `<circle cx="${wf.x + i * wf.gap}" cy="${wf.y + j * wf.gap}" r="4" style="fill:var(--s6);opacity:${h.groundKW > 0 ? 0.9 : 0.35}"/>`;
    const well = `<a href="${hrefOf('ground')}"><rect x="${wf.x - 14}" y="${wf.y - 14}" width="${wf.n * wf.gap + 8}" height="${wf.m * wf.gap + 8}" rx="6" style="fill:var(--s6);fill-opacity:.08;stroke:var(--s6)"/>${bores}` +
      `<text class="bv" x="${wf.x + wf.n * wf.gap + 2}" y="${wf.y + 4}">Well field</text>` +
      `<text class="bv" x="${wf.x + wf.n * wf.gap + 2}" y="${wf.y + 20}">${Pq(h.groundKW)} out</text>` +
      `<text class="bv" x="${wf.x + wf.n * wf.gap + 2}" y="${wf.y + 36}">water ${Tq(h.groundC)}</text></a>` +
      `<path class="pipe" d="M${pc[0]} ${plant.y + plant.h} L${pc[0]} ${wf.y - 14}" style="stroke:var(--s6);stroke-width:${h.groundKW > 0 ? 4 : 1.5}"/>`;
    const legend = `<text class="bv" x="8" y="${H - 6}">Red pipes: hot water, blue: chilled water, width = load. Click a building, a machine or the well field.</text>`;
    document.getElementById('site').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Site map of the made-up campus">${pipes}${well}${plantBox}${boxes}${legend}</svg>`;
  }

  // ---------- tiles ----------
  const open = { key: null };
  function drawTiles(h) {
    const heat = C.sumB(h, 'heatKW'), cool = C.sumB(h, 'coolKW'), m = h.meter, t = CFG.tariff;
    const hpShare = h.plant.heatMet > 0 ? h.plant.hp.outputKW / h.plant.heatMet : NaN;
    const items = [
      { key: 'oat', label: 'Outdoor air', value: Tq(h.oatC), sub: `wet bulb ${Tq(h.wx.twb)}`,
        math: { eq: [['dry bulb', `${Tq(h.oatC, 1)} = ${X.qOther('T', h.oatC, 1)}`], ['override', state.hold ? `held at ${X.q('T', fromF(state.holdF), [0, 1])}` : state.shiftF ? `every hour shifted ${state.shiftF > 0 ? '+' : ''}${X.q('dT', state.shiftF / 1.8, [0, 1])}` : 'none']],
          plain: 'The made-up weather year (engine/weather.js). The override keeps the moisture and recomputes wet bulb, dew point and humidity.' } },
      { key: 'heat', label: 'Heating load', value: Pq(heat), sub: X.qOther('P', heat),
        math: { eq: h.buildings.map((b) => [esc(b.name), `${fmt(b.r.heatKW)} kW`]).concat([['sum', IP ? `${fmt(heat)} kW × 3.412 = ${Pq(heat)}` : `${fmt(heat)} kW`]]),
          plain: 'What the heating coils of every building must add this hour: the sum is the hot-water loop load.' } },
      { key: 'cool', label: 'Cooling load', value: Cq(cool), sub: X.qOther('cool', cool, [1, 0]),
        math: { eq: h.buildings.map((b) => [esc(b.name), `${fmt(b.r.coolKW)} kW (latent ${fmt(b.r.coolLatKW)})`]).concat([['sum', IP ? `${fmt(cool)} kW ÷ 3.517 = ${Cq(cool)}` : `${fmt(cool)} kW`]]),
          plain: 'What the cooling coils must remove, sensible plus latent: the chilled-water loop load.' } },
      { key: 'hp', label: 'Heat pumps carry', value: Number.isFinite(hpShare) ? `${fmt(100 * hpShare)} %` : '–', sub: 'of the heat made',
        math: { eq: [['heat pumps', `${fmt(h.plant.hp.outputKW)} kW (from the ground ${fmt(h.groundKW)} kW + compressors ${fmt(h.plant.hp.inputKW.elec)} kW)`], ['boilers', `${fmt(h.plant.boilers.outputKW)} kW`], ['unmet', `${fmt(h.plant.heatUnmet)} kW`]],
          plain: 'Heat pumps on the ground loop lead; boilers make whatever they cannot.' } },
      { key: 'kw', label: 'Campus electric', value: `${fmt(m.elecKW)} kW`, sub: h.plant.shedKW > 0 ? `${fmt(h.plant.shedKW)} kW shed by the demand limit` : undefined,
        math: { eq: Object.entries(m.elecParts).map(([k, v]) => [k, `${fmt(v, 1)} kW`]).concat([['meter', `${fmt(m.elecKW, 1)} kW`]]), plain: 'The campus main meter is the sum of every electric load this hour.' } },
      { key: 'gas', label: 'Gas', value: `${fmt(m.therms, 1)} therms/h`, sub: `${fmt(m.gasKW)} kW of fuel`,
        math: { eq: [['boiler fuel', `${fmt(m.gasKW)} kW ÷ 29.31 = ${fmt(m.therms, 2)} therms/h`]], plain: 'Fuel in (higher heating value), not heat out: the difference is the boilers\u2019 losses.' } },
      { key: 'co2', label: 'CO₂', value: `${co2q(m.co2Lb)}/h`,
        math: { eq: [['electric', `${fmt(m.elecKW)} kWh × ${t.co2LbPerKWh} lb/kWh`], ['gas', `${fmt(m.therms, 2)} therms × ${t.co2LbPerTherm} lb/therm`]], plain: 'Made-up grid and gas factors from src/config.js.' } },
      { key: 'cost', label: 'Cost this hour', value: `$${fmt(m.cost, 2)}`,
        math: { eq: [['electric', `${fmt(m.elecKW)} kWh × $${t.elecPerKWh}`], ['gas', `${fmt(m.therms, 2)} therms × $${t.gasPerTherm}`]], plain: 'Energy charges only; demand and ratchet are on the Electric meters screen.' } },
    ];
    window.UI.tiles(document.getElementById('tiles'), items, document.getElementById('math'), open);
  }

  function balanceLines(heat, hp, bo, unH, cool, ch, unC, elec, parts) {
    const pct = (a, b) => (Math.abs(a - b) / Math.max(1, Math.abs(a)) * 100);
    const r1 = pct(heat, hp + bo + unH), r2 = pct(cool, ch + unC), r3 = pct(elec, parts);
    return { ok: Math.max(r1, r2, r3) < 1, html:
      `<div>Heat: buildings ${fmt(heat)} = heat pumps ${fmt(hp)} + boilers ${fmt(bo)} + unmet ${fmt(unH)} (off by ${r1.toFixed(4)} %)</div>` +
      `<div>Cooling: buildings ${fmt(cool)} = chillers ${fmt(ch)} + unmet ${fmt(unC)} (off by ${r2.toFixed(4)} %)</div>` +
      `<div>Electric: meter ${fmt(elec)} = sum of the end uses ${fmt(parts)} (off by ${r3.toFixed(4)} %)</div>` };
  }
  function drawBalanceHour(h) {
    const parts = Object.values(h.meter.elecParts).reduce((s, v) => s + v, 0);
    const b = balanceLines(C.sumB(h, 'heatKW'), h.plant.hp.outputKW, h.plant.boilers.outputKW, h.plant.heatUnmet,
      C.sumB(h, 'coolKW'), h.plant.chillers.outputKW, h.plant.coolUnmet, h.meter.elecKW, parts);
    const el = document.getElementById('balance-hour');
    el.className = 'balance' + (b.ok ? '' : ' bad');
    el.innerHTML = `<b>Energy balance this hour (kW) ${b.ok ? '✓ closes' : '✗ does not close'}</b>` + b.html;
    document.body.dataset.residPct = String(C.residFrac(h) * 100);
  }

  // ---------- tables ----------
  function drawTables(h) {
    let s = '<tr><th>Building</th><th>Air handler</th><th class="n">Outdoor air</th><th class="n">Airflow</th><th class="n">Room</th><th class="n">Heating</th><th class="n">Cooling</th><th class="n">Lights + plugs</th><th class="n">Fans</th><th class="n">Electric</th></tr>';
    for (const b of h.buildings) {
      s += `<tr><td><a href="${hrefOf('buildings', `bldg=${encodeURIComponent(b.id)}&${screenParams()}`)}">${esc(b.name)}</a></td><td>${badge(b.ahu.mode)}${esc(b.ahu.mode)}${b.ahu.erv ? ', heat recovery' : ''}</td>` +
        `<td class="n">${fmt(100 * b.ahu.oaFrac)} %</td><td class="n">${X.q('air', b.ahu.airflowM3s, [0, 2])}</td><td class="n">${Tq(b.r.tZoneC, 1)}</td>` +
        `<td class="n">${b.r.heatKW > 0 ? Pq(b.r.heatKW) : '–'}</td><td class="n">${b.r.coolKW > 0 ? Cq(b.r.coolKW) : '–'}</td>` +
        `<td class="n">${fmt(b.elec.lightsKW + b.elec.plugsKW)} kW</td><td class="n">${fmt(b.elec.fanKW, 1)} kW</td><td class="n">${fmt(b.elec.totalKW)} kW</td></tr>`;
    }
    document.getElementById('bldg-table').innerHTML = s;

    const rows = [].concat(
      campus.plant.heatpumps.map((u, i) => [u, h.plant.hp.units[i]]),
      campus.plant.boilers.map((u, i) => [u, h.plant.boilers.units[i]]),
      campus.plant.chillers.map((u, i) => [u, h.plant.chillers.units[i]]));
    s = '<tr><th>Unit</th><th>Kind</th><th class="n">Makes</th><th class="n">Uses</th><th class="n">Efficiency</th><th class="n">Leaving water</th><th>Note</th></tr>';
    for (const [u, r] of rows) {
      const on = r && !r.off && r.outputKW > 0;
      const kind = u.kind === 'heatpump' ? 'Heat pump (ground source)' : u.kind === 'boiler' ? 'Condensing boiler' : 'Chiller';
      const makes = !on ? 'off' : u.kind === 'chiller' ? Cq(r.outputKW) : Pq(r.outputKW);
      const uses = !on ? '–' : r.fuel === 'gas' ? `${fmt(U.therms(r.inputKW), 2)} therms/h` : `${fmt(r.inputKW)} kW`;
      const eff = !on ? '–' : r.fuel === 'gas' ? `${fmt(100 * r.efficiency, 1)} %` : u.kind === 'chiller' && r.kwPerTon ? X.q('kwPerTon', r.kwPerTon / 3.516853, [2, 3]) : `COP ${fmt(r.efficiency, 2)}`;
      const note = on && r.notes && r.notes.length ? r.notes[0] : u.real ? '' : 'Stand-in until the engine lands.';
      s += `<tr class="${on ? '' : 'off'}"><td><a href="${hrefOf(KIND_SCREEN[u.kind], screenParams('unit=' + encodeURIComponent(u.id)))}">${esc(u.id)}</a></td><td>${kind}</td>` +
        `<td class="n">${makes}</td><td class="n">${uses}</td><td class="n">${eff}</td><td class="n">${on ? Tq(r.leavingWaterC, 1) : '–'}</td><td>${esc(note)}</td></tr>`;
    }
    document.getElementById('plant-table').innerHTML = s;

    const gpm = (kgs) => X.q('flow', kgs, [0, 1]), T1 = (c) => Tq(c, 1);
    s = '<tr><th>Loop</th><th class="n">Load</th><th class="n">Supply wanted</th><th class="n">Plant makes</th><th class="n">Return</th><th class="n">Flow</th><th class="n">Pump</th></tr>';
    s += `<tr><td>Hot water</td><td class="n">${Pq(h.hw.loadKW)}</td><td class="n">${T1(h.hw.supplyC)}</td><td class="n">${T1(h.hw.plantSupplyC)}</td><td class="n">${T1(h.hw.returnC)}</td><td class="n">${gpm(h.hw.flowKgS)}</td><td class="n">${fmt(h.hw.pumpKW, 1)} kW</td></tr>`;
    s += `<tr><td>Chilled water</td><td class="n">${Cq(h.chw.loadKW)}</td><td class="n">${T1(h.chw.supplyC)}</td><td class="n">${T1(h.chw.plantSupplyC)}</td><td class="n">${T1(h.chw.returnC)}</td><td class="n">${gpm(h.chw.flowKgS)}</td><td class="n">${fmt(h.chw.pumpKW, 1)} kW</td></tr>`;
    s += `<tr><td><a href="${hrefOf('ground')}">Ground loop</a></td><td class="n">${Pq(h.groundKW)} out of the ground</td><td class="n">–</td><td class="n">${T1(h.groundC)} to the heat pumps</td><td class="n">–</td><td class="n">–</td><td class="n">–</td></tr>`;
    s += `<tr><td>Condenser water</td><td class="n">${Pq(h.plant.rejectKW)} to the towers</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">${fmt(h.plant.cwPumpKW, 1)} kW + fans ${fmt(h.plant.towerKW, 1)} kW</td></tr>`;
    document.getElementById('loop-table').innerHTML = s;
  }

  // ---------- the day ----------
  const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
  function drawDay() {
    const hs = dayRun.hours;
    const hpCompressor = hs.map((h) => P(Math.max(0, h.plant.hp.outputKW - h.groundKW)));
    Plot.stack(document.getElementById('plant-day'), {
      title: 'Plant output by machine', note: ` ${Ps}; cooling shown below zero`, yUnit: Ps, labels: HOURS,
      parts: [
        { name: 'From the well field (heat pumps)', color: '--s6', data: hs.map((h) => P(h.groundKW)) },
        { name: 'Heat pump compressors', color: '--s7', data: hpCompressor },
        { name: 'Boilers', color: '--s2', data: hs.map((h) => P(h.plant.boilers.outputKW)) },
        { name: 'Unmet heat', color: '--s8', data: hs.map((h) => P(h.plant.heatUnmet)) },
        { name: 'Chillers', color: '--s1', data: hs.map((h) => -P(h.plant.chillers.outputKW)) },
        { name: 'Unmet cooling', color: '--s5', data: hs.map((h) => -P(h.plant.coolUnmet)) },
      ],
      onHover: (i) => `${i}:00 · heat pumps ${fmt(P(hs[i].plant.hp.outputKW))}, boilers ${fmt(P(hs[i].plant.boilers.outputKW))}, chillers ${Cq(hs[i].plant.chillers.outputKW)}, unmet ${Pq(hs[i].plant.heatUnmet + hs[i].plant.coolUnmet)}`,
    });
    const parts = [['lights', 'Lights', '--s4'], ['plugs', 'Plug loads', '--s3'], ['fans', 'Fans', '--s5'], ['heatpumps', 'Heat pumps', '--s7'],
      ['chillers', 'Chillers', '--s1'], ['towers', 'Tower fans', '--s6'], ['pumps', 'Pumps', '--s2']];
    Plot.stack(document.getElementById('elec-day'), {
      title: 'Campus electric meter by end use', note: ' kW', yUnit: 'kW', labels: HOURS,
      parts: parts.map(([k, n, c]) => ({ name: n, color: c, data: hs.map((h) => h.meter.elecParts[k]) })),
      onHover: (i) => `${i}:00 · ${fmt(hs[i].meter.elecKW)} kW: ` + parts.map(([k, n]) => `${n.toLowerCase()} ${fmt(hs[i].meter.elecParts[k])}`).join(', '),
    });
    const t = dayRun.totals;
    window.UI.tiles(document.getElementById('day-tiles'), [
      { key: 'd-kwh', label: 'Electricity, day', value: `${fmt(t.elecKWh)} kWh`, math: { eq: [['sum of 24 hours', `${fmt(t.elecKWh)} kWh`]], plain: 'Each hour\u2019s kW for one hour.' } },
      { key: 'd-dem', label: 'Peak hour', value: `${fmt(t.demandKW)} kW`, sub: `at ${t.demandHour % 24}:00`, math: { eq: [['highest hourly kW', `${fmt(t.demandKW)} kW`]], plain: 'Hourly average; a 15-minute demand window is on the Electric meters screen.' } },
      { key: 'd-gas', label: 'Gas, day', value: `${fmt(t.therms, 1)} therms`, math: { eq: [['boiler fuel', `${fmt(t.gasKWh)} kWh ÷ 29.31`]], plain: 'Fuel burned by the boilers.' } },
      { key: 'd-co2', label: 'CO₂, day', value: co2q(t.co2Lb), math: { eq: [['sum', `${fmt(t.co2Lb)} lb`]], plain: 'Electric and gas factors from src/config.js.' } },
      { key: 'd-bill', label: 'Energy bill, day', value: `$${fmt(t.cost)}`, math: { eq: [['sum', `$${fmt(t.cost, 2)}`]], plain: 'Energy charges only.' } },
      { key: 'd-unmet', label: 'Unmet, day', value: X.q('kbtu', t.unmetHeatKWh + t.unmetCoolKWh), sub: `heat ${fmt(t.unmetHeatKWh)} kWh · cool ${fmt(t.unmetCoolKWh)} kWh`,
        math: { eq: [['heat', `${fmt(t.unmetHeatKWh, 1)} kWh`], ['cooling', `${fmt(t.unmetCoolKWh, 1)} kWh`]], plain: 'Load the plant could not make: rooms drift from setpoint those hours.' } },
    ], null, { key: null });
    drawDayLines();
  }
  function drawDayLines() {
    const hs = dayRun.hours;
    Plot.line(document.getElementById('temps-day'), {
      title: 'Temperatures through the day', note: ' ' + Ts, yUnit: Ts, x: hs.map((_, i) => i), mark: hour,
      xTicks: [0, 6, 12, 18, 23].map((v) => ({ v, label: v + ':00' })),
      series: [
        { name: 'Outdoor air', color: '--s4', data: hs.map((h) => tv(h.oatC)) },
        { name: 'Hot water supply', color: '--s8', data: hs.map((h) => tv(h.hw.supplyC)) },
        { name: 'Hot water return', color: '--s8', data: hs.map((h) => tv(h.hw.returnC)), dash: true },
        { name: 'Chilled water supply', color: '--s1', data: hs.map((h) => tv(h.chw.supplyC)) },
        { name: 'Chilled water return', color: '--s1', data: hs.map((h) => tv(h.chw.returnC)), dash: true },
        { name: 'Ground loop to heat pumps', color: '--s6', data: hs.map((h) => tv(h.groundC)) },
      ],
      onHover: (i) => `${i}:00 · outdoor ${Tq(hs[i].oatC)}, hot water ${fmt(tv(hs[i].hw.supplyC))}/${Tq(hs[i].hw.returnC)}, chilled ${fmt(tv(hs[i].chw.supplyC))}/${Tq(hs[i].chw.returnC)}`,
    });
  }

  // status badge beside the AHU mode words (graphics from an earlier project of ours; polish 2026-12-18)
  function badge(mode) {
    const m = String(mode);
    const f = /warm-up/.test(m) ? 'warmup' : /^off|setback|standby/.test(m) ? 'off' : /economizer/.test(m) ? 'econ' : /cool|dehum/.test(m) ? 'cool' : /heat/.test(m) ? 'heat' : 'vent';
    return `<img class="badge" src="img/status/mode-${f}.svg" alt="" width="16" height="16">`;
  }
  // ---------- the year ----------
  function drawYear() {
    const Y = yearSum, t = Y.totals;
    const heatX = [], heatY = [], coolX = [], coolY = [];
    Y.oatC.forEach((o, i) => {
      if (Y.heatKW[i] > 0) { heatX.push(tv(o)); heatY.push(P(Y.heatKW[i])); }
      if (Y.coolKW[i] > 0) { coolX.push(tv(o)); coolY.push(-P(Y.coolKW[i])); }
    });
    const lines = [], vlines = [];
    const lh = Y.lineHeat, lc = Y.lineCool;
    document.getElementById('year-status').innerHTML = yearFull
      ? 'Full chain: every hour through the real air handlers, loops, plant and meters' + (tookS !== null ? ' (took ' + tookS + ' s).' : '.')
      : 'Quick estimate: air handlers simplified to fan power from airflow, no reheat.';
    document.body.dataset.yearFull = yearFull ? '1' : '0';
    const xs = heatX.concat(coolX), xlo = Math.min(...xs), xhi = Math.max(...xs);
    if (lh) {
      const x2 = Math.min(xhi, tv(lh.zeroAtC)), C = (x) => X.back('T', x);
      lines.push({ x1: xlo, y1: P(lh.slope * C(xlo) + lh.icpt), x2, y2: P(lh.slope * C(x2) + lh.icpt), color: '--s8' });
      vlines.push({ x: tv(lh.zeroAtC), color: '--s8', label: `balance point ${Tq(lh.zeroAtC)}` });
    }
    if (lc) {
      const x1 = Math.max(xlo, tv(lc.zeroAtC)), C = (x) => X.back('T', x);
      lines.push({ x1, y1: -P(lc.slope * C(x1) + lc.icpt), x2: xhi, y2: -P(lc.slope * C(xhi) + lc.icpt), color: '--s1' });
    }
    Plot.scatter(document.getElementById('year-scatter'), {
      title: 'Campus thermal load, every hour of the year', note: ` ${Ps} (cooling below zero)`, xUnit: Ts, yUnit: Ps,
      series: [{ name: 'Heating hours', color: '--s8', x: heatX, y: heatY }, { name: 'Cooling hours', color: '--s1', x: coolX, y: coolY }],
      lines, vlines,
    });
    window.UI.tiles(document.getElementById('year-tiles'), [
      { key: 'y-heat', label: 'Heating, year', value: X.q('energy', t.heatKWh), sub: `heat pumps ${fmt(100 * t.hpKWh / Math.max(1, t.hpKWh + t.boilerKWh))} %`,
        math: { eq: [['heat pumps', `${fmt(t.hpKWh / 1000)} MWh (${fmt(t.groundKWh / 1000)} MWh from the ground)`], ['boilers', `${fmt(t.boilerKWh / 1000)} MWh`], ['unmet', `${fmt(t.unmetHeatKWh)} kWh`]], plain: 'Heat delivered to the hot-water loop over the year.' } },
      { key: 'y-cool', label: 'Cooling, year', value: IP ? `${fmt(tons(t.coolKWh))} ton-h` : `${fmt(t.coolKWh / 1000)} MWh`, math: { eq: [['chillers', `${fmt(t.chillerKWh / 1000)} MWh`], ['unmet', `${fmt(t.unmetCoolKWh)} kWh`]], plain: 'Heat removed from the chilled-water loop over the year.' } },
      { key: 'y-elec', label: 'Electricity, year', value: `${fmt(t.elecKWh / 1000)} MWh`, math: { eq: Object.entries(t.elecParts).map(([k, v]) => [k, `${fmt(v / 1000)} MWh`]), plain: 'The campus main meter over 8,760 hours.' } },
      { key: 'y-dem', label: 'Peak hour, year', value: `${fmt(t.demandKW)} kW`, sub: (() => { const d = Wx.dateOf(Math.floor(t.demandHour / 24) + 1); return `${MON[d.month - 1]} ${d.day}, ${t.demandHour % 24}:00`; })(),
        math: { eq: [['highest hourly kW', `${fmt(t.demandKW)} kW`]], plain: 'When the campus draws the most power in the year.' } },
      { key: 'y-gas', label: 'Gas, year', value: `${fmt(t.therms)} therms`, math: { eq: [['boiler fuel', `${fmt(t.gasKWh / 1000)} MWh ÷ 29.31 kWh/therm`]], plain: 'Fuel the boilers burned.' } },
      { key: 'y-co2', label: 'CO₂, year', value: co2t(t.co2Lb), math: { eq: [['sum', `${fmt(t.co2Lb)} lb`]], plain: 'Made-up factors from src/config.js.' } },
      { key: 'y-bill', label: 'Energy bill, year', value: `$${fmt(t.cost)}`, math: { eq: [['electric + gas', `$${fmt(t.cost)}`]], plain: 'Energy charges only, at the made-up tariff.' } },
    ], null, { key: null });
    const parts = Object.values(t.elecParts).reduce((s, v) => s + v, 0);
    const b = balanceLines(t.heatKWh, t.hpKWh, t.boilerKWh, t.unmetHeatKWh, t.coolKWh, t.chillerKWh, t.unmetCoolKWh, t.elecKWh, parts);
    const el = document.getElementById('balance-year');
    el.className = 'balance' + (b.ok && t.maxResidFrac < 0.01 ? '' : ' bad');
    el.innerHTML = `<b>Energy balance over the year (kWh) ${b.ok ? '✓ closes' : '✗ does not close'}; worst single hour off by ${(100 * t.maxResidFrac).toExponential(1)} %</b>` + b.html;
    document.body.dataset.yearResidPct = String(100 * t.maxResidFrac);
    document.getElementById('adapters').textContent = 'Still standing in (no module for them yet): ' + campus.adapters.join('; ') +
      '. Each is a small, named formula at the top of src/engine/campus.js. Buildings, air handlers, controls, heat pumps, boilers and chillers are the real engines.';
  }

  // ---------- player ----------
  const slider = document.getElementById('hour');
  slider.addEventListener('input', () => { hour = +slider.value; stop(); drawHour(); writeURL(); });
  let playing = null;
  const btn = document.getElementById('play');
  function stop() { if (playing) { clearInterval(playing); playing = null; btn.textContent = '▶ Play'; } }
  btn.addEventListener('click', () => {
    if (playing) return stop();
    if (hour >= 23) hour = 0;
    btn.textContent = '❚❚ Pause';
    playing = setInterval(() => { hour += 1; drawHour(); writeURL(); if (hour >= 23) stop(); }, 700);
  });
  window.addEventListener('resize', () => { if (dayRun) { drawDay(); } });

  recompute();
})();
