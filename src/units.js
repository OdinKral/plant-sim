/* units.js: the one place a screen turns an engine number (SI) into words in the reader's units (polish r4 2026-12-19).
 *
 * The engines are SI. Before round 4 every screen wrote "°F (°C)" by hand inside its own strings, so a units switch
 * meant editing every string. Now a screen asks for a KIND and an SI value:
 *   Units.q('T', 20)        -> "68 °F"            (IP)   "20 °C"            (SI)
 *   Units.qq('T', 20, 1)    -> "68.0 °F (20.0 °C)" (IP)  "20.0 °C (68.0 °F)" (SI)   the site's "both" look, flipped
 *   Units.v('P', 100)       -> 341.2142 (MBH)      Units.back('P', 341.2) -> kW again
 *   Units.sym('flow')       -> "gpm" | "L/s"
 * The pick lives in localStorage 'plant-sim.units' ('IP' | 'SI'), the key Controls and Trend logs already shared.
 * shell.js reads ?units=IP|SI from a link (before any screen script runs) and puts the switch on every screen.
 * Kinds below; a new kind needs a row here and a line in tests/units.test.js.
 * Browser: window.Units. Node: module.exports (tests).
 */
(function (root) {
  'use strict';
  const KEY = 'plant-sim.units';
  // kind: { ip, si: symbols; toIP(si) -> IP number; toSI(si) -> SI display number (default: same); dIP / dSI: default digits }
  // The SI value passed in is the ENGINE's unit (named in `base`), which is not always the SI display unit (kg/s -> L/s).
  const id = (x) => x;
  const KINDS = {
    T: { base: '°C', ip: '°F', si: '°C', toIP: (c) => c * 1.8 + 32, fromIP: (f) => (f - 32) / 1.8 },
    dT: { base: 'K', ip: '°F', si: 'K', toIP: (k) => k * 1.8, fromIP: (f) => f / 1.8 },
    P: { base: 'kW', ip: 'MBH', si: 'kW', toIP: (kw) => kw * 3.412142, fromIP: (m) => m / 3.412142 }, // heat
    btuh: { base: 'kW', ip: 'Btu/h', si: 'W', toIP: (kw) => kw * 3412.142, fromIP: (b) => b / 3412.142, toSI: (kw) => kw * 1000, fromSI: (w) => w / 1000 },
    cool: { base: 'kW', ip: 'tons', si: 'kW', toIP: (kw) => kw / 3.516853, fromIP: (t) => t * 3.516853 }, // cooling
    flow: { base: 'kg/s', ip: 'gpm', si: 'L/s', toIP: (kgs) => (kgs / 998) * 15850.32, fromIP: (g) => (g / 15850.32) * 998, toSI: (kgs) => kgs / 0.998, fromSI: (l) => l * 0.998 }, // water
    lps: { base: 'L/s', ip: 'gpm', si: 'L/s', toIP: (l) => l * 15.85032, fromIP: (g) => g / 15.85032 }, // water, already in L/s
    air: { base: 'm³/s', ip: 'cfm', si: 'm³/s', toIP: (m3s) => m3s * 2118.88, fromIP: (c) => c / 2118.88 },
    vol: { base: 'L', ip: 'gal', si: 'L', toIP: (l) => l / 3.785, fromIP: (g) => g * 3.785 },
    area: { base: 'm²', ip: 'ft²', si: 'm²', toIP: (m2) => m2 * 10.76391, fromIP: (f) => f / 10.76391 },
    len: { base: 'm', ip: 'ft', si: 'm', toIP: (m) => m / 0.3048, fromIP: (f) => f * 0.3048 },
    dia: { base: 'mm', ip: 'in', si: 'mm', toIP: (mm) => mm / 25.4, fromIP: (i) => i * 25.4 },
    head: { base: 'kPa', ip: 'ft', si: 'kPa', toIP: (kpa) => kpa / 2.98898, fromIP: (ft) => ft * 2.98898 }, // of water
    pa: { base: 'Pa', ip: 'in. w.c.', si: 'Pa', toIP: (pa) => pa / 249.089, fromIP: (i) => i * 249.089 }, // air side
    uval: { base: 'W/m²·K', ip: 'Btu/h·ft²·°F', si: 'W/m²·K', toIP: (u) => u / 5.678263, fromIP: (u) => u * 5.678263 },
    kwPerTon: { base: 'kW/kW', ip: 'kW/ton', si: 'kW/kW', toIP: (r) => r * 3.516853, fromIP: (r) => r / 3.516853 }, // input per cooling
    wm: { base: 'W/m', ip: 'Btu/h·ft', si: 'W/m', toIP: (w) => w * 1.04007, fromIP: (b) => b / 1.04007 },
    cond: { base: 'W/m·K', ip: 'Btu/h·ft·°F', si: 'W/m·K', toIP: (k) => k / 1.730735, fromIP: (k) => k * 1.730735 },
    grains: { base: 'kg/kg', ip: 'gr/lb', si: 'g/kg', toIP: (w) => w * 7000, fromIP: (g) => g / 7000, toSI: (w) => w * 1000, fromSI: (g) => g / 1000 },
    energy: { base: 'kWh', ip: 'MMBtu', si: 'MWh', toIP: (kwh) => kwh * 0.003412142, fromIP: (m) => m / 0.003412142, toSI: (kwh) => kwh / 1000, fromSI: (m) => m * 1000 }, // heat over a year
    speed: { base: 'm/s', ip: 'fpm', si: 'm/s', toIP: (ms) => ms * 196.85, fromIP: (f) => f / 196.85 }, // air in a duct or coil face
    wind: { base: 'm/s', ip: 'mph', si: 'm/s', toIP: (ms) => ms * 2.236936, fromIP: (m) => m / 2.236936 },
    enth: { base: 'kJ/kg', ip: 'Btu/lb', si: 'kJ/kg', toIP: (h) => h / 2.326 + 7.686, fromIP: (b) => (b - 7.686) * 2.326 }, // moist air: ASHRAE IP zero is 0 °F, SI zero is 0 °C
    dEnth: { base: 'kJ/kg', ip: 'Btu/lb', si: 'kJ/kg', toIP: (h) => h / 2.326, fromIP: (b) => b * 2.326 }, // an enthalpy DIFFERENCE
    solar: { base: 'W/m²', ip: 'Btu/h·ft²', si: 'W/m²', toIP: (w) => w / 3.154591, fromIP: (b) => b * 3.154591 },
    kpa: { base: 'kPa', ip: 'psi', si: 'kPa', toIP: (k) => k / 6.894757, fromIP: (p) => p * 6.894757 }, // refrigerant, water pressure
    eui: { base: 'kWh/m²', ip: 'kBtu/ft²', si: 'kWh/m²', toIP: (k) => k * 0.3169983, fromIP: (b) => b / 0.3169983 }, // a year's energy per floor area
    kbtu: { base: 'kWh', ip: 'kBtu', si: 'kWh', toIP: (kwh) => kwh * 3.412142, fromIP: (b) => b / 3.412142 },
    flowPerCool: { base: 'gpm/ton', ip: 'gpm/ton', si: 'L/s per kW', toIP: id, fromIP: id, toSI: (g) => g / (15.85032 * 3.516853), fromSI: (l) => l * 15.85032 * 3.516853 }, // condenser flow per cooling; the chiller engine takes gpm/ton
    mass: { base: 'kg', ip: 'lb', si: 'kg', toIP: (kg) => kg / 0.45359237, fromIP: (lb) => lb * 0.45359237 }, // CO₂ and the like (polish r5)
    tonne: { base: 't', ip: 'short tons', si: 't', toIP: (t) => t / 0.90718474, fromIP: (st) => st * 0.90718474 }, // big masses: tonnes vs short tons (2,000 lb)
    // more kinds above this line; each needs a round trip (automatic) and, if contract.U has it, an agreement line in tests/units.test.js
  };
  for (const k of Object.values(KINDS)) { k.toSI = k.toSI || id; k.fromSI = k.fromSI || id; }

  // Every symbol above, in plain words (polish r6 2026-12-19): the units half of the glossary. tools/stamp-pages.js writes them into
  // docs/help/glossary.md and src/glossary.js; tests/units.test.js fails if a kind's symbol has no name here.
  const NAMES = {
    '°F': 'degrees Fahrenheit', '°C': 'degrees Celsius', K: 'kelvin: a temperature difference of one degree Celsius',
    MBH: 'thousand Btu per hour, a rate of heat (1 MBH = 0.293 kW)', kW: 'kilowatt, a rate of energy (heat or electricity)',
    'Btu/h': 'British thermal units per hour, a rate of heat (3,412 Btu/h = 1 kW)', W: 'watt',
    tons: 'tons of cooling: 12,000 Btu/h (3.517 kW)', 'short tons': 'US tons of 2,000 lb (0.907 t), for CO\u2082', t: 'tonnes (1,000 kg)',
    gpm: 'US gallons per minute, a water flow', 'L/s': 'litres per second', cfm: 'cubic feet per minute, an air flow',
    'm³/s': 'cubic metres per second', gal: 'US gallons', L: 'litres', 'ft²': 'square feet', 'm²': 'square metres',
    ft: 'feet (also feet of water head, a pump\u2019s push)', m: 'metres', in: 'inches', mm: 'millimetres',
    'in. w.c.': 'inches of water column, a small air pressure (1 in. w.c. = 249 Pa)', Pa: 'pascals, a pressure',
    'Btu/h·ft²·°F': 'U-value in IP: heat through one square foot per degree of difference',
    'W/m²·K': 'U-value in SI: heat through one square metre per kelvin of difference',
    'kW/ton': 'kilowatts of electricity per ton of cooling: lower is better', 'kW/kW': 'kilowatts of electricity per kilowatt of cooling',
    'Btu/h·ft': 'heat per foot of pipe or bore', 'W/m': 'watts per metre of pipe or bore',
    'Btu/h·ft·°F': 'thermal conductivity in IP', 'W/m·K': 'thermal conductivity in SI',
    'gr/lb': 'grains of water per pound of dry air (7,000 grains = 1 lb)', 'g/kg': 'grams of water per kilogram of dry air',
    MMBtu: 'million Btu, an amount of heat (about 10 therms)', MWh: 'megawatt-hours, a thousand kWh',
    fpm: 'feet per minute, an air speed', 'm/s': 'metres per second', mph: 'miles per hour',
    'Btu/lb': 'Btu per pound of dry air (enthalpy)', 'kJ/kg': 'kilojoules per kilogram of dry air (enthalpy)',
    'Btu/h·ft²': 'sunshine (or heat) per square foot', 'W/m²': 'watts per square metre',
    psi: 'pounds per square inch, a pressure', kPa: 'kilopascals, a pressure',
    'kBtu/ft²': 'thousand Btu per square foot of floor in a year (energy use intensity)', 'kWh/m²': 'kilowatt-hours per square metre of floor in a year',
    kBtu: 'thousand Btu, an amount of energy', kWh: 'kilowatt-hours, an amount of energy',
    'gpm/ton': 'gallons per minute of water per ton of cooling', 'L/s per kW': 'litres per second per kilowatt of cooling',
    lb: 'pounds', kg: 'kilograms',
  };
  // The symbols a screen marks with <abbr> on first use: the ones a newcomer cannot guess (°F and kW they can).
  const GLOSS_MARK = ['MBH', 'gpm', 'cfm', 'fpm', 'in. w.c.', 'gr/lb', 'MMBtu', 'kBtu', 'kW/ton', 'psi', 'kBtu/ft²', 'gpm/ton'];

  let store = null; // tests swap in a plain object
  function storage() {
    if (store) return store;
    try { return root.localStorage || null; } catch (e) { return null; } // a private window may throw
  }
  function mode() {
    let m = null;
    try { const s = storage(); m = s && s.getItem(KEY); } catch (e) { /* ignore */ }
    return m === 'SI' ? 'SI' : 'IP'; // IP first is the site's default
  }
  const listeners = [];
  // Set the pick. Tells listeners (screens that redraw in place); returns whether anyone listened, so shell.js
  // can reload the page for a screen that did not register (its sliders were built in the old units).
  function set(m) {
    m = m === 'SI' ? 'SI' : 'IP';
    try { const s = storage(); if (s) s.setItem(KEY, m); } catch (e) { /* private window: this page only */ }
    if (root.document) prose(root.document, m);
    for (const f of listeners) f(m);
    if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') root.dispatchEvent(new root.CustomEvent('plant-sim:units', { detail: m })); // the shell's switch follows
    return listeners.length > 0;
  }
  const onChange = (f) => { listeners.push(f); };

  const fmt = (v, d) => (Number.isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–');
  const K = (kind) => { const k = KINDS[kind]; if (!k) throw new Error('units.js: no kind ' + kind); return k; };
  const ip = (m) => (m || mode()) === 'IP';
  const v = (kind, si, m) => (ip(m) ? K(kind).toIP(si) : K(kind).toSI(si)); // display number
  const back = (kind, shown, m) => (ip(m) ? K(kind).fromIP(shown) : K(kind).fromSI(shown)); // display number -> engine SI
  const sym = (kind, m) => (ip(m) ? K(kind).ip : K(kind).si);
  const other = (m) => (ip(m) ? 'SI' : 'IP');
  // digits: one number for both, or [ipDigits, siDigits]
  const dig = (d, m) => (Array.isArray(d) ? (ip(m) ? d[0] : d[1]) : d || 0);
  const q = (kind, si, d, m) => `${fmt(v(kind, si, m), dig(d, m))} ${sym(kind, m)}`;
  const qOther = (kind, si, d, m) => q(kind, si, d, other(m)); // the other system, with its own digits when d is a pair
  const qq = (kind, si, d, m) => `${q(kind, si, d, m)} (${qOther(kind, si, d, m)})`;
  // tile-style: primary, then the other in <small> (boiler tiles, AHU tiles)
  const qs = (kind, si, d, m) => `${q(kind, si, d, m)}<small>${qOther(kind, si, d, m)}</small>`;

  // A slider written in IP display units (the screens' habit: min/max/step in °F, MBH ...) seen in the current units.
  // Returns { min, max, step, ui(si) -> shown, back(shown) -> si }. In IP it is the slider as written.
  function slider(kind, ipMin, ipMax, ipStep, m) {
    const k = K(kind);
    if (ip(m)) return { min: ipMin, max: ipMax, step: ipStep, ui: k.toIP, back: k.fromIP };
    const a = k.toSI(k.fromIP(ipMin)), b = k.toSI(k.fromIP(ipMax));
    const raw = Math.abs(k.toSI(k.fromIP(ipStep)) - k.toSI(k.fromIP(0)));
    const e = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / e;
    const step = +((f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * e).toPrecision(6);
    const snap = (x, dir) => +(dir(x / step) * step).toPrecision(10);
    return { min: snap(Math.min(a, b), Math.floor), max: snap(Math.max(a, b), Math.ceil), step, ui: k.toSI, back: k.fromSI };
  }
  // A screen's custom slider ranges are kept in display units, so each units system keeps its own (boiler-ranges, boiler-ranges-si).
  const rangeKey = (key, m) => (ip(m) ? key : key + '-si');

  // Static prose (polish r6 2026-12-19): a number written into a page's HTML follows the switch when it is marked
  //   <span data-units="T" data-si="54.44">130 °F</span>            -> q   ("54 °C" in SI)
  //   <span data-units="T" data-si="54.44" data-both>130 °F (54 °C)</span> -> qq  ("54 °C (130 °F)")
  // data-digits = digits (default 0). The HTML keeps the IP words, so the page reads right without JavaScript. shell.js runs
  // this once when the page is ready and set() runs it again. A standard's own wording (AHRI "80 °F in") stays unmarked.
  function prose(rootEl, m) {
    if (!rootEl || !rootEl.querySelectorAll) return 0;
    let n = 0;
    for (const el of rootEl.querySelectorAll('[data-units][data-si]')) {
      const kind = el.getAttribute('data-units'), si = Number(el.getAttribute('data-si'));
      if (!KINDS[kind] || !Number.isFinite(si)) continue;
      const d = Number(el.getAttribute('data-digits')) || 0;
      el.textContent = el.hasAttribute('data-both') ? qq(kind, si, d, m) : q(kind, si, d, m);
      n += 1;
    }
    return n;
  }

  const api = { KEY, KINDS, NAMES, GLOSS_MARK, mode, set, onChange, prose, fmt, v, back, sym, q, qq, qs, qOther, slider, rangeKey, _store: (s) => { store = s; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Units = api;
})(typeof window !== 'undefined' ? window : this);
