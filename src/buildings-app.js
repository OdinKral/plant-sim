/* buildings-app.js: the Buildings screen. Campus buildings from src/config.js, physics from engine/loads.js.
 * Shows the reader's units (units.js: IP MBH, tons, cfm, °F, ft², or SI); the math keeps SI where the engine works in SI.
 * The sliders stay written and stored in IP (the building spec is IP); ui.js shows them in the reader's units (kind:). */
(function () {
  'use strict';
  const CFG = window.CampusConfig, E = window.Engine, L = E.loads, Wx = E.weather, U = E.contract.U;
  const { fmt, esc } = window.UI;
  const KEY = 'campus-buildings-params';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const F = U.F, f1 = (v) => fmt(v, 1);
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  const X = window.Units, IP = X.mode() === 'IP';
  const P = (kw) => X.v('P', kw), Ps = X.sym('P'), Pq = (kw) => X.q('P', kw), tv = (c) => X.v('T', c), Ts = X.sym('T');
  const T1 = (c) => X.q('T', c, 1);
  const m2 = (ft2) => ft2 / 10.76391; // the building spec keeps floor area in ft²; units.js area takes m²
  const ua = (w) => (IP ? `${fmt(U.btuh(w / 1000) / 1.8)} Btu/h·°F` : `${fmt(w)} W/K`); // W/K
  const uv = (ipU) => (IP ? String(ipU) : fmt(ipU * 5.678263, 2)); // the spec's U is IP; SI shows W/m²·K
  const perA = (kw, ft2, d) => (IP ? `${fmt(U.btuh(kw) / ft2, d)} Btu/h per ft²` : `${fmt(kw * 1000 / m2(ft2), d ? d - 1 : 0)} W/m²`);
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
      { id: 'ft2', label: 'Floor area', min: 5000, max: 200000, step: 1000, value: b.ft2, unit: 'ft²', kind: 'area' },
      { id: 'stories', label: 'Stories', min: 1, max: 12, step: 1, value: b.stories },
      { group: 'Envelope' },
      { id: 'wwr', label: 'Window share of wall', min: 0, max: 90, step: 1, value: Math.round(b.wwr * 100), unit: '%' },
      { id: 'winU', label: 'Window U', min: 0.15, max: 1.1, step: 0.01, value: b.winU, digits: 2, unit: 'Btu/h·ft²·°F', kind: 'uval' },
      { id: 'shgc', label: 'Window solar gain (SHGC)', min: 0.1, max: 0.8, step: 0.01, value: b.shgc, digits: 2 },
      { id: 'wallU', label: 'Wall U', min: 0.02, max: 0.4, step: 0.002, value: b.wallU, digits: 3, unit: 'Btu/h·ft²·°F', kind: 'uval', hint: 'R-value = 1 / U.' },
      { id: 'roofU', label: 'Roof U', min: 0.015, max: 0.3, step: 0.001, value: b.roofU, digits: 3, unit: 'Btu/h·ft²·°F', kind: 'uval' },
      { id: 'ach', label: 'Infiltration', min: 0, max: 1.5, step: 0.05, value: b.ach, digits: 2, unit: 'air changes/h' },
      { id: 'massKJ', label: 'Thermal mass', min: 60, max: 400, step: 10, value: b.massKJ, unit: 'kJ/m²·K', hint: '80 very light, 110 light, 165 medium, 260 heavy, 370 very heavy (ISO 13790).' },
      { group: 'Air and setpoints' },
      { id: 'heatF', label: 'Heating setpoint', min: 60, max: 75, step: 0.5, value: +F(b.heatC).toFixed(1), digits: 1, unit: '°F', kind: 'T' },
      { id: 'coolF', label: 'Cooling setpoint', min: 70, max: 82, step: 0.5, value: +F(b.coolC).toFixed(1), digits: 1, unit: '°F', kind: 'T' },
      { id: 'setback', label: 'Night and weekend setback', type: 'check', value: b.setback },
      { id: 'economizer', label: 'Economizer (free cooling)', type: 'check', value: b.economizer },
      { id: 'erv', label: 'Heat recovery on outdoor air', type: 'check', value: b.erv },
      { id: 'ervS', label: 'Heat recovery effectiveness', min: 0, max: 90, step: 1, value: Math.round(b.ervS * 100), unit: '%' },
      { id: 'dcv', label: 'Demand-controlled ventilation', type: 'check', value: b.dcv, hint: 'Outdoor air for people follows the head count instead of the design count.' },
      { group: 'The day to look at' },
      { id: 'doy', label: 'Day of the year', min: 1, max: 365, step: 1, value: 105, fmt: (d) => { const x = Wx.dateOf(d); return `${MON[x.month - 1]} ${x.day}`; } },
      { id: 'hold', label: 'Hold the outdoor air steady', type: 'check', value: false },
      { id: 'holdF', label: 'Held at', min: -20, max: 100, step: 1, value: 50, unit: '°F', kind: 'T' },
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
    const ft2 = b.ft2, dTK = b.heatC - CFG.design.heating.tdb;
    const pplCfm = b.rpCfm * d.people, areaCfm = b.raCfm * ft2;
    const volFt3 = U.ft2(d.Af) * b.stories * b.ftPerStory, volM3 = d.Af * b.stories * b.ftPerStory * 0.3048;
    const rc = E.contract.RHO_AIR_STD * E.contract.CP_AIR * 1000; // J/m³·K
    const hk = pk.heat, ck = pk.cool, cs = pk.coolSens;
    const hp = hand.parts, ckr = ck.components;
    const sumP = (vals, tot) => vals.map(([k, v]) => `${k} ${fmt(P(v))}`).join(' + ') + ` = ${Pq(tot)}`;
    const coolPerA = IP ? `${fmt(ft2 / U.tons(ck.coolKW))} ft²/ton` : `${fmt(ck.coolKW * 1000 / m2(ft2))} W/m²`;
    return [
      { key: 'heat', label: 'Design heating load', value: Pq(hk.heatKW), sub: `${X.qOther('P', hk.heatKW)} · ${perA(hk.heatKW, ft2, 1)}`,
        math: { title: 'Design heating load = UA × ΔT, path by path', eq: [
          ['ΔT', `${T1(b.heatC)} inside − (${T1(CFG.design.heating.tdb)} design) = ${X.q('dT', dTK, 1)}`],
          ['windows', `U ${uv(b.winU)} × ${X.q('area', d.win)} = ${ua(hp.windows)}`],
          ['walls', `U ${uv(b.wallU)} × ${X.q('area', d.opaque)} = ${ua(hp.walls)}`],
          ['roof', `U ${uv(b.roofU)} × ${X.q('area', d.roof)} = ${ua(hp.roof)}`],
          ['infiltration', IP ? `1.08 × ${f1(b.ach)} ACH × ${fmt(volFt3)} ft³ / 60 = ${ua(hp.infiltration)}`
            : `ρc<sub>p</sub> ${fmt(rc)} J/m³·K × ${f1(b.ach)} ACH × ${fmt(volM3)} m³ / 3600 = ${ua(hp.infiltration)}`],
          ['outdoor air', `${IP ? '1.08' : `ρc<sub>p</sub> ${fmt(rc)} J/m³·K`} × ${X.q('air', d.oaM3s, [0, 2])}${b.erv ? ` × (1 − ${fmt(b.ervS * 100)} % recovered)` : ''} = ${ua(hp.ventilation)}`],
          ['total', `${ua(hand.UA)} × ${X.q('dT', dTK, 1)} = ${X.q('btuh', hand.kW)} (hand) · ${X.q('btuh', hk.heatKW)} (hourly model)`]],
          plain: 'The ASHRAE heating convention: the coldest design hour, no sun and no credit for people or lights, outdoor air at the occupied rate. ' +
            `Here the biggest path is ${Object.entries(hp).sort((a, c) => c[1] - a[1])[0][0]}. Morning warm-up after a night setback can ask for more than this (the top dots on the load-line chart): real designs add a pick-up allowance or start earlier.` } },
      { key: 'cool', label: 'Design cooling load', value: X.q('cool', ck.coolKW, [1, 0]), sub: `${fmt(P(ck.coolSensKW))} ${Ps} sensible + ${fmt(P(ck.coolLatKW))} latent · ${coolPerA}`,
        math: { title: 'Design cooling load at the peak hour', eq: [
          ['peak hour', `${String(ck.hour).padStart(2, '0')}:00 on the cooling design day, ${T1(ck.tOutC)} outside`],
          ['sensible', sumP(Object.entries(ckr), ck.coolSensKW)],
          ['latent', sumP([['people', ck.latentComponents.people], ['infiltration', ck.latentComponents.infiltration], ['outdoor air', ck.latentComponents.ventilation]], ck.coolLatKW)],
          [IP ? 'tons' : 'total', IP ? `(${fmt(P(ck.coolSensKW))} + ${fmt(P(ck.coolLatKW))}) MBH / 12 = ${f1(U.tons(ck.coolKW))} tons` : `${Pq(ck.coolSensKW)} + ${Pq(ck.coolLatKW)} = ${X.q('cool', ck.coolKW)}`],
          ['largest sensible hour', `${String(cs.hour).padStart(2, '0')}:00, ${Pq(cs.coolSensKW)}`]],
          plain: 'The design day repeated until the building\'s mass settles (periodic steady state), schedules of a weekday. The sun and people come in partly through the mass, so the peak lags the hottest hour.' } },
      { key: 'bal', label: 'Balance point', value: T1(bp.tC), sub: line ? `load line reaches zero near ${T1(line.zeroAtC)}` : '',
        math: { title: 'Balance point = T<sub>set</sub> − gains / UA', eq: [
          ['gains', `people ${fmt(d.people * b.peopleSensW / 1000, 1)} + lights ${fmt(b.lightsWft2 * ft2 / 1000, 1)} + plugs ${fmt(b.plugWft2 * ft2 / 1000, 1)} = ${fmt(bp.gainsW / 1000, 1)} kW (full occupancy, no sun)`],
          ['UA', `${fmt(bp.UA / 1000, 2)} kW/K (envelope + infiltration + outdoor air)`],
          ['T<sub>bal</sub>', `${f1(b.heatC)} °C − ${fmt(bp.gainsW / 1000, 1)} / ${fmt(bp.UA / 1000, 2)} = ${f1(bp.tC)} °C${IP ? ` = ${T1(bp.tC)}` : ''}`]],
          plain: 'Above this outdoor temperature a full building heats itself. Real hours drift from it: sun lowers it, empty hours and morning warm-up raise it, which is why the load line reaches zero elsewhere.' } },
      { key: 'annualHeat', label: 'Heating over the year', value: X.q('eui', heatMWh * 1000 / m2(ft2), 1), sub: `${fmt(heatMWh)} MWh = ${fmt(U.therms(heatMWh * 1000))} therms of heat`,
        math: { eq: [['sum', `Σ hourly heating = ${fmt(heatMWh, 1)} MWh`], IP ? ['per ft²', `${fmt(heatMWh, 1)} MWh × 3,412 kBtu/MWh / ${fmt(ft2)} ft² = ${fmt(heatMWh * 3412.142 / ft2, 1)} kBtu/ft²`]
            : ['per m²', `${fmt(heatMWh, 1)} MWh × 1,000 kWh/MWh / ${X.q('area', m2(ft2))} = ${X.q('eui', heatMWh * 1000 / m2(ft2), 1)}`],
          ['hours', `${fmt(hrs.filter((h) => h.heatKW > 0).length)} hours with heating`]],
          plain: 'Heat delivered by the coils, before any boiler or heat-pump efficiency. Divide by a boiler\'s efficiency for gas, by a heat pump\'s COP for electricity.' } },
      { key: 'annualCool', label: 'Cooling over the year', value: IP ? `${fmt(U.tons(coolKWh))} ton-hours` : `${fmt(coolKWh / 1000)} MWh`,
        sub: `${IP ? `${fmt(coolKWh / 1000)} MWh` : `${fmt(U.tons(coolKWh))} ton-hours`} · ${fmt(hrs.filter((h) => h.coolKW > 0).length)} hours`,
        math: { eq: [['sum', `Σ hourly cooling (sensible + latent) = ${fmt(coolKWh)} kWh`], ['ton-hours', `${fmt(coolKWh)} kWh / 3.517 = ${fmt(U.tons(coolKWh))} ton-hours`],
          ['free cooling', `economizer took ${fmt(hrs.reduce((s, h) => s + h.econKW, 0) / 1000)} MWh off the coil`]],
          plain: 'What a chiller would have to remove. At 0.6 kW/ton that is about ' + fmt(U.tons(coolKWh) * 0.6 / 1000) + ' MWh of electricity.' } },
      { key: 'oa', label: 'Outdoor air (62.1)', value: X.q('air', d.oaM3s, [0, 2]), sub: b.fullOA ? '100 % outdoor air' : `${fmt(U.cfm(d.oaM3s) / U.cfm(d.airM3s) * 100)} % of design airflow`,
        math: { title: 'Outdoor air = R<sub>p</sub>·people + R<sub>a</sub>·area', eq: IP ? [
          ['people', `${b.rpCfm} cfm × ${fmt(d.people)} people = ${fmt(pplCfm)} cfm`], ['area', `${b.raCfm} cfm/ft² × ${fmt(ft2)} ft² = ${fmt(areaCfm)} cfm`],
          ['62.1 sum', `${fmt(pplCfm + areaCfm)} cfm`], ...(b.fullOA ? [['lab', `${b.achOcc} air changes × ${fmt(volFt3)} ft³ / 60 = ${fmt(U.cfm(d.airM3s))} cfm, all outdoor air`]] : []),
          ['type note', esc(b.note)]] : [ // SI: 62.1's L/s per person and L/s·m² (the spec's cfm rates converted)
          ['people', `${fmt(b.rpCfm * 0.4719474, 1)} L/s × ${fmt(d.people)} people = ${fmt(pplCfm * 0.4719474)} L/s`], ['area', `${fmt(b.raCfm * 5.08, 2)} L/s·m² × ${X.q('area', m2(ft2))} = ${fmt(areaCfm * 0.4719474)} L/s`],
          ['62.1 sum', `${fmt((pplCfm + areaCfm) * 0.4719474)} L/s`], ...(b.fullOA ? [['lab', `${b.achOcc} air changes × ${fmt(volM3)} m³ / 3600 = ${X.q('air', d.airM3s, 2)}, all outdoor air`]] : []),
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
      return `${labels[i]}:00 · ${T1(h.tOutC)} out, room ${T1(h.tZoneC)} · ` + PARTS.map(([k, n]) => `${n.toLowerCase()} ${fmt(P(h.components[k]))}`).join(', ') +
        ` · coils: ${h.heatKW > 0 ? 'heat ' + fmt(P(h.heatKW)) : 'cool ' + fmt(P(h.coolSensKW))} ${Ps}${h.coolLatKW > 0 ? ` + ${fmt(P(h.coolLatKW))} latent` : ''}${h.economizer ? ' (economizer on)' : ''}`;
    };
    const dt = Wx.dateOf(state.doy);
    window.Plot.stack(document.getElementById('day'), { title: 'Heat in and out, hour by hour', note: `${MON[dt.month - 1]} ${dt.day}${state.hold ? `, outdoor air held at ${X.q('T', U.C(state.holdF), [0, 1])}` : ''} · ${Ps}`,
      labels, yUnit: Ps, parts: PARTS.map(([k, name, color]) => ({ name, color, data: day.map((h) => P(h.components[k])) })),
      net: { name: 'Coils (+ cool, − heat)', color: '--ink', data: day.map((h) => P(h.coolSensKW - h.heatKW)) }, onHover: read });
    window.Plot.line(document.getElementById('daytemps'), { title: 'Temperatures that day', x, height: 160, yUnit: Ts,
      xTicks: x.filter((v) => v % 3 === 0).map((v) => ({ v, label: labels[v] + ':00' })),
      series: [{ name: 'Outdoor air', color: '--s2', data: day.map((h) => tv(h.tOutC)) }, { name: 'Room', color: '--s1', data: day.map((h) => tv(h.tZoneC)) },
        { name: 'Building mass', color: '--s7', data: day.map((h) => tv(h.tMassC)), dash: true }], onHover: read });
  }

  function designCharts(pk) {
    document.getElementById('design-note').innerHTML = `Cooling: ${T1(CFG.design.cooling.tdb)} peak, clear sky, a weekday, repeated until the building settles. ` +
      `Heating: ${T1(CFG.design.heating.tdb)} all day, no sun and no internal heat, occupied air. Both invented for ${esc(CFG.town.name)} (see Weather).`;
    const day = pk.coolHours, labels = day.map((_, i) => String(i).padStart(2, '0'));
    window.Plot.stack(document.getElementById('design'), { title: 'Cooling design day', note: `${Ps} (latent shown as its own bar)`, labels, yUnit: Ps,
      parts: PARTS.map(([k, name, color]) => ({ name, color, data: day.map((h) => P(h.components[k])) })).concat([{ name: 'Latent (moisture)', color: '--s8', data: day.map((h) => P(h.coolLatKW)) }]),
      net: { name: 'Coils, sensible (+ cool)', color: '--ink', data: day.map((h) => P(h.coolSensKW - h.heatKW)) },
      onHover: (i) => `${labels[i]}:00 · ${T1(day[i].tOutC)} · cooling ${fmt(P(day[i].coolSensKW))} sensible + ${fmt(P(day[i].coolLatKW))} latent ${Ps} = ${X.q('cool', day[i].coolKW, [1, 0])}` });
  }

  function scatter(r, bp, line) {
    const hrs = r.hours, xs = [], heat = [], cool = [];
    for (let i = 0; i < hrs.length; i += 2) { const h = hrs[i]; xs.push(tv(h.tOutC)); heat.push(h.heatKW > 0 ? P(h.heatKW) : NaN); cool.push(h.coolKW > 0 ? -P(h.coolKW) : NaN); }
    const lines = [];
    if (line) { const a = -20, z = line.zeroAtC; lines.push({ x1: tv(a), y1: P(line.icpt + line.slope * a), x2: tv(z), y2: 0, color: '--ink', dash: true }); }
    window.Plot.scatter(document.getElementById('scatter'), { title: 'Every other hour of the year', note: `heating above zero, cooling below · ${Ps}`, xUnit: Ts, yUnit: Ps,
      series: [{ name: 'Heating', color: '--s2', x: xs, y: heat }, { name: 'Cooling', color: '--s1', x: xs, y: cool }], lines,
      vlines: [{ x: tv(bp.tC), color: '--s7', label: `balance ${T1(bp.tC)}` }] });
    const days = [], dh = [], dc = [], Es = X.sym('energy');
    for (let d = 0; d < 365; d++) { days.push(d); let a = 0, c = 0; for (let k = 0; k < 24; k++) { a += hrs[d * 24 + k].heatKW; c += hrs[d * 24 + k].coolKW; } dh.push(X.v('energy', a)); dc.push(X.v('energy', c)); }
    window.Plot.line(document.getElementById('yearline'), { title: 'Each day of the year', note: `heat and cooling the coils deliver, ${Es} per day`, x: days, height: 170, yUnit: `${Es}/day`, zero: true,
      xTicks: MON.map((m, k) => ({ v: Wx.dayOfYear(k + 1, 15) - 1, label: m })), mark: state.doy - 1,
      series: [{ name: 'Heating', color: '--s2', data: dh }, { name: 'Cooling', color: '--s1', data: dc }],
      onHover: (i) => { const x = Wx.dateOf(i + 1); return `${MON[x.month - 1]} ${x.day}: heating ${fmt(dh[i], 2)}, cooling ${fmt(dc[i], 2)} ${Es}`; } });
  }

  // one plain comfort line (engine/kpi.js, the BOPTEST discomfort score for this one building over the year), 2026-12-18
  function comfortLine(r) {
    const K = E.kpi, box = document.getElementById('comfort');
    if (!K || !box) return;
    const c = K.discomfortOf(r.hours);
    const band = `${fmt(tv(K.BAND.occ[0]), 1)}–${T1(K.BAND.occ[1])} while people are in`;
    box.textContent = c.hoursOut === 0
      ? `Comfort over the year: every hour inside the comfort band (${band}). Discomfort score 0 K·h (BOPTEST tdis).`
      : `Comfort over the year: ${fmt(c.hoursOut)} hours outside the comfort band (${band}), ` +
        `${fmt(c.tdis, 1)} K·h${IP ? ` = ${fmt(c.tdis * 1.8, 1)} °F·h` : ''} (BOPTEST tdis; ${fmt(c.coldKh, 1)} too cold, ${fmt(c.hotKh, 1)} too warm). ` +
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
    document.getElementById('lead').firstChild.textContent = `${b.name}: a made-up ${L.TYPES[b.type].label.toLowerCase()}, ${X.q('area', m2(b.ft2))} on ${b.stories} ${b.stories > 1 ? 'stories' : 'story'}, in ${CFG.town.name} (invented). ` +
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
