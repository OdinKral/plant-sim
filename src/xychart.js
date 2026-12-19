/* xychart.js: small canvas x-y line charts with a shared hover line (no library).
 * Lifted from ground-app.js's chart() so other screens can use it; ground-app.js still has its own copy (fold it in later).
 *   const c = XYChart.make(hostEl, spec); c.update(newSpec);
 * spec: { title, note, unit, x (shared) | series[i].x, series: [{ name, color: '--s1', data, dash, width, points (dots, no line) }], xLabel,
 *         yMin, yMax, marks: [{ x, label, color, dash }], hlines: [{ y, label, color }], group (charts sharing a hover),
 *         hxFmt(x), vFmt(v), height, xTicks(lo, hi) -> [[v, label]] }
 */
(function (root) {
  'use strict';
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const fmt = (v, d) => (isFinite(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const charts = [];
  let hover = null;

  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) hi = lo + 1;
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(8));
    return out;
  }

  function make(host, spec) {
    const box = document.createElement('div');
    box.className = 'chart';
    box.innerHTML = '<h3><span class="t"></span><span class="n"></span></h3><div class="legend"></div><canvas role="img"></canvas><div class="read muted">\u00a0</div>';
    host.appendChild(box);
    const c = { box, canvas: box.querySelector('canvas'), spec };
    c.update = (sp) => { c.spec = sp; head(c); draw(c); };
    c.canvas.addEventListener('mousemove', (e) => {
      if (!c.geom) return;
      const r = c.canvas.getBoundingClientRect();
      hover = { g: c.spec.group || c, x: c.geom.inv(e.clientX - r.left) };
      charts.forEach(draw);
    });
    c.canvas.addEventListener('mouseleave', () => { hover = null; charts.forEach(draw); });
    charts.push(c);
    if (window.ResizeObserver) new ResizeObserver(() => draw(c)).observe(c.canvas); // redraw when the layout settles
    head(c); draw(c);
    return c;
  }
  function head(c) {
    const sp = c.spec;
    c.canvas.style.height = (sp.height || 200) + 'px';
    c.box.querySelector('.t').textContent = sp.title;
    c.box.querySelector('.n').textContent = sp.note || '';
    c.canvas.setAttribute('aria-label', sp.title);
    c.box.querySelector('.legend').innerHTML = sp.series.map((s) =>
      `<span><i class="${s.dash ? 'dash' : ''}" style="background-color:${s.dash ? 'transparent' : css(s.color)};color:${css(s.color)}"></i>${s.name}</span>`).join('');
  }
  function draw(c) {
    const { canvas, spec } = c;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    const pad = { l: 52, r: 12, t: 10, b: 30 };
    const w = cw - pad.l - pad.r, h = ch - pad.t - pad.b;
    let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
    for (const s of spec.series) {
      const xs = s.x || spec.x;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v) || !isFinite(xs[i])) continue;
        xLo = Math.min(xLo, xs[i]); xHi = Math.max(xHi, xs[i]); yLo = Math.min(yLo, v); yHi = Math.max(yHi, v);
      }
    }
    if (spec.xRange) [xLo, xHi] = spec.xRange;
    if (spec.yMin !== undefined) yLo = Math.min(yLo, spec.yMin);
    if (spec.yMax !== undefined) yHi = spec.yMaxHard ? spec.yMax : Math.max(yHi, spec.yMax);
    for (const m of spec.hlines || []) { yLo = Math.min(yLo, m.y); yHi = Math.max(yHi, m.y); }
    if (!isFinite(yLo)) { yLo = 0; yHi = 1; }
    if (!isFinite(xLo)) { xLo = 0; xHi = 1; }
    const span = yHi - yLo || 1;
    const yt = niceTicks(yLo - 0.04 * span, yHi + 0.04 * span, 4);
    yLo = Math.min(yLo, yt[0]); yHi = Math.max(yHi, yt[yt.length - 1]);
    if (!(xHi > xLo)) xHi = xLo + 1;
    const X = (v) => pad.l + ((v - xLo) / (xHi - xLo)) * w;
    const Y = (v) => pad.t + h - ((v - yLo) / (yHi - yLo)) * h;
    c.geom = { inv: (px) => xLo + ((px - pad.l) / w) * (xHi - xLo) };
    g.font = '11px system-ui, sans-serif';
    g.lineWidth = 1; g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2');
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of yt) {
      g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(pad.l + w, Y(v)); g.stroke();
      g.fillText(spec.yFmt ? spec.yFmt(v) : v.toLocaleString('en-US'), pad.l - 6, Y(v));
    }
    g.save(); g.translate(11, pad.t + h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(spec.unit || '', 0, 0); g.restore();
    g.textAlign = 'center'; g.textBaseline = 'top';
    const xt = spec.xTicks ? spec.xTicks(xLo, xHi) : niceTicks(xLo, xHi, 7).map((v) => [v, v.toLocaleString('en-US')]);
    for (const [v, lab] of xt) { if (v < xLo - 1e-9 || v > xHi + 1e-9) continue; g.fillText(lab, X(v), pad.t + h + 5); }
    g.fillText(spec.xLabel || '', pad.l + w / 2, pad.t + h + 17);
    for (const m of spec.hlines || []) {
      g.strokeStyle = css(m.color || '--ink2'); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(pad.l, Y(m.y)); g.lineTo(pad.l + w, Y(m.y)); g.stroke(); g.setLineDash([]);
      g.fillStyle = css(m.color || '--ink2'); g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText(m.label, pad.l + w - 2, Y(m.y) - 1);
    }
    g.save(); g.beginPath(); g.rect(pad.l, pad.t, w, h); g.clip();
    for (const s of spec.series) {
      const xs = s.x || spec.x;
      g.strokeStyle = css(s.color); g.lineWidth = s.width || 2; g.setLineDash(s.dash ? [5, 4] : []);
      if (s.points) { // a scatter: one dot per value, no line (why.html, energy signature)
        g.fillStyle = css(s.color);
        for (let i = 0; i < s.data.length; i++) if (isFinite(s.data[i]) && isFinite(xs[i])) { g.beginPath(); g.arc(X(xs[i]), Y(s.data[i]), 4, 0, Math.PI * 2); g.fill(); }
        g.setLineDash([]); continue;
      }
      g.beginPath();
      let pen = false;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v) || !isFinite(xs[i])) { pen = false; continue; }
        if (pen) g.lineTo(X(xs[i]), Y(v)); else { g.moveTo(X(xs[i]), Y(v)); pen = true; }
      }
      g.stroke(); g.setLineDash([]);
      if (s.dot !== undefined && isFinite(s.data[s.dot])) {
        g.fillStyle = css(s.color); g.beginPath(); g.arc(X(xs[s.dot]), Y(s.data[s.dot]), 5, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    let row = 0;
    for (const m of spec.marks || []) {
      if (!isFinite(m.x) || m.x < xLo || m.x > xHi) continue;
      g.strokeStyle = css(m.color || '--ink'); g.lineWidth = m.width || 1.5; g.setLineDash(m.dash ? [3, 3] : []);
      g.beginPath(); g.moveTo(X(m.x), pad.t); g.lineTo(X(m.x), pad.t + h); g.stroke(); g.setLineDash([]);
      g.fillStyle = css(m.color || '--ink'); g.textBaseline = 'top';
      const right = X(m.x) > pad.l + w - 80;
      g.textAlign = right ? 'right' : 'left';
      g.fillText(m.label, X(m.x) + (right ? -3 : 3), pad.t + 12 + 12 * (row++ % 3));
    }
    const read = c.box.querySelector('.read');
    const mine = hover && (hover.g === (spec.group || c));
    if (mine && hover.x >= xLo && hover.x <= xHi) {
      const parts = [];
      g.strokeStyle = css('--ink2'); g.lineWidth = 1;
      g.beginPath(); g.moveTo(X(hover.x), pad.t); g.lineTo(X(hover.x), pad.t + h); g.stroke();
      for (const s of spec.series) {
        const xs = s.x || spec.x;
        let bi = -1, bd = Infinity;
        for (let i = 0; i < xs.length; i++) { const d = Math.abs(xs[i] - hover.x); if (d < bd && isFinite(s.data[i])) { bd = d; bi = i; } }
        if (bi < 0) continue;
        const v = s.data[bi];
        g.fillStyle = css(s.color); g.strokeStyle = css('--surface'); g.lineWidth = 2;
        g.beginPath(); g.arc(X(xs[bi]), Y(v), 4, 0, Math.PI * 2); g.fill(); g.stroke();
        parts.push(`${s.name} ${spec.vFmt ? spec.vFmt(v) : fmt(v, 2)}`);
      }
      read.textContent = `${spec.hxFmt ? spec.hxFmt(hover.x) : fmt(hover.x, 1)} · ${parts.join(' · ')}`;
    } else read.textContent = '\u00a0';
  }
  window.addEventListener('resize', () => charts.forEach(draw));
  root.XYChart = { make, niceTicks };
})(window);
