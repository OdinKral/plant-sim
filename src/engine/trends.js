/* engine/trends.js: BAS-style trend logging for the campus sim. Pure functions, no DOM, no dependencies.
 *
 * A POINT is one named, trendable number (outdoor air temp, chiller kW per ton, a pump's on/off).
 * The REGISTRY lists points; the RECORDER reads every point at each simulated timestep into a STORE
 * (one shared time column, one Float64Array per point); RESAMPLE rolls a store up to 1/5/15/30/60-minute
 * or daily rows (avg / min / max / last / first); the CSV writer turns that into a file with ISO timestamps
 * and the unit of every column in the header cell, in SI or IP.
 *
 * Time is minutes since the sim epoch: 2029-01-01 00:00, a Monday, in a non-leap year (8760 hours), so hour
 * index h of the contract (docs/ENGINE.md) is minute 60*h. Timestamps are written as naive local sim time
 * (no zone, no "Z"): this is a made-up calendar, not a wall clock.
 *
 * Values are held in SI (docs/ENGINE.md); IP is applied at export/display only.
 * Naming scheme: docs/POINTS.md. Everything here is invented data.
 *
 * Works in the browser (window.Engine.trends) and in Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.trends = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPOCH_MS = Date.UTC(2029, 0, 1, 0, 0, 0); // a Monday
  const MIN_PER_DAY = 1440;

  // ---------- time ----------
  const pad = (n, w) => String(n).padStart(w || 2, '0');
  /** minutes since epoch -> 'YYYY-MM-DDTHH:MM:SS' (sep ' ' for the Excel-friendly form) */
  function isoOf(tMin, sep) {
    const d = new Date(EPOCH_MS + Math.round(tMin * 60) * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}${sep || 'T'}${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  /** 'YYYY-MM-DD[T ]HH:MM[:SS]' -> minutes since epoch */
  function minOfIso(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?$/.exec(String(s).trim());
    if (!m) return NaN;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - EPOCH_MS) / 60000;
  }
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** 'Mon Jan 1 06:00' for screens */
  function labelOf(tMin) {
    const d = new Date(EPOCH_MS + Math.round(tMin) * 60000);
    const dow = DOW[Math.floor(tMin / MIN_PER_DAY) % 7 < 0 ? (Math.floor(tMin / MIN_PER_DAY) % 7) + 7 : Math.floor(tMin / MIN_PER_DAY) % 7];
    return `${dow} ${MON[d.getUTCMonth()]} ${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }

  // ---------- units: SI is stored, IP is shown ----------
  // SI unit -> { default IP unit }, and the converters for every pair we use. Names are plain ASCII so a CSV
  // opens the same everywhere ('degF', not '°F'); PRETTY has the screen forms.
  const CONV = {
    'degC>degF': (c) => c * 1.8 + 32,
    'ddegC>ddegF': (d) => d * 1.8, // a temperature DIFFERENCE (supply minus return)
    'kW>MBH': (k) => k * 3.412142,
    'kW>ton': (k) => k / 3.516853,
    'kg/s>gpm': (k) => (k / 998) * 15850.32,
    'm3/s>cfm': (m) => m * 2118.88,
    'W/m2>Btu/h-ft2': (w) => w * 0.316998,
    'kg/kg>gr/lb': (w) => w * 7000,
    'kJ/kg>Btu/lb': (h) => h * 0.429923,
    'Pa>inWC': (p) => p / 249.089,
    'm/s>mph': (v) => v * 2.236936,
    'kWh>kWh': (v) => v,
  };
  const DEFAULT_IP = { degC: 'degF', ddegC: 'ddegF', kW: 'MBH', 'kg/s': 'gpm', 'm3/s': 'cfm', 'W/m2': 'Btu/h-ft2', 'kg/kg': 'gr/lb',
    'kJ/kg': 'Btu/lb', Pa: 'inWC', 'm/s': 'mph' };
  const PRETTY = { degC: '\u00b0C', degF: '\u00b0F', ddegC: '\u0394\u00b0C', ddegF: '\u0394\u00b0F', 'W/m2': 'W/m\u00b2', 'm3/s': 'm\u00b3/s',
    'Btu/h-ft2': 'Btu/h\u00b7ft\u00b2', 'gr/lb': 'gr/lb', 'kW/ton': 'kW/ton' };
  const pretty = (u) => PRETTY[u] || u;

  const KINDS = ['analog', 'binary', 'multistate'];

  /** the unit a point is shown/exported in: 'SI' or 'IP' */
  function unitOf(def, system) {
    if (system !== 'IP' || def.kind !== 'analog') return def.unit;
    return def.ipUnit || DEFAULT_IP[def.unit] || def.unit;
  }
  /** SI value -> value in `system` */
  function convert(def, v, system) {
    if (system !== 'IP' || def.kind !== 'analog' || !Number.isFinite(v)) return v;
    const ip = def.ipUnit || DEFAULT_IP[def.unit];
    if (!ip || ip === def.unit) return v;
    const f = CONV[`${def.unit}>${ip}`];
    if (!f) throw new Error(`no conversion ${def.unit} -> ${ip}`);
    return f(v);
  }

  // ---------- points and the registry ----------
  const ID_RE = /^[A-Z0-9][A-Z0-9_-]*(\/[A-Z0-9][A-Z0-9_-]*){1,5}$/; // CAMPUS/ALDER/ZONE_T  PLANT/CH-1/KW_PER_TON

  /** def: { id, unit, kind, desc, source (screen id), read(ctx) -> number, name?, ipUnit?, states?, isDefault? } */
  function createRegistry() {
    const points = new Map();
    let version = 0;
    let cache = null;
    function add(def) {
      const d = Object.assign({ kind: 'analog', desc: '', source: '', unit: '' }, def);
      if (!ID_RE.test(d.id)) throw new Error(`point id "${d.id}" must look like CAMPUS/ALDER/ZONE_T (upper case, 2-6 parts, A-Z 0-9 _ -)`);
      if (!KINDS.includes(d.kind)) throw new Error(`point ${d.id}: kind must be one of ${KINDS.join(', ')}`);
      if (d.kind === 'analog' && !d.unit) throw new Error(`point ${d.id}: an analog point needs a unit`);
      if (d.kind === 'binary') { d.unit = d.unit || 'on/off'; }
      if (d.kind === 'multistate') {
        if (!Array.isArray(d.states) || d.states.length < 2) throw new Error(`point ${d.id}: a multistate point needs states: [...]`);
        d.unit = d.unit || 'state';
      }
      if (d.kind === 'analog' && d.ipUnit && d.ipUnit !== d.unit && !CONV[`${d.unit}>${d.ipUnit}`]) throw new Error(`point ${d.id}: no conversion ${d.unit} -> ${d.ipUnit}`);
      if (points.has(d.id)) throw new Error(`point ${d.id} is already registered`);
      if (typeof d.read !== 'function') d.read = null; // a point may be fed with recorder.set() instead
      d.name = d.name || d.id.split('/').slice(1).join(' ').replace(/_/g, ' ');
      points.set(d.id, d);
      version++;
      return d;
    }
    /** one-liners bound to a screen: const t = reg.forScreen('chiller'); t.analog('PLANT/CH-1/KW', 'kW', 'chiller electric input', c => c.ch1.kW) */
    function forScreen(source) {
      return {
        analog: (id, unit, desc, read, o) => add(Object.assign({ id, unit, kind: 'analog', desc, read, source }, o)),
        binary: (id, desc, read, o) => add(Object.assign({ id, kind: 'binary', desc, read, source }, o)),
        multi: (id, states, desc, read, o) => add(Object.assign({ id, kind: 'multistate', states, desc, read, source }, o)),
      };
    }
    const get = (id) => points.get(id);
    function list() { if (!cache || cache.v !== version) cache = { v: version, a: [...points.values()] }; return cache.a; }
    /** every word must appear in the id, name, description or source */
    function search(q) {
      const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
      return list().filter((d) => { const hay = `${d.id} ${d.name} ${d.desc} ${d.source}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
    }
    /** nested { CAMPUS: { ALDER: { ZONE_T: def } } } by id segments */
    function tree() {
      const t = {};
      for (const d of list()) { let n = t; const parts = d.id.split('/'); parts.forEach((p, i) => { if (i === parts.length - 1) n[p] = d; else n = n[p] = n[p] || {}; }); }
      return t;
    }
    return { add, forScreen, get, list, search, tree, has: (id) => points.has(id), get size() { return points.size; } };
  }

  // ---------- the store: one time column, one Float64Array per point (NaN = no sample) ----------
  function createStore() {
    let cap = 1024, n = 0;
    let times = new Float64Array(cap);
    const cols = new Map();
    const growArr = (a) => { const b = new Float64Array(cap); b.set(a); return b; };
    function ensure(id) {
      if (!cols.has(id)) cols.set(id, new Float64Array(cap).fill(NaN));
      return cols.get(id);
    }
    /** t in minutes; values {id: number}. The same t again overwrites that row; an earlier t is an error. */
    function append(t, values) {
      if (!Number.isFinite(t)) throw new Error('trend time must be a finite number of minutes');
      let row;
      if (n && t === times[n - 1]) row = n - 1;
      else if (n && t < times[n - 1]) throw new Error(`trend time went backwards: ${t} after ${times[n - 1]}`);
      else {
        if (n === cap) { cap *= 2; times = growArr(times); for (const [k, c] of cols) cols.set(k, (() => { const b = new Float64Array(cap).fill(NaN); b.set(c); return b; })()); }
        row = n++;
        times[row] = t;
        for (const c of cols.values()) c[row] = NaN;
      }
      for (const id in values) { const v = values[id]; ensure(id)[row] = Number.isFinite(v) ? v : NaN; }
      return row;
    }
    return {
      append,
      get n() { return n; },
      get times() { return times.subarray(0, n); },
      ids: () => [...cols.keys()],
      has: (id) => cols.has(id),
      col: (id) => (cols.has(id) ? cols.get(id).subarray(0, n) : null),
      range: () => (n ? [times[0], times[n - 1]] : null),
      bytes: () => (cols.size + 1) * cap * 8,
      clear() { n = 0; cols.clear(); },
      /** plain-object copy for IndexedDB / structured clone */
      dump() { const o = { times: times.slice(0, n), cols: {} }; for (const [k, c] of cols) o.cols[k] = c.slice(0, n); return o; },
      load(o) { this.clear(); for (let i = 0; i < o.times.length; i++) { const v = {}; for (const k in o.cols) v[k] = o.cols[k][i]; append(o.times[i], v); } },
    };
  }

  /** The recorder: at each simulated step call sample(tMin, ctx); every registered point with a read() is read from ctx. */
  function createRecorder(registry, opts) {
    const store = (opts && opts.store) || createStore();
    let only = opts && opts.ids ? new Set(opts.ids) : null; // null = every registered point
    function sample(tMin, ctx) {
      const values = {};
      for (const d of registry.list()) {
        if (!d.read || (only && !only.has(d.id))) continue;
        let v;
        try { v = d.read(ctx); } catch (e) { v = NaN; }
        if (typeof v === 'boolean') v = v ? 1 : 0;
        values[d.id] = v;
      }
      return store.append(tMin, values);
    }
    /** direct feed for points with no read(): set(tMin, { 'PLANT/CH-1/KW': 120 }) */
    const set = (tMin, values) => store.append(tMin, values);
    return { store, sample, set, only: (ids) => { only = ids ? new Set(ids) : null; } };
  }

  // ---------- resampling ----------
  const INTERVALS = [
    { label: 'every sample', min: 0 }, { label: '1 min', min: 1 }, { label: '5 min', min: 5 }, { label: '15 min', min: 15 },
    { label: '30 min', min: 30 }, { label: 'hourly', min: 60 }, { label: 'daily', min: MIN_PER_DAY },
  ];
  const AGGS = ['avg', 'min', 'max', 'last', 'first'];

  function lowerBound(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }

  /** o: { intervalMin (0 = raw), agg: 'auto'|'avg'|'min'|'max'|'last'|'first' | {id: agg}, from, to (minutes, [from,to)), registry }.
   *  'auto': analog -> avg, binary and multistate -> last (use 'max' for "was on at any time", 'avg' for the on-fraction).
   *  Bucket start is the row's time. Samples are evenly spaced, so avg is the plain mean of the NaN-free samples.
   *  Empty buckets inside the span give NaN rows, so the output is regular. Returns { times, cols: {id: Float64Array}, intervalMin }. */
  function resample(store, ids, o) {
    o = o || {};
    const iv = Math.max(0, Math.round(o.intervalMin || 0));
    const t = store.times;
    const lo = lowerBound(t, o.from === undefined ? -Infinity : o.from);
    const hi = lowerBound(t, o.to === undefined ? Infinity : o.to);
    const out = { times: null, cols: {}, intervalMin: iv };
    if (hi <= lo) { out.times = new Float64Array(0); for (const id of ids) out.cols[id] = new Float64Array(0); return out; }
    if (!iv) {
      out.times = t.slice(lo, hi);
      for (const id of ids) { const c = store.col(id); out.cols[id] = c ? c.slice(lo, hi) : new Float64Array(hi - lo).fill(NaN); }
      return out;
    }
    const b0 = Math.floor(t[lo] / iv), bl = Math.floor(t[hi - 1] / iv);
    const nb = bl - b0 + 1;
    if (nb > 2e6) throw new Error(`${nb} rows is too many: pick a longer interval or a shorter range`);
    out.times = new Float64Array(nb);
    for (let b = 0; b < nb; b++) out.times[b] = (b0 + b) * iv;
    for (const id of ids) {
      const col = store.col(id);
      const res = new Float64Array(nb).fill(NaN);
      out.cols[id] = res;
      if (!col) continue;
      let agg = typeof o.agg === 'object' && o.agg ? o.agg[id] : o.agg;
      if (!agg || agg === 'auto') { const d = o.registry && o.registry.get(id); agg = d && d.kind !== 'analog' ? 'last' : 'avg'; }
      if (!AGGS.includes(agg)) throw new Error(`unknown aggregation "${agg}"`);
      const cnt = new Float64Array(nb);
      for (let i = lo; i < hi; i++) {
        const v = col[i];
        if (v !== v) continue;
        const b = Math.floor(t[i] / iv) - b0;
        const c = cnt[b]++;
        if (c === 0) res[b] = v;
        else if (agg === 'avg') res[b] += v;
        else if (agg === 'min') { if (v < res[b]) res[b] = v; }
        else if (agg === 'max') { if (v > res[b]) res[b] = v; }
        else if (agg === 'last') res[b] = v;
        // 'first': keep the first
      }
      if (agg === 'avg') for (let b = 0; b < nb; b++) if (cnt[b] > 1) res[b] /= cnt[b];
    }
    return out;
  }

  /** min / max / mean / count over [from, to) of one column */
  function stats(store, id, from, to) {
    const c = store.col(id), t = store.times;
    if (!c) return null;
    const lo = lowerBound(t, from === undefined ? -Infinity : from), hi = lowerBound(t, to === undefined ? Infinity : to);
    let min = Infinity, max = -Infinity, sum = 0, n = 0;
    for (let i = lo; i < hi; i++) { const v = c[i]; if (v !== v) continue; if (v < min) min = v; if (v > max) max = v; sum += v; n++; }
    return n ? { min, max, mean: sum / n, count: n } : { min: NaN, max: NaN, mean: NaN, count: 0 };
  }

  // ---------- CSV (RFC 4180) ----------
  const needsQuote = /[",\r\n]/;
  const quote = (s) => { s = String(s); return needsQuote.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  /** rows: array of arrays of strings/numbers -> text with CRLF line ends and a final CRLF */
  function writeCSV(rows) { return rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n'; }
  /** text -> array of arrays of strings. Handles quoted fields, "" escapes, CR LF or LF, embedded newlines, a BOM. */
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [], f = '', q = false, i = 0, any = false;
    while (i < text.length) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += ch; i++; continue;
      }
      if (ch === '"') { q = true; any = true; i++; continue; }
      if (ch === ',') { row.push(f); f = ''; any = true; i++; continue; }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        i++;
        row.push(f); rows.push(row); row = []; f = ''; any = false;
        continue;
      }
      f += ch; any = true; i++;
    }
    if (any || f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  /** number -> text: 7 significant digits, no trailing noise, empty for "no value" */
  function fmtNum(v) { return Number.isFinite(v) ? String(Number(v.toPrecision(7))) : ''; }

  /** table: { times, cols: {id: array} } from resample(); ids = column order.
   *  o: { registry, units: 'SI'|'IP', header: 'id'|'name', timeFormat: 'iso'|'excel' }.
   *  Header cell = `<id or name> [<unit>]`, e.g. "CAMPUS/WEATHER/OAT [degF]". Missing values are empty cells. */
  function toCSV(table, ids, o) {
    o = o || {};
    const reg = o.registry, sys = o.units === 'IP' ? 'IP' : 'SI';
    const defs = ids.map((id) => (reg && reg.get(id)) || { id, name: id, unit: '', kind: 'analog' });
    const head = ['Timestamp'].concat(defs.map((d) => `${o.header === 'name' ? d.name : d.id} [${unitOf(d, sys)}]`));
    const sep = o.timeFormat === 'excel' ? ' ' : 'T';
    const rows = [head];
    const n = table.times.length;
    for (let i = 0; i < n; i++) {
      const r = [isoOf(table.times[i], sep)];
      for (let k = 0; k < ids.length; k++) r.push(fmtNum(convert(defs[k], table.cols[ids[k]][i], sys)));
      rows.push(r);
    }
    return writeCSV(rows);
  }

  /** Reads a trends CSV back: { ids (or names), units, times (minutes), cols: {id: Float64Array} } */
  function parseTrendCSV(text) {
    const rows = parseCSV(text).filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
    if (!rows.length) throw new Error('empty CSV');
    const head = rows[0];
    if (head[0] !== 'Timestamp') throw new Error('first header cell must be "Timestamp"');
    const ids = [], units = [];
    for (const h of head.slice(1)) {
      const m = /^(.*) \[(.*)\]$/.exec(h);
      if (!m) throw new Error(`header cell "${h}" has no [unit]`);
      ids.push(m[1]); units.push(m[2]);
    }
    const n = rows.length - 1;
    const times = new Float64Array(n);
    const cols = {};
    ids.forEach((id) => { cols[id] = new Float64Array(n); });
    for (let i = 0; i < n; i++) {
      const r = rows[i + 1];
      times[i] = minOfIso(r[0]);
      ids.forEach((id, k) => { const s = r[k + 1]; cols[id][i] = s === undefined || s === '' ? NaN : Number(s); });
    }
    return { ids, units, times, cols };
  }

  /** file name like trend_2029-01-01_to_2029-01-08_hourly_IP.csv */
  function fileName(fromMin, toMin, intervalMin, system) {
    const iv = (INTERVALS.find((x) => x.min === intervalMin) || { label: intervalMin + 'min' }).label.replace(/\s+/g, '');
    return `trend_${isoOf(fromMin).slice(0, 10)}_to_${isoOf(toMin).slice(0, 10)}_${iv === 'everysample' ? 'raw' : iv}_${system}.csv`;
  }

  // ---------- psychrometrics for the outdoor-air points (ASHRAE Fundamentals ch. 1, sea-level pressure) ----------
  // Same formulas the building engine uses (src/engine/psychro.js on feat/building-loads-1218); kept here so this
  // module has no dependency. Inputs: dry bulb °C and relative humidity 0-1.
  const P_ATM = 101325;
  function satPa(tC) { // saturation pressure over water (T>=0 °C) or ice (T<0), Hyland-Wexler
    const T = tC + 273.15;
    if (tC >= 0) return Math.exp(-5800.2206 / T + 1.3914993 - 0.048640239 * T + 4.1764768e-5 * T * T - 1.4452093e-8 * T ** 3 + 6.5459673 * Math.log(T));
    return Math.exp(-5674.5359 / T + 6.3925247 - 0.009677843 * T + 6.2215701e-7 * T * T + 2.0747825e-9 * T ** 3 - 9.484024e-13 * T ** 4 + 4.1635019 * Math.log(T));
  }
  const wFromRH = (tC, rh) => { const pw = rh * satPa(tC); return (0.621945 * pw) / (P_ATM - pw); };
  function dewPoint(tC, rh) { // invert satPa by bisection (accurate, no correlation range limits)
    const pw = rh * satPa(tC);
    if (!(pw > 0)) return -60;
    let lo = -60, hi = tC;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (satPa(m) < pw) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  const enthalpy = (tC, w) => 1.006 * tC + w * (2501 + 1.86 * tC); // kJ/kg dry air
  function wetBulb(tC, rh) { // thermodynamic wet bulb: find t* with h(t*, sat) - (w_sat(t*) - w)·4.186·t* = h(t, w)
    const w = wFromRH(tC, rh);
    let lo = dewPoint(tC, rh) - 0.01, hi = tC + 1e-9;
    const f = (ts) => { const ws = wFromRH(ts, 1); return ((1.006 * ts + ws * (2501 + 1.86 * ts)) - (ws - w) * 4.186 * ts) - enthalpy(tC, w); };
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
    return Math.min(tC, (lo + hi) / 2);
  }
  const psychro = { satPa, wFromRH, dewPoint, enthalpy, wetBulb };

  return {
    EPOCH_MS, MIN_PER_DAY, KINDS, INTERVALS, AGGS, CONV, DEFAULT_IP,
    isoOf, minOfIso, labelOf, unitOf, convert, pretty,
    createRegistry, createStore, createRecorder, resample, stats,
    shared: createRegistry(), // the one registry the trend screen reads; screens register on it (docs/POINTS.md)
    sources: [], // things the trend screen can run fast: { id, label, points: [ids], run(opts, recorder, progress) }
    writeCSV, parseCSV, fmtNum, toCSV, parseTrendCSV, fileName, psychro,
  };
});
