/* weather-app.js: the Weather screen. Reads src/config.js through engine/weather.js; shows IP, keeps SI in the math. */
(function () {
  'use strict';
  const CFG = window.CampusConfig, E = window.Engine, P = E.psychro, Wx = E.weather, U = E.contract.U;
  const { fmt, esc } = window.UI;
  const KEY = 'campus-weather-params';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const F = U.F, f1 = (v) => fmt(v, 1);
  // Units (polish r4 2026-12-19): every number in a unit goes through units.js, so the shell's IP/SI switch reaches it.
  // The sliders stay written and stored in IP (°F); ui.js shows them in the reader's units (kind:).
  const X = window.Units, IP = X.mode() === 'IP';
  const T1 = (c) => X.q('T', c, 1), tv = (c) => X.v('T', c), Ts = X.sym('T');
  const gr = (w) => X.v('grains', w), Gs = X.sym('grains'), sun = (wm2) => X.v('solar', wm2), Ss = X.sym('solar');
  const wind = (ms) => X.v('wind', ms), Ws = X.sym('wind');

  let state = {};
  try { if (!/[?&]reset/.test(location.search)) state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
  const spec = [
    { group: 'Pick an hour' },
    { id: 'doy', label: 'Day of the year', min: 1, max: 365, step: 1, value: 21, fmt: (d) => dateText(d) },
    { id: 'hod', label: 'Hour', min: 0, max: 23, step: 1, value: 15, fmt: (h) => String(h).padStart(2, '0') + ':00' },
    { group: 'Shape the weather (the made-up year)' },
    { id: 'meanF', label: 'Year-round average', min: 30, max: 60, step: 0.5, value: +F(CFG.weather.meanC).toFixed(1), unit: '°F', digits: 1, kind: 'T' },
    { id: 'seasonF', label: 'Winter-to-summer swing (±)', min: 10, max: 40, step: 0.5, value: +(CFG.weather.seasonAmpC * 1.8).toFixed(1), unit: '°F', digits: 1, kind: 'dT' },
    { id: 'wanderF', label: 'Weather systems swing', min: 0, max: 20, step: 0.5, value: +(CFG.weather.wanderC * 1.8).toFixed(1), unit: '°F', digits: 1, kind: 'dT',
      hint: 'How far a few-day cold snap or warm spell strays from normal (one standard deviation, autumn level; winter swings more).' },
    { id: 'seed', label: 'Which year (seed)', min: 1, max: 50, step: 1, value: CFG.weather.seed },
  ];
  let view = state.view || 'day';
  let year = null, yearKey = '';
  const open = { key: 'oat' }, yopen = { key: null };

  function dateText(doy) { const d = Wx.dateOf(doy); return `${MON[d.month - 1]} ${d.day}`; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, state, { view }))); } catch (e) { /* private window */ } }

  function getYear() {
    const key = [state.meanF, state.seasonF, state.wanderF, state.seed].join('|');
    if (key !== yearKey) {
      year = Wx.year({ meanC: U.C(state.meanF), seasonAmpC: state.seasonF / 1.8, wanderC: state.wanderF / 1.8, seed: state.seed });
      yearKey = key;
    }
    return year;
  }

  function hourTiles(r) {
    const p = r.p, ws = P.satW(r.twb, p), tF = F(r.tdb);
    const hIP = 0.240 * tF + r.w * (1061 + 0.444 * tF);
    const pw = P.pwFromW(r.w, p), pws = P.satPa(r.tdb);
    return [
      { key: 'oat', label: 'Outdoor air (dry bulb)', value: T1(r.tdb), sub: X.qOther('T', r.tdb, 1),
        math: { eq: [['model', 'average + season + day-night swing + weather systems + noise'], ['this hour', `${f1(r.tdb)} °C = ${f1(tF)} °F`],
          ['°F', `°F = °C × 1.8 + 32 = ${f1(r.tdb)} × 1.8 + 32 = ${f1(tF)}`]],
          plain: 'What an ordinary thermometer in the shade reads. It drives every conduction, infiltration and ventilation load.' } },
      { key: 'rh', label: 'Relative humidity', value: `${fmt(r.rh * 100)} %`,
        math: { eq: [['formula', 'RH = p<sub>w</sub> / p<sub>ws</sub>(t)'], ['values', `${fmt(pw)} Pa / ${fmt(pws)} Pa = ${fmt(r.rh * 100, 1)} %`],
          ['p<sub>ws</sub>', 'Hyland–Wexler, ASHRAE ch. 1 Eq. ' + (r.tdb >= 0 ? '6 (over water)' : '5 (over ice)')]],
          plain: 'How full the air is of water compared with how much it could hold at this temperature. Warm the same air and RH falls, though no water left.' } },
      { key: 'twb', label: 'Wet bulb', value: T1(r.twb), sub: X.qOther('T', r.twb, 1),
        math: { eq: [['formula', r.twb >= 0 ? 'W = ((2501 − 2.326 t*)·W<sub>s</sub>* − 1.006 (t − t*)) / (2501 + 1.86 t − 4.186 t*)' : 'W = ((2830 − 0.24 t*)·W<sub>s</sub>* − 1.006 (t − t*)) / (2830 + 1.86 t − 2.1 t*)'],
          ['solve for t*', `t = ${f1(r.tdb)} °C, W = ${r.w.toFixed(5)} → t* = ${r.twb.toFixed(2)} °C (W<sub>s</sub>* = ${ws.toFixed(5)})`],
          ['source', 'ASHRAE ch. 1 Eq. ' + (r.twb >= 0 ? '33' : '35') + ', solved by bisection']],
          plain: 'The temperature a wet wick reaches as its water evaporates into this air. It is the floor for an evaporative cooler or a cooling tower.' } },
      { key: 'tdp', label: 'Dew point', value: T1(r.tdp), sub: X.qOther('T', r.tdp, 1),
        math: { eq: [['formula', 'p<sub>ws</sub>(t<sub>dp</sub>) = p<sub>w</sub>'], ['values', `p<sub>w</sub> = ${fmt(pw)} Pa → t<sub>dp</sub> = ${r.tdp.toFixed(2)} °C`]],
          plain: 'Cool this air to here and water starts to condense. A cooling coil colder than this dehumidifies; a window colder than the room air\'s dew point fogs.' } },
      { key: 'w', label: 'Humidity ratio', value: X.q('grains', r.w, [0, 2]), sub: X.qOther('grains', r.w, [0, 2]),
        math: { eq: [['formula', 'W = 0.621945 · p<sub>w</sub> / (p − p<sub>w</sub>)'], ['values', `0.621945 × ${fmt(pw)} / (${fmt(p)} − ${fmt(pw)}) = ${r.w.toFixed(5)} kg/kg`],
          ['grains', `× 7000 = ${fmt(U.grains(r.w), 1)} grains per lb of dry air`], ['p', `${fmt(p)} Pa at ${CFG.town.elevM} m (ASHRAE Eq. 3)`]],
          plain: 'The actual weight of water in each pound of dry air. Unlike RH it does not change when air is only heated or cooled, so it is what the latent load is built on.' } },
      // IP keeps its own IP formula (below); SI shows the engine's kJ/kg
      { key: 'h', label: 'Enthalpy', value: IP ? `${f1(hIP)} ${X.sym('enth')}` : X.q('enth', r.h, 1), sub: IP ? X.qOther('enth', r.h, 1) : `${f1(hIP)} ${X.sym('enth', 'IP')}`,
        math: { eq: [['SI', `h = 1.006 t + W (2501 + 1.86 t) = 1.006 × ${f1(r.tdb)} + ${r.w.toFixed(5)} × (2501 + 1.86 × ${f1(r.tdb)}) = ${f1(r.h)} kJ/kg`],
          ['IP', `h = 0.240 t + W (1061 + 0.444 t) = 0.240 × ${f1(tF)} + ${r.w.toFixed(5)} × (1061 + 0.444 × ${f1(tF)}) = ${f1(hIP)} Btu/lb`],
          ['note', 'the two scales start from different zeros (0 °C vs 0 °F), so they do not convert by a factor alone']],
          plain: 'Total heat in the air, dry part plus the water vapour\'s. The difference in enthalpy across a coil, times the air mass, is the coil\'s total (sensible + latent) load.' } },
      { key: 'sun', label: 'Sun on the ground', value: X.q('solar', r.solar.H), sub: `${X.qOther('solar', r.solar.H)}; south wall ${IP ? fmt(X.v('solar', r.solar.S)) : X.q('solar', r.solar.S)}`,
        math: { eq: [['beam', 'DNI = 1353 × 0.7<sup>AM<sup>0.678</sup></sup> × clearness (Meinel)'], ['sun height', `${f1(r.sunAltDeg)}° above the horizon, clearness ${fmt((1 - r.cloud) * 100)} %`],
          ['horizontal', `${fmt(r.solar.H)} W/m²`], ['walls', `N ${fmt(r.solar.N)}, E ${fmt(r.solar.E)}, S ${fmt(r.solar.S)}, W ${fmt(r.solar.W)} W/m²`]],
          plain: 'Sunlight landing on the ground and on each wall. Through windows it becomes a cooling load (and free heat in winter); south glass gets the low winter sun.' } },
      { key: 'wind', label: 'Wind', value: X.q('wind', r.wind, 1), sub: X.qOther('wind', r.wind, 1),
        math: { eq: [['model', 'seasonal mean (windier in winter) + afternoon rise + its own wander'], ['this hour', `${f1(r.wind)} m/s × 2.23694 = ${f1(r.wind * 2.23694)} mph`]],
          plain: 'Carried for trend logs and later models (infiltration, tower performance). The building loads here do not use it yet.' } },
    ];
  }

  function yearTiles(y) {
    const dd = Wx.degreeDays(y, U.C(65)), cold = Wx.percentile(y, 0.004), hot = Wx.percentile(y, 0.996);
    const mean = y.reduce((s, r) => s + r.tdb, 0) / y.length;
    // degree-days: the base is the standard's (65 °F = 18.3 °C); IP counts °F·days, SI K·days on the same base
    return [
      { key: 'hdd', label: `Heating degree-days (${IP ? '65 °F' : '18.3 °C'})`, value: fmt(IP ? dd.hdd * 1.8 : dd.hdd), sub: IP ? `${fmt(dd.hdd)} °C·days (base 18.3 °C)` : `${fmt(dd.hdd * 1.8)} °F·days (base 65 °F)`,
        math: { eq: [['formula', 'HDD = Σ over days of max(0, 65 °F − that day\'s mean)'], ['this year', `${fmt(dd.hdd * 1.8)} °F·days = ${fmt(dd.hdd)} °C·days`]],
          plain: 'A one-number winter: how many degrees, how many days, the average sat below 65 °F. Heating energy scales roughly with it (better with a building\'s own balance point).' } },
      { key: 'cdd', label: `Cooling degree-days (${IP ? '65 °F' : '18.3 °C'})`, value: fmt(IP ? dd.cdd * 1.8 : dd.cdd), sub: IP ? `${fmt(dd.cdd)} °C·days` : `${fmt(dd.cdd * 1.8)} °F·days`,
        math: { eq: [['formula', 'CDD = Σ over days of max(0, that day\'s mean − 65 °F)'], ['this year', `${fmt(dd.cdd * 1.8)} °F·days${IP ? '' : ` = ${fmt(dd.cdd)} °C·days`}`]],
          plain: 'The summer\'s size. Small here: a cold-climate campus cools mostly for internal heat and sun, not for hot outdoor air.' } },
      { key: 'cold', label: 'Coldest 0.4 % of hours', value: T1(cold), sub: `design day ${T1(CFG.design.heating.tdb)}`,
        math: { eq: [['rule', 'sort the 8760 hours; the 35th coldest'], ['this year', `${f1(cold)} °C = ${f1(F(cold))} °F`], ['design', `${CFG.design.heating.label}: ${f1(CFG.design.heating.tdb)} °C`]],
          plain: 'A design day is a statistic over many years, not the worst hour ever. One year can land a little either side of it.' } },
      { key: 'hot', label: 'Hottest 0.4 % of hours', value: T1(hot), sub: `design day ${T1(CFG.design.cooling.tdb)}`,
        math: { eq: [['rule', 'the 35th hottest hour of 8760'], ['this year', `${f1(hot)} °C = ${f1(F(hot))} °F`], ['design', `${CFG.design.cooling.label}: ${f1(CFG.design.cooling.tdb)} °C with ${f1(CFG.design.cooling.mcwb)} °C mean coincident wet bulb`]],
          plain: 'Cooling equipment is sized near this, together with the wet bulb that usually comes with it.' } },
      { key: 'mean', label: 'Year average', value: T1(mean), sub: X.qOther('T', mean, 1),
        math: { eq: [['formula', 'Σ hourly dry bulb / 8760'], ['this year', `${f1(mean)} °C`]], plain: 'Close to the deep-ground temperature a ground loop starts from.' } },
    ];
  }

  function windowHours(y) {
    const i = (state.doy - 1) * 24 + state.hod;
    if (view === 'day') { const s = (state.doy - 1) * 24; return { from: s, to: s + 24, i }; }
    if (view === 'week') { const s = Math.max(0, Math.min(8760 - 168, (state.doy - 1 - ((state.doy - 1) % 7)) * 24)); return { from: s, to: s + 168, i }; }
    if (view === 'month') { const m = Wx.dateOf(state.doy).month, s = (Wx.dayOfYear(m, 1) - 1) * 24; return { from: s, to: s + Wx.MONTH_DAYS[m - 1] * 24, i }; }
    return { from: 0, to: 8760, i };
  }

  function trend(y) {
    const host = document.getElementById('trend');
    host.innerHTML = '<div id="t1"></div><div id="t2"></div><div id="t3"></div><div id="t4"></div>';
    const win = windowHours(y);
    let recs, xs, xTicks, mark, read;
    if (view === 'year') { // daily means, min and max
      recs = [];
      for (let d = 0; d < 365; d++) {
        const day = y.slice(d * 24, d * 24 + 24), avg = (k) => day.reduce((s, r) => s + k(r), 0) / 24;
        recs.push({ tdb: avg((r) => r.tdb), lo: Math.min(...day.map((r) => r.tdb)), hi: Math.max(...day.map((r) => r.tdb)), twb: avg((r) => r.twb), tdp: avg((r) => r.tdp),
          rh: avg((r) => r.rh), w: avg((r) => r.w), H: avg((r) => r.solar.H), S: avg((r) => r.solar.S), wind: avg((r) => r.wind), label: dateText(d + 1) });
      }
      xs = recs.map((_, d) => d);
      xTicks = MON.map((m, k) => ({ v: Wx.dayOfYear(k + 1, 15) - 1, label: m }));
      mark = state.doy - 1;
      read = (i) => `${recs[i].label}: average ${T1(recs[i].tdb)} (low ${f1(tv(recs[i].lo))}, high ${f1(tv(recs[i].hi))}), RH ${fmt(recs[i].rh * 100)} %`;
    } else {
      recs = y.slice(win.from, win.to).map((r) => Object.assign({}, r, { H: r.solar.H, S: r.solar.S, label: `${dateText(Math.floor(r.hour / 24) + 1)} ${DOW[r.dow]} ${String(r.hourOfDay).padStart(2, '0')}:00` }));
      xs = recs.map((r) => r.hour);
      const step = view === 'day' ? 3 : 24 * (view === 'week' ? 1 : 5);
      xTicks = recs.filter((r) => (r.hour - win.from) % step === 0).map((r) => ({ v: r.hour, label: view === 'day' ? String(r.hourOfDay).padStart(2, '0') + ':00' : dateText(Math.floor(r.hour / 24) + 1) }));
      mark = win.i - win.from;
      read = (i) => `${recs[i].label}: ${T1(recs[i].tdb)}, wet bulb ${T1(recs[i].twb)}, RH ${fmt(recs[i].rh * 100)} %, ${X.q('grains', recs[i].w, [0, 2])}`;
    }
    const temp = [{ name: 'Dry bulb', color: '--s2', data: recs.map((r) => tv(r.tdb)) }, { name: 'Wet bulb', color: '--s1', data: recs.map((r) => tv(r.twb)) },
      { name: 'Dew point', color: '--s3', data: recs.map((r) => tv(r.tdp)), dash: true }];
    if (view === 'year') temp.push({ name: 'Daily low', color: '--s7', data: recs.map((r) => tv(r.lo)), dash: true }, { name: 'Daily high', color: '--s8', data: recs.map((r) => tv(r.hi)), dash: true });
    const m = mark >= 0 && mark < recs.length ? mark : undefined;
    window.Plot.line(document.getElementById('t1'), { title: 'Temperatures', note: view === 'year' ? 'daily averages' : 'hourly', x: xs, xTicks, series: temp, yUnit: Ts, mark: m, onHover: read });
    window.Plot.line(document.getElementById('t2'), { title: 'Moisture', note: 'relative humidity and humidity ratio', x: xs, xTicks, height: 170, mark: m, onHover: read,
      series: [{ name: 'RH, %', color: '--s1', data: recs.map((r) => r.rh * 100) }, { name: `Humidity ratio, ${IP ? 'grains/lb' : Gs}`, color: '--s3', data: recs.map((r) => gr(r.w)) }], yUnit: `% · ${Gs}`, zero: true });
    window.Plot.line(document.getElementById('t3'), { title: 'Sun', note: Ss, x: xs, xTicks, height: 170, mark: m, zero: true,
      series: [{ name: 'On the ground', color: '--s4', data: recs.map((r) => sun(r.H)) }, { name: 'On a south wall', color: '--s2', data: recs.map((r) => sun(r.S)), dash: true }], yUnit: Ss });
    window.Plot.line(document.getElementById('t4'), { title: 'Wind', note: Ws, x: xs, xTicks, height: 170, mark: m, zero: true,
      series: [{ name: 'Wind', color: '--s7', data: recs.map((r) => wind(r.wind)) }], yUnit: Ws });
    return win;
  }

  function psych(y, win) {
    const cool = Wx.designDay('cooling'), heat = Wx.designDay('heating');
    const peak = cool.reduce((m, r) => (r.tdb > m.tdb ? r : m), cool[0]);
    const step = win.to - win.from > 2000 ? 3 : 1;
    const cloud = [];
    for (let i = win.from; i < win.to; i += step) cloud.push({ tdb: y[i].tdb, w: y[i].w });
    const r = y[win.i];
    window.Plot.psych(document.getElementById('psych'), { title: 'Psychrometric chart', note: `at ${fmt(r.p / 1000, 1)} kPa (${CFG.town.elevM} m up)`, P, p: r.p, cloud,
      points: [{ tdb: peak.tdb, w: peak.w, color: '--s8', label: 'cooling design', r: 5 }, { tdb: heat[0].tdb, w: heat[0].w, color: '--s7', label: 'heating design', r: 5 },
        { tdb: r.tdb, w: r.w, color: '--s2', label: 'this hour', r: 7 }] });
  }

  function design() {
    const c = Wx.designDay('cooling'), h = Wx.designDay('heating');
    const x = c.map((r) => r.hourOfDay), xTicks = x.filter((v) => v % 3 === 0).map((v) => ({ v, label: String(v).padStart(2, '0') + ':00' }));
    document.getElementById('design-note').innerHTML = `Invented for ${esc(CFG.town.name)}, the way ASHRAE Fundamentals ch. 14 lists them for real places. ` +
      `Heating: ${T1(CFG.design.heating.tdb)} held all day, no sun, no internal heat (the conservative convention). ` +
      `Cooling: ${T1(CFG.design.cooling.tdb)} peak with ${T1(CFG.design.cooling.mcwb)} mean coincident wet bulb, a ${X.q('dT', CFG.design.cooling.range, 1)} daily range shaped by ch. 14 Table 6, clear sky on ${MON[CFG.design.cooling.month - 1]} ${CFG.design.cooling.day}.`;
    const host = document.getElementById('design');
    host.innerHTML = '<div id="d1"></div><div id="d2"></div>';
    const div = IP ? 4 : 40; // the sun is drawn shrunk to sit beside the temperatures (W/m² run ~10x Btu/h·ft², °C ~half of °F)
    window.Plot.line(document.getElementById('d1'), { title: 'Cooling design day', note: CFG.design.cooling.label, x, xTicks, yUnit: Ts,
      series: [{ name: 'Dry bulb', color: '--s2', data: c.map((r) => tv(r.tdb)) }, { name: 'Wet bulb', color: '--s1', data: c.map((r) => tv(r.twb)) }, { name: `Sun on ground, ${Ss}`, color: '--s4', data: c.map((r) => sun(r.solar.H) / div), dash: true }],
      onHover: (i) => `${String(i).padStart(2, '0')}:00 · ${T1(c[i].tdb)} dry bulb, ${T1(c[i].twb)} wet bulb, ${X.q('solar', c[i].solar.H)} sun (drawn ÷ ${div})` });
    window.Plot.line(document.getElementById('d2'), { title: 'Heating design day', note: CFG.design.heating.label, x, xTicks, yUnit: Ts,
      series: [{ name: 'Dry bulb', color: '--s7', data: h.map((r) => tv(r.tdb)) }, { name: 'Wet bulb', color: '--s1', data: h.map((r) => tv(r.twb)), dash: true }] });
  }

  function viewsBar() {
    const host = document.getElementById('views');
    host.innerHTML = ['day', 'week', 'month', 'year'].map((v) => `<button type="button" data-v="${v}" aria-pressed="${v === view}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('');
    for (const b of host.querySelectorAll('button')) b.addEventListener('click', () => { view = b.dataset.v; save(); render(); });
  }

  function render() {
    const y = getYear();
    const r = y[(state.doy - 1) * 24 + state.hod];
    document.getElementById('town-line').firstChild.textContent = `${CFG.town.name} (invented), ${CFG.town.latDeg}° N, ${CFG.town.elevM} m up: a made-up cold-climate town's year. ` +
      `${dateText(state.doy)}, ${DOW[r.dow]}, ${String(state.hod).padStart(2, '0')}:00 is picked. Every number opens to show how it was worked out. `;
    window.UI.tiles(document.getElementById('tiles'), hourTiles(r), document.getElementById('math'), open);
    window.UI.tiles(document.getElementById('ytiles'), yearTiles(y), document.getElementById('ymath'), yopen);
    viewsBar();
    const win = trend(y);
    psych(y, win);
    document.body.dataset.ready = '1';
    document.body.dataset.oat = r.tdb.toFixed(2);
  }

  window.UI.controls(document.getElementById('controls'), spec, state, () => { save(); render(); });
  design();
  render();
  Export.screen({ id: 'weather', opts: () => { const y = getYear(), w = windowHours(y); return { year: y, from: w.from, to: w.to }; } });
})();
