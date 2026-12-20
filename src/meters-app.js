/* meters-app.js: the electric meter screen (meters.html). Draws on src/engine/meters.js; no library.
 * Instance-specific values come from ONE config: src/config.js (window.CampusConfig: campus name, building list, and its
 * 'meters' key) through Engine.meters.fromCampusConfig, merged over Engine.meters.DEFAULT_CONFIG.
 * Relative URLs only; no host or port anywhere.
 * URL parameters (for screenshots and sharing a view): ?day=247&hour=16&node=main&month=9&shave=30&type=rolling&len=15 */
(function () {
  'use strict';
  const M = window.Engine.meters;
  const over = M.fromCampusConfig(window.CampusConfig); // campus name, buildings and the config's own 'meters' key
  const t0 = performance.now();
  const model = M.run(over);
  const cfg = model.cfg, tree = model.tree;
  const $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const fmt = M.num, money = M.money;
  // Units (polish r4 2026-12-19): electricity stays kW / kWh; floor area and per-area numbers follow the units switch.
  const X = window.Units;
  const A = () => X.sym('area'); // ft² | m²
  const perA = (vPerSf) => vPerSf * (X.mode() === 'IP' ? 1 : 10.76391); // a number per ft² -> per the reader's area
  const area = (sf) => X.q('area', sf / 10.76391);
  const q = new URLSearchParams(location.search);
  const dark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

  // optional trend registry (campus-trends), when that module is on the page
  if (window.Engine.trends && window.Engine.trends.createRegistry) {
    try { window.CampusMeters = { model, registry: (function () { const r = window.Engine.trends.createRegistry(); M.registerTrends(r, model, 'meters'); return r; })() }; } catch (e) { window.CampusMeters = { model, error: String(e) }; }
  } else window.CampusMeters = { model };

  // ---------- state ----------
  const main = model.kw('main');
  let peakHour = 0; for (let h = 0; h < M.HOURS; h++) if (main[h] > main[peakHour]) peakHour = h;
  const st = {
    day: +(q.get('day') || M.hourInfo(peakHour).doy), hour: +(q.get('hour') || M.hourInfo(peakHour).hourOfDay),
    node: q.get('node') && tree.byId[q.get('node')] ? q.get('node') : 'main',
    month: +(q.get('month') || 0), shave: +(q.get('shave') || 25), type: q.get('type') || 'block', len: +(q.get('len') || 15),
    open: new Set(['main', 'plant']), tariff: JSON.parse(JSON.stringify(cfg.tariff)), playing: false, demandDay: null,
  };
  const hourIdx = () => st.day * 24 + st.hour;

  const USE_COLOR = { lighting: '--s4', plug: '--s7', fans: '--s1', pumps: '--s3', chillers: '--s2', tower: '--s5', heatpumps: '--s8', boilerAux: '--s6', other: '--ink2', unmetered: '--line', losses: '--ink' };
  const useColor = (u) => css(USE_COLOR[u] || '--ink2');
  const USE_LABEL = M.END_USE_LABEL;

  // ---------- canvas helpers ----------
  function canvas(id, hCss) {
    const c = $(id), dpr = window.devicePixelRatio || 1, w = Math.max(280, c.parentElement.clientWidth);
    c.style.height = hCss + 'px'; c.width = Math.round(w * dpr); c.height = Math.round(hCss * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hCss);
    g.font = '12px system-ui, sans-serif';
    return { c, g, w, h: hCss };
  }
  function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1)))); const m = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * p >= v); return m * p; }
  function ticks(lo, hi, n) { const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw); const out = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(+v.toFixed(6)); return out; }
  function frame(C, pad, ylo, yhi, ytitle, xt) {
    const { g, w, h } = C; const x0 = pad.l, x1 = w - pad.r, y0 = h - pad.b, y1 = pad.t;
    g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2'); g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of ticks(ylo, yhi, 5)) { const y = y0 - (v - ylo) / (yhi - ylo) * (y0 - y1); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.fillText(fmt(v), x0 - 5, y); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const [x, label] of xt || []) { g.fillText(label, x, y0 + 4); }
    g.save(); g.translate(10, (y0 + y1) / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillStyle = css('--ink2'); g.fillText(ytitle, 0, 0); g.restore();
    return { x0, x1, y0, y1, X: (f) => x0 + f * (x1 - x0), Y: (v) => y0 - (v - ylo) / (yhi - ylo) * (y0 - y1) };
  }
  const label = (g, text, x, y, color, align) => { g.fillStyle = color || css('--ink'); g.textAlign = align || 'left'; g.textBaseline = 'alphabetic'; g.fillText(text, x, y); };
  function legend(el, items) { el.innerHTML = items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join(''); }
  const hourLabels = (f) => [0, 3, 6, 9, 12, 15, 18, 21, 24].map((hh) => [f(hh / 24), (hh % 24 === 0 && hh ? '24:00' : String(hh).padStart(2, '0') + ':00')]);

  // ---------- header: when ----------
  function whenText() { return M.stamp(hourIdx(), 0).replace(/:00$/, ':00') + '–' + String((st.hour + 1) % 24).padStart(2, '0') + ':00'; }

  // ---------- tiles ----------
  function tiles() {
    const h = hourIdx(), kw = model.kw('main')[h], kva = model.kva('main', h), pf = model.pf('main', h);
    const dayK = model.kwh('main', st.day * 24, st.day * 24 + 24);
    const annual = model.kwh('main'), bill = st.bill;
    const pk = bill.months.reduce((a, b) => (b.peakKW > a.peakKW ? b : a));
    const area = tree.byId.main.areaSf;
    const T = [
      [`${fmt(kw, 0)} kW`, 'Campus now', `kVA ${fmt(kva, 0)} = √(${fmt(kw, 0)}² + ${fmt(model.kvar('main')[h], 0)}²) · PF ${pf.toFixed(3)} = ${fmt(kw, 0)} ÷ ${fmt(kva, 0)}`],
      [`${fmt(dayK)} kWh`, 'This day', `sum of 24 hourly kW on ${M.stamp(st.day * 24, 0).slice(0, -7)}`],
      [`${fmt(pk.peakKW, 0)} kW`, `Highest demand, ${pk.name}`, `${st.tariff.demand.intervalMin}-min ${st.tariff.demand.type === 'rolling' ? 'rolling' : 'fixed'} average, ${pk.peakStamp}`],
      [`${(pk.loadFactor * 100).toFixed(0)} %`, `Load factor, ${pk.name}`, `${fmt(pk.kWh)} kWh ÷ (${fmt(pk.peakKW, 0)} kW × ${fmt(pk.kWh / pk.loadFactor / pk.peakKW)} h)`],
      [`${(annual / 1e6).toFixed(2)} GWh`, 'Year of energy', `${fmt(annual)} kWh = ${perA(annual / area).toFixed(1)} kWh per ${A()} on ${X.q('area', area / 10.76391)}`],
      [`${money(bill.total).replace(/\.\d\d$/, '')}`, 'Year of bills', `${money(bill.total)} ÷ ${fmt(bill.kWh)} kWh = $${bill.effectivePerKWh.toFixed(4)}/kWh all-in`],
    ];
    $('tiles').innerHTML = T.map((t) => `<div class="tile"><div class="v">${t[0]}</div><div class="k">${t[1]}</div><div class="eq">${t[2]}</div></div>`).join('');
  }

  // ---------- tree ----------
  function treeView() {
    const h = hourIdx(), tot = model.kw('main')[h];
    const rows = [`<div class="mrow head"><span>Meter</span><span class="r">kW</span><span class="r">% parent</span><span class="r">PF</span></div>`];
    (function walk(id, depth) {
      const n = tree.byId[id], kw = model.kw(id)[h], par = n.parent ? model.kw(n.parent)[h] : kw;
      const grp = n.children.length > 0, open = st.open.has(id);
      const col = n.endUse ? useColor(n.endUse) : css('--s1');
      rows.push(`<div class="mrow${st.node === id ? ' sel' : ''}" data-id="${id}" style="padding-left:${4 + depth * 16}px">
        <span class="nm"><span class="tw" data-tw="${id}">${grp ? (open ? '▾' : '▸') : ''}</span><span class="t" title="${n.name}">${n.kind === 'enduse' || n.kind === 'unmetered' || n.kind === 'loss' ? (USE_LABEL[n.endUse] || n.name) : n.name}</span></span>
        <span class="r"><b>${kw >= 100 ? fmt(kw, 0) : fmt(kw, 1)}</b></span><span class="r">${n.parent ? (par > 0 ? (kw / par * 100).toFixed(0) + ' %' : '–') : '100 %'}</span><span class="r">${kw > 0.05 ? model.pf(id, h).toFixed(2) : '–'}</span>
        <span style="grid-column:1 / -1"><i class="bk" style="width:${Math.max(0.5, kw / tot * 100)}%;background:${col}"></i></span></div>`);
      if (grp && open) n.children.forEach((c) => walk(c, depth + 1));
    })('main', 0);
    $('tree').innerHTML = rows.join('');
    $('tree').querySelectorAll('.mrow[data-id]').forEach((r) => r.addEventListener('click', (e) => {
      const id = r.dataset.id;
      if (e.target.dataset.tw) { st.open.has(id) ? st.open.delete(id) : st.open.add(id); treeView(); return; }
      st.node = id; if (tree.byId[id].children.length && !st.open.has(id)) st.open.add(id); redraw();
    }));
    // the math for the selected meter
    const n = tree.byId[st.node], kw = model.kw(n.id)[h], kvar = model.kvar(n.id)[h], kva = M.kvaOf(kw, kvar);
    let m = `<b>${n.name}</b>, ${whenText()}<br>`;
    if (n.children.length) {
      const parts = n.children.map((c) => `${(USE_LABEL[tree.byId[c].endUse] || tree.byId[c].name)} ${model.kw(c)[h].toFixed(1)}`);
      m += `kW: ${parts.join(' + ')} = <b>${fmt(kw, 1)} kW</b> (reading ${fmt(kw, 1)}, sum ${n.children.reduce((s, c) => s + model.kw(c)[h], 0).toFixed(1)})<br>`;
      m += `kVAR: ${n.children.map((c) => model.kvar(c)[h].toFixed(1)).join(' + ')} = <b>${fmt(kvar, 1)} kVAR</b><br>`;
      m += `kVA = √(${fmt(kw, 1)}² + ${fmt(kvar, 1)}²) = <b>${fmt(kva, 1)} kVA</b>, but the children's kVA add to ${n.children.reduce((s, c) => s + model.kva(c, h), 0).toFixed(1)}: kVA does not add straight.<br>`;
    } else {
      m += `kW = ${n.kind === 'unmetered' ? `${(tree.byId[n.parent].unmeteredFrac * 100).toFixed(1)} % of the metered end uses next to it` : n.kind === 'loss' ? `no-load ${cfg.distribution.noLoadKW} kW + ${cfg.distribution.loadLossKW} kW × (kVA ÷ ${fmt(cfg.distribution.ratedKVA)})²` : 'made-up hourly profile (swap for the engines)'} = <b>${fmt(kw, 1)} kW</b><br>`;
      m += `kVAR = kW × tan(acos PF) = ${fmt(kw, 1)} × ${M.tanOfPf(n.pf || model.pf(n.id, h)).toFixed(3)} = <b>${fmt(kvar, 1)} kVAR</b>${n.pf ? ` (made-up PF ${n.pf})` : ''}<br>`;
      m += `kVA = √(${fmt(kw, 1)}² + ${fmt(kvar, 1)}²) = <b>${fmt(kva, 1)} kVA</b><br>`;
    }
    m += `PF = kW ÷ kVA = ${fmt(kw, 1)} ÷ ${fmt(kva, 1)} = <b>${(kva > 0 ? kw / kva : 1).toFixed(3)}</b>`;
    if (n.areaSf) m += `<br>Per area: ${fmt(kw, 1)} kW ÷ ${area(n.areaSf)} = <b>${perA(kw * 1000 / n.areaSf).toFixed(2)} W/${A()}</b>`;
    $('treemath').innerHTML = m;
  }

  // ---------- day profile ----------
  function dayView() {
    const n = tree.byId[st.node], leaves = M.leavesUnder(tree, n.id), per = 3;
    const uses = M.END_USES.map((e) => e.key).filter((u) => leaves.some((l) => l.endUse === u));
    const blocks = {}; // use -> 96 block averages
    for (const u of uses) {
      const arr = new Float64Array(96);
      for (const l of leaves.filter((x) => x.endUse === u)) { const f = model.fine5(l.id); for (let b = 0; b < 96; b++) { let s = 0; for (let k = 0; k < per; k++) s += f[st.day * 288 + b * per + k]; arr[b] += s / per; } }
      blocks[u] = arr;
    }
    const tot = new Float64Array(96); for (const u of uses) for (let b = 0; b < 96; b++) tot[b] += blocks[u][b];
    const ymax = niceMax(Math.max(...tot) * 1.05);
    const C = canvas('cv-day', 280), pad = { l: 46, r: 10, t: 8, b: 22 };
    const A = frame(C, pad, 0, ymax, 'kW (15-min average)', hourLabels((f) => pad.l + f * (C.w - pad.l - pad.r)));
    const base = new Float64Array(96);
    for (const u of uses) {
      C.g.fillStyle = useColor(u);
      for (let b = 0; b < 96; b++) { const x = A.X(b / 96), wd = A.X((b + 1) / 96) - x; C.g.fillRect(x, A.Y(base[b] + blocks[u][b]), wd + 0.6, A.Y(base[b]) - A.Y(base[b] + blocks[u][b])); base[b] += blocks[u][b]; }
    }
    // marker for the chosen hour
    const xm = A.X((st.hour + 0.5) / 24); C.g.strokeStyle = css('--ink'); C.g.setLineDash([4, 3]); C.g.beginPath(); C.g.moveTo(xm, A.y1); C.g.lineTo(xm, A.y0); C.g.stroke(); C.g.setLineDash([]);
    legend($('day-legend'), uses.slice().reverse().map((u) => [useColor(u), USE_LABEL[u]]));
    const tdb = model.tdb(st.day * 24 + 15), tmin = Math.min(...Array.from({ length: 24 }, (_, i) => model.tdb(st.day * 24 + i))), tmax = Math.max(...Array.from({ length: 24 }, (_, i) => model.tdb(st.day * 24 + i)));
    $('day-lede').innerHTML = `<b>${n.name}</b> on <b>${M.stamp(st.day * 24, 0).slice(0, -7)}</b>: each column is one 15-minute average, stacked by what the power went to.
      Outside air ${fmt(X.v('T', tmin), 0)}–${X.q('T', tmax)} (made-up weather). The day's energy is <b>${fmt(tot.reduce((s, x) => s + x, 0) / 4)} kWh</b> = Σ of 96 blocks × 0.25 h; its highest 15 minutes were <b>${fmt(Math.max(...tot), 0)} kW</b>.`;
    const read = $('day-read'); const cv = C.c;
    cv.onmousemove = (e) => { const r = cv.getBoundingClientRect(); const f = (e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r); if (f < 0 || f > 1) return; const b = Math.min(95, Math.floor(f * 96));
      read.innerHTML = `<b>${String(Math.floor(b / 4)).padStart(2, '0')}:${String((b % 4) * 15).padStart(2, '0')}–${String(Math.floor((b + 1) / 4)).padStart(2, '0')}:${String(((b + 1) % 4) * 15).padStart(2, '0')}</b>: <b>${tot[b].toFixed(1)} kW</b> = ` + uses.map((u) => `${USE_LABEL[u]} ${blocks[u][b].toFixed(1)}`).join(' + '); };
    cv.onclick = (e) => { const r = cv.getBoundingClientRect(); const f = (e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r); if (f >= 0 && f <= 1) { st.hour = Math.min(23, Math.floor(f * 24)); sync(); } };
  }

  // ---------- demand ----------
  function demandView() {
    const d = st.tariff.demand, T = st.tariff;
    const peaks = M.monthlyPeaks(model, { id: 'main', type: st.type, intervalMin: st.len, onPeakOnly: d.onPeakOnly });
    const pm = peaks[st.month - 1];
    const dayOf = st.demandDay !== null ? st.demandDay : M.hourInfo(pm.hour).doy;
    const D = M.dayDemand(model, 'main', dayOf, st.len), five = D.five, roll = D.rolling, blk = D.blocks;
    const sh = M.shave(model, st.month, st.shave, Object.assign({}, T, { demand: Object.assign({}, d, { type: st.type, intervalMin: st.len }) }));
    const level = pm.peakKW - st.shave;
    $('dm-top').innerHTML = `<span class="note">Top moments in ${M.MONTH_NAMES[st.month - 1]} (different hours):</span> ` + pm.top.map((t, i) => `<button type="button" data-d="${M.hourInfo(t.hour).doy}" class="${(i === 0 && st.demandDay === null) || (st.demandDay !== null && M.hourInfo(t.hour).doy === st.demandDay && i === st.demandChip) ? 'on' : ''}" data-i="${i}">${i + 1}. ${t.stamp} · ${fmt(t.kW, 0)} kW</button>`).join('');
    $('dm-top').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { st.demandDay = +b.dataset.d; st.demandChip = +b.dataset.i; demandView(); }));
    const lo = Math.floor(Math.min(...five) * 0.85 / 10) * 10, hi = niceMax(Math.max(...five, ...blk) * 1.04);
    const C = canvas('cv-demand', 300), pad = { l: 46, r: 12, t: 10, b: 22 };
    const A = frame(C, pad, Math.max(0, lo), hi, `kW (axis starts at ${fmt(Math.max(0, lo))})`, hourLabels((f) => pad.l + f * (C.w - pad.l - pad.r)));
    const g = C.g, N = five.length, per = D.per;
    // the clipped part (what shedding removes)
    const isPeakDay = dayOf === M.hourInfo(pm.hour).doy;
    g.fillStyle = css('--s8'); g.globalAlpha = 0.28;
    for (let b = 0; b < blk.length; b++) if (blk[b] > level && st.shave > 0) { const x = A.X(b * per / N), wd = A.X((b + 1) * per / N) - x; g.fillRect(x, A.Y(blk[b]), wd, A.Y(level) - A.Y(blk[b])); }
    g.globalAlpha = 1;
    // the peak block, highlighted
    if (isPeakDay) { // shade the interval that set the month's peak (block: index within the day; rolling: the window ending at step ri)
      const first = st.type === 'rolling' ? (pm.index - dayOf * 288 + 1 - per) : (pm.index - dayOf * (1440 / st.len)) * per;
      g.fillStyle = css('--s2'); g.globalAlpha = 0.3; g.fillRect(A.X(first / N), A.y1, A.X((first + per) / N) - A.X(first / N), A.y0 - A.y1); g.globalAlpha = 1; }
    const line = (arr, xf, color, w, dash) => { g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); arr.forEach((v, i) => { const x = A.X(xf(i)), y = A.Y(v); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]); };
    line(five, (i) => (i + 0.5) / N, css('--ink2'), 1);
    if (st.type === 'rolling') line(roll, (i) => (i + 1) / N, css('--s7'), 2.4);
    // fixed blocks as a step line
    g.strokeStyle = css('--s1'); g.lineWidth = 2.4; g.beginPath(); blk.forEach((v, b) => { const x0 = A.X(b * per / N), x1 = A.X((b + 1) * per / N), y = A.Y(v); b ? g.lineTo(x0, y) : g.moveTo(x0, y); g.lineTo(x1, y); }); g.stroke();
    g.strokeStyle = css('--s8'); g.lineWidth = 1.6; g.setLineDash([6, 4]); if (st.shave > 0) { g.beginPath(); g.moveTo(A.x0, A.Y(level)); g.lineTo(A.x1, A.Y(level)); g.stroke(); } g.setLineDash([]);
    if (st.shave > 0 && level > Math.max(0, lo)) label(g, `peak − ${st.shave} kW = ${fmt(level, 0)} kW`, A.x0 + 6, A.Y(level) - 4, css('--s8'));
    label(g, M.stamp(dayOf * 24, 0).slice(0, -7), A.x1 - 4, A.y1 + 12, css('--ink2'), 'right');
    legend($('dm-legend'), [[css('--ink2'), '5-minute kW'], [css('--s1'), `fixed ${st.len}-min blocks (what a block meter bills)`], ...(st.type === 'rolling' ? [[css('--s7'), `rolling ${st.len}-min average, slid every 5 min`]] : []), [css('--s2'), `the interval that set the ${M.MONTH_NAMES[st.month - 1]} peak (shaded column)`], [css('--s8'), 'what shedding would have to remove']]);
    $('dm-shave-v').textContent = `${st.shave} kW`;
    const rate = T.demand[T.summerMonths.includes(st.month) ? 'summer' : 'winter'];
    const fixedPk = M.monthlyPeaks(model, { id: 'main', type: 'block', intervalMin: st.len })[st.month - 1].peakKW, rollPk = M.monthlyPeaks(model, { id: 'main', type: 'rolling', intervalMin: st.len })[st.month - 1].peakKW;
    $('dm-math').innerHTML = `<b>Peak, ${M.MONTH_NAMES[st.month - 1]}:</b> ${pm.stamp} for ${st.len} min, average <b>${fmt(pm.peakKW, 1)} kW</b> (${st.type === 'rolling' ? 'rolling' : 'fixed block'}); PF ${pm.pfAtPeak.toFixed(3)} → kVA ${pm.kvaAtPeak.toFixed(0)}.<br>
      <b>Same month, two meters:</b> fixed block ${fmt(fixedPk, 1)} kW · rolling ${fmt(rollPk, 1)} kW (rolling is never lower: it also looks at windows that straddle the clock marks; here it is ${(rollPk - fixedPk).toFixed(1)} kW ${rollPk > fixedPk + 0.05 ? 'higher' : 'the same'}).<br>
      <b>Shed ${st.shave} kW:</b> every ${st.len}-minute interval above ${fmt(sh.level, 1)} kW (= ${fmt(sh.peakKW, 1)} − ${st.shave}) must be cut down to it:
      <b>${sh.intervals}</b> interval${sh.intervals === 1 ? '' : 's'}, <b>${sh.shedKWh.toFixed(1)} kWh</b> shed in all (Σ (kW − ${sh.level.toFixed(0)}) × ${st.len}/60 h).<br>
      Month: ${st.shave} kW × ${money(rate)}/kW = <b>${money(sh.saveMonth)}</b>${sh.saveMonth < 0.5 && st.shave > 0 ? ' <span class="bad">(nothing: the ratchet floor, not this month\'s peak, sets the bill)</span>' : ''}.
      Year, with the ratchet: <b>${money(sh.saveYear)}</b>${sh.saveYear > sh.saveMonth + 1 ? ` (the other 11 months' floor drops too: billed ${sh.billedBefore.toFixed(0)} → ${sh.billedAfter.toFixed(0)} kW this month)` : ''}.
      <span class="note"><br>A fixed block meter takes clock-aligned averages (:00–:15, :15–:30 …); a rolling one re-averages the last ${st.len} minutes every 5. Real tariffs name which one they use.</span>`;
  }

  // ---------- bill ----------
  function billView() {
    const b = st.bill, T = st.tariff;
    const items = [['customer', 'Customer charge', '--ink2'], ['energyOff', 'Energy, off-peak', '--s3'], ['energyOn', 'Energy, on-peak', '--s1'], ['riders', 'Fuel and transmission rider', '--s6'], ['demandOwn', 'Demand (measured peak)', '--s2'], ['demandRatchet', 'Demand lifted by the ratchet', '--s8']];
    const val = (m, k) => { if (k === 'demandOwn' || k === 'demandRatchet') { const rate = m.lines.find((l) => l.key === 'demand').rate; return k === 'demandOwn' ? Math.min(m.adjKW, m.billedKW) * rate : (m.billedKW - Math.min(m.adjKW, m.billedKW)) * rate; } return m.lines.find((l) => l.key === k).amount; };
    const ymax = niceMax(Math.max(...b.months.map((m) => m.total)) * 1.05);
    const C = canvas('cv-bill', 280), pad = { l: 64, r: 10, t: 8, b: 22 };
    const A = frame(C, pad, 0, ymax, 'dollars per month', b.months.map((m, i) => [pad.l + (i + 0.5) / 12 * (C.w - pad.l - pad.r), m.name]));
    b.months.forEach((m, i) => { let acc = 0; const x = A.X(i / 12) + 4, wd = (A.X(1) - A.X(0)) / 12 - 8;
      for (const [k, , col] of items) { const v = val(m, k); C.g.fillStyle = css(col); C.g.fillRect(x, A.Y(acc + v), wd, A.Y(acc) - A.Y(acc + v)); acc += v; }
      if (m.month === st.month) { C.g.strokeStyle = css('--ink'); C.g.lineWidth = 2; C.g.strokeRect(x - 1, A.Y(m.total) - 1, wd + 2, A.y0 - A.Y(m.total) + 1); } });
    legend($('bill-legend'), items.map(([, t, c]) => [css(c), t]));
    C.c.onclick = (e) => { const r = C.c.getBoundingClientRect(); const f = (e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r); if (f >= 0 && f <= 1) { st.month = Math.min(12, Math.floor(f * 12) + 1); st.demandDay = null; $('dm-month').value = st.month; billView(); demandView(); } };
    $('bill-lede').innerHTML = `<b>${T.name}</b>. Year total <b>${money(b.total)}</b> for ${fmt(b.kWh)} kWh = <b>$${b.effectivePerKWh.toFixed(4)}</b> per kWh all-in, of which demand is ${(b.months.reduce((s, m) => s + m.lines.find((l) => l.key === 'demand').amount, 0) / b.total * 100).toFixed(0)} %.
      Click a month's bar for its line-by-line math.`;
    const m = b.months[st.month - 1];
    $('bill-table').innerHTML = `<h3 style="font-size:14px;margin:10px 0 4px">${m.name}: ${money(m.total)} (${fmt(m.kWh)} kWh, $${m.effectivePerKWh.toFixed(4)}/kWh)</h3>
      <table class="t"><thead><tr><th>Charge</th><th>Quantity</th><th>Rate</th><th>Amount</th><th style="text-align:left">The arithmetic</th></tr></thead><tbody>
      ${m.lines.map((l) => `<tr><td>${l.label}</td><td>${fmt(l.qty, l.unit === 'kW' ? 1 : 0)} ${l.unit}</td><td>${l.unit === 'month' ? money(l.rate) : l.unit === 'kW' ? money(l.rate) : '$' + l.rate.toFixed(4)}</td><td>${money(l.amount)}</td><td class="m">${l.math} = ${money(l.amount)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td></td><td></td><td>${money(m.total)}</td><td class="m">sum of the five lines</td></tr></tbody></table>
      <p class="note"><b>Where the billed kW comes from:</b> ${m.demandWhy.join('; ')}. Load factor = ${fmt(m.kWh)} kWh ÷ (${fmt(m.peakKW, 1)} kW × ${fmt(m.kWh / m.loadFactor / m.peakKW)} h) = ${(m.loadFactor * 100).toFixed(0)} %.
      On-peak = ${T.onPeak.days === 'all' ? 'every day' : 'weekdays'} ${T.onPeak.from}:00–${T.onPeak.to}:00. Summer months: ${T.summerMonths.map((x) => M.MONTH_NAMES[x - 1]).join(', ')}. The ratchet looks at the other 11 months of this same repeating year.</p>`;
  }
  function tariffControls() {
    const T = st.tariff, row = (lbl, html) => `<label>${lbl}${html}</label>`;
    $('tariff-ctl').innerHTML = [
      row('Demand $/kW, summer', `<input type="number" step="0.25" id="t-ds" value="${T.demand.summer}">`),
      row('Demand $/kW, winter', `<input type="number" step="0.25" id="t-dw" value="${T.demand.winter}">`),
      row('Energy on-peak, winter $/kWh', `<input type="number" step="0.005" id="t-ew" value="${T.energy.winter.on}">`),
      row('Ratchet on', `<input type="checkbox" id="t-r" ${T.ratchet.on ? 'checked' : ''}>`),
      row('Ratchet % of other-11-month peak', `<input type="number" step="5" min="0" max="100" id="t-rp" value="${Math.round(T.ratchet.pct * 100)}">`),
      row('PF adjustment on', `<input type="checkbox" id="t-p" ${T.pfAdjust.on ? 'checked' : ''}>`),
      row('…applies below PF', `<input type="number" step="0.01" min="0.5" max="1" id="t-pb" value="${T.pfAdjust.below}">`),
      row('Demand counts on-peak only', `<input type="checkbox" id="t-op" ${T.demand.onPeakOnly ? 'checked' : ''}>`),
    ].join('');
    const upd = () => { T.demand.summer = +$('t-ds').value; T.demand.winter = +$('t-dw').value; T.energy.winter.on = +$('t-ew').value; T.ratchet.on = $('t-r').checked; T.ratchet.pct = +$('t-rp').value / 100;
      T.pfAdjust.on = $('t-p').checked; T.pfAdjust.below = +$('t-pb').value; T.demand.onPeakOnly = $('t-op').checked; recompute(); };
    $('tariff-ctl').querySelectorAll('input').forEach((i) => i.addEventListener('change', upd));
  }

  // ---------- load duration ----------
  function ldcView() {
    const id = st.node, s = model.kw(id), sorted = M.loadDuration(s), n = sorted.length, ymax = niceMax(sorted[0] * 1.04);
    const C = canvas('cv-ldc', 260), pad = { l: 46, r: 12, t: 8, b: 22 };
    const xt = [0, 0.25, 0.5, 0.75, 1].map((f) => [pad.l + f * (C.w - pad.l - pad.r), `${fmt(f * n)} h`]);
    const A = frame(C, pad, 0, ymax, 'kW (hourly)', xt), g = C.g;
    g.beginPath(); g.moveTo(A.X(0), A.y0); for (let i = 0; i < n; i += 4) g.lineTo(A.X(i / (n - 1)), A.Y(sorted[i])); g.lineTo(A.X(1), A.Y(sorted[n - 1])); g.lineTo(A.X(1), A.y0); g.closePath();
    g.fillStyle = css('--s1'); g.globalAlpha = 0.22; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = css('--s1'); g.lineWidth = 2; g.beginPath(); for (let i = 0; i < n; i += 4) { const x = A.X(i / (n - 1)), y = A.Y(sorted[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    const k100 = 100, k5 = Math.round(n * 0.05), mean = M.loadFactor(model.kwh(id), sorted[0], n);
    g.strokeStyle = css('--s8'); g.setLineDash([5, 4]); g.beginPath(); g.moveTo(A.X(k100 / n), A.y1); g.lineTo(A.X(k100 / n), A.y0); g.stroke(); g.setLineDash([]);
    label(g, 'busiest 100 hours', A.X(k100 / n) + 5, A.y1 + 12, css('--s8'));
    $('ldc-read').innerHTML = `<b>${tree.byId[id].name}</b>: peak hour ${sorted[0].toFixed(0)} kW; the busiest 100 hours (${(100 / n * 100).toFixed(1)} % of the year) are all above <b>${sorted[k100 - 1].toFixed(0)} kW</b>, so the top ${(sorted[0] - sorted[k100 - 1]).toFixed(0)} kW of the peak exists for only ${k100} hours.
      Top 5 % of hours (${fmt(k5)} h) start at ${sorted[k5].toFixed(0)} kW. Median hour ${sorted[n >> 1].toFixed(0)} kW; quietest ${sorted[n - 1].toFixed(0)} kW.<br>
      Year load factor = ${fmt(model.kwh(id))} kWh ÷ (${sorted[0].toFixed(0)} kW × ${fmt(n)} h) = <b>${(mean * 100).toFixed(0)} %</b> (the area under the curve ÷ the box around it).`;
  }

  // ---------- heat map ----------
  const RAMP = () => (dark() ? [[28, 38, 52], [43, 108, 176], [99, 179, 237], [235, 248, 255]] : [[243, 241, 234], [158, 202, 225], [49, 130, 189], [8, 48, 107]]);
  function ramp(f) { const R = RAMP(), x = Math.max(0, Math.min(0.9999, f)) * (R.length - 1), i = Math.floor(x), t = x - i; return `rgb(${R[i].map((v, k) => Math.round(v + (R[i + 1][k] - v) * t)).join(',')})`; }
  function heatView() {
    const id = st.node, s = model.kw(id), mx = Math.max(...s), mn = Math.min(...s);
    const C = canvas('cv-heat', 300), pad = { l: 46, r: 10, t: 6, b: 22 }, g = C.g;
    const x0 = pad.l, x1 = C.w - pad.r, y0 = C.h - pad.b, y1 = pad.t, cw = (x1 - x0) / 365, ch = (y0 - y1) / 24;
    for (let d = 0; d < 365; d++) for (let h = 0; h < 24; h++) { g.fillStyle = ramp((s[d * 24 + h] - mn) / (mx - mn)); g.fillRect(x0 + d * cw, y1 + (23 - h) * ch, cw + 0.5, ch + 0.5); }
    g.fillStyle = css('--ink2'); g.textAlign = 'right'; g.textBaseline = 'middle'; for (const h of [0, 6, 12, 18]) g.fillText(String(h).padStart(2, '0') + ':00', x0 - 5, y1 + (23 - h + 0.5) * ch);
    g.textAlign = 'center'; g.textBaseline = 'top'; M.MONTH_NAMES.forEach((m, i) => g.fillText(m, x0 + (M.hourInfo(M.monthHours(i + 1)[0]).doy + M.MONTH_DAYS[i] / 2) * cw, y0 + 4));
    g.strokeStyle = css('--ink'); g.lineWidth = 1.5; g.strokeRect(x0 + st.day * cw - 1, y1, cw + 2, y0 - y1);
    $('heat-lede').innerHTML = `<b>${tree.byId[id].name}</b>: each small box is one hour (${mn.toFixed(0)} kW pale → ${mx.toFixed(0)} kW dark). Stripes of seven are weeks (weekends are lighter), the pale stretch in summer is the break when buildings empty out, and the single darkest spot is the hour that sets the year's peak (outlined day: the one picked above).`;
    const cv = C.c, rd = $('heat-read');
    const at = (e) => { const r = cv.getBoundingClientRect(); const d = Math.floor((e.clientX - r.left - pad.l) / ((r.width - pad.l - pad.r) / 365)), h = 23 - Math.floor((e.clientY - r.top - pad.t) / ((r.height - pad.t - pad.b) / 24)); return d >= 0 && d < 365 && h >= 0 && h < 24 ? [d, h] : null; };
    cv.onmousemove = (e) => { const p = at(e); if (p) rd.innerHTML = `<b>${M.stamp(p[0] * 24 + p[1], 0)}</b>: ${s[p[0] * 24 + p[1]].toFixed(1)} kW (${((s[p[0] * 24 + p[1]] - mn) / (mx - mn) * 100).toFixed(0)} % of the way from ${mn.toFixed(0)} to ${mx.toFixed(0)} kW)`; };
    cv.onclick = (e) => { const p = at(e); if (p) { st.day = p[0]; st.hour = p[1]; st.demandDay = null; sync(); } };
  }

  // ---------- compare ----------
  function cmpView() {
    const c = M.compareBuildings(model), rows = c.rows;
    const uses = M.END_USES.map((e) => e.key).filter((u) => rows.some((r) => r.byUse[u] > 0));
    const xmax = niceMax(Math.max(...rows.map((r) => perA(r.kWhPerSf))) * 1.05);
    const C = canvas('cv-cmp', 60 + rows.length * 44), g = C.g, pad = { l: 120, r: 16, t: 22, b: 26 };
    const x0 = pad.l, x1 = C.w - pad.r, bh = 26, gap = 18;
    g.strokeStyle = css('--grid'); g.fillStyle = css('--ink2'); g.textAlign = 'center'; g.textBaseline = 'top';
    for (const v of ticks(0, xmax, 5)) { const x = x0 + v / xmax * (x1 - x0); g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, C.h - pad.b); g.stroke(); g.fillText(fmt(v), x, C.h - pad.b + 4); }
    g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = css('--ink');
    rows.forEach((r, i) => { const y = pad.t + 6 + i * (bh + gap); g.fillText(r.name, x0 - 8, y + bh / 2); let acc = 0;
      for (const u of uses) { const v = perA(r.byUse[u] || 0); g.fillStyle = useColor(u); g.fillRect(x0 + acc / xmax * (x1 - x0), y, v / xmax * (x1 - x0), bh); acc += v; }
      g.fillStyle = css('--ink'); g.textAlign = 'left'; g.fillText(perA(r.kWhPerSf).toFixed(1), x0 + acc / xmax * (x1 - x0) + 5, y + bh / 2); g.textAlign = 'right'; });
    g.fillStyle = css('--ink2'); g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(`kWh per ${A()} per year (stacked by end use)`, x1, 2);
    legend($('cmp-legend'), uses.map((u) => [useColor(u), USE_LABEL[u]]));
    $('cmp-table').innerHTML = `<table class="t" data-sort="meters-buildings"><thead><tr><th>Building</th><th>${A()}</th><th>kWh / year</th><th>kWh per ${A()}</th><th>Average W/${A()}</th><th>Own peak W/${A()}</th><th>W/${A()} at the campus peak (${M.stamp(c.peakHour, 0)})</th><th>Load factor</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.name} <span class="note">(${r.use})</span></td><td>${fmt(X.v('area', r.areaSf / 10.76391))}</td><td>${fmt(r.kWh)}</td><td><b>${perA(r.kWhPerSf).toFixed(1)}</b></td><td>${perA(r.avgWPerSf).toFixed(2)}</td><td>${perA(r.peakWPerSf).toFixed(2)}</td><td>${perA(r.coincidentWPerSf).toFixed(2)}</td><td>${(r.loadFactor * 100).toFixed(0)} %</td></tr>`).join('')}</tbody></table>
      <p class="note">kWh per ${A()} = ${fmt(rows[0].kWh)} kWh ÷ ${area(rows[0].areaSf)} = ${perA(rows[0].kWhPerSf).toFixed(2)} for ${rows[0].name}; average W/${A()} = kWh ÷ 8,760 h × 1,000 ÷ ${A()}; the campus-peak column is each building's kW in the one hour the campus main meter was highest. The central plant (cooling and heating machines) is not in a building's number: it serves them all.</p>`;
  }

  // ---------- about ----------
  function about() {
    $('about').innerHTML = `Everything on this page is <b>invented</b>: the campus (${cfg.campus.name}), its buildings, the tariff (${cfg.tariff.name}) and all rates and power factors. Profiles are made-up hourly curves
      (<code>${model.source.kind}</code>) with a ${cfg.weather.meanC} °C-average cold-winter, warm-summer town; the building and equipment engines will replace them through <code>Engine.meters.fromContract</code> without changing anything else here.
      The 15-minute shape inside each hour is a zero-mean made-up wiggle, so hourly kWh is exact but the minute-to-minute detail is not real. Run in ${(performance.now() - t0).toFixed(0)} ms.<br>
      <b>How utilities measure demand</b> (read, not guessed): billed demand is the highest average rate of use over a demand interval, usually 15 minutes, in the billing month
      (<a href="https://www.eia.gov/tools/glossary/index.php?id=demand">EIA glossary: demand</a>, <a href="https://www.eia.gov/tools/glossary/index.php?id=Demand+interval">demand interval</a>);
      the longer-interval and rolling variants differ by tariff (<a href="https://eta-publications.lbl.gov/sites/default/files/comdemandcharge-briefing.pdf">LBNL demand-charge briefing</a>);
      a ratchet bills the larger of this month's peak and a percentage (often 80 %) of the highest peak of the previous 11 months (<a href="https://feds.pnnl.gov/faq/what-demand-ratchet">PNNL FEDS: demand ratchet</a>).
      Each tariff's own wording governs; ours is a teaching model.`;
  }

  // ---------- plumbing ----------
  function recompute() { st.bill = M.billYear(model, st.tariff); billView(); tiles(); demandView(); }
  function sync() { $('day').value = st.day; $('hour').value = st.hour; $('when').textContent = whenText(); tiles(); treeView(); dayView(); heatView(); billView(); }
  function redraw() { $('when').textContent = whenText(); tiles(); treeView(); dayView(); ldcView(); heatView(); }
  function csv() {
    const [h0, h1] = M.monthHours(st.month), ids = tree.nodes.map((n) => n.id);
    const blob = new Blob([M.toCSV(model, ids, [h0, h1])], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `meters-${M.MONTH_NAMES[st.month - 1].toLowerCase()}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  $('h1').textContent = `${cfg.campus.name.replace(/ \(made-up\)$/, '')}: electric meters`;
  $('dm-month').innerHTML = M.MONTH_NAMES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  st.bill = M.billYear(model, st.tariff);
  if (!st.month) st.month = st.bill.months.reduce((a, b) => (b.peakKW > a.peakKW ? b : a)).month;
  $('dm-month').value = st.month; $('dm-type').value = st.type; $('dm-len').value = String(st.len); $('dm-shave').value = st.shave;
  $('day').addEventListener('input', () => { st.day = +$('day').value; st.demandDay = null; redraw(); });
  $('hour').addEventListener('input', () => { st.hour = +$('hour').value; redraw(); });
  $('gopeak').addEventListener('click', () => { st.day = M.hourInfo(peakHour).doy; st.hour = M.hourInfo(peakHour).hourOfDay; sync(); });
  let timer = null;
  $('play').addEventListener('click', () => { st.playing = !st.playing; $('play').textContent = st.playing ? '⏸ Pause' : '▶ Play';
    clearInterval(timer); if (st.playing) timer = setInterval(() => { st.hour++; if (st.hour > 23) { st.hour = 0; st.day = (st.day + 1) % 365; } sync(); }, 450); });
  $('dm-month').addEventListener('change', () => { st.month = +$('dm-month').value; st.demandDay = null; billView(); demandView(); });
  $('dm-type').addEventListener('change', () => { st.type = $('dm-type').value; st.tariff.demand.type = st.type; recompute(); });
  $('dm-len').addEventListener('change', () => { st.len = +$('dm-len').value; st.tariff.demand.intervalMin = st.len; st.demandDay = null; recompute(); });
  $('dm-shave').addEventListener('input', () => { st.shave = +$('dm-shave').value; demandView(); });
  $('csv').addEventListener('click', csv);
  st.tariff.demand.type = st.type; st.tariff.demand.intervalMin = st.len;
  st.bill = M.billYear(model, st.tariff);
  tariffControls(); about(); $('when').textContent = whenText();
  let rz = null; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { dayView(); demandView(); billView(); ldcView(); heatView(); cmpView(); }, 120); });
  tiles(); treeView(); dayView(); demandView(); billView(); ldcView(); heatView(); cmpView();
  Export.screen({ id: 'meters', opts: () => ({ model, tariff: st.tariff }), extra: [{ label: 'Export monthly bill CSV', title: 'Download the month-by-month demand and bill table as a CSV file' }] });
  document.body.dataset.ready = '1';
  document.body.dataset.kwh = String(Math.round(model.kwh('main')));
  document.body.dataset.bill = String(Math.round(st.bill.total));
  document.body.dataset.closed = M.closure(model).ok ? '1' : '0';
})();
