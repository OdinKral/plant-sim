/* buildings-app.js: the Buildings screen. Campus buildings from src/config.js, physics from engine/loads.js.
 * Shows IP (MBH, tons, cfm, °F, ft²); the math keeps SI where the engine works in SI. */
(function () {
  'use strict';
  const CFG = window.CampusConfig, E = window.Engine, L = E.loads, Wx = E.weather, U = E.contract.U;
  const { fmt, esc } = window.UI;
  const KEY = 'campus-buildings-params';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const F = U.F, f1 = (v) => fmt(v, 1), mbh = (kw) => U.mbh(kw);
  const PARTS = [
    ['conduction', 'Walls, roof, windows', '--s7'], ['infiltration', 'Infiltration', '--s5'], ['ventilation', 'Outdoor air', '--s1'],
    ['solar', 'Sun through glass', '--s4'], ['people', 'People', '--s2'], ['lights', 'Lights', '--s6'], ['equipment', 'Plug loads', '--s3'],
    ['storage', 'Mass gives back (+) / soaks up (−)', '--line'],
  ];

  const campus = L.campus();
  let saved = {};
  try { if (!/[?&]reset/.test(location.search)) saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { saved = {}; }
  // ?bldg=ID&doy=N (the Campus screen links here with the building and day it shows; integration 2026-12-18)
  const q = new URLSearchParams(location.search);
  if (q.get('bldg') && campus.some((c) => c.id === q.get('bldg')) && saved.bldg !== q.get('bldg')) saved = { bldg: q.get('bldg') };
  if (+q.get('doy') >= 1 && +q.get('doy') <= 365) saved.doy = Math.round(+q.get('doy'));
  let state = {};
  const open = { key: 'heat' };
  const year = Wx.year();
  const heatDay = Wx.designDay('heating'), coolDay = Wx.designDay('cooling');

  // The sliders, filled from the picked building's spec (IP), so a slider shows what the building has.
  function controlSpec(b) {
    return [
      { group: 'Building' },
      { id: 'bldg', label: 'Which building', type: 'select', value: b.id, options: campus.map((c) => [c.id, `${c.name} (${L.TYPES[c.type].label.toLowerCase()})`]) },
      { id: 'ft2', label: 'Floor area', min: 5000, max: 200000, step: 1000, value: b.ft2, unit: 'ft²' },
      { id: 'stories', label: 'Stories', min: 1, max: 12, step: 1, value: b.stories },
      { group: 'Envelope' },
      { id: 'wwr', label: 'Window share of wall', min: 0, max: 90, step: 1, value: Math.round(b.wwr * 100), unit: '%' },
      { id: 'winU', label: 'Window U', min: 0.15, max: 1.1, step: 0.01, value: b.winU, digits: 2, unit: 'Btu/h·ft²·°F' },
      { id: 'shgc', label: 'Window solar gain (SHGC)', min: 0.1, max: 0.8, step: 0.01, value: b.shgc, digits: 2 },
      { id: 'wallU', label: 'Wall U', min: 0.02, max: 0.4, step: 0.002, value: b.wallU, digits: 3, unit: 'Btu/h·ft²·°F', hint: 'R-value = 1 / U.' },
      { id: 'roofU', label: 'Roof U', min: 0.015, max: 0.3, step: 0.001, value: b.roofU, digits: 3, unit: 'Btu/h·ft²·°F' },
      { id: 'ach', label: 'Infiltration', min: 0, max: 1.5, step: 0.05, value: b.ach, digits: 2, unit: 'air changes/h' },
      { id: 'massKJ', label: 'Thermal mass', min: 60, max: 400, step: 10, value: b.massKJ, unit: 'kJ/m²·K', hint: '80 very light, 110 light, 165 medium, 260 heavy, 370 very heavy (ISO 13790).' },
      { group: 'Air and setpoints' },
      { id: 'heatF', label: 'Heating setpoint', min: 60, max: 75, step: 0.5, value: +F(b.heatC).toFixed(1), digits: 1, unit: '°F' },
      { id: 'coolF', label: 'Cooling setpoint', min: 70, max: 82, step: 0.5, value: +F(b.coolC).toFixed(1), digits: 1, unit: '°F' },
      { id: 'setback', label: 'Night and weekend setback', type: 'check', value: b.setback },
      { id: 'economizer', label: 'Economizer (free cooling)', type: 'check', value: b.economizer },
      { id: 'erv', label: 'Heat recovery on outdoor air', type: 'check', value: b.erv },
      { id: 'ervS', label: 'Heat recovery effectiveness', min: 0, max: 90, step: 1, value: Math.round(b.ervS * 100), unit: '%' },
      { id: 'dcv', label: 'Demand-controlled ventilation', type: 'check', value: b.dcv, hint: 'Outdoor air for people follows the head count instead of the design count.' },
      { group: 'The day to look at' },
      { id: 'doy', label: 'Day of the year', min: 1, max: 365, step: 1, value: 105, fmt: (d) => { const x = Wx.dateOf(d); return `${MON[x.month - 1]} ${x.day}`; } },
      { id: 'hold', label: 'Hold the outdoor air steady', type: 'check', value: false },
      { id: 'holdF', label: 'Held at', min: -20, max: 100, step: 1, value: 50, unit: '°F' },
    ];
  }

  function spec() { // building spec from the sliders (IP -> engine units)
    const base = campus.find((c) => c.id === state.bldg) || campus[0];
    return Object.assign({}, base, {
      ft2: state.ft2, stories: state.stories, wwr: state.wwr / 100, winU: state.winU, shgc: state.shgc, wallU: state.wallU, roofU: state.roofU,
      ach: state.ach, massKJ: state.massKJ, heatC: U.C(state.heatF), coolC: U.C(state.coolF), setback: !!state.setback,
      economizer: !!state.economizer, erv: !!state.erv, ervS: state.ervS / 100, dcv: !!state.dcv,
    });
  }

  function pickBuilding(id, keepSaved) {
    const b = campus.find((c) => c.id === id) || campus[0];
    const keep = { doy: state.doy, hold: state.hold, holdF: state.holdF };
    state = { bldg: b.id };
    const sp = controlSpec(b);
    for (const c of sp) if (c.id) state[c.id] = c.value;
    if (keepSaved && saved.bldg === b.id) Object.assign(state, saved);
    for (const k in keep) if (keep[k] !== undefined) state[k] = keep[k];
    window.UI.controls(document.getElementById('controls'), sp, state, onChange);
  }
  function onChange(st, id) {
    if (id === 'bldg') pickBuilding(st.bldg, false);
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private window */ }
    schedule();
  }
  let lastRun = null;
  let pending = 0;
  function schedule() { cancelAnimationFrame(pending); pending = requestAnimationFrame(render); }

  function weatherForRun() {
    if (!state.hold) return year;
    const y = year.slice(), s = (state.doy - 1) * 24, t = U.C(state.holdF);
    for (let h = s; h < s + 24; h++) y[h] = Object.assign({}, y[h], { tdb: t, w: Math.min(y[h].w, E.psychro.satW(t, y[h].p) * 0.95) });
    return y;
  }

  function tilesFor(b, d, r, pk, hand, bp, line) {
    const hrs = r.hours, heatMWh = hrs.reduce((s, h) => s + h.heatKW, 0) / 1000, coolKWh = hrs.reduce((s, h) => s + h.coolKW, 0);
    const ft2 = b.ft2, dTF = (b.heatC - CFG.design.heating.tdb) * 1.8;
    const pplCfm = b.rpCfm * d.people, areaCfm = b.raCfm * ft2;
    const ua = (w) => fmt(U.btuh(w / 1000) / 1.8); // W/K -> Btu/h·°F
    const hk = pk.heat, ck = pk.cool, cs = pk.coolSens;
    const hp = hand.parts, ckr = ck.components;
    return [
      { key: 'heat', label: 'Design heating load', value: `${fmt(mbh(hk.heatKW))} MBH`, sub: `${fmt(hk.heatKW)} kW · ${f1(U.btuh(hk.heatKW) / ft2)} Btu/h per ft²`,
        math: { title: 'Design heating load = UA × ΔT, path by path', eq: [
          ['ΔT', `${f1(F(b.heatC))} °F inside − (${f1(F(CFG.design.heating.tdb))} °F design) = ${f1(dTF)} °F`],
          ['windows', `U ${b.winU} × ${fmt(U.ft2(d.win))} ft² = ${ua(hp.windows)} Btu/h·°F`],
          ['walls', `U ${b.wallU} × ${fmt(U.ft2(d.opaque))} ft² = ${ua(hp.walls)} Btu/h·°F`],
          ['roof', `U ${b.roofU} × ${fmt(U.ft2(d.roof))} ft² = ${ua(hp.roof)} Btu/h·°F`],
          ['infiltration', `1.08 × ${f1(b.ach)} ACH × ${fmt(U.ft2(d.Af) * b.stories * b.ftPerStory)} ft³ / 60 = ${ua(hp.infiltration)} Btu/h·°F`],
          ['outdoor air', `1.08 × ${fmt(U.cfm(d.oaM3s))} cfm${b.erv ? ` × (1 − ${fmt(b.ervS * 100)} % recovered)` : ''} = ${ua(hp.ventilation)} Btu/h·°F`],
          ['total', `${ua(hand.UA)} Btu/h·°F × ${f1(dTF)} °F = ${fmt(U.btuh(hand.kW))} Btu/h (hand) · ${fmt(U.btuh(hk.heatKW))} Btu/h (hourly model)`]],
          plain: 'The ASHRAE heating convention: the coldest design hour, no sun and no credit for people or lights, outdoor air at the occupied rate. ' +
            `Here the biggest path is ${Object.entries(hp).sort((a, c) => c[1] - a[1])[0][0]}. Morning warm-up after a night setback can ask for more than this (the top dots on the load-line chart): real designs add a pick-up allowance or start earlier.` } },
      { key: 'cool', label: 'Design cooling load', value: `${f1(U.tons(ck.coolKW))} tons`, sub: `${fmt(mbh(ck.coolSensKW))} MBH sensible + ${fmt(mbh(ck.coolLatKW))} latent · ${fmt(ft2 / U.tons(ck.coolKW))} ft²/ton`,
        math: { title: 'Design cooling load at the peak hour', eq: [
          ['peak hour', `${String(ck.hour).padStart(2, '0')}:00 on the cooling design day, ${f1(F(ck.tOutC))} °F outside`],
          ['sensible', Object.entries(ckr).map(([k, v]) => `${k} ${fmt(mbh(v))}`).join(' + ') + ` = ${fmt(mbh(ck.coolSensKW))} MBH`],
          ['latent', `people ${fmt(mbh(ck.latentComponents.people))} + infiltration ${fmt(mbh(ck.latentComponents.infiltration))} + outdoor air ${fmt(mbh(ck.latentComponents.ventilation))} = ${fmt(mbh(ck.coolLatKW))} MBH`],
          ['tons', `(${fmt(mbh(ck.coolSensKW))} + ${fmt(mbh(ck.coolLatKW))}) MBH / 12 = ${f1(U.tons(ck.coolKW))} tons`],
          ['largest sensible hour', `${String(cs.hour).padStart(2, '0')}:00, ${fmt(mbh(cs.coolSensKW))} MBH`]],
          plain: 'The design day repeated until the building\'s mass settles (periodic steady state), schedules of a weekday. The sun and people come in partly through the mass, so the peak lags the hottest hour.' } },
      { key: 'bal', label: 'Balance point', value: `${f1(F(bp.tC))} °F`, sub: line ? `load line reaches zero near ${f1(F(line.zeroAtC))} °F` : '',
        math: { title: 'Balance point = T<sub>set</sub> − gains / UA', eq: [
          ['gains', `people ${fmt(d.people * b.peopleSensW / 1000, 1)} + lights ${fmt(b.lightsWft2 * ft2 / 1000, 1)} + plugs ${fmt(b.plugWft2 * ft2 / 1000, 1)} = ${fmt(bp.gainsW / 1000, 1)} kW (full occupancy, no sun)`],
          ['UA', `${fmt(bp.UA / 1000, 2)} kW/K (envelope + infiltration + outdoor air)`],
          ['T<sub>bal</sub>', `${f1(b.heatC)} °C − ${fmt(bp.gainsW / 1000, 1)} / ${fmt(bp.UA / 1000, 2)} = ${f1(bp.tC)} °C = ${f1(F(bp.tC))} °F`]],
          plain: 'Above this outdoor temperature a full building heats itself. Real hours drift from it: sun lowers it, empty hours and morning warm-up raise it, which is why the load line reaches zero elsewhere.' } },
      { key: 'annualHeat', label: 'Heating over the year', value: `${fmt(heatMWh * 3412.142 / ft2, 1)} kBtu/ft²`, sub: `${fmt(heatMWh)} MWh = ${fmt(U.therms(heatMWh * 1000))} therms of heat`,
        math: { eq: [['sum', `Σ hourly heating = ${fmt(heatMWh, 1)} MWh`], ['per ft²', `${fmt(heatMWh, 1)} MWh × 3,412 kBtu/MWh / ${fmt(ft2)} ft² = ${fmt(heatMWh * 3412.142 / ft2, 1)} kBtu/ft²`],
          ['hours', `${fmt(hrs.filter((h) => h.heatKW > 0).length)} hours with heating`]],
          plain: 'Heat delivered by the coils, before any boiler or heat-pump efficiency. Divide by a boiler\'s efficiency for gas, by a heat pump\'s COP for electricity.' } },
      { key: 'annualCool', label: 'Cooling over the year', value: `${fmt(U.tons(coolKWh))} ton-hours`, sub: `${fmt(coolKWh / 1000)} MWh · ${fmt(hrs.filter((h) => h.coolKW > 0).length)} hours`,
        math: { eq: [['sum', `Σ hourly cooling (sensible + latent) = ${fmt(coolKWh)} kWh`], ['ton-hours', `${fmt(coolKWh)} kWh / 3.517 = ${fmt(U.tons(coolKWh))} ton-hours`],
          ['free cooling', `economizer took ${fmt(hrs.reduce((s, h) => s + h.econKW, 0) / 1000)} MWh off the coil`]],
          plain: 'What a chiller would have to remove. At 0.6 kW/ton that is about ' + fmt(U.tons(coolKWh) * 0.6 / 1000) + ' MWh of electricity.' } },
      { key: 'oa', label: 'Outdoor air (62.1)', value: `${fmt(U.cfm(d.oaM3s))} cfm`, sub: b.fullOA ? '100 % outdoor air' : `${fmt(U.cfm(d.oaM3s) / U.cfm(d.airM3s) * 100)} % of design airflow`,
        math: { title: 'Outdoor air = R<sub>p</sub>·people + R<sub>a</sub>·area', eq: [
          ['people', `${b.rpCfm} cfm × ${fmt(d.people)} people = ${fmt(pplCfm)} cfm`], ['area', `${b.raCfm} cfm/ft² × ${fmt(ft2)} ft² = ${fmt(areaCfm)} cfm`],
          ['62.1 sum', `${fmt(pplCfm + areaCfm)} cfm`], ...(b.fullOA ? [['lab', `${b.achOcc} air changes × ${fmt(U.ft2(d.Af) * b.stories * b.ftPerStory)} ft³ / 60 = ${fmt(U.cfm(d.airM3s))} cfm, all outdoor air`]] : []),
          ['type note', esc(b.note)]],
          plain: 'Fresh air for the people and to dilute what the building itself gives off. In a cold climate it is often the biggest heating load, which is why heat recovery and demand control pay.' } },
      { key: 'tau', label: 'Time constant', value: `${fmt(d.tauH)} h`, sub: `mass ${b.massKJ} kJ/m²·K`,
        math: { eq: [['formula', 'τ = C<sub>m</sub> / (UA envelope + infiltration)'], ['values', `${fmt(d.Cm / 1e6)} MJ/K / ${fmt((d.H_op + d.H_win + d.H_inf) / 1000, 2)} kW/K = ${fmt(d.tauH)} h`]],
          plain: 'How long the building takes to drift most of the way to the outdoor temperature with the heat off. Heavy buildings ride through a cold night; light ones need warm-up.' } },
    ];
  }

  function dayCharts(r) {
    const s = (state.doy - 1) * 24, day = r.hours.slice(s, s + 24);
    const labels = day.map((h, i) => String(i).padStart(2, '0'));
    const x = day.map((_, i) => i);
    const read = (i) => {
      const h = day[i];
      return `${labels[i]}:00 · ${f1(F(h.tOutC))} °F out, room ${f1(F(h.tZoneC))} °F · ` + PARTS.map(([k, n]) => `${n.toLowerCase()} ${fmt(mbh(h.components[k]))}`).join(', ') +
        ` · coils: ${h.heatKW > 0 ? 'heat ' + fmt(mbh(h.heatKW)) : 'cool ' + fmt(mbh(h.coolSensKW))} MBH${h.coolLatKW > 0 ? ` + ${fmt(mbh(h.coolLatKW))} latent` : ''}${h.economizer ? ' (economizer on)' : ''}`;
    };
    const dt = Wx.dateOf(state.doy);
    window.Plot.stack(document.getElementById('day'), { title: 'Heat in and out, hour by hour', note: `${MON[dt.month - 1]} ${dt.day}${state.hold ? `, outdoor air held at ${state.holdF} °F` : ''} · MBH`,
      labels, yUnit: 'MBH', parts: PARTS.map(([k, name, color]) => ({ name, color, data: day.map((h) => mbh(h.components[k])) })),
      net: { name: 'Coils (+ cool, − heat)', color: '--ink', data: day.map((h) => mbh(h.coolSensKW - h.heatKW)) }, onHover: read });
    window.Plot.line(document.getElementById('daytemps'), { title: 'Temperatures that day', x, height: 160, yUnit: '°F',
      xTicks: x.filter((v) => v % 3 === 0).map((v) => ({ v, label: labels[v] + ':00' })),
      series: [{ name: 'Outdoor air', color: '--s2', data: day.map((h) => F(h.tOutC)) }, { name: 'Room', color: '--s1', data: day.map((h) => F(h.tZoneC)) },
        { name: 'Building mass', color: '--s7', data: day.map((h) => F(h.tMassC)), dash: true }], onHover: read });
  }

  function designCharts(pk) {
    document.getElementById('design-note').innerHTML = `Cooling: ${f1(F(CFG.design.cooling.tdb))} °F peak, clear sky, a weekday, repeated until the building settles. ` +
      `Heating: ${f1(F(CFG.design.heating.tdb))} °F all day, no sun and no internal heat, occupied air. Both invented for ${esc(CFG.town.name)} (see Weather).`;
    const day = pk.coolHours, labels = day.map((_, i) => String(i).padStart(2, '0'));
    window.Plot.stack(document.getElementById('design'), { title: 'Cooling design day', note: 'MBH (latent shown as its own bar)', labels, yUnit: 'MBH',
      parts: PARTS.map(([k, name, color]) => ({ name, color, data: day.map((h) => mbh(h.components[k])) })).concat([{ name: 'Latent (moisture)', color: '--s8', data: day.map((h) => mbh(h.coolLatKW)) }]),
      net: { name: 'Coils, sensible (+ cool)', color: '--ink', data: day.map((h) => mbh(h.coolSensKW - h.heatKW)) },
      onHover: (i) => `${labels[i]}:00 · ${f1(F(day[i].tOutC))} °F · cooling ${fmt(mbh(day[i].coolSensKW))} sensible + ${fmt(mbh(day[i].coolLatKW))} latent MBH = ${f1(U.tons(day[i].coolKW))} tons` });
  }

  function scatter(r, bp, line) {
    const hrs = r.hours, xs = [], heat = [], cool = [];
    for (let i = 0; i < hrs.length; i += 2) { const h = hrs[i]; xs.push(F(h.tOutC)); heat.push(h.heatKW > 0 ? mbh(h.heatKW) : NaN); cool.push(h.coolKW > 0 ? -mbh(h.coolKW) : NaN); }
    const lines = [];
    if (line) { const a = -20, z = line.zeroAtC; lines.push({ x1: F(a), y1: mbh(line.icpt + line.slope * a), x2: F(z), y2: 0, color: '--ink', dash: true }); }
    window.Plot.scatter(document.getElementById('scatter'), { title: 'Every other hour of the year', note: 'heating above zero, cooling below · MBH', xUnit: '°F', yUnit: 'MBH',
      series: [{ name: 'Heating', color: '--s2', x: xs, y: heat }, { name: 'Cooling', color: '--s1', x: xs, y: cool }], lines,
      vlines: [{ x: F(bp.tC), color: '--s7', label: `balance ${f1(F(bp.tC))} °F` }] });
    const days = [], dh = [], dc = [];
    for (let d = 0; d < 365; d++) { days.push(d); let a = 0, c = 0; for (let k = 0; k < 24; k++) { a += hrs[d * 24 + k].heatKW; c += hrs[d * 24 + k].coolKW; } dh.push(U.btuh(a) / 1e6); dc.push(U.btuh(c) / 1e6); }
    window.Plot.line(document.getElementById('yearline'), { title: 'Each day of the year', note: 'heat and cooling the coils deliver, MMBtu per day', x: days, height: 170, yUnit: 'MMBtu/day', zero: true,
      xTicks: MON.map((m, k) => ({ v: Wx.dayOfYear(k + 1, 15) - 1, label: m })), mark: state.doy - 1,
      series: [{ name: 'Heating', color: '--s2', data: dh }, { name: 'Cooling', color: '--s1', data: dc }],
      onHover: (i) => { const x = Wx.dateOf(i + 1); return `${MON[x.month - 1]} ${x.day}: heating ${fmt(dh[i], 2)}, cooling ${fmt(dc[i], 2)} MMBtu`; } });
  }

  // one plain comfort line (engine/kpi.js, the BOPTEST discomfort score for this one building over the year), 2026-12-18
  function comfortLine(r) {
    const K = E.kpi, box = document.getElementById('comfort');
    if (!K || !box) return;
    const c = K.discomfortOf(r.hours), lo = F(K.BAND.occ[0]), hi = F(K.BAND.occ[1]);
    const band = `${f1(lo)}–${f1(hi)} °F while people are in`;
    box.textContent = c.hoursOut === 0
      ? `Comfort over the year: every hour inside the comfort band (${band}). Discomfort score 0 K·h (BOPTEST tdis).`
      : `Comfort over the year: ${fmt(c.hoursOut)} hours outside the comfort band (${band}), ` +
        `${fmt(c.tdis, 1)} K·h = ${fmt(c.tdis * 1.8, 1)} °F·h (BOPTEST tdis; ${fmt(c.coldKh, 1)} too cold, ${fmt(c.hotKh, 1)} too warm). ` +
        'The heating and cooling setpoints on the left set where the room sits.';
    document.body.dataset.tdis = c.tdis.toFixed(2);
  }

  function render() {
    const b = spec();
    const r = L.run(b, weatherForRun());
    const d = r.derived;
    const pk = L.designPeaks(b, heatDay, coolDay);
    const hand = L.handHeatingKW(b, CFG.design.heating.tdb);
    const bp = L.balancePoint(b);
    const line = L.loadLine(r.hours.filter((h) => h.occupied));
    lastRun = { building: b, result: r, peaks: pk };
    document.getElementById('lead').firstChild.textContent = `${b.name}: a made-up ${L.TYPES[b.type].label.toLowerCase()}, ${fmt(b.ft2)} ft² on ${b.stories} ${b.stories > 1 ? 'stories' : 'story'}, in ${CFG.town.name} (invented). ` +
      'Change its walls, windows, air and schedules: a whole year re-runs hour by hour, and every number opens to show its formula, the values that went in, and what it means. ';
    window.UI.tiles(document.getElementById('tiles'), tilesFor(b, d, r, pk, hand, bp, line), document.getElementById('math'), open);
    comfortLine(r);
    dayCharts(r);
    designCharts(pk);
    scatter(r, bp, line);
    document.body.dataset.ready = '1';
    document.body.dataset.heatKw = pk.heat.heatKW.toFixed(2);
    document.body.dataset.handKw = hand.kW.toFixed(2);
  }

  pickBuilding(saved.bldg || campus[0].id, true);
  render();
  Export.screen({ id: 'buildings', opts: () => lastRun, extra: [{ label: 'Export design days CSV', title: 'Download the cooling and heating design days (24 hours) as a CSV file' }] });
})();
