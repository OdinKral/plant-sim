/* chiller page: sliders -> Engine.chiller.plantHour -> tiles, opened maths, charts, calculation sheet. */
(function () {
  'use strict';
  const E = window.Engine.chiller, U = window.Engine.contract.U, R = window.Ranges, XY = window.XYChart;
  const fmt = (v, d = 0) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const KEY = 'chiller-params', RKEY = 'chiller-ranges';
  const reset = /[?&]reset/.test(location.search);

  // ---------- settings (SI inside, shown in IP with SI beside) ----------
  const p = Object.assign({}, E.DEFAULTS);
  p.flKwPerTon = E.SETS[p.type].flKwPerTon;
  if (!reset) { try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ } }
  let custom = {};
  if (!reset) { try { custom = JSON.parse(localStorage.getItem(RKEY) || '{}') || {}; } catch (e) { custom = {}; } }
  const saveRanges = () => { try { localStorage.setItem(RKEY, JSON.stringify(custom)); } catch (e) { /* private */ } };

  const T = { ui: U.F, back: U.C, show: (v) => `${fmt(v, 1)} °F (${fmt(U.C(v), 1)} °C)` };
  const DT = { ui: U.dF, back: U.dC, show: (v) => `${fmt(v, 1)} °F (${fmt(U.dC(v), 1)} K)` };
  const FT = { ui: (m) => m / 0.3048, back: (f) => f * 0.3048, show: (v) => `${fmt(v)} ft (${fmt(v * 2.989)} kPa)` };
  const PCT = { ui: (x) => x * 100, back: (x) => x / 100, show: (v) => `${fmt(v)} %` };
  const BOOL = [['true', 'on'], ['false', 'off']];
  const CONTROLS = [
    { group: 'Chillers' },
    { key: 'type', label: 'Kind of chiller', type: 'select', options: Object.entries(E.SETS).map(([k, s]) => [k, s.label]) },
    { key: 'count', label: 'How many (identical, in parallel)', min: 1, max: 6, step: 1, show: (v) => fmt(v) },
    { key: 'tonsEach', label: 'Size of each', min: 100, max: 1500, step: 25, show: (v) => `${fmt(v)} tons (${fmt(v * E.KW_PER_TON)} kW)` },
    { key: 'flKwPerTon', label: 'Rated full-load efficiency', min: 0.4, max: 1.5, step: 0.005, show: (v) => `${fmt(v, 3)} kW/ton (COP ${fmt(E.KW_PER_TON / v, 2)})` },
    { key: 'chwsC', label: 'Chilled-water supply setpoint', min: 38, max: 55, step: 0.5, ...T },
    { group: 'This hour' },
    { key: 'loadTons', label: 'Campus cooling load', min: 0, max: 2500, step: 10, show: (v) => `${fmt(v)} tons (${fmt(v * E.KW_PER_TON)} kW)` },
    { key: 'twbC', label: 'Outdoor wet bulb', min: 25, max: 85, step: 1, ...T },
    { key: 'tdbC', label: 'Outdoor dry bulb', min: 25, max: 110, step: 1, ...T },
    { group: 'Chilled water' },
    { key: 'coilDTK', label: 'ΔT the coils give back', min: 2, max: 18, step: 0.5, ...DT },
    { key: 'designDTK', label: 'Chiller design ΔT', min: 6, max: 18, step: 0.5, ...DT },
    { key: 'pumping', label: 'Pumping', type: 'select', options: [['ps', 'primary/secondary (constant primary)'], ['vp', 'variable primary']] },
    { key: 'staging', label: 'How chillers are staged', type: 'select', options: [['loadflow', 'on load and on flow'], ['load', 'on load only'], ['best', 'lowest plant kW (try every count)']] },
    { group: 'Condenser water and tower' },
    { key: 'cwReset', label: 'Condenser water reset', type: 'select', options: BOOL },
    { key: 'towerApproachTargetK', label: 'Reset target: wet bulb +', min: 3, max: 15, step: 0.5, ...DT },
    { key: 'minEcwtC', label: 'Lowest condenser water allowed', min: 50, max: 80, step: 1, ...T },
    { key: 'fixedEcwtC', label: 'Fixed setpoint (reset off)', min: 65, max: 95, step: 1, ...T },
    { key: 'towerCells', label: 'Tower cells', type: 'select', options: [['match', 'one cell per running chiller'], ['all', 'all cells, water spread over them']] },
    { key: 'cwGpmPerTon', label: 'Condenser flow', min: 2, max: 4, step: 0.1, show: (v) => `${fmt(v, 1)} gpm/ton` },
    { group: 'Free cooling' },
    { key: 'econ', label: 'Waterside economizer', type: 'select', options: [['false', 'off'], ['true', 'on']] },
    { key: 'hxApproachK', label: 'Plate HX approach', min: 0.5, max: 6, step: 0.5, ...DT },
    { group: 'Pumps' },
    { key: 'primaryHeadM', label: 'Primary pump head', min: 10, max: 60, step: 1, ...FT },
    { key: 'secondaryHeadM', label: 'Secondary (loop) head at design', min: 20, max: 160, step: 1, ...FT },
    { key: 'dpFloorFrac', label: 'Share held by the DP setpoint', min: 0, max: 80, step: 1, ...PCT },
    { key: 'cwHeadM', label: 'Condenser pump head', min: 30, max: 120, step: 1, ...FT },
    { key: 'pumpEff', label: 'Pump wire-to-water efficiency', min: 40, max: 85, step: 1, ...PCT },
  ];

  // ---------- controls (same pattern as ground.html: editable min/max on every slider) ----------
  const aside = document.getElementById('controls');
  const inputs = {}, defaults = {};
  const uiVal = (c) => (c.type === 'select' ? String(p[c.key]) : c.ui ? +c.ui(p[c.key]).toFixed(4) : p[c.key]);
  const setP = (c, raw) => { p[c.key] = c.type === 'select' ? (raw === 'true' ? true : raw === 'false' ? false : raw) : c.back ? c.back(+raw) : +raw; };
  for (const c of CONTROLS) {
    if (c.group || c.type === 'select') continue;
    defaults[c.key] = { min: c.min, max: c.max, step: c.step };
    const k = custom[c.key];
    if (k && R.parseBound(k.min) < R.parseBound(k.max)) { c.min = +k.min; c.max = +k.max; c.step = +k.step || c.step; } else delete custom[c.key];
  }
  for (const c of CONTROLS) {
    if (c.group) { aside.insertAdjacentHTML('beforeend', `<h2>${c.group}</h2>`); continue; }
    const id = 'c-' + c.key;
    let v = uiVal(c);
    if (c.type !== 'select' && (v < c.min || v > c.max)) { v = R.clamp(v, c.min, c.max); setP(c, v); }
    const sc = c.shown || 1;
    const field = c.type === 'select'
      ? `<select id="${id}">${c.options.map(([k, l]) => `<option value="${k}"${k === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${v}">`;
    const body = c.type === 'select' ? field
      : `<div class="rng"><input class="rb" id="${id}-min" value="${R.toShown(c.min, sc)}" aria-label="${c.label}: minimum" title="Click to change the minimum">${field}<input class="rb" id="${id}-max" value="${R.toShown(c.max, sc)}" aria-label="${c.label}: maximum" title="Click to change the maximum"></div>`;
    aside.insertAdjacentHTML('beforeend', `<div class="ctl" id="w-${c.key}"><label for="${id}">${c.label}<output id="${id}-o">${c.show ? c.show(+v) : ''}</output></label>${body}</div>`);
    const el = document.getElementById(id);
    inputs[c.key] = el;
    if (c.type !== 'select') wireBounds(c, el);
    let before = null, settle = null;
    el.addEventListener('input', () => {
      if (!before) before = { v: p[c.key], s: last };
      setP(c, el.value);
      if (c.key === 'type') { p.flKwPerTon = E.SETS[p.type].flKwPerTon; setSlider('flKwPerTon'); }
      if (c.key === 'twbC' && p.tdbC < p.twbC) { p.tdbC = p.twbC; setSlider('tdbC'); }
      if (c.key === 'tdbC' && p.tdbC < p.twbC) { p.twbC = p.tdbC; setSlider('twbC'); }
      if (c.show) document.getElementById(id + '-o').textContent = c.show(+el.value);
      syncEnabled();
      schedule();
      clearTimeout(settle);
      settle = setTimeout(() => { if (!before) return; const b = before; before = null; flush(); whatChanged(c, b.v, p[c.key], b.s, last); }, c.type === 'select' ? 50 : 600);
    });
  }
  function setSlider(key) {
    const c = CONTROLS.find((x) => x.key === key), el = inputs[key];
    el.value = uiVal(c);
    document.getElementById('c-' + key + '-o').textContent = c.show(+el.value);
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
        saveRanges(); syncReset();
        if (changed) el.dispatchEvent(new Event('input'));
      };
      f.addEventListener('focus', () => f.select());
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); else if (e.key === 'Escape') { cancelled = true; show(); f.blur(); } });
      f.addEventListener('blur', () => { if (cancelled) { cancelled = false; return; } if (R.parseBound(f.value) !== R.toShown(c[which], c.shown || 1)) apply(); else show(); });
    }
  }
  aside.insertAdjacentHTML('beforeend', '<p class="rreset"><a href="#" id="reset-ranges">reset ranges</a> · <a href="?reset" id="reset-all">reset everything</a></p>');
  const resetLink = document.getElementById('reset-ranges');
  function syncReset() { resetLink.hidden = !Object.keys(custom).length; }
  resetLink.addEventListener('click', (e) => {
    e.preventDefault();
    for (const c of CONTROLS) {
      if (c.group || c.type === 'select') continue;
      const d = defaults[c.key], el = inputs[c.key];
      Object.assign(c, d); el.min = d.min; el.max = d.max; el.step = d.step;
      document.getElementById(`c-${c.key}-min`).value = R.toShown(d.min, c.shown || 1);
      document.getElementById(`c-${c.key}-max`).value = R.toShown(d.max, c.shown || 1);
      const cl = R.clamp(+el.value, d.min, d.max);
      if (cl !== +el.value) { el.value = cl; el.dispatchEvent(new Event('input')); }
    }
    custom = {}; saveRanges(); syncReset();
  });
  document.getElementById('reset-all').addEventListener('click', () => { try { localStorage.removeItem(KEY); localStorage.removeItem(RKEY); } catch (e) { /* ignore */ } });
  syncReset();
  const air = () => p.type === 'aircooled';
  function syncEnabled() {
    for (const k of ['cwReset', 'towerApproachTargetK', 'minEcwtC', 'fixedEcwtC', 'towerCells', 'cwGpmPerTon', 'econ', 'hxApproachK', 'cwHeadM']) {
      inputs[k].disabled = air();
      document.getElementById('w-' + k).classList.toggle('off', air());
    }
    inputs.towerApproachTargetK.disabled = air() || !p.cwReset;
    inputs.minEcwtC.disabled = air() || !p.cwReset;
    inputs.fixedEcwtC.disabled = air() || p.cwReset;
    inputs.hxApproachK.disabled = air() || !p.econ;
    inputs.primaryHeadM.disabled = p.pumping !== 'ps';
  }
  syncEnabled();

  // ---------- run ----------
  let res = null, last = null, sheet = null, timer = null, openId = 'plantKwt';
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 80); }
  function flush() {
    clearTimeout(timer);
    res = E.plantHour(p);
    sheet = calcSheet(res);
    last = summary(res);
    render();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private */ }
  }
  function summary(r) {
    const u = r.unit || {};
    return { plantKwt: r.plantKwPerTon, chKwt: r.chillerKwPerTon, n: r.n, total: r.totalKW, chKW: r.chillerKW, fans: r.fansKW, pumps: r.pumpsKW,
      ecwt: r.ecwt, supply: r.tSupply, unmet: r.unmetKW, lift: u.liftK, free: r.econ.kw, plr: u.plr };
  }

  // ---------- the calculation sheet: every number, its formula, the values in it, one plain sentence ----------
  function calcSheet(r) {
    const c = r.cfg, s = r.spec, u = r.unit, tw = r.tower, S = [];
    const add = (id, group, label, formula, plug, value, meaning) => S.push({ id, group, label, formula, plug, value, meaning });
    const tF = (x) => `${fmt(U.F(x), 1)} °F (${fmt(x, 2)} °C)`;
    const dF = (x) => `${fmt(U.dF(x), 1)} °F (${fmt(x, 2)} K)`;
    const kw = (x) => `${fmt(x, 1)} kW`;
    const tons = (x) => `${fmt(U.tons(x), 0)} tons (${fmt(x, 0)} kW)`;
    const gpm = (m) => `${fmt(U.gpm(m), 0)} gpm (${fmt(m, 1)} kg/s)`;
    const CP = 4.186;
    add('load', 'The load', 'Cooling the campus asks for', 'Q = tons × 3.5169 kW/ton', `${fmt(c.loadTons)} tons × 3.5169`, tons(r.loadKW),
      'One ton is the heat that melts a ton of ice in a day: 12,000 Btu/h, or 3.517 kW.');
    add('tret', 'The load', 'Water coming back from the coils', 'T_return = T_supply + ΔT_coil', `${tF(c.chwsC)} + ${dF(c.coilDTK)}`, tF(r.tRet),
      'The coils warm the chilled water by their ΔT. A healthy coil returns 10–16 °F warmer; a tired one (dirty, over-sized valve, wrong setpoint) returns much less.');
    add('msec', 'The load', 'Water the coils need (secondary flow)', 'ṁ = Q / (c_p · ΔT_coil)', `${fmt(r.loadKW, 0)} / (4.186 × ${fmt(c.coilDTK, 2)})`, gpm(r.mSec),
      'The same heat carried with half the ΔT needs twice the water. This is where low ΔT starts to cost.');
    if (r.econ.on) {
      add('econ', 'Free cooling', 'Waterside economizer', 'T_pre = T_tower + HX approach; Q_free = ṁ · c_p · (T_return − T_pre)',
        `tower water ${tF(r.econ.tw.tSupply)} + ${dF(c.hxApproachK)}; ${fmt(r.mSec, 1)} × 4.186 × (${fmt(r.tRet, 2)} − ${fmt(r.econ.tPre, 2)})`, tons(r.econ.kw),
        'When the wet bulb is low, the tower alone makes water cold enough to pre-cool the return through a plate heat exchanger. Every ton it takes is a ton the compressors do not make.');
    }
    add('nload', 'Staging', 'Chillers needed for the load', 'n = ⌈Q_chillers / (stage-up fraction × capacity now)⌉', `⌈${fmt(r.chLoad, 0)} / (${c.stageUpFrac} × ${fmt(E.capacityKW(s, { leavingSetpointC: c.chwsC, ecwtC: r.ecwtSp, oatC: c.tdbC }), 0)})⌉`,
      fmt(r.nLoad), 'A chiller is added when the ones running would pass 90 % of what they can make at today\u2019s temperatures.');
    add('nflow', 'Staging', 'Chillers needed for the flow', c.pumping === 'ps' ? 'n = ⌈ṁ_secondary / ṁ_design per chiller⌉' : 'n = ⌈ṁ_secondary / (max flow per chiller)⌉',
      `⌈${fmt(r.mSec, 1)} / ${fmt(c.pumping === 'ps' ? s.evapFlowKgS : c.vpMaxFrac * s.evapFlowKgS, 1)}⌉`, fmt(r.nFlow),
      'With constant-speed primary pumps each running chiller brings a fixed flow. If the coils pull more than that, either another chiller starts or warm water runs backwards through the decoupler.');
    add('n', 'Staging', 'Chillers running', c.staging === 'best' ? 'try every count, keep the lowest plant kW that meets the load' : c.staging === 'load' ? 'n = n_load' : 'n = max(n_load, n_flow)',
      c.staging === 'best' ? (r.tried || []).map((t) => `${t.n}: ${fmt(t.totalKW, 0)} kW${t.unmet > 1 || t.deficit > 0 ? ' (short)' : ''}`).join(' · ') : `max(${r.nLoad}, ${r.nFlow})`,
      `${r.n} of ${r.N}`, 'More chillers on means each runs at lower load; whether that saves power depends on where its curve bottoms out and what the extra pumps and tower cells cost.');
    add('decoupler', 'Chilled water', r.deficit > 0 ? 'Deficit flow (backwards in the decoupler)' : 'Bypass / decoupler flow', 'ṁ_decoupler = ṁ_chillers − ṁ_coils',
      `${fmt(r.mCh, 1)} − ${fmt(r.mSec, 1)} kg/s`, r.deficit > 0 ? `−${gpm(r.deficit)}` : gpm(r.bypass),
      r.deficit > 0 ? 'Negative: the coils pull more than the chillers push, so return water flows backwards and mixes into the supply.' : 'Extra chiller water that skips the coils and goes straight back: it mixes with the return and cools it before the chillers see it.');
    add('tent', 'Chilled water', 'Water entering the chillers', 'T_in = (ṁ_coil·T_return + ṁ_bypass·T_supply) / ṁ_chillers',
      `(${fmt(r.mSec, 1)}×${fmt(r.econ.tPre, 2)} + ${fmt(r.bypass, 1)}×${fmt(c.chwsC, 2)}) / ${fmt(r.mCh, 1)}`, tF(r.tEnt),
      'Bypass water dilutes the return. The chiller then sees a small ΔT and cannot load up: that is low-ΔT syndrome from the chiller\u2019s side.');
    add('dtch', 'Chilled water', 'ΔT across each chiller', 'ΔT = T_in − T_out', `${fmt(r.tEnt, 2)} − ${fmt(c.chwsC, 2)}`, `${dF(r.tEnt - c.chwsC)} (design ${fmt(U.dF(c.designDTK), 1)} °F)`,
      'Each chiller can only take out ṁ·c_p·ΔT. With a small ΔT a chiller \u201cfull\u201d of water is still mostly empty of load.');
    add('supply', 'Chilled water', 'Water the buildings get', r.deficit > 0 ? 'T = (ṁ_chillers·T_set + ṁ_deficit·T_return) / ṁ_coils' : 'T = setpoint',
      r.deficit > 0 ? `(${fmt(r.mCh, 1)}×${fmt(c.chwsC, 2)} + ${fmt(r.deficit, 1)}×${fmt(r.econ.tPre, 2)}) / ${fmt(r.mSec, 1)}` : tF(c.chwsC), tF(r.tSupply),
      'If the supply drifts warm the coils open further and ask for even more water: low ΔT feeds on itself.');
    if (u) {
      const tc = air() ? 'outdoor air' : 'entering condenser water';
      add('capft', 'One chiller', 'Capacity at these temperatures (CAP-f-T)', 'a + b·x + c·x² + d·y + e·y² + f·x·y, x = leaving CHW °C, y = ' + tc + ' °C',
        `x = ${fmt(c.chwsC, 2)}, y = ${fmt(u.tcondIn, 2)} (90.1 set ${s.set.set})`, `${fmt(u.capft, 3)} × ${tons(s.capRefKW)} = ${tons(u.availKW)}`,
        'Colder condenser water or warmer chilled water lets the compressor move more heat. Curves from ASHRAE 90.1-2019 Addendum bd, Appendix J (generic, not a maker\u2019s).');
      add('plr', 'One chiller', 'Part-load ratio', 'PLR = load / capacity now', `${fmt(u.outputKW, 0)} / ${fmt(u.availKW, 0)}`, `${fmt(100 * u.plr, 1)} %${u.plr < s.minPLR ? ` (false-loaded to ${fmt(100 * s.minPLR)} %)` : ''}`,
        'How hard each chiller works. Below its lowest stable load a chiller false-loads with hot-gas bypass and wastes power.');
      add('eirft', 'One chiller', 'Power per ton at these temperatures (EIR-f-T)', 'same biquadratic form, its own coefficients', `x = ${fmt(c.chwsC, 2)}, y = ${fmt(u.tcondIn, 2)}`, fmt(u.eirft, 3),
        'Above 1: each ton costs more than at rating (hot condenser water, cold chilled water). Below 1: less.');
      add('eirfplr', 'One chiller', 'Power at part load (EIR-f-PLR)', s.set.eirfplr.length === 3 ? 'a + b·PLR + c·PLR²' : 'a + b·PLR + c·PLR² + d·PLR³',
        `PLR = ${fmt(u.plrUsed, 3)}`, fmt(u.eirfplr, 3), 'Fraction of full power used at this load. It does not fall as fast as the load: there are fixed losses.');
      add('chkw', 'One chiller', 'Compressor power (all running)', 'P = n × capacity_now × (kW/ton rated ÷ 3.517) × EIR-f-T × EIR-f-PLR',
        `${r.n} × ${fmt(u.availKW, 0)} × (${fmt(s.kwPerTonRef, 3)}/3.517) × ${fmt(u.eirft, 3)} × ${fmt(u.eirfplr, 3)}`, kw(r.chillerKW),
        'The ASHRAE/DOE-2 way: rated efficiency, corrected for temperatures, corrected for part load.');
      add('chKwt', 'One chiller', 'Chiller kW/ton', 'kW/ton = P / (Q / 3.517)', `${fmt(r.chillerKW, 1)} / ${fmt(U.tons(r.chLoad), 1)}`, `${fmt(r.chillerKwPerTon, 3)} kW/ton (COP ${fmt(u.efficiency, 2)})`,
        'Lower is better. AHRI rates water-cooled chillers at 44 °F leaving and 85 °F entering condenser water.');
      add('reject', 'One chiller', 'Heat the condenser must reject', 'Q_reject = Q_evap + P_compressor', `${fmt(r.chLoad, 0)} + ${fmt(r.chillerKW, 0)}`, tons(r.rejectKW),
        'Everything that goes in comes out: the load plus the electricity. The tower has to get rid of more than the buildings made.');
      add('lift', 'Lift', 'Refrigerant lift', 'lift = T_condensing − T_evaporating; T_evap = T_chw,out − approach·PLR, T_cond = T_' + (air() ? 'air' : 'cw,out') + ' + approach·PLR',
        `${fmt(u.tCondC, 2)} − ${fmt(u.tEvapC, 2)} °C`, dF(u.liftK),
        'How far uphill the compressor pushes heat. Every degree of lift costs power; it is why condenser water reset and warmer chilled water both save energy.');
      add('carnot', 'Lift', 'Carnot limit and how close we get', 'COP_Carnot = T_evap(K) / lift;  η = COP / COP_Carnot',
        `${fmt(u.tEvapC + 273.15, 2)} / ${fmt(u.liftK, 2)} = ${fmt(u.copCarnot, 2)};  ${fmt(u.efficiency, 2)} / ${fmt(u.copCarnot, 2)}`, `${fmt(100 * u.secondLaw, 0)} % of Carnot`,
        'No machine beats Carnot. Real chillers reach about half to two-thirds of it at full load; at low load fixed losses pull the fraction down.');
    }
    if (tw) {
      add('cwflow', 'Condenser water and tower', 'Condenser flow and range', 'range = Q_reject / (ṁ_cw · c_p)', `${fmt(r.rejectKW, 0)} / (${fmt(r.n * s.condFlowKgS, 1)} × 4.186)`,
        `${gpm(r.n * s.condFlowKgS)}; range ${dF(tw.range)}`, 'Each running chiller has its own constant-speed condenser pump at about 3 gpm/ton, giving a range near 10 °F at full load.');
      add('ecwtsp', 'Condenser water and tower', 'Condenser water setpoint', c.cwReset ? 'T_set = max(T_min, T_wb + target approach)' : 'T_set = fixed',
        c.cwReset ? `max(${fmt(U.F(c.minEcwtC), 0)}, ${fmt(U.F(c.twbC), 1)} + ${fmt(U.dF(c.towerApproachTargetK), 1)}) °F` : tF(c.fixedEcwtC), tF(r.ecwtSp),
        'Colder condenser water means less lift and less chiller power, but more tower fan power. Reset follows the wet bulb down; the floor protects the chiller.');
      add('lg', 'Condenser water and tower', 'Water-to-air ratio in each cell', 'L/G = ṁ_water per cell / (ṁ_air design × fan speed)', `${fmt(r.n * s.condFlowKgS / tw.cellsUsed, 1)} / (${fmt(tw.cellAir, 1)} × ${fmt(tw.speed, 3)})`, fmt(tw.LG, 3),
        'Fans set the air. More air per kilogram of water lets the water get closer to the wet bulb.');
      add('merkel', 'Condenser water and tower', 'Merkel number the tower can do', 'KaV/L = C·(L/G)^−n; needed: c_p ∫ dT / (h_s(T) − h_a)', `C = ${fmt(tw.C, 3)}, n = ${c.merkelN}, L/G = ${fmt(tw.LG, 3)}`, fmt(tw.need, 3),
        'Merkel: water cools by giving heat and moisture to air, driven by the gap between saturated-air enthalpy at the water temperature and the air\u2019s enthalpy. C is set so the tower does 95 → 85 °F at 78 °F wet bulb at full fan.');
      add('speed', 'Condenser water and tower', 'Tower fan speed', 'speed found so leaving water = setpoint (bisection)', `setpoint ${tF(r.ecwtSp)}`, `${fmt(100 * tw.speed, 0)} %${tw.bypass ? ' (bypass open)' : ''}`,
        'The fan slows until the water is exactly as cold as asked.');
      add('approach', 'Condenser water and tower', 'Tower approach', 'approach = T_cw,out − T_wb', `${fmt(tw.tOut, 2)} − ${fmt(c.twbC, 2)}`, dF(tw.tOut - c.twbC) + (tw.bypass ? ` (bypass mixes it up to ${fmt(U.F(tw.tSupply), 1)} °F)` : ""),
        'No tower reaches the wet bulb. At low wet bulb the approach grows, because cold air holds less water, so reset cannot follow the wet bulb all the way down.');
      add('fan', 'Condenser water and tower', 'Tower fan power', 'P = cells × P_design × speed³ (fan affinity law)', `${tw.cellsUsed} × ${fmt(tw.cellFanKW, 1)} × ${fmt(tw.speed, 3)}³`, kw(r.fansKW - r.econ.fanKW),
        'Airflow follows speed, pressure its square, power its cube: half speed is one-eighth power. Design power from 90.1\u2019s 40.2 gpm/hp minimum.');
      add('makeup', 'Condenser water and tower', 'Water evaporated', 'ṁ_evap ≈ Q_reject / h_fg, h_fg ≈ 2450 kJ/kg', `${fmt(r.rejectKW + r.econ.kw, 0)} / 2450`, `${fmt(r.evapGpm, 1)} gpm`,
        'A tower cools by evaporating about 1 % of the water for every 10 °F of range. That water must be made up (plus blowdown).');
    }
    add('pumps', 'Pumps', c.pumping === 'ps' ? 'Primary + secondary pumps' : 'Variable primary pumps',
      c.pumping === 'ps' ? 'P_pri = n·ṁ_d·g·H_pri/η;  H_sec = H_d·(f + (1−f)(Q/Q_d)²), P_sec = ṁ·g·H/η' : 'H = H_d·(f + (1−f)(Q/Q_d)²), P = ṁ·g·H/η',
      c.pumping === 'ps' ? `${r.n} × ${fmt(s.evapFlowKgS, 1)} × 9.81 × ${fmt(c.primaryHeadM, 1)} / ${c.pumpEff} = ${fmt(r.primaryKW, 1)};  head ${fmt(r.secHead / 0.3048, 0)} ft → ${fmt(r.secondaryKW, 1)}`
        : `head ${fmt(r.secHead / 0.3048, 0)} ft, ${fmt(r.mCh, 1)} kg/s → ${fmt(r.secondaryKW, 1)}`, kw(r.primaryKW + r.secondaryKW),
      'The cube law only holds when the system curve goes through zero. A differential-pressure setpoint keeps a floor under the head, so pump power falls slower than flow³.');
    if (r.cwKW > 0) add('cwpump', 'Pumps', 'Condenser pumps', 'P = n·ṁ_cw·g·H/η', `${r.n} × ${fmt(s.condFlowKgS, 1)} × 9.81 × ${fmt(c.cwHeadM, 1)} / ${c.pumpEff}`, kw(r.cwKW),
      'Constant flow, one pump per chiller. Lifting water to the top of an open tower is part of this head.');
    add('total', 'The plant', 'Plant power', 'P = chillers + tower fans + pumps', `${fmt(r.chillerKW, 1)} + ${fmt(r.fansKW, 1)} + ${fmt(r.pumpsKW, 1)}`, kw(r.totalKW),
      'What the meter sees for making chilled water this hour.');
    add('plantKwt', 'The plant', 'Plant kW/ton (all-in)', 'kW/ton = P_plant / (Q_delivered / 3.517)', `${fmt(r.totalKW, 1)} / ${fmt(U.tons(r.delivered), 1)}`, `${fmt(r.plantKwPerTon, 3)} kW/ton`,
      'The number that matters for the bill. A very good all-in water-cooled plant runs under about 0.7 kW/ton over a year; many run near 1.0.');
    add('unmet', 'The plant', 'Load not met', 'unmet = Q − Q_free − Q_chillers', `${fmt(r.loadKW, 0)} − ${fmt(r.econ.kw, 0)} − ${fmt(r.delivered - r.econ.kw, 0)}`, tons(r.unmetKW),
      'Heat the buildings wanted out but did not get: rooms drift warm.');
    return S;
  }

  // ---------- tiles ----------
  function tiles() {
    const r = res, u = r.unit;
    const Tt = (c) => `${fmt(U.F(c), 1)} °F<small>${fmt(c, 1)} °C</small>`;
    const list = [
      { id: 'plantKwt', v: `${fmt(r.plantKwPerTon, 3)}<small>kW/ton · ${fmt(r.totalKW, 0)} kW</small>`, k: 'Plant, all in' },
      { id: 'chKwt', v: `${fmt(r.chillerKwPerTon, 3)}<small>kW/ton · COP ${u ? fmt(u.efficiency, 2) : '–'}</small>`, k: 'Chillers alone' },
      { id: 'n', v: `${r.n} of ${r.N}<small>load needs ${r.nLoad}, flow ${r.nFlow}</small>`, k: 'Chillers running', bad: r.n > r.nLoad && p.staging !== 'best' },
      { id: 'plr', v: u ? `${fmt(100 * u.plr, 0)} %<small>${tons(u.outputKW)} each</small>` : '–', k: 'Load on each chiller' },
      { id: air() ? 'capft' : 'ecwtsp', v: Tt(r.ecwt), k: air() ? 'Air at the condenser' : 'Condenser water to chillers' },
      { id: 'dtch', v: `${fmt(U.dF(r.tEnt - p.chwsC), 1)} °F<small>design ${fmt(U.dF(p.designDTK), 1)} °F</small>`, k: 'ΔT across the chillers', bad: r.tEnt - p.chwsC < 0.7 * p.designDTK && r.n > 0 },
      { id: 'supply', v: Tt(r.tSupply), k: 'Supply to the buildings', bad: r.tSupply > p.chwsC + 0.1 },
      { id: 'lift', v: u ? `${fmt(U.dF(u.liftK), 0)} °F<small>${fmt(100 * u.secondLaw, 0)} % of Carnot</small>` : '–', k: 'Refrigerant lift' },
      r.tower ? { id: 'speed', v: `${fmt(100 * r.tower.speed, 0)} %<small>approach ${fmt(U.dF(r.tower.tOut - p.twbC), 1)} °F</small>`, k: 'Tower fans' } : null,
      { id: 'pumps', v: `${fmt(r.pumpsKW, 1)} kW<small>${fmt(r.pumpsKW / 0.7457, 0)} hp</small>`, k: 'Pumps' },
      r.econ.on ? { id: 'econ', v: `${fmt(U.tons(r.econ.kw), 0)} tons<small>${fmt(100 * r.econ.kw / r.loadKW, 0)} % of the load</small>`, k: 'Free cooling' } : null,
      { id: 'unmet', v: `${fmt(U.tons(r.unmetKW), 0)} tons<small>${fmt(r.unmetKW, 0)} kW</small>`, k: 'Load not met', bad: r.unmetKW > 1 },
    ].filter(Boolean);
    document.getElementById('tiles').innerHTML = list.map((t) =>
      `<button class="tile${t.bad ? ' bad' : ''}${t.id === openId ? ' open' : ''}" data-calc="${t.id}"><div class="v">${t.v}</div><div class="k">${t.k}</div></button>`).join('');
    document.body.dataset.kwt = fmt(r.plantKwPerTon, 3);
  }
  const tons = (kw) => `${fmt(U.tons(kw), 0)} tons`;
  document.getElementById('tiles').addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) openMath(b.dataset.calc); });
  function openMath(id, scroll) {
    const s = sheet.find((x) => x.id === id) || sheet.find((x) => x.id === 'plantKwt');
    openId = s.id;
    document.getElementById('math').innerHTML = `<b>${s.label}</b> <span class="muted">(${s.group})</span>
      <div class="eq"><span class="muted">formula</span> ${s.formula}</div>
      <div class="eq"><span class="muted">values</span> ${s.plug}</div>
      <div class="eq"><span class="muted">result</span> <b>${s.value}</b></div><p>${s.meaning}</p>`;
    document.querySelectorAll('[data-calc]').forEach((el) => { el.classList.toggle('open', el.dataset.calc === s.id); });
    if (scroll) document.getElementById('math').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function warnings() {
    const r = res, w = [];
    if (r.unmetKW > 1) w.push(`${fmt(U.tons(r.unmetKW), 0)} tons not met: ${r.loadKW > r.N * (r.unit ? r.unit.availKW : 0) ? 'the plant is too small for this load at these temperatures.' : 'the chillers cannot get the water cold enough with this flow and ΔT.'}`);
    for (const n of r.notes) w.push(n);
    if (r.unit) for (const n of r.unit.notes) w.push(n);
    const el = document.getElementById('warn');
    el.hidden = !w.length;
    el.innerHTML = [...new Set(w)].map((x) => `<p>${x}</p>`).join('');
  }

  // ---------- what changed ----------
  const MET = [
    { k: 'plantKwt', label: 'Plant kW/ton', f: (v) => fmt(v, 3) },
    { k: 'chKwt', label: 'Chiller kW/ton', f: (v) => fmt(v, 3) },
    { k: 'total', label: 'Plant power', f: (v) => `${fmt(v, 0)} kW` },
    { k: 'chKW', label: 'Chillers', f: (v) => `${fmt(v, 0)} kW` },
    { k: 'fans', label: 'Tower fans', f: (v) => `${fmt(v, 1)} kW` },
    { k: 'pumps', label: 'Pumps', f: (v) => `${fmt(v, 1)} kW` },
    { k: 'n', label: 'Chillers running', f: (v) => fmt(v) },
    { k: 'plr', label: 'Load on each', f: (v) => `${fmt(100 * v, 0)} %` },
    { k: 'ecwt', label: air() ? 'Condenser air' : 'Condenser water', f: (v) => `${fmt(U.F(v), 1)} °F` },
    { k: 'lift', label: 'Lift', f: (v) => `${fmt(U.dF(v), 1)} °F` },
    { k: 'supply', label: 'Supply to buildings', f: (v) => `${fmt(U.F(v), 1)} °F` },
    { k: 'free', label: 'Free cooling', f: (v) => `${fmt(U.tons(v), 0)} tons` },
    { k: 'unmet', label: 'Not met', f: (v) => `${fmt(U.tons(v), 0)} tons` },
  ];
  function whatChanged(c, vOld, vNew, sOld, sNew) {
    if (!sOld || vOld === vNew) return;
    const show = (v) => (c.type === 'select' ? (c.options.find(([k]) => k === String(v)) || [0, v])[1] : c.show(c.ui ? c.ui(v) : v));
    const rows = [];
    for (const m of MET) {
      const a = sOld[m.k], b = sNew[m.k];
      if (!isFinite(a) || !isFinite(b) || m.f(a) === m.f(b)) continue;
      rows.push(`<li>${m.label}: ${m.f(a)} → <b>${m.f(b)}</b></li>`);
    }
    document.getElementById('changed').innerHTML = `<b>What changed:</b> ${c.label} ${show(vOld)} → <b>${show(vNew)}</b>` +
      (rows.length ? `<ul>${rows.join('')}</ul>` : '<p class="muted">Nothing moved much.</p>');
  }

  // ---------- charts ----------
  const C = {};
  const host = (id) => document.getElementById(id);
  function charts() {
    const r = res, s = r.spec;
    const condTs = air() ? [55, 65, 80, 95] : [65, 75, 85];
    const cur = air() ? p.tdbC : r.ecwt;
    const cs = E.curveSweep(p, condTs.map(U.C).concat([cur]));
    const colors = ['--s1', '--s3', '--s4', '--s8'];
    const curve = { title: 'One chiller: kW/ton as the load changes', note: `${s.set.label}; leaving ${fmt(U.F(p.chwsC), 0)} °F`, unit: 'kW/ton', x: cs.x.map((f) => 100 * f),
      xLabel: 'load on the chiller (% of what it can make now)', hxFmt: (v) => `${fmt(v, 0)} % load`, vFmt: (v) => fmt(v, 3), yMin: 0,
      series: cs.series.map((sr, i) => ({ name: i < condTs.length ? `${condTs[i]} °F ${air() ? 'air' : 'ECWT'}` : `now ${fmt(U.F(cur), 0)} °F`, color: i < condTs.length ? colors[i] : '--ink', dash: i === condTs.length, data: sr.data })),
      marks: r.unit ? [{ x: 100 * r.unit.plr, label: `each chiller now ${fmt(100 * r.unit.plr, 0)} %`, color: '--ink' }] : [] };

    const ls = E.loadSweep(p);
    const split = { title: 'Where the plant\u2019s power goes, by load', note: `wet bulb ${fmt(U.F(p.twbC), 0)} °F`, unit: 'kW', x: ls.x, xLabel: 'campus load (tons)', group: 'load',
      hxFmt: (v) => `${fmt(v, 0)} tons`, vFmt: (v) => `${fmt(v, 0)} kW`, yMin: 0,
      series: [
        { name: 'total', color: '--ink', data: ls.rs.map((q) => q.totalKW) },
        { name: 'chillers', color: '--s1', data: ls.rs.map((q) => q.chillerKW) },
        { name: 'tower fans', color: '--s3', data: ls.rs.map((q) => q.fansKW) },
        { name: 'pumps', color: '--s2', data: ls.rs.map((q) => q.pumpsKW) },
      ], marks: [{ x: p.loadTons, label: 'now', color: '--ink' }] };
    const kwtLoad = { title: 'kW/ton by load, and chillers running', note: 'steps are chillers staging on', unit: 'kW/ton', x: ls.x, xLabel: 'campus load (tons)', group: "load", yMax: 2, yMaxHard: true,
      hxFmt: (v) => `${fmt(v, 0)} tons`, vFmt: (v) => fmt(v, 2), yMin: 0,
      series: [
        { name: 'plant kW/ton', color: '--ink', data: ls.rs.map((q) => q.plantKwPerTon) },
        { name: 'chillers kW/ton', color: '--s1', data: ls.rs.map((q) => q.chillerKwPerTon) },
        { name: 'chillers running ÷ 4', color: '--s7', dash: true, data: ls.rs.map((q) => q.n / 4) },
      ], marks: [{ x: p.loadTons, label: 'now', color: '--ink' }] };

    const ws = E.wbSweep(p);
    const wb = { title: 'Plant kW/ton as the wet bulb changes', note: `at ${fmt(p.loadTons)} tons`, unit: 'kW/ton', x: ws.x, xLabel: 'outdoor wet bulb (°F)', hxFmt: (v) => `${fmt(v, 0)} °F wet bulb`, vFmt: (v) => fmt(v, 3), yMin: 0,
      series: [
        { name: 'plant', color: '--ink', data: ws.rs.map((q) => q.plantKwPerTon) },
        { name: 'chillers', color: '--s1', data: ws.rs.map((q) => (q.chillerKW) / U.tons(Math.max(1e-9, q.delivered))) },
        { name: 'tower fans', color: '--s3', data: ws.rs.map((q) => q.fansKW / U.tons(Math.max(1e-9, q.delivered))) },
        { name: 'pumps', color: '--s2', data: ws.rs.map((q) => q.pumpsKW / U.tons(Math.max(1e-9, q.delivered))) },
        air() ? null : { name: 'condenser water °F ÷ 100', color: '--s4', dash: true, data: ws.rs.map((q) => U.F(q.ecwt) / 100) },
      ].filter(Boolean), marks: [{ x: U.F(p.twbC), label: 'now', color: '--ink' }] };

    const lf = E.liftSweep(p);
    const L = (pts) => pts.map((q) => U.dF(q.liftK));
    const lift = { title: 'The lift picture: COP against how far the heat is lifted', note: 'Carnot is the ceiling; the gap is the machine', unit: 'COP', xLabel: 'refrigerant lift (°F)',
      hxFmt: (v) => `lift ${fmt(v, 0)} °F`, vFmt: (v) => fmt(v, 2), yMin: 0,
      series: [
        { name: 'Carnot limit', color: '--s8', dash: true, x: L(lf.full), data: lf.full.map((q) => q.copCarnot) },
        { name: 'this chiller, full load', color: '--s1', x: L(lf.full), data: lf.full.map((q) => q.efficiency) },
        { name: 'this chiller, half load', color: '--s3', x: L(lf.half), data: lf.half.map((q) => q.efficiency) },
      ].concat(r.unit ? [{ name: 'now', color: '--ink', x: [U.dF(r.unit.liftK)], data: [r.unit.efficiency], dot: 0 }] : []),
      marks: r.unit ? [{ x: U.dF(r.unit.liftK), label: `now: COP ${fmt(r.unit.efficiency, 1)}, Carnot ${fmt(r.unit.copCarnot, 1)}`, color: '--ink', dash: true }] : [] };

    const ds = E.dtSweep(p);
    const dt1 = { title: 'Low ΔT syndrome: chillers running and supply water', note: `at ${fmt(p.loadTons)} tons`, unit: 'count / °F', x: ds.x, xLabel: 'ΔT the coils give back (°F)', group: 'dt',
      hxFmt: (v) => `coil ΔT ${fmt(v, 1)} °F`, vFmt: (v) => fmt(v, 1), yMin: 0,
      series: [
        { name: 'chillers running', color: '--s7', data: ds.rs.map((q) => q.n) },
        { name: 'needed for load alone', color: '--s7', dash: true, data: ds.rs.map((q) => q.nLoad) },
        { name: 'supply rise above setpoint (°F)', color: '--s8', data: ds.rs.map((q) => U.dF(q.tSupply - p.chwsC)) },
      ], marks: [{ x: U.dF(p.coilDTK), label: 'now', color: '--ink' }, { x: U.dF(p.designDTK), label: 'design', color: '--ink2', dash: true }] };
    const dt2 = { title: 'Low ΔT syndrome: what it costs', note: 'same load, same weather', unit: 'kW', x: ds.x, xLabel: 'ΔT the coils give back (°F)', group: 'dt',
      hxFmt: (v) => `coil ΔT ${fmt(v, 1)} °F`, vFmt: (v) => `${fmt(v, 0)} kW`, yMin: 0,
      series: [
        { name: 'plant', color: '--ink', data: ds.rs.map((q) => q.totalKW) },
        { name: 'pumps', color: '--s2', data: ds.rs.map((q) => q.pumpsKW) },
        { name: 'not met', color: '--s8', dash: true, data: ds.rs.map((q) => q.unmetKW) },
      ], marks: [{ x: U.dF(p.coilDTK), label: 'now', color: '--ink' }] };

    const ts = E.towerSweep(p);
    const tower = ts ? { title: 'Tower: approach and fan power against fan speed', note: `${fmt(U.tons(r.rejectKW), 0)} tons rejected, wet bulb ${fmt(U.F(p.twbC), 0)} °F`, unit: '°F / kW ÷ 10', x: ts.x.map((v) => 100 * v),
      xLabel: 'fan speed (%)', hxFmt: (v) => `fan ${fmt(v, 0)} %`, vFmt: (v) => fmt(v, 1), yMin: 0,
      series: [
        { name: 'approach (°F)', color: '--s3', data: ts.rs.map((q) => U.dF(q.approach)) },
        { name: 'fan power (kW ÷ 10), ∝ speed³', color: '--s2', data: ts.rs.map((q) => q.fanKW / 10) },
      ], marks: r.tower ? [{ x: 100 * r.tower.speed, label: 'now', color: '--ink' }] : [] } : null;

    const fx = []; for (let f = 0.1; f <= 1.0001; f += 0.05) fx.push(+f.toFixed(2));
    const aff = { title: 'Pump affinity: the cube law, and what a pressure setpoint does to it', note: 'power at part flow, % of design', unit: '% power', x: fx.map((f) => 100 * f),
      xLabel: 'flow (% of design)', hxFmt: (v) => `${fmt(v, 0)} % flow`, vFmt: (v) => `${fmt(v, 0)} %`, yMin: 0,
      series: [
        { name: 'ideal: flow³', color: '--s1', data: fx.map((f) => 100 * f * f * f) },
        { name: `with DP setpoint (${fmt(100 * p.dpFloorFrac, 0)} % of head)`, color: '--s2', data: fx.map((f) => 100 * f * E.loopHead(1, f, p.dpFloorFrac)) },
        { name: 'straight line (flow)', color: '--ink2', dash: true, data: fx.map((f) => 100 * f) },
      ], marks: [{ x: 100 * r.mSec / (r.N * s.evapFlowKgS), label: 'loop now', color: '--ink' }] };

    const specs = { curve, lift, split, kwtLoad, wb, dt1, dt2, tower, aff };
    const where = { curve: 'g-machine', lift: 'g-machine', split: 'g-plant', kwtLoad: 'g-plant', wb: 'g-weather', tower: 'g-weather', dt1: 'g-dt', dt2: 'g-dt', aff: 'g-pumps' };
    for (const [k, sp] of Object.entries(specs)) {
      if (!sp) { if (C[k]) { C[k].box.hidden = true; } continue; }
      if (C[k]) { C[k].box.hidden = false; C[k].update(sp); } else C[k] = XY.make(host(where[k]), sp);
    }
  }

  function renderSheet() {
    let html = '<table class="sheet"><thead><tr><th>Step</th><th>Formula</th><th>Values</th><th>Result</th></tr></thead><tbody>';
    let grp = null;
    for (const s of sheet) {
      if (s.group !== grp) { grp = s.group; html += `<tr class="grp"><td colspan="4">${grp}</td></tr>`; }
      html += `<tr data-calc="${s.id}" class="${s.id === openId ? 'open' : ''}"><td>${s.label}</td><td>${s.formula}</td><td>${s.plug}</td><td><b>${s.value}</b></td></tr>`;
    }
    host('sheet').innerHTML = html + '</tbody></table>';
  }
  host('sheet').addEventListener('click', (e) => { const t = e.target.closest('[data-calc]'); if (t) openMath(t.dataset.calc, true); });

  function verdict() {
    const r = res, parts = [];
    parts.push(`At <b>${fmt(p.loadTons)} tons</b> and a <b>${fmt(U.F(p.twbC), 0)} °F</b> wet bulb the plant uses <b>${fmt(r.totalKW, 0)} kW</b>, `
      + `<b>${fmt(r.plantKwPerTon, 2)} kW/ton</b> all in: chillers ${fmt(100 * r.chillerKW / r.totalKW || 0, 0)} %, tower fans ${fmt(100 * r.fansKW / r.totalKW || 0, 0)} %, pumps ${fmt(100 * r.pumpsKW / r.totalKW || 0, 0)} %.`);
    if (r.n > r.nLoad && p.staging !== 'best') parts.push(`<b>${r.n - r.nLoad} chiller${r.n - r.nLoad > 1 ? 's are' : ' is'} on for flow, not load</b>: the coils return ${fmt(U.dF(p.coilDTK), 1)} °F against a ${fmt(U.dF(p.designDTK), 1)} °F design.`);
    host('verdict').innerHTML = parts.join(' ');
  }

  function render() {
    tiles(); warnings(); openMath(openId); verdict(); charts(); renderSheet();
    window.Machines.mount(document.getElementById('machine'), window.Machines.chiller(res), (id) => openMath(id, true));
    document.body.dataset.ready = '1';
  }
  flush();
  Export.screen({ id: 'chiller', opts: () => ({ cfg: p }), title: 'Download this hour (every tile) as a CSV file; units in the header',
    extra: [{ label: 'Export load sweep CSV', kind: 'sweep' }, { label: 'Export kW/ton curves CSV', kind: 'curves' }, { label: 'Export wet-bulb sweep CSV', kind: 'wetbulb' }, { label: 'Export COP vs lift CSV', kind: 'lift' }] });
})();
