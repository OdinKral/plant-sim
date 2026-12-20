/* plot.js: small SVG charts for campus-sim screens (no library): line, stacked bars, scatter, psychrometric chart.
 * Colours are the CSS variables in style.css (--s1..--s8), so light and dark both work. One y-axis per chart.
 * Each function draws into a host element (replacing what was there) and returns nothing. Browser only: window.Plot.
 */
(function (root) {
  'use strict';
  const W = 640, PAD = { l: 52, r: 12, t: 10, b: 26 };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ticks(lo, hi, n) {
    if (!(hi > lo)) hi = lo + 1;
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }
  function range(arrs, pad0) {
    let lo = Infinity, hi = -Infinity;
    for (const a of arrs) for (const v of a) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (pad0) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const t = ticks(lo, hi, 4);
    return [Math.min(lo, t[0]), Math.max(hi, t[t.length - 1]), t];
  }
  function frame(spec, H) {
    return `<div class="chart"><h3>${esc(spec.title)}<span>${spec.note || ''}</span></h3>` +
      (spec.legend ? `<div class="legend">${spec.legend.map((s) => `<span><i style="background:var(${s.color})"></i>${esc(s.name)}</span>`).join('')}</div>` : '') +
      `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title)}" class="plot">`;
  }
  function axes(X, Y, xt, yt, H, yUnit) {
    let s = '';
    for (const v of yt) s += `<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tick" x="${PAD.l - 6}" y="${Y(v) + 3.5}" text-anchor="end">${v.toLocaleString()}</text>`;
    for (const t of xt) s += `<text class="tick" x="${X(t.v)}" y="${H - 8}" text-anchor="middle">${esc(t.label)}</text>`;
    s += `<text class="tick" transform="translate(11 ${(H - PAD.b + PAD.t) / 2}) rotate(-90)" text-anchor="middle">${esc(yUnit || '')}</text>`;
    return s;
  }
  function hover(host, n, X0, X1, onHover) {
    const svg = host.querySelector('svg.plot');
    if (!svg || !onHover) return;
    const guide = svg.querySelector('.guide');
    svg.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(n - 1, Math.round((x - X0) / (X1 - X0) * (n - 1))));
      if (guide) { const gx = X0 + (n > 1 ? i / (n - 1) : 0) * (X1 - X0); guide.setAttribute('x1', gx); guide.setAttribute('x2', gx); guide.style.display = ''; }
      onHover(i);
    });
    svg.addEventListener('mouseleave', () => { if (guide) guide.style.display = 'none'; onHover(null); });
  }

  // Line chart. spec: { title, note, x: [n numbers], xTicks: [{v,label}], series: [{ name, color:'--s1', data, dash? }],
  //   yUnit, mark?: index to ring, bands?: [{ from, to, color }] (x ranges shaded), onHover?(i) }
  function line(host, spec) {
    const H = spec.height || 210, n = spec.x.length;
    const [lo, hi, yt] = range(spec.series.map((s) => s.data), spec.zero);
    const x0 = spec.x[0], x1 = spec.x[n - 1];
    const X = (v) => PAD.l + (v - x0) / (x1 - x0 || 1) * (W - PAD.l - PAD.r);
    const Y = (v) => PAD.t + (hi - v) / (hi - lo) * (H - PAD.t - PAD.b);
    let s = frame(Object.assign({ legend: spec.series }, spec), H);
    for (const b of spec.bands || []) s += `<rect x="${X(b.from)}" y="${PAD.t}" width="${Math.max(0, X(b.to) - X(b.from))}" height="${H - PAD.t - PAD.b}" style="fill:var(${b.color});opacity:.12"/>`;
    s += axes(X, Y, spec.xTicks || [], yt, H, spec.yUnit);
    if (lo < 0 && hi > 0) s += `<line class="zero" x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    for (const sr of spec.series) {
      let d = '', pen = false;
      sr.data.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(spec.x[i]).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; });
      s += `<path d="${d}" style="stroke:var(${sr.color})" class="ln${sr.dash ? ' dash' : ''}"/>`;
      if (spec.mark !== undefined && Number.isFinite(sr.data[spec.mark])) s += `<circle cx="${X(spec.x[spec.mark])}" cy="${Y(sr.data[spec.mark])}" r="4.5" style="fill:var(${sr.color})" class="mk"/>`;
    }
    s += `<line class="guide" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" style="display:none"/></svg><div class="read muted"></div></div>`;
    host.innerHTML = s;
    hover(host, n, X(x0), X(x1), spec.onHover && ((i) => { host.querySelector('.read').innerHTML = i === null ? '' : spec.onHover(i); }));
  }

  // Stacked bars, + up and − down, with an optional net line. spec: { title, note, labels: [n], parts: [{ name, color, data }],
  //   net?: { name, color, data }, yUnit, onHover?(i) }
  function stack(host, spec) {
    const H = spec.height || 240, n = spec.labels.length;
    const up = new Array(n).fill(0), dn = new Array(n).fill(0);
    for (const p of spec.parts) p.data.forEach((v, i) => { if (v > 0) up[i] += v; else dn[i] += v; });
    const [lo, hi, yt] = range([up, dn, spec.net ? spec.net.data : []], true);
    const bw = (W - PAD.l - PAD.r) / n;
    const X = (i) => PAD.l + (i + 0.5) * bw;
    const Y = (v) => PAD.t + (hi - v) / (hi - lo) * (H - PAD.t - PAD.b);
    const legend = spec.parts.concat(spec.net ? [spec.net] : []);
    let s = frame(Object.assign({ legend }, spec), H);
    const every = Math.max(1, Math.ceil(n / 12));
    s += axes((v) => X(v), Y, spec.labels.map((l, i) => ({ v: i, label: i % every === 0 ? l : '' })), yt, H, spec.yUnit);
    for (let i = 0; i < n; i++) {
      let pu = 0, pd = 0;
      for (const p of spec.parts) {
        const v = p.data[i];
        if (!(Math.abs(v) > 0)) continue;
        const a = v > 0 ? pu : pd, b = a + v;
        s += `<rect x="${(X(i) - bw * 0.42).toFixed(1)}" width="${(bw * 0.84).toFixed(1)}" y="${Y(Math.max(a, b)).toFixed(1)}" height="${Math.abs(Y(a) - Y(b)).toFixed(1)}" style="fill:var(${p.color})"/>`;
        if (v > 0) pu = b; else pd = b;
      }
    }
    s += `<line class="zero" x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    if (spec.net) {
      const d = spec.net.data.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
      s += `<path d="${d}" style="stroke:var(${spec.net.color})" class="ln net"/>`;
    }
    s += `<line class="guide" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" style="display:none"/></svg><div class="read muted"></div></div>`;
    host.innerHTML = s;
    hover(host, n, X(0), X(n - 1), spec.onHover && ((i) => { host.querySelector('.read').innerHTML = i === null ? '' : spec.onHover(i); }));
  }

  // Scatter. spec: { title, note, series: [{ name, color, x, y, r? }], xUnit, yUnit, lines?: [{ x1,y1,x2,y2,color,dash? }],
  //   vlines?: [{ x, color, label }] }
  function scatter(host, spec) {
    const H = spec.height || 260;
    const [xlo, xhi, xt] = range(spec.series.map((s) => s.x));
    const [lo, hi, yt] = range(spec.series.map((s) => s.y), true);
    const X = (v) => PAD.l + (v - xlo) / (xhi - xlo) * (W - PAD.l - PAD.r);
    const Y = (v) => PAD.t + (hi - v) / (hi - lo) * (H - PAD.t - PAD.b);
    let s = frame(Object.assign({ legend: spec.series }, spec), H);
    s += axes(X, Y, ticks(xlo, xhi, 10).map((v) => ({ v, label: v + (spec.xUnit || '') })), yt, H, spec.yUnit);
    s += `<line class="zero" x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    for (const sr of spec.series) for (let i = 0; i < sr.x.length; i++) {
      if (!Number.isFinite(sr.y[i])) continue;
      s += `<circle cx="${X(sr.x[i]).toFixed(1)}" cy="${Y(sr.y[i]).toFixed(1)}" r="${sr.r || 1.6}" style="fill:var(${sr.color})" class="dot"/>`;
    }
    const clampX = (v) => Math.max(xlo, Math.min(xhi, v));
    for (const l of spec.lines || []) s += `<line x1="${X(clampX(l.x1))}" y1="${Y(l.y1)}" x2="${X(clampX(l.x2))}" y2="${Y(l.y2)}" style="stroke:var(${l.color})" class="ln${l.dash ? ' dash' : ''}"/>`;
    for (const v of spec.vlines || []) if (v.x >= xlo && v.x <= xhi) s += `<line x1="${X(v.x)}" x2="${X(v.x)}" y1="${PAD.t}" y2="${H - PAD.b}" style="stroke:var(${v.color})" class="ln dash"/><text class="tick lab" x="${X(v.x) + 4}" y="${PAD.t + 12}">${esc(v.label)}</text>`;
    host.innerHTML = s + '</svg></div>';
  }

  // Psychrometric chart in the reader's units (units.js; polish r4 2026-12-19): IP °F and grains per lb, or SI °C and g/kg.
  // spec: { title, note, P (psychro engine), p Pa, cloud: [{ tdb, w }] (°C, kg/kg), points: [{ tdb, w, color, label, r }] }
  function psych(host, spec) {
    const P = spec.P, p = spec.p, H = spec.height || 320;
    const si = !!(root.Units && root.Units.mode() === 'SI');
    const t0 = si ? -25 : -10, t1 = si ? 40 : 105, g1 = si ? 26 : 180, dt = si ? 0.5 : 1; // the same window, rounded per system
    const tv = (c) => (si ? c : c * 1.8 + 32), C = (t) => (si ? t : (t - 32) / 1.8); // °C <-> shown temperature
    const wv = (w) => w * (si ? 1000 : 7000); // kg/kg -> shown moisture
    const X = (t) => PAD.l + (t - t0) / (t1 - t0) * (W - PAD.l - PAD.r);
    const Y = (g) => PAD.t + (g1 - g) / g1 * (H - PAD.t - PAD.b);
    let s = frame(spec, H);
    s += axes(X, Y, ticks(t0, t1, 10).map((v) => ({ v, label: v + (si ? '°C' : '°F') })), ticks(0, g1, 6), H, si ? 'g water / kg dry air' : 'grains / lb dry air');
    const curve = (rh) => {
      let d = '';
      for (let t = t0; t <= t1; t += dt) { const g = Math.min(g1, wv(P.wFromRH(C(t), rh, p))); d += (d ? 'L' : 'M') + X(t).toFixed(1) + ' ' + Y(g).toFixed(1); if (g >= g1) break; }
      return d;
    };
    for (const rh of [0.2, 0.4, 0.6, 0.8]) s += `<path d="${curve(rh)}" class="rhl"/>`;
    s += `<path d="${curve(1)}" class="sat"/>`;
    for (const rh of [0.2, 0.4, 0.6, 0.8]) { const t = si ? 15 : 60; const g = wv(P.wFromRH(C(t), rh, p)); if (g < g1) s += `<text class="tick lab" x="${X(t)}" y="${Y(g) - 3}">${rh * 100}%</text>`; }
    for (const pt of spec.cloud || []) s += `<circle cx="${X(tv(pt.tdb)).toFixed(1)}" cy="${Y(wv(pt.w)).toFixed(1)}" r="1.3" class="dot cloud"/>`;
    for (const pt of spec.points || []) s += `<circle cx="${X(tv(pt.tdb)).toFixed(1)}" cy="${Y(wv(pt.w)).toFixed(1)}" r="${pt.r || 5}" style="fill:var(${pt.color})" class="mk"/>` +
      (pt.label ? `<text class="tick lab" x="${X(tv(pt.tdb)) + 7}" y="${Y(wv(pt.w)) - 6}">${esc(pt.label)}</text>` : '');
    host.innerHTML = s + '</svg></div>';
  }

  root.Plot = { line, stack, scatter, psych, ticks };
})(window);
