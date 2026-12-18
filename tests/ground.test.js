// Ground-loop physics checks: published values, hand calculations, and pygfunction (BSD-3) as an independent reference.
// The pygfunction numbers are frozen in tests/fixtures/pyg-reference.json (made by tools/pyg_reference.py).
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/ground-sim.js');
const REF = require('./fixtures/pyg-reference.json');

const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b} (allowed ${100 * rel} %)`);

test('special functions match tabulated values (Abramowitz & Stegun)', () => {
  near(S.erf(0.5), 0.5204998778, 1e-9, 'erf(0.5)');
  near(S.erf(2), 0.995322265, 1e-9, 'erf(2)');
  near(S.erf(3), 0.9999779095, 1e-9, 'erf(3)');
  near(S.E1(0.01), 4.0379295765, 1e-9, 'E1(0.01)');
  near(S.E1(1), 0.2193839344, 1e-9, 'E1(1)');
  near(S.E1(5), 0.001148295591, 1e-8, 'E1(5)');
});

test('water properties within 1 % of IAPWS table values at 10 and 20 °C', () => {
  const tab = [
    { T: 10, rho: 999.70, mu: 1.3059e-3, cp: 4192.1, k: 0.5800 },
    { T: 20, rho: 998.21, mu: 1.0016e-3, cp: 4181.8, k: 0.5984 },
  ];
  for (const r of tab) {
    const w = S.water(r.T);
    near(w.rho, r.rho, 0.001, `rho ${r.T}`);
    near(w.mu, r.mu, 0.01, `mu ${r.T}`);
    near(w.cp, r.cp, 0.002, `cp ${r.T}`);
    near(w.k, r.k, 0.01, `k ${r.T}`);
  }
  const pg = S.fluidProps(0, 'pg', 0.3);
  assert.ok(pg.mu > 3 * S.water(0).mu && pg.mu < 4 * S.water(0).mu, '30 % PG at 0 °C is ~3.4× as viscous as water');
  assert.ok(pg.freezeC < -12 && pg.freezeC > -15, `30 % PG freezes near −13 °C (${pg.freezeC})`);
});

test('pipe-flow correlations: hand calculation and textbook limits (Incropera ch. 8)', () => {
  // Gnielinski at Re = 10 000, Pr = 7 by hand: f = (0.79 ln 1e4 − 1.64)^−2 = 0.031479;
  // Nu = (f/8)(Re−1000)Pr / (1 + 12.7 √(f/8) (Pr^⅔ − 1)) = 247.90 / 3.1186 = 79.49
  near(S.gnielinski(1e4, 7), 79.49, 0.003, 'Gnielinski hand value');
  // Dittus–Boelter is itself only good to about ±25 %, so this is a sanity band, not a precision check
  for (const Re of [1e4, 2e4, 3e4]) for (const Pr of [3, 7, 10]) { // ground loops stay under ~25 000
    near(S.gnielinski(Re, Pr), 0.023 * Re ** 0.8 * Pr ** 0.4, 0.15, `Gnielinski vs Dittus–Boelter Re ${Re} Pr ${Pr}`);
  }
  assert.equal(S.nusselt(1500, 7).Nu, 3.66);
  assert.equal(S.nusselt(1500, 7).regime, 'laminar');
  assert.equal(S.friction(1000, 1e-5), 0.064);
  near(S.friction(1e5, 0), 0.01799, 0.02, 'smooth pipe f at Re 1e5 (Moody / Colebrook)');
  // transition blend is continuous at both ends
  near(S.nusselt(2300.0001, 7).Nu, 3.66, 1e-4, 'Nu continuous at 2300');
  near(S.nusselt(9999.999, 7).Nu, S.gnielinski(1e4, 7), 1e-4, 'Nu continuous at 1e4');
});

test('film coefficient and friction factor agree with pygfunction outside the transition band', () => {
  for (const h of REF.hconv) {
    const Pr = (h.mu * h.cp) / h.k;
    const ours = (S.nusselt(h.Re, Pr).Nu * h.k) / (2 * h.ri);
    if (h.Re < 2300) near(ours, h.h, 1e-6, `laminar h at Re ${h.Re.toFixed(0)}`);
    else if (h.Re >= 1e4) near(ours, h.h, 0.02, `turbulent h at Re ${h.Re.toFixed(0)} (friction-factor choice)`);
  }
  for (const f of REF.fric) near(S.friction(f.Re, f.eps_over_D), f.f, 0.01, `f at Re ${f.Re.toFixed(0)}`);
});

function rbCase(row, mdot, cp) {
  const p = Object.assign(S.defaultParams(), { pipe: row.pipe, uType: row.uType, shank: row.shank, groutK: row.kg, soilK: row.ks, boreDiaM: 0.152, depthM: 120 });
  const g = S.pipeGeom(row.pipe);
  const lay = S.pipeLayout(p, g);
  const R = S.resistanceMatrix(lay, g.ro, row.kg, row.ks, row.Rp);
  const K = S.inv(R);
  let s = 0; for (const r of K) for (const v of r) s += v;
  const out = { Rb: 1 / s, R, K, lay };
  if (mdot) {
    const ex = S.boreExchanger(K, lay, mdot * cp, 120);
    out.ex = ex;
    out.star = (120 * (1 + ex.rho)) / (2 * mdot * cp * (1 - ex.rho));
  }
  return out;
}

test('borehole resistance R_b: equals pygfunction multipole order 0; order-3 gap stays in the stated band', () => {
  for (const r of REF.rb) {
    const ours = rbCase(r).Rb;
    near(ours, r.Rb_J0, 1e-9, `${r.pipe} ${r.uType} ${r.shank} kg ${r.kg} vs J=0`);
    const gap = ours / r.Rb_J3 - 1;
    assert.ok(gap > -0.005, `order 0 never well below order 3 (${r.pipe} ${r.uType} ${r.shank}: ${(100 * gap).toFixed(1)} %)`);
    const band = r.uType === 'single' ? 0.05 : 0.15;
    assert.ok(gap < band, `${r.pipe} ${r.uType} ${r.shank} kg ${r.kg}: ${(100 * gap).toFixed(1)} % above J=3 (band ${100 * band} %)`);
  }
});

test('effective resistance R_b* (two legs along the depth): equals pygfunction order 0', () => {
  for (const r of REF.rbstar.filter((x) => x.J === 0)) {
    near(rbCase(r, r.mdot, r.cp).star, r.RbStar, 1e-9, `${r.pipe} ${r.uType} ${r.shank} ṁ ${r.mdot}`);
  }
});

test('R_b* matches Hellström\'s closed form η·coth(η) for a single U, and tends to R_b at high flow', () => {
  const row = { pipe: '1', uType: 'single', shank: 'middle', kg: 1.4, ks: 2.2, Rp: 0.08 };
  for (const mdot of [0.03, 0.1, 0.4]) {
    const c = rbCase(row, mdot, 4000);
    const Ra = 2 * (c.R[0][0] - c.R[0][1]);
    const eta = 120 / (mdot * 4000 * Math.sqrt(c.Rb * Ra));
    near(c.star, c.Rb * eta / Math.tanh(eta), 1e-9, `η coth η at ṁ ${mdot}`);
  }
  near(rbCase(row, 1e4, 4000).star, rbCase(row).Rb, 1e-3, 'R_b* → R_b');
});

test('two-leg solution conserves energy: heat lost along the depth = ṁcp(T_in − T_out)', () => {
  const row = { pipe: '1', uType: 'double', shank: 'middle', kg: 1.4, ks: 2.2, Rp: 0.08 };
  const mdot = 0.15, cp = 4000, H = 120;
  const c = rbCase(row, mdot, cp);
  const n = 4000;
  let q = 0;
  for (let k = 0; k <= n; k++) {
    const [td, tu] = c.ex.at((H * k) / n);
    const ql = (c.ex.a + c.ex.b) * td + (c.ex.b + c.ex.c) * tu;
    q += ql * (k === 0 || k === n ? 0.5 : 1) * (H / n);
  }
  near(q, mdot * cp * (1 - c.ex.rho), 1e-5, 'energy balance');
});

test('finite line source and field g-functions agree with pygfunction', () => {
  for (const f of REF.fls) {
    const ours = S.fls(f.r, f.hours * 3600, f.alpha, f.H, f.D);
    assert.ok(Math.abs(ours - f.h) <= 1e-6 + 1e-4 * f.h, `FLS r ${f.r} t ${f.hours} h: ${ours} vs ${f.h}`);
  }
  for (const g of REF.gfield) {
    const p = { rows: g.rows, cols: g.cols, spacingM: g.B, boreDiaM: 2 * g.rb, depthM: g.H, buriedM: g.D };
    g.hours.forEach((h, i) => { near(S.gField(p, h * 3600, g.alpha), g.g[i], 1e-3, `${g.rows}×${g.cols} B ${g.B} at ${h} h`); });
  }
});

test('finite line source ≈ infinite line source at short times, and below it at long times', () => {
  const a = 1e-6, rb = 0.076;
  near(S.fls(rb, 3600, a, 120, 2), S.ils(rb, 3600, a), 0.005, '1 hour');
  assert.ok(S.fls(rb, 3.15e8, a, 120, 2) < 0.97 * S.ils(rb, 3.15e8, a), '10 years: the ends and the surface cap the rise');
});

test('hydraulics: Δp ∝ flow in laminar flow, ∝ flow^1.7–1.85 in turbulent flow', () => {
  const p = Object.assign(S.defaultParams(), { pipe: '1', fluid: 'water' });
  const slope = (g1, g2) => { const a = S.boreAt(p, g1, 10), b = S.boreAt(p, g2, 10); return Math.log(b.dpFric / a.dpFric) / Math.log(g2 / g1); };
  near(slope(0.3, 0.6), 1, 1e-6, 'laminar slope');
  const s = slope(8, 12);
  assert.ok(s > 1.7 && s < 1.85, `turbulent slope ${s}`);
});

test('the design point holds together', () => {
  // pick a flow that is exactly on the sweep grid (1-1/4" single U: 0.25 + 17.75·k/90)
  const flow = 0.25 + (17.75 * 30) / 90;
  const r = S.run({ flowGpm: flow });
  const d = r.design, b = d.bore;
  near(d.tin - d.tout, (d.qPk * r.p.depthM) / b.mcp, 1e-9, 'ΔT = q′H/ṁcp');
  near(d.Qground, d.qPk * r.L, 1e-12, 'Q = q′·L');
  const s = r.sweep[30];
  near(s.gpm, flow, 1e-12, 'grid point');
  near(Math.abs(s.QA), Math.abs(d.Qground), 0.01, 'fixed-inlet sweep passes through the design load at the chosen flow');
  near(s.ewtB, d.tout, 0.01, 'fixed-load sweep passes through the design EWT');
  assert.ok(r.turbAt > 0 && r.best && r.knee, 'sweep marks found');
  assert.ok(r.calcSheet === undefined && S.calcSheet(r).length > 20, 'calculation sheet has every step');
});

test('long run: balanced loads barely drift; heating-only cools the field year after year', () => {
  const bal = S.run({ heatKw: 80, heatEflh: 1000, coolKw: 80, coolEflh: 1000, years: 20 });
  assert.ok(Math.abs(bal.drift) < 0.1, `balanced drift ${bal.drift}`);
  const heat = S.run({ heatKw: 80, heatEflh: 1500, coolKw: 0, coolEflh: 0, years: 20 });
  assert.ok(heat.drift < -1, `heating-only drift ${heat.drift}`);
  const y = (r, k) => r.months.slice(12 * k, 12 * k + 12).reduce((a, v) => a + v.tb, 0) / 12;
  assert.ok(y(heat, 19) < y(heat, 9) && y(heat, 9) < y(heat, 0), 'keeps falling');
});
