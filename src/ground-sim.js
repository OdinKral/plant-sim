/* ground-sim: a vertical ground-loop (geothermal well field) calculator, written to be read.
 *
 * Everything is invented: no real site, field or drawing. The physics is standard and each piece
 * names its source in a comment and on the page (ground.html, "Where the formulas come from").
 *
 * Units inside: SI (m, kg, s, W, °C, Pa). The page converts to gpm, °F, ft, in, Btu/h, tons.
 * Sign: q' (W per metre of bore) > 0 means heat rejected INTO the ground (cooling);
 *       q' < 0 means heat extracted FROM the ground (heating).
 *
 * Works in the browser (window.GroundSim) and in Node (module.exports), no dependencies.
 * Antecedent in our own work: hvac-flow-sim (Darcy-Weisbach, Swamee-Jain);
 * this file is written fresh in JavaScript.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GroundSim = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PI = Math.PI;
  const G = 9.80665;
  const SQRT_PI = Math.sqrt(PI);

  // ---------- unit conversions (exact or standard factors) ----------
  const U = {
    F: (c) => c * 1.8 + 32,
    C: (f) => (f - 32) / 1.8,
    dF: (dc) => dc * 1.8,
    ft: (m) => m * 3.28084,
    m: (ft) => ft / 3.28084,
    inch: (m) => m * 39.3701,
    gpm: (m3s) => m3s * 15850.32,
    m3s: (gpm) => gpm / 15850.32,
    btuh: (w) => w * 3.412142,
    tons: (w) => w / 3516.853,
    wPerTon: (w) => w * 3516.853,
    btuhFt: (wm) => wm * 1.040069, // W/m -> Btu/h per ft
    rIP: (r) => r * 1.730735, // m·K/W -> h·ft·°F/Btu
    kIP: (k) => k * 0.577789, // W/m·K -> Btu/h·ft·°F
    psi: (pa) => pa / 6894.757,
    hp: (w) => w / 745.7,
  };

  // ---------- special functions ----------
  // erf: Taylor series below 2.5, continued fraction for erfc above (both ~1e-14).
  function erf(x) {
    const ax = Math.abs(x);
    if (ax < 2.5) {
      const x2 = x * x;
      let term = x, sum = x;
      for (let n = 1; n < 100; n++) {
        term *= -x2 / n;
        const add = term / (2 * n + 1);
        sum += add;
        if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
      }
      return (2 / SQRT_PI) * sum;
    }
    if (ax > 6) return Math.sign(x);
    return Math.sign(x) * (1 - erfcLarge(ax));
  }
  function erfcLarge(x) {
    let k = x;
    for (let n = 60; n >= 1; n--) k = x + (n / 2) / k;
    return Math.exp(-x * x) / (SQRT_PI * k);
  }
  // integral of erf: ierf(x) = ∫0^x erf(u) du = x·erf(x) − (1 − e^(−x²))/√π
  function ierf(x) {
    if (x < 1e-3) return (x * x) / SQRT_PI - Math.pow(x, 4) / (6 * SQRT_PI); // series, avoids cancellation
    return x * erf(x) - (1 - Math.exp(-x * x)) / SQRT_PI;
  }
  // exponential integral E1 (the infinite line source "well function")
  function E1(x) {
    if (x <= 0) return Infinity;
    if (x < 1) {
      let sum = 0, term = 1;
      for (let n = 1; n < 60; n++) { term *= -x / n; sum += term / n; if (Math.abs(term / n) < 1e-17) break; }
      return -0.5772156649015329 - Math.log(x) - sum;
    }
    let f = x; // continued fraction, evaluated from the tail
    for (let n = 60; n >= 1; n--) f = x + n / (1 + n / f);
    return Math.exp(-x) / f;
  }

  // ---------- fluids ----------
  // Water: density (Tanaka et al. 2001 form), viscosity (Vogel equation), cp (polynomial fit to IAPWS values,
  // 0–100 °C), conductivity (quadratic through IAPWS values at 0, 20, 40 °C). Each within ~1 % of handbook tables 0–40 °C.
  function water(T) {
    const rho = 1000 * (1 - ((T + 288.9414) / (508929.2 * (T + 68.12963))) * (T - 3.9863) ** 2);
    const mu = 2.414e-5 * Math.pow(10, 247.8 / (T + 133.15));
    const cp = 4217.4 - 3.720283 * T + 0.1412855 * T * T - 2.654387e-3 * T ** 3 + 2.093236e-5 * T ** 4;
    const k = 0.5611 + 0.001995 * T - 6.5e-6 * T * T;
    return { rho, mu, cp, k };
  }
  // Propylene glycol–water, w = mass fraction 0..0.5. Our own fits to typical handbook table values
  // (ASHRAE Handbook—Fundamentals, ch. 31 tables): viscosity within ~15 %, the others within ~3 %, -10..40 °C.
  function fluidProps(T, fluid, w) {
    const wa = water(T);
    let { rho, mu, cp, k } = wa;
    let freezeC = 0;
    if (fluid === 'pg' && w > 0) {
      w = Math.min(0.5, Math.max(0, w));
      mu *= Math.exp((2.7 * w + 2.5 * w * w) * (1 + 0.0075 * (20 - T)));
      cp *= 1 - 0.27 * w;
      rho *= 1 + 0.09 * w;
      k *= 1 - 0.8 * w;
      freezeC = -(25 * w + 70 * w * w);
    }
    return { rho, mu, cp, k, Pr: (mu * cp) / k, nu: mu / rho, freezeC };
  }

  // ---------- pipes ----------
  // HDPE SDR-11 (IPS outside diameters, ASTM D3035): wall = OD / 11.
  const PIPES = {
    '3/4': { label: '3/4"', odIn: 1.05 },
    '1': { label: '1"', odIn: 1.315 },
    '1-1/4': { label: '1-1/4"', odIn: 1.66 },
  };
  const K_HDPE = 0.4; // W/m·K
  const ROUGH_HDPE = 1.5e-6; // m, "smooth"
  function pipeGeom(nominal) {
    const od = PIPES[nominal].odIn * 0.0254;
    const t = od / 11;
    return { ro: od / 2, ri: od / 2 - t, di: od - 2 * t, t };
  }

  // ---------- inside the pipe ----------
  function reynolds(mdotPipe, di, mu) { return (4 * mdotPipe) / (PI * di * mu); }
  function gnielinski(Re, Pr) {
    const f = Math.pow(0.79 * Math.log(Re) - 1.64, -2); // Petukhov smooth-pipe friction (Incropera eq. 8.21)
    return ((f / 8) * (Re - 1000) * Pr) / (1 + 12.7 * Math.sqrt(f / 8) * (Math.pow(Pr, 2 / 3) - 1));
  }
  // Nu: laminar fully developed 3.66 (uniform wall temperature); turbulent Gnielinski (Re ≥ 10 000);
  // in between, Gnielinski (2013): straight-line blend in Re from the laminar value at 2300 to the turbulent value at 10 000.
  const RE_LAM = 2300, RE_TURB = 10000;
  function nusselt(Re, Pr) {
    if (Re < RE_LAM) return { Nu: 3.66, regime: 'laminar' };
    if (Re >= RE_TURB) return { Nu: gnielinski(Re, Pr), regime: 'turbulent' };
    const g = (Re - RE_LAM) / (RE_TURB - RE_LAM);
    return { Nu: (1 - g) * 3.66 + g * gnielinski(RE_TURB, Pr), regime: 'transition' };
  }
  // Darcy friction factor: laminar 64/Re; turbulent Swamee–Jain (explicit Colebrook) from Re 4000;
  // 2300–4000 straight-line blend (the real flow flickers here; any single number is a stand-in).
  function swameeJain(Re, rel) { return 0.25 / Math.log10(rel / 3.7 + 5.74 / Math.pow(Re, 0.9)) ** 2; }
  function friction(Re, rel) {
    if (Re < 1e-9) return 0;
    if (Re < RE_LAM) return 64 / Re;
    if (Re >= 4000) return swameeJain(Re, rel);
    const g = (Re - RE_LAM) / (4000 - RE_LAM);
    return (1 - g) * (64 / RE_LAM) + g * swameeJain(4000, rel);
  }

  // ---------- the borehole cross-section ----------
  // Pipe placement in the bore (after Paul 1996's A/B/C): together, middle, against the wall (spacers).
  const SHANK = { together: 'together (A)', middle: 'middle (B)', wall: 'against the wall, spacers (C)' };
  function pipeLayout(p, geom) {
    const rb = p.boreDiaM / 2, ro = geom.ro;
    const nP = p.uType === 'double' ? 4 : 2;
    const dTight = nP === 4 ? Math.SQRT2 * ro * 1.01 : ro * 1.01;
    const dWall = rb - ro - 0.004;
    const D = p.shank === 'together' ? dTight : p.shank === 'wall' ? dWall : (dTight + dWall) / 2;
    // single U: down at 0°, up at 180°. double U (parallel): down at 0° and 180°, up at 90° and 270°.
    const angles = nP === 4 ? [0, PI, PI / 2, 1.5 * PI] : [0, PI];
    const pos = angles.map((a) => [D * Math.cos(a), D * Math.sin(a)]);
    const down = nP === 4 ? [0, 1] : [0];
    const up = nP === 4 ? [2, 3] : [1];
    return { D, pos, down, up, nP, rb, ok: dWall > dTight };
  }
  function inv(M) {
    const n = M.length;
    const A = M.map((r, i) => [...r, ...M.map((_, j) => (i === j ? 1 : 0))]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      const d = A[c][c];
      for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j]; }
    }
    return A.map((r) => r.slice(n));
  }
  // Line-source (zeroth-order multipole) resistances, Hellström (1991); Claesson & Hellström (2011) eq. for J = 0.
  // R[i][j]: borehole-wall-to-pipe thermal resistance matrix (m·K/W). Rp = fluid + pipe-wall resistance.
  function resistanceMatrix(layout, ro, kg, ks, Rp) {
    const { pos, rb } = layout;
    const s = (kg - ks) / (kg + ks);
    const n = pos.length;
    const R = [];
    for (let i = 0; i < n; i++) {
      R.push([]);
      for (let j = 0; j < n; j++) {
        const [xi, yi] = pos[i], [xj, yj] = pos[j];
        if (i === j) {
          const d2 = xi * xi + yi * yi;
          R[i].push((Math.log(rb / ro) + s * Math.log((rb * rb) / (rb * rb - d2))) / (2 * PI * kg) + Rp);
        } else {
          const dij = Math.hypot(xi - xj, yi - yj);
          // |rb² − z_i·conj(z_j)|
          const re = rb * rb - (xi * xj + yi * yj), im = -(yi * xj - xi * yj);
          R[i].push((Math.log(rb / dij) + s * Math.log((rb * rb) / Math.hypot(re, im))) / (2 * PI * kg));
        }
      }
    }
    return R;
  }

  // exp of a 2×2 matrix, closed form (M = sI + N, N² = δI).
  function expm2(m00, m01, m10, m11) {
    const s = (m00 + m11) / 2, n00 = m00 - s, n11 = m11 - s;
    const d = n00 * n00 + m01 * m10;
    let c, sh;
    if (d > 1e-14) { const r = Math.sqrt(d); c = Math.cosh(r); sh = Math.sinh(r) / r; }
    else if (d < -1e-14) { const r = Math.sqrt(-d); c = Math.cos(r); sh = Math.sin(r) / r; }
    else { c = 1 + d / 2; sh = 1 + d / 6; }
    const e = Math.exp(s);
    return [e * (c + sh * n00), e * sh * m01, e * sh * m10, e * (c + sh * n11)];
  }

  // The bore as a heat exchanger along its depth, borehole wall at one uniform temperature Tb (Hellström 1991;
  // Zeng et al. 2003 solve the same equations in closed form). Down-leg and up-leg fluid temperatures θd, θu (minus Tb):
  //   ṁcp·dθd/dz = −(a·θd + b·θu)      ṁcp·dθu/dz = +(b·θd + c·θu)      θd(0) = θin, θu(H) = θd(H)
  // a, b, c: sums of the conductance matrix K = R⁻¹ over the down and up pipes.
  function boreExchanger(K, layout, mcp, H) {
    let a = 0, b = 0, c = 0;
    for (const i of layout.down) { for (const j of layout.down) a += K[i][j]; for (const j of layout.up) b += K[i][j]; }
    for (const i of layout.up) for (const j of layout.up) c += K[i][j];
    const A = [-a / mcp, -b / mcp, b / mcp, c / mcp];
    const E = expm2(A[0] * H, A[1] * H, A[2] * H, A[3] * H);
    const rho = (E[0] - E[2]) / (E[3] - E[1]); // θout/θin
    // profile at depth z for θin = 1
    const at = (z) => { const e = expm2(A[0] * z, A[1] * z, A[2] * z, A[3] * z); return [e[0] + e[1] * rho, e[2] + e[3] * rho]; };
    return { a, b, c, rho, at };
  }

  // ---------- ground response ----------
  // Finite line source, mean temperature along a line of length H buried D below the surface (surface held at Tg),
  // caused by a parallel line at distance r with uniform q' (Claesson & Javed 2011):
  //   ΔT = q'/(2πk) · h,  h(r,t) = ½ ∫_{1/√(4αt)}^∞ e^(−r²s²) · Y(Hs, Ds) / (H s²) ds
  //   Y(h,d) = 2 ierf(h) + 2 ierf(h+2d) − ierf(2h+2d) − ierf(2d)
  // Integrated by Simpson's rule in ln(s).
  function fls(r, t, alpha, H, D, nInt) {
    const lo = 1 / Math.sqrt(4 * alpha * t);
    const hi = Math.max(lo * 1.0001, 6.5 / r);
    if (lo >= hi) return 0;
    const n = nInt || 240;
    const ua = Math.log(lo), ub = Math.log(hi), du = (ub - ua) / n;
    let sum = 0;
    for (let k = 0; k <= n; k++) {
      const s = Math.exp(ua + k * du);
      const Y = 2 * ierf(H * s) + 2 * ierf(H * s + 2 * D * s) - ierf(2 * H * s + 2 * D * s) - ierf(2 * D * s);
      const f = (Math.exp(-r * r * s * s) * Y) / (H * s); // integrand·s (ds = s·du)
      sum += f * (k === 0 || k === n ? 1 : k % 2 ? 4 : 2);
    }
    return (0.5 * sum * du) / 3;
  }
  function ils(r, t, alpha) { return 0.5 * E1((r * r) / (4 * alpha * t)); } // ΔT = q'/(2πk)·ils
  // Distance classes for a rows × cols rectangular grid: each ordered pair (i, j) once, self pairs at r_b.
  function gridPairs(rows, cols, B, rb) {
    const out = [];
    for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) {
      const n = (rows - dr) * (cols - dc) * (dr ? 2 : 1) * (dc ? 2 : 1);
      out.push({ d: dr || dc ? B * Math.hypot(dr, dc) : rb, n });
    }
    return out;
  }
  // Field g-function with every bore carrying the same q' (uniform heat rate, "UHTR"):
  // g(t) = (1/N) Σ_i Σ_j h(d_ij, t), the mean over all bores of their wall temperature rise.
  function gField(p, t, alpha) {
    const N = p.rows * p.cols;
    let s = 0;
    for (const pr of gridPairs(p.rows, p.cols, p.spacingM, p.boreDiaM / 2)) s += pr.n * fls(pr.d, t, alpha, p.depthM, p.buriedM);
    return s / N;
  }
  function gTable(p, alpha, tMaxS) {
    const ts = [], gs = [], g1 = [], gi = [];
    const n = 36, t0 = 3600;
    for (let k = 0; k < n; k++) {
      const t = t0 * Math.pow(tMaxS / t0, k / (n - 1));
      ts.push(t); gs.push(gField(p, t, alpha));
      g1.push(fls(p.boreDiaM / 2, t, alpha, p.depthM, p.buriedM));
      gi.push(ils(p.boreDiaM / 2, t, alpha));
    }
    const interp = (t) => {
      if (t <= ts[0]) return gs[0] * (t > 0 ? Math.max(0, 1 + Math.log(t / ts[0]) / 8) : 0); // short times: rarely used
      const x = Math.log(t);
      for (let k = 1; k < n; k++) if (t <= ts[k]) {
        const x0 = Math.log(ts[k - 1]), x1 = Math.log(ts[k]);
        return gs[k - 1] + ((x - x0) / (x1 - x0)) * (gs[k] - gs[k - 1]);
      }
      return gs[n - 1];
    };
    return { ts, gs, g1, gi, at: interp };
  }

  // ---------- a simple water-to-air heat pump (only to show the system trade-off) ----------
  // COP = 0.5 × Carnot. The refrigerant must be colder (heating) or hotter (cooling) than the water LEAVING the
  // heat pump, which is the water going into the field, so a big ΔT costs compressor power.
  // Heating: condensing at 43 °C, evaporating 3 K below the leaving water. Cooling: evaporating at 5 °C,
  // condensing 3 K above the leaving water.
  function hpCop(mode, lwtC) {
    if (mode === 'heating') { const tc = 43, te = Math.min(lwtC - 3, tc - 5); return 0.5 * (tc + 273.15) / (tc - te); }
    const te = 5, tc = Math.max(lwtC + 3, te + 5);
    return 0.5 * (te + 273.15) / (tc - te);
  }

  // ---------- parameters ----------
  function defaultParams() {
    return {
      rows: 4, cols: 4, depthM: 120, spacingM: 6, boreDiaM: 0.152, buriedM: 2,
      pipe: '1-1/4', uType: 'single', shank: 'middle',
      groutK: 1.4, soilK: 2.2, soilCMJ: 2.3, tgC: 11,
      fluid: 'pg', glycolPct: 20,
      flowGpm: 6, // per bore
      mode: 'heating', heatKw: 80, coolKw: 90, peakH: 6, heatEflh: 1200, coolEflh: 800, years: 20,
      leadM: 15, otherHeadFt: 20, pumpEff: 0.5,
    };
  }

  // ---------- the bore at one flow ----------
  // Returns every intermediate number. tfC: fluid temperature used for the properties.
  function boreAt(p, flowGpm, tfC) {
    const geom = pipeGeom(p.pipe);
    const layout = pipeLayout(p, geom);
    const fp = fluidProps(tfC, p.fluid, p.glycolPct / 100);
    const Vbore = U.m3s(flowGpm); // m³/s per bore
    const mdot = fp.rho * Vbore; // kg/s per bore
    const nPar = layout.down.length; // parallel circuits per bore (1 single U, 2 double U)
    const mPipe = mdot / nPar;
    const Re = reynolds(mPipe, geom.di, fp.mu);
    const { Nu, regime } = nusselt(Re, fp.Pr);
    const hIn = (Nu * fp.k) / geom.di;
    const Rconv = 1 / (hIn * PI * geom.di);
    const Rwall = Math.log(geom.ro / geom.ri) / (2 * PI * K_HDPE);
    const Rp = Rconv + Rwall;
    const R = resistanceMatrix(layout, geom.ro, p.groutK, p.soilK, Rp);
    const K = inv(R);
    let sumK = 0; for (const r of K) for (const v of r) sumK += v;
    const Rb = 1 / sumK;
    const mcp = mdot * fp.cp;
    const ex = boreExchanger(K, layout, mcp, p.depthM);
    const H = p.depthM;
    const RbStar = (H * (1 + ex.rho)) / (2 * mcp * (1 - ex.rho));
    // internal (leg-to-leg) resistance for the single U, Hellström: Ra = 2(R11 − R12)
    const Ra = layout.nP === 2 ? 2 * (R[0][0] - R[0][1]) : NaN;
    // hydraulics, one circuit: down + up the bore plus the run to the header and back
    const vel = mPipe / (fp.rho * PI * geom.di * geom.di / 4);
    const f = friction(Re, ROUGH_HDPE / geom.di);
    const Lpipe = 2 * H + 2 * p.leadM;
    const Kminor = 4; // U-bend (~1.5) + header tee and fittings, a stated allowance
    const dyn = 0.5 * fp.rho * vel * vel;
    const dpFric = f * (Lpipe / geom.di) * dyn;
    const dpMinor = Kminor * dyn;
    const dp = dpFric + dpMinor;
    return { geom, layout, fp, Vbore, mdot, mPipe, nPar, Re, Nu, regime, hIn, Rconv, Rwall, Rp, R, K, Rb, Ra, mcp, ex, RbStar,
      vel, f, Lpipe, Kminor, dyn, dpFric, dpMinor, dp, headM: dp / (fp.rho * G) };
  }

  // ---------- months and the long run ----------
  // Heating hours fall in the cold months, cooling in the warm ones: weight ∝ max(0, 0.25 + cos(2π(m − peak)/12)).
  function monthWeights(peakMonth) {
    const w = []; for (let m = 0; m < 12; m++) w.push(Math.max(0, 0.25 + Math.cos((2 * PI * (m - peakMonth)) / 12)));
    const s = w.reduce((a, b) => a + b, 0); return w.map((v) => v / s);
  }
  const MONTH_S = (365.25 / 12) * 86400;
  const MONTH_H = MONTH_S / 3600;

  function run(pIn) {
    const p = Object.assign(defaultParams(), pIn || {});
    const N = p.rows * p.cols;
    const H = p.depthM;
    const L = N * H; // total bore length
    const ks = p.soilK, Cs = p.soilCMJ * 1e6, alpha = ks / Cs;
    const heating = p.mode === 'heating';
    const yearsS = p.years * 365.25 * 86400;
    const gt = gTable(p, alpha, Math.max(yearsS, 2 * 3600));
    const twoPiK = 2 * PI * ks;

    // monthly ground loads (W/m), positive = into the ground
    const wh = monthWeights(0), wc = monthWeights(6);
    const qMonth = [];
    let capped = false;
    for (let m = 0; m < 12; m++) {
      let hh = p.heatEflh * wh[m], hc = p.coolEflh * wc[m];
      if (hh > MONTH_H) { hh = MONTH_H; capped = true; }
      if (hc > MONTH_H) { hc = MONTH_H; capped = true; }
      qMonth.push(((p.coolKw * hc - p.heatKw * hh) * 1000) / (MONTH_H * L));
    }
    const nM = p.years * 12;
    const q = []; for (let i = 0; i < nM; i++) q.push(qMonth[i % 12]);
    // borehole wall temperature at the end of each month, by superposing monthly steps of q' (Eskilson's method)
    const tb = [];
    for (let m = 0; m < nM; m++) {
      let s = 0;
      for (let j = 0; j <= m; j++) {
        const dq = q[j] - (j ? q[j - 1] : 0);
        if (dq !== 0) s += dq * gt.at((m - j + 1) * MONTH_S);
      }
      tb.push(p.tgC + s / twoPiK);
    }
    const gPeak = gt.at(p.peakH * 3600);
    const qPeakH = -(p.heatKw * 1000) / L, qPeakC = (p.coolKw * 1000) / L;

    // design case: the peak hour in the last year's worst month (January for heating, July for cooling)
    const dm = nM - 12 + (heating ? 0 : 6);
    const qPk = heating ? qPeakH : qPeakC;
    const tbMonth = tb[dm];
    const tbDesign = tbMonth + ((qPk - q[dm]) * gPeak) / twoPiK;
    const t0 = tbMonth - (q[dm] * gPeak) / twoPiK; // Tb = t0 + q'·Rpk at the peak hour
    const Rpk = gPeak / twoPiK;

    // fluid side at the chosen flow (iterate the property temperature)
    let tf = tbDesign, b;
    for (let it = 0; it < 4; it++) {
      b = boreAt(p, p.flowGpm, tf);
      tf = tbDesign + qPk * b.RbStar;
    }
    const dT = (qPk * H) / b.mcp; // Tin − Tout
    const tin = tf + dT / 2, tout = tf - dT / 2;
    const profile = [];
    for (let k = 0; k <= 40; k++) {
      const z = (H * k) / 40;
      const th = b.ex.at(z);
      const thIn = tin - tbDesign;
      profile.push({ z, down: tbDesign + th[0] * thIn, up: tbDesign + th[1] * thIn });
    }
    const Qground = qPk * L; // W
    const cop = hpCop(p.mode, tin);
    const Qbldg = heating ? (-Qground * cop) / (cop - 1) : (Qground * cop) / (cop + 1);
    const Vtot = b.Vbore * N;
    const otherHeadM = U.m(p.otherHeadFt);
    const headM = b.headM + otherHeadM;
    const pumpW = (b.fp.rho * G * Vtot * headM) / p.pumpEff;
    const compW = Math.abs(Qground) / (heating ? cop - 1 : cop + 1);
    const gpmPerTon = U.gpm(Vtot) / U.tons(Qbldg);
    const hpPer100Tons = (U.hp(pumpW) / U.tons(Qbldg)) * 100;
    const coldest = heating ? Math.min(tin, tout) : NaN;
    const design = {
      tbMonth, tbDesign, t0, Rpk, gPeak, qPk, tf, tin, tout, dT, profile, bore: b, Qground, Qbldg, cop, compW, pumpW, Vtot,
      headM, otherHeadM, gpmPerTon, hpPer100Tons, coldest, freezeRisk: heating && coldest < b.fp.freezeC + 1.5,
      dm,
    };

    // sweep flow per bore, two ways: (1) hold the water entering the field at its design value → heat moved;
    // (2) hold the building's ground load → the water returned to the heat pump, and the total power.
    const maxG = { '3/4': 8, '1': 12, '1-1/4': 18 }[p.pipe] * (p.uType === 'double' ? 1.8 : 1);
    const sweep = [];
    for (let k = 0; k <= 90; k++) {
      const g = 0.25 + (maxG - 0.25) * (k / 90);
      let tfa = tf, bb;
      // (1) fixed inlet: q' = (Tin − t0)/(Rb* + Rpk + H/(2ṁcp))
      let qA = 0;
      for (let it = 0; it < 3; it++) {
        bb = boreAt(p, g, tfa);
        qA = (tin - t0) / (bb.RbStar + Rpk + H / (2 * bb.mcp));
        tfa = tin - (qA * H) / (2 * bb.mcp);
      }
      const QA = -qA * L; // heat moved, W (positive = what the field gives the heat pump in heating)
      const toutA = tin - (qA * H) / bb.mcp;
      // (2) fixed load
      let tfb = tf, bl;
      for (let it = 0; it < 3; it++) { bl = boreAt(p, g, tfb); tfb = tbDesign + qPk * bl.RbStar; }
      const dTB = (qPk * H) / bl.mcp;
      const ewtB = tfb - dTB / 2, lwtB = tfb + dTB / 2;
      const VtB = bl.Vbore * N;
      const head = bl.headM + otherHeadM * Math.pow(g / p.flowGpm, 2);
      const pumpB = (bl.fp.rho * G * VtB * head) / p.pumpEff;
      const copB = hpCop(p.mode, lwtB);
      const compB = Math.abs(Qground) / (heating ? copB - 1 : copB + 1);
      const pumpA = (bb.fp.rho * G * bb.Vbore * N * (bb.headM + otherHeadM * Math.pow(g / p.flowGpm, 2))) / p.pumpEff;
      sweep.push({ gpm: g, Re: bl.Re, regime: bl.regime, Rb: bl.Rb, RbStar: bl.RbStar, QA, toutA, perPumpW: Math.abs(QA) / pumpA, pumpA,
        ewtB, lwtB, dTB, pumpB, compB, totalB: pumpB + compB, headFt: U.ft(head), copB });
    }
    // the knee: past the laminar band, the first flow where 10 % more flow buys less than 2 % more heat
    let knee = null;
    for (let k = 1; k < sweep.length - 1; k++) {
      const a = sweep[k - 1], c = sweep[k + 1], s = sweep[k];
      if (s.Re < RE_LAM) continue;
      const el = ((Math.abs(c.QA) - Math.abs(a.QA)) / Math.abs(s.QA)) / ((c.gpm - a.gpm) / s.gpm);
      if (el < 0.2) { knee = s; break; }
    }
    let best = sweep[0];
    for (const s of sweep) if (s.totalB < best.totalB) best = s;
    const turbAt = (sweep.find((s) => s.Re >= RE_LAM) || {}).gpm;
    const fullTurbAt = (sweep.find((s) => s.Re >= RE_TURB) || {}).gpm;

    // the long-run view: monthly wall temperature, and the peak-hour water temperatures each month
    const months = [];
    const RbS = b.RbStar, mcpD = b.mcp;
    for (let m = 0; m < nM; m++) {
      const qh = q[m], tbm = tb[m];
      const hasHeat = p.heatEflh * wh[m % 12] > 0, hasCool = p.coolEflh * wc[m % 12] > 0;
      const pk = (qp) => { const tbp = tbm + ((qp - qh) * gPeak) / twoPiK; const tfp = tbp + qp * RbS; return { tb: tbp, ewt: tfp - (qp * H) / (2 * mcpD), lwt: tfp + (qp * H) / (2 * mcpD) }; };
      months.push({ yr: (m + 1) / 12, tb: tbm, q: qh, heat: hasHeat ? pk(qPeakH) : null, cool: hasCool ? pk(qPeakC) : null });
    }
    const netMWhYr = (qMonth.reduce((a, v) => a + v, 0) * MONTH_H * L) / 1e6;
    const lastYr = months.slice(-12), firstYr = months.slice(0, 12);
    const meanTb = (arr) => arr.reduce((a, v) => a + v.tb, 0) / arr.length;
    const drift = meanTb(lastYr) - meanTb(firstYr);

    return { p, N, L, alpha, gt, qMonth, capped, months, design, sweep, knee, best, turbAt, fullTurbAt, netMWhYr, drift,
      ilsDesign: ils(p.boreDiaM / 2, p.peakH * 3600, alpha) };
  }

  // ---------- the calculation sheet: every number with its formula, the values, and what it means ----------
  function calcSheet(res) {
    const { p, design: d } = res;
    const b = d.bore, fp = b.fp, g = b.geom;
    const n = (v, dp) => (isFinite(v) ? Number(v).toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp }) : '–');
    const e = (v) => (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e5 ? v.toExponential(3) : n(v, 4));
    const T = (c) => `${n(c, 1)} °C (${n(U.F(c), 1)} °F)`;
    const heating = p.mode === 'heating';
    // The sheet is SI first with IP beside; the few IP-first steps (gpm, ft, tons) turn SI-first when the reader picked SI
    // (units.js, polish r4 2026-12-19). In Node (tests) there is no Units: the IP wording, as before.
    const Xu = typeof window !== 'undefined' && window.Units;
    const si = !!Xu && Xu.mode() === 'SI';
    const S = [];
    const add = (id, group, label, formula, plug, value, meaning) => S.push({ id, group, label, formula, plug, value, meaning });

    add('fluid', 'Fluid', 'Fluid properties', p.fluid === 'pg' ? `propylene glycol ${p.glycolPct} % by mass, at the mean fluid temperature` : 'water, at the mean fluid temperature',
      `T = ${T(d.tf)}`, `ρ = ${n(fp.rho, 1)} kg/m³ · μ = ${e(fp.mu)} Pa·s · cp = ${n(fp.cp, 0)} J/kg·K · k = ${n(fp.k, 3)} W/m·K · Pr = ${n(fp.Pr, 2)}${p.fluid === 'pg' ? ` · freezes at ${T(fp.freezeC)}` : ''}`,
      'Cold, thick fluid flows lazily: viscosity μ is what decides whether the flow is laminar. Glycol raises it a lot.');
    add('mdot', 'Flow', 'Mass flow per bore', 'ṁ = ρ · V̇', si ? `${n(fp.rho, 1)} kg/m³ × ${e(b.Vbore)} m³/s (${n(b.Vbore * 1000, 3)} L/s)` : `${n(fp.rho, 1)} kg/m³ × ${n(p.flowGpm, 2)} gpm (${e(b.Vbore)} m³/s)`, `${n(b.mdot, 4)} kg/s`,
      'How many kilograms of fluid pass through one bore each second.');
    add('Re', 'Flow', 'Reynolds number (each pipe)', 'Re = 4ṁ_pipe / (π · D_i · μ)', `4 × ${n(b.mPipe, 4)} / (π × ${n(g.di * 1000, 1)} mm × ${e(fp.mu)})`, `${n(b.Re, 0)} → ${b.regime}`,
      'Re compares the push of the moving fluid with its stickiness. Under 2300 the fluid slides in smooth layers and the middle of the pipe barely touches the wall; above about 10 000 it churns and mixes.');
    add('Nu', 'Heat into the pipe wall', 'Nusselt number', b.regime === 'laminar' ? 'laminar, fully developed: Nu = 3.66' : b.regime === 'turbulent' ? 'Gnielinski: Nu = (f/8)(Re−1000)Pr / (1 + 12.7√(f/8)(Pr^⅔−1)), f = (0.79 ln Re − 1.64)⁻²' : 'transition (Gnielinski 2013): blend 3.66 at Re 2300 → Gnielinski at Re 10 000',
      `Re = ${n(b.Re, 0)}, Pr = ${n(fp.Pr, 2)}`, n(b.Nu, 1), 'How many times better than still fluid the flow carries heat across to the wall.');
    add('h', 'Heat into the pipe wall', 'Film coefficient inside the pipe', 'h = Nu · k / D_i', `${n(b.Nu, 1)} × ${n(fp.k, 3)} / ${n(g.di, 4)} m`, `${n(b.hIn, 0)} W/m²·K (${n(b.hIn * 0.17611, 0)} Btu/h·ft²·°F)`,
      'Heat flow per square metre of inside wall for each degree between fluid and wall.');
    add('Rconv', 'Heat into the pipe wall', 'Fluid film resistance (one pipe, per metre)', 'R_conv = 1 / (h · π · D_i)', `1 / (${n(b.hIn, 0)} × π × ${n(g.di, 4)})`, `${n(b.Rconv, 4)} m·K/W`,
      'The degrees lost just getting heat out of the fluid and into the plastic, per watt per metre.');
    add('Rwall', 'Heat into the pipe wall', 'Pipe wall resistance (HDPE SDR-11)', 'R_wall = ln(r_o/r_i) / (2π · k_pipe)', `ln(${n(g.ro * 1000, 2)}/${n(g.ri * 1000, 2)}) / (2π × ${K_HDPE})`, `${n(b.Rwall, 4)} m·K/W`,
      'Plastic is a poor conductor: the wall alone costs about as much as a lazy fluid film.');
    add('Rb', 'Through the grout', 'Borehole thermal resistance R_b', 'line-source / multipole order 0 (Hellström 1991): R_ij from pipe positions, grout k, soil k; R_b = 1/ΣK, K = R⁻¹',
      `pipes ${SHANK[p.shank]}, centre ${n(b.layout.D * 1000, 1)} mm off axis; k_grout ${p.groutK}, k_soil ${p.soilK} W/m·K; R_p = ${n(b.Rp, 4)}`, `${n(b.Rb, 4)} m·K/W (${n(U.rIP(b.Rb), 3)} h·ft·°F/Btu)`,
      'From fluid to the borehole wall: the film, the plastic and the grout in series. Smaller is better: each W/m of heat costs R_b degrees.');
    if (isFinite(b.Ra)) add('Ra', 'Through the grout', 'Leg-to-leg resistance R_a (single U)', 'R_a = 2(R₁₁ − R₁₂)', `2 × (${n(b.R[0][0], 4)} − ${n(b.R[0][1], 4)})`, `${n(b.Ra, 4)} m·K/W`,
      'How well the down leg and the up leg are insulated from each other. Small R_a = heat leaks from the warm leg back into the cold one ("short-circuiting").');
    add('RbStar', 'Through the grout', 'Effective resistance R_b* (with short-circuiting)', 'from the two-leg solution: R_b* = H(1+ρ) / (2ṁcp(1−ρ)), ρ = θ_out/θ_in', `H = ${n(p.depthM, 0)} m, ṁcp = ${n(b.mcp, 0)} W/K, ρ = ${n(b.ex.rho, 4)}`,
      `${n(b.RbStar, 4)} m·K/W (${n(100 * (b.RbStar / b.Rb - 1), 0)} % above R_b)`,
      'The resistance you actually get between the AVERAGE water temperature and the wall. Low flow makes it worse: the water spends so long in the bore that the two legs trade heat.');
    add('g', 'The ground', 'Ground response g at the peak', 'finite line source, mean over the field (Claesson & Javed 2011; uniform heat rate in every bore)', `t = ${n(p.peakH, 0)} h, α = k/ρc = ${e(res.alpha)} m²/s, r_b = ${n(p.boreDiaM * 500, 0)} mm`,
      `g = ${n(d.gPeak, 3)} (infinite line source alone: ${n(res.ilsDesign, 3)})`, 'How far the borehole wall moves for a sudden load: ΔT_wall = q′ · g / (2πk).');
    add('tbMonth', 'The ground', 'Borehole wall, average for the design month', 'T_b = T_g + Σ Δq′_j · g(t − t_j) / (2πk), monthly steps over all years', `T_g = ${T(p.tgC)}, ${p.years} years of monthly loads`, T(d.tbMonth),
      'Where the ground around the bores has settled after years of this building pulling and pushing heat.');
    add('tb', 'The ground', 'Borehole wall at the peak hour', 'T_b,peak = T_b,month + (q′_peak − q′_month) · g(t_peak) / (2πk)', `${n(d.tbMonth, 2)} + (${n(d.qPk, 1)} − ${n(res.months[d.dm].q, 1)}) × ${n(d.gPeak, 3)} / (2π × ${p.soilK})`, T(d.tbDesign),
      'The peak pulls the wall a few more degrees for a few hours.');
    add('qp', 'Heat', `Heat per metre of bore at the peak`, "q′ = Q / (N · H)", `${n(Math.abs(d.Qground) / 1000, 1)} kW / (${res.N} × ${n(p.depthM, 0)} m)`, `${n(Math.abs(d.qPk), 1)} W/m (${n(U.btuhFt(Math.abs(d.qPk)), 1)} Btu/h·ft)${heating ? ', taken from the ground' : ', put into the ground'}`,
      'Every metre of bore does this much work. Designers like 30–60 W/m at peak (≈ 30–60 Btu/h·ft) in average soil.');
    add('tf', 'Heat', 'Mean fluid temperature', 'T_f = T_b + q′ · R_b*', `${n(d.tbDesign, 2)} + (${n(d.qPk, 1)}) × ${n(b.RbStar, 4)}`, T(d.tf),
      'The average water sits this far from the wall: q′ times the resistance.');
    add('dT', 'Heat', 'Water temperature change through the bore', 'ΔT = q′ · H / (ṁ · cp)', `${n(Math.abs(d.qPk), 1)} × ${n(p.depthM, 0)} / (${n(b.mdot, 4)} × ${n(fp.cp, 0)})`, `${n(Math.abs(d.dT), 2)} K (${n(U.dF(Math.abs(d.dT)), 2)} °F)`,
      'Less flow = bigger ΔT: each kilogram has to carry more of the heat.');
    add('tin', 'Heat', heating ? 'Water into the field (leaving the heat pump: the coldest point)' : 'Water into the field (leaving the heat pump: the hottest point)', 'T_in = T_f + ΔT/2 (sign follows the load)', `${n(d.tf, 2)} ${heating ? '−' : '+'} ${n(Math.abs(d.dT) / 2, 2)}`, T(d.tin),
      heating ? 'Must stay clear of freezing for this fluid.' : 'The heat pump sees warm water here in cooling; hotter = lower efficiency.');
    add('tout', 'Heat', 'Water back to the heat pump (EWT)', 'T_out = T_f − ΔT/2', `${n(d.tf, 2)} ${heating ? '+' : '−'} ${n(Math.abs(d.dT) / 2, 2)}`, T(d.tout),
      'The number the heat pump cares about: entering water temperature.');
    add('v', 'Pumping', 'Velocity in the pipe', 'v = ṁ_pipe / (ρ · π D_i²/4)', `${n(b.mPipe, 4)} / (${n(fp.rho, 1)} × π × ${n(g.di, 4)}²/4)`, `${n(b.vel, 2)} m/s (${n(U.ft(b.vel), 2)} ft/s)`, 'How fast the fluid moves.');
    add('f', 'Pumping', 'Darcy friction factor', b.Re < RE_LAM ? 'laminar: f = 64/Re' : b.Re >= 4000 ? 'Swamee–Jain: f = 0.25 / [log₁₀(ε/3.7D + 5.74/Re^0.9)]²' : 'blend: 64/2300 at Re 2300 → Swamee–Jain at Re 4000', `Re = ${n(b.Re, 0)}, ε = 1.5 µm (smooth HDPE)`, n(b.f, 4),
      'Wall drag. In laminar flow it falls as flow rises, which is why pressure drop grows only like flow² there; turbulent drag grows like flow^1.75.');
    add('dp', 'Pumping', 'Pressure drop, one bore circuit', 'Δp = f (L/D) ρv²/2 + K ρv²/2', `f ${n(b.f, 4)}, L = 2H + 2×lead = ${n(b.Lpipe, 0)} m, K = ${b.Kminor} (U-bend + fittings)`,
      `${n(b.dp / 1000, 1)} kPa (${n(U.psi(b.dp), 2)} psi, ${n(U.ft(b.headM), 1)} ft of head)`, 'How hard the pump must push to drive the chosen flow round one U-tube.');
    add('pump', 'Pumping', 'Pump power', 'P = ρ g V̇_total · (head_bore + head_other) / η', si ? `${n(fp.rho, 0)} × 9.81 × ${e(d.Vtot)} m³/s × (${n(b.headM, 2)} + ${n(d.otherHeadM, 2)} m) / ${p.pumpEff}`
        : `${n(fp.rho, 0)} × 9.81 × ${n(U.gpm(d.Vtot), 1)} gpm × (${n(U.ft(b.headM), 1)} + ${n(p.otherHeadFt, 0)} ft) / ${p.pumpEff}`,
      `${n(d.pumpW / 1000, 2)} kW (${n(U.hp(d.pumpW), 2)} hp)`, 'Electric power to move the water. Doubles roughly with each 26 % more flow in turbulent flow (P ∝ flow^2.75).');
    add('hp', 'System', 'Heat pump (simple model, 0.5 × Carnot)', heating ? 'COP = 0.5 · T_cond / (T_cond − T_evap), T_cond 43 °C, T_evap = (water leaving the heat pump) − 3 K' : 'COP = 0.5 · T_evap / (T_cond − T_evap), T_evap 5 °C, T_cond = (water leaving the heat pump) + 3 K',
      `water leaving the heat pump = ${T(d.tin)}`, `COP ${n(d.cop, 2)}, compressor ${n(d.compW / 1000, 1)} kW, building ${si ? `${n(d.Qbldg / 1000, 1)} kW` : `${n(U.tons(d.Qbldg), 1)} tons`}`, 'Only here to show the trade: a small ΔT and water close to the ground temperature save compressor power; more flow buys both, at a pump cost.');
    if (si) add('rule', 'System', 'Design flow per kW of load', 'L/s per kW = total L/s / building kW', `${n(d.Vtot * 1000, 2)} L/s / ${n(d.Qbldg / 1000, 1)} kW`,
      `${n((d.Vtot * 1000) / (d.Qbldg / 1000), 3)} L/s per kW (${n(d.gpmPerTon, 2)} gpm/ton); pump ${n((d.hpPer100Tons * 745.7) / 351.6853, 1)} W/kW (${n(d.hpPer100Tons, 1)} hp per 100 tons)`,
      'Rule of thumb: about 3 gpm per ton (2.25–3), 0.040–0.054 L/s per kW. Pump benchmark (Kavanaugh): under 5 hp per 100 tons (about 11 W/kW) is excellent, over 10 (about 21 W/kW) is poor.');
    else add('rule', 'System', 'Design flow per ton', 'gpm/ton = total gpm / building tons', `${n(U.gpm(d.Vtot), 1)} gpm / ${n(U.tons(d.Qbldg), 1)} tons`, `${n(d.gpmPerTon, 2)} gpm/ton; pump ${n(d.hpPer100Tons, 1)} hp per 100 tons`,
      'Rule of thumb: about 3 gpm per ton (2.25–3). Pump benchmark (Kavanaugh): under 5 hp per 100 tons is excellent, over 10 is poor.');
    return S;
  }

  return { U, erf, ierf, E1, water, fluidProps, PIPES, SHANK, pipeGeom, reynolds, gnielinski, nusselt, friction, swameeJain, pipeLayout,
    resistanceMatrix, inv, expm2, boreExchanger, fls, ils, gridPairs, gField, gTable, hpCop, defaultParams, boreAt, monthWeights,
    run, calcSheet, RE_LAM, RE_TURB, K_HDPE, MONTH_S };
});
