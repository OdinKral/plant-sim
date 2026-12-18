/* Tiny canvas charts for plant-sim: line charts over time with a shared hover line, and one scatter.
 * No library. One y-axis per chart, recessive grid, 2px lines, legend in HTML. */
(function (root) {
  'use strict';
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function niceTicks(lo, hi, n) {
    if (!isFinite(lo) || !isFinite(hi)) return [0];
    if (hi - lo < 1e-9) { hi = lo + 1; }
    const raw = (hi - lo) / n;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  function extent(series, key) {
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const v of s[key || 'data']) if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo, hi];
  }

  const charts = [];
  let hoverIdx = null;

  function make(container, spec) {
    const box = document.createElement('div');
    box.className = 'chart';
    box.innerHTML = `<h3>${spec.title}<span>${spec.note || ''}</span></h3><div class="legend"></div><canvas role="img"></canvas>`;
    container.appendChild(box);
    const canvas = box.querySelector('canvas');
    canvas.setAttribute('aria-label', spec.title);
    const chart = { box, canvas, spec };
    chart.update = (newSpec) => { chart.spec = newSpec; legend(chart); draw(chart); };
    legend(chart);
    canvas.addEventListener('mousemove', (e) => {
      if (chart.spec.kind === 'scatter') return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const { pad, w } = chart.geom;
      const xs = chart.spec.x;
      const t = chart.xLo + ((x - pad.l) / w) * (chart.xHi - chart.xLo);
      const i = Math.max(0, Math.min(xs.length - 1, Math.round((t - xs[0]) / (xs[1] - xs[0]))));
      setHover(i);
    });
    canvas.addEventListener('mouseleave', () => setHover(null));
    charts.push(chart);
    draw(chart);
    return chart;
  }

  function legend(chart) {
    chart.box.querySelector('.legend').innerHTML = chart.spec.series
      .map((s) => `<span><i class="${s.dash ? 'dash' : ''}" style="background-color:${s.dash ? 'transparent' : css(s.color)};color:${css(s.color)}"></i>${s.name}</span>`)
      .join('');
  }

  function setHover(i) {
    hoverIdx = i;
    charts.forEach(draw);
    if (root.onChartHover) root.onChartHover(i);
  }

  function draw(chart) {
    const { canvas, spec } = chart;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    const pad = { l: 46, r: 10, t: 8, b: 22 };
    const w = cw - pad.l - pad.r, h = ch - pad.t - pad.b;
    chart.geom = { pad, w, h };
    const scatter = spec.kind === 'scatter';
    let [xLo, xHi] = scatter ? extent(spec.series, 'x') : [spec.x[0], spec.x[spec.x.length - 1]];
    if (spec.xMin !== undefined) xLo = spec.xMin;
    if (spec.xMax !== undefined) xHi = spec.xMax;
    let [yLo, yHi] = extent(spec.series);
    if (spec.yMin !== undefined) yLo = Math.min(yLo, spec.yMin);
    if (spec.yMax !== undefined) yHi = Math.max(yHi, spec.yMax);
    if (!isFinite(yLo)) { yLo = 0; yHi = 1; }
    const yt = niceTicks(yLo, yHi, 4);
    yLo = Math.min(yLo, yt[0]); yHi = Math.max(yHi, yt[yt.length - 1]);
    if (yHi - yLo < 1e-9) yHi = yLo + 1;
    if (!(xHi > xLo)) xHi = xLo + 1;
    chart.xLo = xLo; chart.xHi = xHi;
    const X = (v) => pad.l + ((v - xLo) / (xHi - xLo)) * w;
    const Y = (v) => pad.t + h - ((v - yLo) / (yHi - yLo)) * h;

    g.font = '11px system-ui, sans-serif';
    g.lineWidth = 1;
    g.strokeStyle = css('--grid');
    g.fillStyle = css('--ink2');
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of yt) {
      g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(pad.l + w, Y(v)); g.stroke();
      g.fillText(v.toLocaleString(), pad.l - 6, Y(v));
    }
    g.save(); g.translate(10, pad.t + h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center';
    g.fillText(spec.unit, 0, 0); g.restore();
    g.textAlign = 'center'; g.textBaseline = 'top';
    if (scatter) {
      for (const v of niceTicks(xLo, xHi, 6)) g.fillText(v + (spec.xUnit || ''), X(v), pad.t + h + 6);
    } else {
      for (let d = 0; d * 24 <= xHi; d++) {
        const x = X(d * 24);
        g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, pad.t + h); g.stroke();
        if (d * 24 + 12 < xHi) g.fillText(DAYS[d % 7], X(d * 24 + 12), pad.t + h + 6);
      }
    }

    for (const s of spec.series) {
      g.strokeStyle = g.fillStyle = css(s.color);
      if (scatter) {
        g.globalAlpha = s.alpha || 0.5;
        for (let i = 0; i < s.data.length; i++) {
          if (!isFinite(s.data[i])) continue;
          g.beginPath(); g.arc(X(s.x[i]), Y(s.data[i]), s.r || 2.2, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
        continue;
      }
      g.lineWidth = 2;
      g.setLineDash(s.dash ? [5, 4] : []);
      g.beginPath();
      let pen = false;
      for (let i = 0; i < s.data.length; i++) {
        const v = s.data[i];
        if (!isFinite(v)) { pen = false; continue; }
        const x = X(spec.x[i]), y = Y(v);
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke();
      g.setLineDash([]);
    }
    if (!scatter && hoverIdx !== null && hoverIdx < spec.x.length) {
      const x = X(spec.x[hoverIdx]);
      g.strokeStyle = css('--ink2'); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, pad.t + h); g.stroke();
      for (const s of spec.series) {
        const v = s.data[hoverIdx];
        if (!isFinite(v)) continue;
        g.fillStyle = css(s.color); g.strokeStyle = css('--surface'); g.lineWidth = 2;
        g.beginPath(); g.arc(x, Y(v), 4, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }
  }

  window.addEventListener('resize', () => charts.forEach(draw));
  root.Charts = { make, DAYS };
})(window);
