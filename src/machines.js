/* machines.js: our own plain machine drawings (chiller, boiler, heat pump, well field, the campus plant) in ONE shared style,
 * the Air handlers drawing's: plain boxes, line pipes, dashes that move with the water. Textbook symbols only; not any maker's machine.
 *
 * Every picture is drawn from the sim's live values:
 *   dash speed   <- flow / design flow (design flow = the Air handlers drawing's 1.2 s pace; no flow = no dashes)
 *   pipe colour  <- the water (or refrigerant) temperature on that pipe, blue (0 °C) → violet (30 °C) → red (82 °C)
 *   fans, compressors, pump impellers turn at their speed; the burner flame grows with firing; valves show how far open
 *   numbers      <- the same results the tiles show, in the reader's units (units.js; IP °F / gpm / tons / MBH in Node); a number with data-calc opens its maths
 * prefers-reduced-motion: style.css stops every animation; the colours, symbols and numbers stay.
 *
 * Pure functions, no DOM: each drawing returns an SVG string. Browser: window.Machines. Node: module.exports (tests/machines.test.js).
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ok = (x) => typeof x === 'number' && isFinite(x);

  // ---------- value -> picture (each one pinned by a test) ----------
  const DESIGN_S = 1.2; // seconds per dash cycle at design flow: the Air handlers drawing's pace
  /** Dash cycle (s) for a flow fraction of design. 0 = no flow, no dashes. Faster flow, shorter cycle; held to 0.3–8 s. */
  function flowDur(frac) { return ok(frac) && frac > 0.02 ? +clamp(DESIGN_S / frac, 0.3, 8).toFixed(2) : 0; }
  /** One turn (s) for a fan, compressor or pump at a speed fraction. 0 = stopped. */
  function spinDur(speed) { return ok(speed) && speed > 0.02 ? +clamp(1.5 / speed, 0.4, 8).toFixed(2) : 0; }
  const STOPS = [[0, [37, 125, 224]], [30, [150, 80, 190]], [82, [236, 70, 71]]]; // °C → rgb
  /** Pipe colour for a temperature in °C: a fixed ramp so the same water looks the same on every screen. */
  function tempColor(tC) {
    if (!ok(tC)) return '#888888';
    const t = clamp(tC, STOPS[0][0], STOPS[STOPS.length - 1][0]);
    let i = 0;
    while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++;
    const [t0, c0] = STOPS[i], [t1, c1] = STOPS[i + 1], f = (t - t0) / (t1 - t0);
    return '#' + c0.map((v, k) => Math.round(v + f * (c1[k] - v)).toString(16).padStart(2, '0')).join('');
  }
  /** Flame height 0..1: 0 when the burner is off; never under 0.15 when it fires, so low fire still shows. */
  function flameScale(firing, onFraction) { return ok(firing) && firing > 0 && ok(onFraction) && onFraction > 0 ? +clamp(firing, 0.15, 1).toFixed(3) : 0; }
  /** Valve opening 0..1. */
  function valveOpen(x) { return ok(x) ? clamp(x, 0, 1) : 0; }

  // ---------- units: the IP factors for Node; in a page, units.js decides (polish r4) ----------
  const U = { F: (c) => c * 1.8 + 32, dF: (k) => k * 1.8, gpm: (kgs) => (kgs / 998) * 15850.32, tons: (kw) => kw / 3.516853, mbh: (kw) => kw * 3.412142, ft: (m) => m / 0.3048 };
  // Units (polish r4 2026-12-19): the drawings speak the reader's units through units.js; in Node (tests) units.js is
  // not loaded and the drawings stay IP, as before.
  const X = root.Units || { q: (kind, si, d) => `${num(({ T: U.F, dT: U.dF, flow: U.gpm, cool: U.tons, P: U.mbh, len: U.ft })[kind](si), d)} ${({ T: '°F', dT: '°F', flow: 'gpm', cool: 'tons', P: 'MBH', len: 'ft' })[kind]}` };
  const num = (v, d = 0) => (ok(v) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const T = (c) => (ok(c) ? X.q('T', c) : '–');
  const gpm = (kgs) => X.q('flow', kgs);
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  // ---------- the pen: shared symbols ----------
  const DIRS = { r: 0, d: 90, l: 180, u: 270 };
  function pen() {
    const o = [];
    const P = {
      o,
      lbl(x, y, text, anchor) { o.push(`<text x="${x}" y="${y}" class="lbl" text-anchor="${anchor || 'middle'}">${esc(text)}</text>`); return P; },
      val(x, y, text, anchor, calc) {
        o.push(`<text x="${x}" y="${y}" class="val"${calc ? ` data-calc="${esc(calc)}" tabindex="0"` : ''} text-anchor="${anchor || 'middle'}">${esc(text)}</text>`);
        return P;
      },
      title(x, y, text, anchor) { o.push(`<text x="${x}" y="${y}" class="ttl" text-anchor="${anchor || 'start'}">${esc(text)}</text>`); return P; },
      box(x, y, w, h, on, label, cls) {
        o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" class="box${on ? ' on' : ''}${cls ? ' ' + cls : ''}"/>`);
        if (label) P.lbl(x + w / 2, y - 5, label);
        return P;
      },
      /** A pipe drawn in its flow direction: colour from its temperature, moving dashes from its flow fraction. */
      pipe(d, tC, frac, w) {
        const sw = w || 5, dur = flowDur(frac);
        o.push(`<path class="pipe" d="${d}" style="stroke:${tempColor(tC)};stroke-width:${sw}" data-t="${ok(tC) ? tC.toFixed(2) : ''}"/>`);
        if (dur) o.push(`<path class="flow" d="${d}" style="animation-duration:${dur}s;stroke-width:${Math.max(1.2, sw * 0.4).toFixed(1)}"/>`);
        return P;
      },
      arrow(x, y, dir, cls) {
        o.push(`<path class="arr ${cls || ''}" d="M-5 -4 L4 0 L-5 4 Z" transform="translate(${x} ${y}) rotate(${DIRS[dir] || 0})"/>`);
        return P;
      },
      /** Pump: the usual circle with the discharge triangle; a ring of vanes turns while it runs. */
      pump(x, y, dir, speed, label, labelSide) {
        const dur = spinDur(speed);
        o.push(`<g class="pump${dur ? ' on' : ''}" transform="translate(${x} ${y})" data-speed="${ok(speed) ? speed.toFixed(3) : 0}">` +
          `<circle r="11" class="body"/>` +
          `<g transform="rotate(${DIRS[dir] || 0})"><path d="M-6 -6 L8 0 L-6 6 Z" class="tri"/></g>` +
          `<g class="${dur ? 'spin' : ''}"${dur ? ` style="animation-duration:${dur}s"` : ''}><circle r="8" class="vanes"/></g></g>`);
        if (label) {
          const s = labelSide || 'b';
          if (s === 'b') P.lbl(x, y + 24, label); else if (s === 't') P.lbl(x, y - 16, label); else if (s === 'r') P.lbl(x + 16, y + 4, label, 'start'); else P.lbl(x - 16, y + 4, label, 'end');
        }
        return P;
      },
      /** Fan: a hub and three blades that turn at the fan's speed. */
      fan(x, y, r, speed) {
        const dur = spinDur(speed);
        const blade = `M0 0 Q${(r * 0.25).toFixed(1)} ${(-r * 0.55).toFixed(1)} 0 ${-r + 2}  Q${(-r * 0.35).toFixed(1)} ${(-r * 0.5).toFixed(1)} 0 0`;
        o.push(`<g class="fan${dur ? ' on' : ''}" transform="translate(${x} ${y})" data-speed="${ok(speed) ? speed.toFixed(3) : 0}"><circle r="${r}" class="body"/>` +
          `<g class="${dur ? 'spin' : ''}"${dur ? ` style="animation-duration:${dur}s"` : ''}>` +
          [0, 120, 240].map((a) => `<path d="${blade}" class="blade" transform="rotate(${a})"/>`).join('') + `<circle r="2.5" class="hub"/></g></g>`);
        return P;
      },
      /** Compressor: the usual circle with two lines closing toward the discharge; the rotor mark turns while it runs. */
      compressor(x, y, r, dir, speed) {
        const dur = spinDur(speed);
        o.push(`<g class="comp${dur ? ' on' : ''}" transform="translate(${x} ${y})" data-speed="${ok(speed) ? speed.toFixed(3) : 0}"><circle r="${r}" class="body"/>` +
          `<g transform="rotate(${DIRS[dir] || 0})"><path d="M${-r * 0.7} ${-r * 0.7} L${r * 0.85} ${-r * 0.3} M${-r * 0.7} ${r * 0.7} L${r * 0.85} ${r * 0.3}" class="line"/></g>` +
          `<g class="${dur ? 'spin' : ''}"${dur ? ` style="animation-duration:${dur}s"` : ''}><path d="M0 ${-r * 0.35} L0 ${r * 0.35} M${-r * 0.35} 0 L${r * 0.35} 0" class="rotor"/></g></g>`);
        return P;
      },
      /** Two-way valve (bow tie). The fill shows how far open it is. */
      valve(x, y, vertical, open, cls) {
        const f = valveOpen(open);
        o.push(`<g class="valve ${cls || ''}" transform="translate(${x} ${y}) rotate(${vertical ? 90 : 0})" data-open="${f.toFixed(3)}">` +
          `<path d="M-9 -7 L9 7 L9 -7 L-9 7 Z" class="body"/><path d="M-9 -7 L9 7 L9 -7 L-9 7 Z" class="fill" style="fill-opacity:${(0.15 + 0.75 * f).toFixed(2)}"/></g>`);
        return P;
      },
      /** Expansion valve: a bow tie with the adjustment arrow through it. */
      xv(x, y, vertical) {
        o.push(`<g class="xv" transform="translate(${x} ${y}) rotate(${vertical ? 90 : 0})"><path d="M-10 -8 L10 8 L10 -8 L-10 8 Z" class="body"/>` +
          `<path d="M-9 11 L9 -11 M3 -11 L9 -11 L9 -5" class="line"/></g>`);
        return P;
      },
      /** A coil/bundle hint inside a heat exchanger. */
      bundle(x, y, w, h, horizontal) {
        const d = [];
        if (horizontal) for (let i = 1; i < 4; i++) d.push(`M${x + 8} ${y + (h * i) / 4} H${x + w - 8}`);
        else for (let i = 1; i < 4; i++) d.push(`M${x + (w * i) / 4} ${y + 8} V${y + h - 8}`);
        o.push(`<path d="${d.join(' ')}" class="tubes"/>`);
        return P;
      },
    };
    return P;
  }
  function svg(w, h, label, body) {
    return `<svg class="machine" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
  }
  const legend = (P, x, y) => {
    // a strip of the temperature ramp so the colours read as numbers
    const id = 'tr' + Math.round(x) + '-' + Math.round(y);
    P.o.push(`<defs><linearGradient id="${id}"><stop offset="0" stop-color="${tempColor(0)}"/><stop offset="${(30 / 82).toFixed(3)}" stop-color="${tempColor(30)}"/><stop offset="1" stop-color="${tempColor(82)}"/></linearGradient></defs>` +
      `<rect x="${x}" y="${y}" width="120" height="6" rx="3" fill="url(#${id})"/>`);
    P.lbl(x, y + 17, T(0), 'start').lbl(x + 120, y + 17, T(82.2), 'end').lbl(x, y - 4, 'pipe colour = water temperature', 'start');
  };

  // ---------- chiller plant: one machine drawn, "n of N" written ----------
  /** r = Engine.chiller.plantHour(cfg). */
  function chiller(r) {
    const c = r.cfg, u = r.unit, n = r.n, N = r.N, water = r.spec.set.condenser === 'water';
    const per = r.spec.evapFlowKgS, all = Math.max(1e-9, N * per);
    const P = pen();
    const plr = u ? u.plr : 0, spd = n > 0 ? clamp(plr, 0.2, 1) : 0;
    const te = u ? u.tEvapC : c.chwsC, tc = u ? u.tCondC : water ? r.ecwt : c.tdbC;
    const chLeave = n > 0 && ok(r.plantLeaving) ? r.plantLeaving : c.chwsC;
    const ps = c.pumping === 'ps';
    // title
    P.title(14, 20, `${n} of ${N} chillers running`).lbl(14, 36, n > 0 ? `each at ${num(100 * plr)} % load, ${X.q('cool', u.outputKW)}, ${num(u.inputKW)} kW` : 'all off this hour', 'start');
    if (r.econ.on) P.lbl(14, 52, `free cooling (plate heat exchanger): ${X.q('cool', r.econ.kw)}`, 'start');
    // coils in the buildings
    P.box(14, 196, 110, 110, r.loadKW > 0, 'Coils in the buildings');
    P.val(69, 248, `${X.q('cool', r.loadKW)}`, 'middle', 'unmet').lbl(69, 264, 'cooling load');
    // chilled water: supply (lower, flows left), return (upper, flows right); decoupler or bypass at x=230
    const yR = 246, yS = 276, xD = 232;
    const mSec = r.mSec, mCh = r.mCh || 0;
    P.pipe(`M330 ${yS} H${xD}`, chLeave, mCh / all * N / Math.max(1, n));
    P.pipe(`M${xD} ${yS} H124`, r.tSupply, mSec / all);
    P.pipe(`M124 ${yR} H${xD}`, r.tRet, mSec / all);
    P.pipe(`M${xD} ${yR} H330`, r.tEnt, mCh / all * N / Math.max(1, n));
    const fwd = r.bypass > 1e-6, back = r.deficit > 1e-6, mD = fwd ? r.bypass : back ? r.deficit : 0;
    if (ps || fwd) {
      P.pipe(fwd ? `M${xD} ${yS} V${yR}` : back ? `M${xD} ${yR} V${yS}` : `M${xD} ${yS} V${yR}`, fwd ? chLeave : r.tRet, mD / all, 4);
      if (!ps) P.valve(xD, (yR + yS) / 2, true, mD / (0.5 * all));
      P.lbl(xD, yS + 24, ps ? 'decoupler' : 'bypass');
      P.val(xD + 8, (yR + yS) / 2 + 4, mD > 1e-6 ? `${gpm(mD)} ${fwd ? '↑' : '↓'}` : 'no flow', 'start', 'dtch');
      if (back) P.lbl(14, 344, 'The decoupler runs backwards: warm return water mixes into the supply.', 'start');
    }
    P.pump(170, yS, 'l', mSec / all, ps ? 'secondary' : null, 'b');
    P.pump(292, yR, 'r', n > 0 ? 1 : 0, ps ? 'primary' : 'pump', 't');
    P.val(150, yS + 42, `${T(r.tSupply)} supply`, 'middle', 'supply').lbl(150, yS + 56, gpm(mSec));
    P.val(160, yR - 10, `${T(r.tRet)} back`, 'middle', 'dtch');
    P.val(292, yS + 24, `${T(chLeave)}`, 'middle', 'supply').val(292, yR - 30, `${T(r.tEnt)} in`, 'middle', 'dtch');
    // evaporator and condenser shells
    P.box(330, 230, 280, 60, n > 0, '').bundle(330, 230, 280, 60, true).lbl(470, 306, 'Evaporator: refrigerant boils, water is chilled');
    P.val(470, 266, `refrigerant ${T(te)}`, 'middle', 'lift');
    P.box(330, 40, 280, 60, n > 0, water ? 'Condenser: refrigerant condenses, water carries the heat away' : 'Air-cooled condenser').bundle(330, 40, 280, 60, true);
    P.val(470, 76, `refrigerant ${T(tc)}`, 'middle', 'lift');
    // refrigerant: condenser → expansion valve → evaporator → compressor → condenser
    const rf = n > 0 ? spd : 0;
    P.pipe('M410 100 V152', tc, rf, 2.5).xv(410, 165, true).pipe('M410 178 V230', te, rf, 2.5);
    P.lbl(398, 130, 'liquid', 'end').lbl(424, 169, 'expansion valve', 'start');
    P.pipe('M540 230 V190', te, rf, 2.5).compressor(540, 165, 24, 'u', rf).pipe('M540 140 V100', tc, rf, 2.5);
    P.lbl(572, 160, 'compressor', 'start').val(572, 176, n > 0 ? `${num(u.inputKW)} kW` : 'off', 'start', 'chKwt');
    P.val(572, 192, u ? `lift ${X.q('dT', u.liftK)}` : '', 'start', 'lift');
    P.lbl(552, 214, 'vapour', 'start').lbl(552, 124, 'hot gas', 'start');
    if (water) {
      // condenser water: out hot (upper nozzle) to the tower, back cold (lower nozzle) through the pump
      const tw = r.tower, ecwt = r.ecwt, lcwt = u ? u.lcwtC : ecwt, cf = n > 0 ? 1 : 0;
      P.pipe('M610 54 H738 V66', lcwt, cf);
      P.pipe('M744 172 V204 H660 V86 H610', ecwt, cf);
      P.pump(660, 140, 'u', cf, 'pump', 'r');
      P.val(668, 46, `${T(lcwt)}`, 'middle', 'ecwtsp').val(690, 222, `${T(ecwt)} to the chillers`, 'middle', 'ecwtsp');
      // counterflow tower: water sprayed over the fill, air drawn up by the fan
      P.o.push(`<path d="M724 50 H852 V172 H724 Z" class="box${tw && n > 0 ? ' on' : ''}"/>` +
        `<path d="M730 66 H846" class="spray"/><path d="M732 86 L844 140 M732 104 L808 140 M760 86 L844 126 M796 86 L844 108" class="fill-pack"/>` +
        `<path d="M726 158 H850" class="basin"/><path d="M766 50 V34 H810 V50" class="stack"/>`);
      P.fan(788, 34, 13, tw ? tw.speed : 0);
      P.arrow(716, 150, 'r', 'air').arrow(860, 150, 'l', 'air').arrow(788, 14, 'u', 'air');
      P.lbl(788, 188, 'Cooling tower').val(800, 206, tw ? `fan ${num(100 * tw.speed)} %` : 'fan off', 'start', 'speed');
      P.lbl(800, 222, `wet bulb ${T(c.twbC)}`, 'start');
      if (tw && tw.bypass) P.lbl(800, 238, 'tower bypass open', 'start');
    } else {
      P.fan(360, 22, 13, n > 0 ? spd : 0).fan(580, 22, 13, n > 0 ? spd : 0);
      P.lbl(640, 28, `outdoor air ${T(c.tdbC)}`, 'start');
    }
    legend(P, 740, 300);
    return svg(900, 350,`Chiller plant this hour: ${n} of ${N} chillers running, supply ${T(r.tSupply)}`, P.o.join(''));
  }

  // ---------- boiler plant ----------
  /** hr = Engine.boiler.plantHour(P, {oatC}, S); N = boilers installed. */
  function boiler(hr, N) {
    const P = pen(), u = hr.units[0], b = hr.building, dec = hr.decoupler, n = hr.boilersOn;
    const all = Math.max(1e-9, Math.max(b.secKgS || 0, hr.primaryKgS || 0));
    const fire = u ? flameScale(u.firing, u.onFraction) : 0;
    const vp = hr.piping === 'variable-primary';
    P.title(14, 20, `${n} of ${N} boilers firing`).lbl(14, 36, u ? `each at ${num(100 * u.firing)} % fire${u.onFraction < 0.999 ? `, on ${num(100 * u.onFraction)} % of the hour (${num(u.cyclesPerHour, 1)} starts/h)` : ''}` : 'all off this hour', 'start');
    // buildings
    P.box(14, 90, 120, 170, hr.loadKW > 0, 'Radiators and coils');
    P.o.push('<path d="M34 150 h80 M34 165 h80 M34 180 h80 M34 195 h80" class="tubes"/>');
    P.val(74, 225, `${X.q('P', hr.loadKW)}`, 'middle', 'load').lbl(74, 240, 'heat asked for');
    // loop: supply y=120 (to buildings, flows left), return y=230 (flows right); common pipe at x=360
    const yS = 120, yR = 230, xC = 360;
    const prim = hr.primaryKgS || 0, sec = b.secKgS || 0;
    const tOut = u ? u.leavingWaterC : dec.boilerInC;
    P.pipe(`M520 ${yS} H${xC}`, tOut, prim / all);
    P.pipe(`M${xC} ${yS} H134`, dec.supplyC, sec / all);
    P.pipe(`M134 ${yR} H${xC}`, b.returnC, sec / all);
    P.pipe(`M${xC} ${yR} H520`, dec.boilerInC, prim / all);
    const down = dec.direction === 'supply→return';
    P.pipe(down ? `M${xC} ${yS} V${yR}` : `M${xC} ${yR} V${yS}`, down ? tOut : b.returnC, (dec.commonKgS || 0) / all, 4);
    if (vp) P.valve(xC, (yS + yR) / 2, true, (dec.commonKgS || 0) / all);
    P.lbl(xC + 8, (yS + yR) / 2 - 8, vp ? 'bypass' : 'common pipe', 'start');
    P.val(xC + 8, (yS + yR) / 2 + 8, dec.commonKgS > 1e-6 ? `${gpm(dec.commonKgS)} ${down ? '↓' : '↑ backwards'}` : 'no flow', 'start', 'tin');
    if (!vp) P.pump(250, yS, 'l', sec / all, 'secondary', 'b');
    P.pump(450, yR, 'r', n > 0 ? prim / all : 0, vp ? 'pump' : 'primary', 'b');
    P.val(250, yS - 26, `${T(dec.supplyC)} supply`, 'middle', 'ts').lbl(250, yS - 12, gpm(sec));
    P.val(250, yR - 10, `${T(b.returnC)} back`, 'middle', 'tr');
    P.val(450, yS - 12, T(tOut), 'middle', 'ts').val(450, yR + 40, `${T(dec.boilerInC)} into the boiler`, 'middle', 'tin');
    // the boiler: water in low, out high; heat exchanger; burner at the bottom; flue up; air and gas in
    P.box(520, 80, 130, 200, n > 0, n > 1 ? `Boiler (×${n} alike)` : 'Boiler');
    P.o.push('<path d="M540 200 h90 l-90 -14 h90 l-90 -14 h90 l-90 -14 h90 l-90 -14 h90" class="tubes hx"/>');
    P.lbl(585, 110, 'heat exchanger');
    if (fire > 0) {
      P.o.push(`<g transform="translate(585 262) scale(1 ${fire})"><path class="flame${u.onFraction < 0.999 ? ' cycling' : ''}" d="M-30 0 Q-24 -30 -14 -40 Q-12 -22 -4 -18 Q0 -46 10 -54 Q12 -28 18 -22 Q24 -34 30 -38 Q32 -16 30 0 Z"/></g>`);
    }
    P.o.push('<path d="M548 264 H622" class="burner"/>');
    P.lbl(585, 296, fire > 0 ? `burner ${num(100 * u.firing)} %` : 'burner off');
    // flue
    const fl = fire > 0 ? u.firing * u.onFraction : 0;
    P.o.push('<path d="M626 80 V16 M642 80 V16" class="stack"/>');
    P.pipe('M634 78 V18', u ? u.flueC : NaN, fl, 3);
    P.val(650, 28, u ? `flue ${T(u.flueC)}` : 'flue', 'start', 'flue');
    if (u) P.lbl(650, 44, `dew point ${T(u.dewPointC)}`, 'start');
    // air and gas
    P.o.push('<path d="M760 250 H650" class="duct"/>');
    P.valve(712, 250, false, fl, 'gas');
    P.arrow(664, 250, 'l', 'air').lbl(760, 240, 'gas + air', 'end');
    if (u && u.condensedFrac > 0) {
      P.o.push('<path d="M540 280 V312" class="drain"/>');
      P.lbl(548, 312, `condensate ${num(u.condensateKgH * 2.2046, 0)} lb/h`, 'start');
    }
    if (u) P.val(670, 130, `efficiency ${num(100 * hr.efficiency, 1)} %`, 'start', 'eff').lbl(670, 146, u.condensedFrac > 0 ? 'condensing' : 'not condensing', 'start');
    legend(P, 740, 300);
    return svg(900, 330, `Boiler plant this hour: ${n} of ${N} boilers, supply ${T(dec.supplyC)}, return ${T(b.returnC)}`, P.o.join(''));
  }

  // ---------- heat pump (one unit; the refrigerant direction flips with the mode) ----------
  /** x = the heat-pump page's compute() result plus { mode: 'heat'|'cool', source: 'air'|'water'|'ground', groundHref } */
  function heatpump(x) {
    const P = pen(), r = x.r, d = r.detail || {}, at = d.at || {}, heat = x.mode !== 'cool';
    const on = r.outputKW > 0, spd = on ? clamp(d.speed || 0, 0.15, 1) : 0;
    const tc = at.tc, te = at.te;
    const flow = r.flowKgS, lwt = r.leavingWaterC, ewt = r.inputKW >= 0 && x.inp ? x.inp.enteringWaterC : NaN;
    P.title(14, 20, `${heat ? 'Heating' : 'Cooling'}: ${on ? `${X.q('P', r.outputKW)} at COP ${num(r.efficiency, 2)}` : 'off this hour'}`)
      .lbl(14, 36, on ? `compressor ${num(100 * (d.speed || 0))} % speed${d.cycling ? ' (cycling at its lowest speed)' : ''}, ${num(r.inputKW, 1)} kW` : (r.notes && r.notes[0]) || '', 'start');
    // building water loop (left)
    P.box(14, 80, 110, 170, on, heat ? 'Building (hot water)' : 'Building (chilled water)');
    P.val(69, 165, `${X.q('P', on ? r.outputKW : 0)}`, 'middle', 'cap');
    if (r.unmetKW > 0.05) P.val(69, 181, `short ${num(U.mbh(r.unmetKW))}`, 'middle', 'backup');
    P.pipe('M190 100 H124', lwt, 1).pipe('M124 230 H190', ewt, 1).pump(157, 230, 'r', 1, null);
    P.val(157, 90, T(lwt), 'middle', heat ? 'tc' : 'te').lbl(157, 118, 'supply').val(157, 254, `${T(ewt)} back`, 'middle', 'cap').lbl(157, 270, gpm(flow));
    // heat exchangers: load side left, source side right
    const loadRole = heat ? 'condenser' : 'evaporator', srcRole = heat ? 'evaporator' : 'condenser';
    P.box(190, 70, 70, 180, on, loadRole).bundle(190, 70, 70, 180, false);
    P.box(590, 70, 70, 180, on, x.source === 'air' ? `outdoor coil (${srcRole})` : srcRole).bundle(590, 70, 70, 180, false);
    // refrigerant loop: top line through the compressor, bottom line through the expansion valve
    const rf = on ? spd : 0;
    if (heat) {
      P.pipe('M400 40 H225 V70', tc, rf, 2.5).pipe('M225 250 V290 H412', tc, rf, 2.5).pipe('M438 290 H625 V250', te, rf, 2.5).pipe('M625 70 V40 H450', te, rf, 2.5);
    } else {
      P.pipe('M450 40 H625 V70', tc, rf, 2.5).pipe('M625 250 V290 H438', tc, rf, 2.5).pipe('M412 290 H225 V250', te, rf, 2.5).pipe('M225 70 V40 H400', te, rf, 2.5);
    }
    P.compressor(425, 40, 22, heat ? 'l' : 'r', rf).xv(425, 290, false);
    P.lbl(425, 76, 'compressor').val(425, 92, on ? `${num(100 * (d.speed || 0))} %` : 'off', 'middle', 'input');
    P.lbl(425, 314, 'expansion valve');
    P.lbl(425, 130, `the reversing valve sets the direction: ${heat ? 'heating' : 'cooling'}`);
    P.val(320, 34, `${T(tc)} condensing`, 'middle', 'tc').val(530, 34, `${T(te)} evaporating`, 'middle', 'te');
    P.val(425, 160, on ? `COP ${num(r.efficiency, 2)}` : '', 'middle', 'cop').lbl(425, 176, on && d.secondLaw ? `${num(100 * d.secondLaw)} % of Carnot` : '');
    // source side (right)
    if (x.source === 'air') {
      const df = at.df && at.df.active && heat;
      P.fan(720, 160, 22, on ? spd : 0);
      P.arrow(690, 110, 'l', 'air').arrow(690, 210, 'l', 'air');
      P.lbl(760, 120, 'outdoor air', 'start').val(760, 136, T(x.oatC), 'start', 'te');
      if (df) P.val(760, 156, 'frost: defrost cycles', 'start', 'defrost');
    } else {
      const sIn = x.srcC, sOut = at.srcOutC, sf = on ? 1 : 0;
      P.pipe('M760 100 H660', sIn, sf).pipe('M660 230 H760', sOut, sf).pump(705, 100, 'l', sf, null);
      P.val(705, 90, `${T(sIn)} in`, 'middle', x.source === 'ground' ? 'ground' : 'te');
      if (ok(sOut)) P.val(705, 254, `${T(sOut)} out`, 'middle', 'te');
      if (ok(at.mSrc)) P.lbl(705, 270, gpm(at.mSrc));
      if (x.source === 'ground') {
        P.box(760, 80, 120, 170, on, 'Well field');
        P.o.push('<path d="M790 100 V220 a8 8 0 0 0 16 0 V100 M830 100 V220 a8 8 0 0 0 16 0 V100" class="uloop"/>');
        if (x.ground) P.lbl(820, 240, `${x.ground.N} bores`);
      } else {
        P.box(760, 80, 120, 170, on, 'Source water');
      }
    }
    legend(P, 740, 300);
    return svg(900, 330, `Heat pump this hour, ${heat ? 'heating' : 'cooling'}: water leaving ${T(lwt)}, ${on ? `COP ${num(r.efficiency, 2)}` : 'off'}`, P.o.join(''));
  }

  // ---------- well field: bores as U-loops off two headers, nothing else ----------
  /** res = GroundSim.run(p), p = its parameters. Draws up to 8 bores and says how many there are. */
  function wellField(res, p) {
    const P = pen(), d = res.design, N = res.N || p.rows * p.cols, heating = p.mode === 'heating';
    const show = Math.min(N, 8), dbl = p.uType === 'double';
    const frac = clamp((p.flowGpm || 0) / 6, 0, 3); // 6 gpm per bore = the screen's default flow
    const tIn = d.tin, tOut = d.tout, tf = d.tf;
    const ySup = 70, yRet = 92, yTop = 116, yBot = 300;
    P.title(14, 20, `${N} bores, ${X.q('len', p.depthM)} deep, ${dbl ? 'double' : 'single'} U`).lbl(14, 36, `${X.q('flow', p.flowGpm / 15.85032 * 0.998, 1)} per bore, ${X.q('flow', p.flowGpm * N / 15.85032 * 0.998)} in all${show < N ? `; ${show} of the ${N} bores drawn` : ''}`, 'start');
    // ground
    P.o.push(`<rect x="150" y="58" width="740" height="${yBot - 58 + 20}" class="soil"/><path d="M150 58 H890" class="surface"/>`);
    P.lbl(884, yBot + 14, `undisturbed ground ${T(p.tgC)}`, 'end');
    // heat pump
    P.box(14, 60, 110, 64, true, heating ? 'Heat pump (heating)' : 'Heat pump (cooling)');
    P.val(69, 92, `${X.q('P', Math.abs(d.Qground) / 1000)}`, 'middle', 'qp').lbl(69, 108, heating ? 'from the ground' : 'into the ground');
    const x0 = 190, gap = Math.min(86, 660 / Math.max(1, show)), xEnd = x0 + (show - 1) * gap + (dbl ? 34 : 14);
    // headers: supply to the field (upper), return from the field (lower)
    P.pipe(`M124 ${ySup} H${xEnd}`, tIn, frac);
    P.pipe(`M${xEnd + 12} ${yRet} H124`, tOut, frac);
    P.pump(140, ySup, 'r', frac > 0 ? Math.min(1, frac) : 0, null);
    P.val(14, 148, `${T(tIn)} to the field`, 'start', 'tin').val(14, 166, `${T(tOut)} back from it`, 'start', 'tout');
    P.lbl(14, 182, `loop pump ${num(d.pumpW / 745.7, 1)} hp`, 'start').lbl(14, 198, `fluid freezes at ${T(d.bore.fp.freezeC)}`, 'start');
    for (let i = 0; i < show; i++) {
      const bx = x0 + i * gap;
      P.o.push(`<rect x="${bx - 8}" y="${yTop}" width="${dbl ? 50 : 30}" height="${yBot - yTop + 8}" rx="4" class="bore"/>`);
      const legs = dbl ? [0, 20] : [0];
      legs.forEach((off) => {
        const a = bx + off, b2 = a + 14;
        P.pipe(`M${a} ${ySup} V${yBot - 6} Q${a} ${yBot + 2} ${a + 7} ${yBot + 2} Q${b2} ${yBot + 2} ${b2} ${yBot - 6} V${yRet}`, tf, frac, 3);
        // colour the two legs: down leg at the inlet temperature, up leg at the outlet (drawn over the mean-colour loop)
        P.o.push(`<path d="M${a} ${ySup + 3} V${yTop + 40}" class="leg" style="stroke:${tempColor(tIn)}"/><path d="M${b2} ${yTop + 40} V${yRet + 3}" class="leg" style="stroke:${tempColor(tOut)}"/>`);
      });
    }
    if (d.freezeRisk) P.val(884, 36, 'freeze risk: add glycol, bore or flow', 'end', 'tin');
    legend(P, 740, 22);
    return svg(900, 330, `Well field: ${N} bores, water ${T(tIn)} in, ${T(tOut)} back`, P.o.join(''));
  }

  // ---------- campus plant: heat pumps then boilers on hot water, chillers and tower on chilled water ----------
  /** h = Engine.campus.hour(...).hour, campus = Engine.campus.build() */
  function campusPlant(h, campus) {
    const P = pen(), pl = h.plant, hw = h.hw, chw = h.chw;
    const cp = 4.186;
    const hwDT = Math.max(1, hw.supplyC - hw.returnC), chwDT = Math.max(1, chw.returnC - chw.supplyC);
    const hwDesign = Math.max(1e-9, campus.heatPeakKW / (cp * hwDT)), chwDesign = Math.max(1e-9, campus.coolPeakKW / (cp * chwDT));
    const on = (units) => units.filter((u) => u && !u.off && u.outputKW > 0).length;
    const nHP = campus.plant.heatpumps.length, nB = campus.plant.boilers.length, nC = campus.plant.chillers.length;
    const hpOn = on(pl.hp.units), bOn = on(pl.boilers.units), cOn = on(pl.chillers.units);
    const fHW = hw.flowKgS / hwDesign, fCHW = chw.flowKgS / chwDesign;
    const hpLeave = hpOn ? pl.hp.leavingWaterC : hw.returnC;
    // buildings
    P.box(760, 26, 126, 304, true, `${campus.buildings.length} buildings`);
    P.lbl(823, 60, 'air-handler coils');
    P.val(823, 110, `${X.q('P', hw.loadKW)}`, 'middle', 'heat').lbl(823, 126, 'heating');
    P.val(823, 250, `${X.q('cool', chw.loadKW)}`, 'middle', 'cool').lbl(823, 266, 'cooling');
    // hot water: return y=160 → heat pumps (bottom in, top out) → boilers on the supply line y=50 → buildings
    P.pipe('M760 160 H260 V138', hw.returnC, fHW);
    P.pipe('M260 62 V50 H420', hpLeave, fHW);
    P.pipe('M540 50 H760', hw.plantSupplyC, fHW);
    P.pump(660, 50, 'r', fHW, null);
    P.box(200, 62, 120, 76, hpOn > 0, '').lbl(260, 80, `Heat pumps: ${hpOn} of ${nHP} on`);
    P.compressor(230, 112, 13, 'u', hpOn ? 0.8 : 0);
    P.val(288, 116, `${X.q('P', pl.hp.outputKW)}`, 'middle', 'hp');
    P.box(420, 26, 120, 48, bOn > 0, '');
    P.lbl(480, 90, `Boilers: ${bOn} of ${nB} firing`);
    if (bOn) P.o.push('<g transform="translate(446 70) scale(0.5)"><path class="flame" d="M-30 0 Q-24 -30 -14 -40 Q-12 -22 -4 -18 Q0 -46 10 -54 Q12 -28 18 -22 Q24 -34 30 -38 Q32 -16 30 0 Z"/></g>');
    P.val(500, 54, `${X.q('P', pl.boilers.outputKW)}`, 'middle', 'gas');
    P.val(600, 40, `${T(hw.plantSupplyC)} supply`, 'middle').lbl(600, 74, gpm(hw.flowKgS));
    P.val(600, 152, `${T(hw.returnC)} back`, 'middle');
    P.val(360, 40, T(hpLeave), 'middle', 'hp');
    // well field feeding the heat pumps' source side
    P.box(14, 60, 120, 90, h.groundKW > 0, 'Well field');
    P.o.push('<path d="M34 80 V128 a7 7 0 0 0 14 0 V80 M62 80 V128 a7 7 0 0 0 14 0 V80 M90 80 V128 a7 7 0 0 0 14 0 V80" class="uloop"/>');
    const fG = hpOn ? Math.min(1.5, pl.hp.outputKW / Math.max(1, campus.heatPeakKW) * 2) : 0;
    P.pipe('M134 85 H200', h.groundC, fG).pipe('M200 115 H134', h.groundC, fG);
    P.val(74, 172, `${X.q('P', h.groundKW)} out`, 'middle').lbl(74, 188, `ground water ${T(h.groundC)}`);
    // chilled water: return y=310 → chillers (bottom in, top out) → supply y=210 → buildings
    P.pipe('M760 310 H480 V296', chw.returnC, fCHW);
    P.pipe('M480 226 V210 H760', chw.plantSupplyC, fCHW);
    P.pump(660, 210, 'r', fCHW, null);
    P.box(420, 226, 120, 70, cOn > 0, '').lbl(480, 242, `Chillers: ${cOn} of ${nC} on`);
    P.compressor(446, 272, 13, 'u', cOn ? 0.8 : 0);
    P.val(502, 276, `${X.q('cool', pl.chillers.outputKW)}`, 'middle', 'cool');
    P.val(600, 200, `${T(chw.plantSupplyC)} supply`, 'middle').lbl(600, 234, gpm(chw.flowKgS));
    P.val(600, 326, `${T(chw.returnC)} back`, 'middle');
    // condenser water to the tower and back
    const fCW = cOn ? 1 : 0;
    P.pipe('M420 245 H320', NaN, fCW, 4).pipe('M320 275 H420', NaN, fCW, 4);
    P.o.push(`<path d="M220 228 H320 V292 H220 Z" class="box${cOn ? ' on' : ''}"/><path d="M226 240 H314" class="spray"/><path d="M222 282 H318" class="basin"/>`);
    P.fan(270, 218, 11, cOn ? Math.min(1, Math.cbrt(pl.towerKW / Math.max(1e-9, campus.coolPeakKW * 0.02))) : 0);
    P.lbl(370, 238, 'condenser water').lbl(270, 310, 'Cooling tower').val(200, 262, `${num(pl.towerKW, 1)} kW fans`, 'end');
    P.title(14, 228, 'Central plant').lbl(14, 244, `outdoor ${T(h.oatC)}`, 'start');
    legend(P, 14, 300);
    return svg(900, 340, `Central plant this hour: heat pumps ${hpOn} of ${nHP}, boilers ${bOn} of ${nB}, chillers ${cOn} of ${nC}`, P.o.join(''));
  }

  // ---------- browser: put a drawing on the page ----------
  /** Draw into host; a click (or Enter/Space) on a number calls open(calcId). Wires the host once. */
  function mount(host, svgText, open) {
    if (!host) return;
    host.innerHTML = svgText;
    if (open && !host.dataset.wired) {
      host.dataset.wired = '1';
      const go = (e) => { const t = e.target.closest && e.target.closest('[data-calc]'); if (t) { e.preventDefault(); open(t.getAttribute('data-calc')); } };
      host.addEventListener('click', go);
      host.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
    }
  }

  const api = { VERSION: '1.0.0', mount, flowDur, spinDur, tempColor, flameScale, valveOpen, chiller, boiler, heatpump, wellField, campusPlant, DESIGN_S };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Machines = api;
})(typeof window !== 'undefined' ? window : this);
