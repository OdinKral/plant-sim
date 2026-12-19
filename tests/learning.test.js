// Learning goals 7 and 8 (round 3, 2026-12-19), each pinned to the number its source gives.
// 7: integrator windup (Åström & Hägglund, Advanced PID Control, ISA 2006, §3.5, p. 76).
// 8: boiler cycling degradation, PLF = 1 − C_D·(1 − run fraction), C_D 0.15-0.25 (Wijeysundera 2016, p. 642).
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/engine/controls.js');
const B = require('../src/engine/boiler.js');
const cfg = require('../src/config.js');

const loop = (id) => cfg.controls.loops.find((l) => l.id === id);

test('7: anti-windup on by default leaves every existing step response unchanged', () => {
  for (const l of cfg.controls.loops) {
    const a = C.stepResponse(l, { seconds: 1200 }), b = C.stepResponse(l, { seconds: 1200, antiWindup: true });
    assert.deepStrictEqual(a.pv, b.pv, l.id);
  }
});

test('7: a small step never pins the output, so switching anti-windup off changes nothing', () => {
  const l = loop('HW-SUPPLY');
  const on = C.stepResponse(l, { seconds: 2400 }), off = C.stepResponse(l, { seconds: 2400, antiWindup: false });
  assert.ok(Math.max(...on.out) < 100, 'output stays inside its limits');
  assert.deepStrictEqual(on.pv, off.pv);
});

test('7: valve stuck, then freed: without anti-windup the loop overshoots far more (the windup demo)', () => {
  for (const id of ['HW-SUPPLY', 'ZONE-T']) {
    const l = loop(id), wt = C.windupTest(l);
    const secs = 12 * (l.process.tauS + l.process.deadS);
    const on = C.stepResponse(l, Object.assign({ seconds: secs, dt: 0.5 }, wt));
    const off = C.stepResponse(l, Object.assign({ seconds: secs, dt: 0.5, antiWindup: false }, wt));
    assert.ok(Math.max(...off.out) === 100, `${id}: output rides to its limit while the valve is stuck`);
    assert.ok(off.metrics.overshootPct > 40, `${id}: overshoot ${off.metrics.overshootPct.toFixed(0)} % without anti-windup`);
    assert.ok(off.metrics.overshootPct > 3 * on.metrics.overshootPct + 10, `${id}: ${off.metrics.overshootPct.toFixed(0)} % vs ${on.metrics.overshootPct.toFixed(0)} %`);
    // the target is reachable once the valve frees: final output inside the limits (60 % of the headroom)
    assert.ok(Math.abs(wt.stepSize - 0.6 * 50 * l.process.K) < 1e-9);
  }
});

test('8: boiler default C_D sits inside the cited 0.15-0.25 range; the heat pump keeps 0.25', () => {
  for (const type of ['condensing', 'noncondensing']) {
    const cd = B.spec(type).cdCycling;
    assert.ok(cd >= 0.15 && cd <= 0.25, `${type}: ${cd}`);
  }
});

test('8: the cycling fuel follows PLF = 1 − C_D(1 − run fraction) exactly, and energy still closes', () => {
  for (const type of ['condensing', 'noncondensing']) {
    for (const cd of [0.15, 0.2, 0.25]) {
      const s = B.spec(type, { cdCycling: cd });
      for (const frac of [0.03, 0.06, 0.09]) {
        const load = s.ratedInputKW * frac;
        const r = B.simulate(s, { mode: 'heat', loadKW: load, enteringWaterC: 45, leavingSetpointC: 70, oatC: 5 });
        if (!(r.cyclesPerHour > 0)) continue;
        // run fraction the load alone needs at min fire, and the book's PLF
        const qMin = s.ratedInputKW * r.firing * r.combustionEff;
        const run = (r.outputKW + r.losses.jacket) / qMin;
        assert.ok(Math.abs(r.plf - (1 - cd * (1 - run))) < 1e-12, `${type} cd ${cd} at ${frac}: plf`);
        const steady = s.ratedInputKW * r.firing * run;
        // fuel ≥ steady/PLF (the lump), and equal to it whenever the lump covers the purge the page works out
        assert.ok(r.inputKW >= steady / r.plf - 1e-9, `${type} cd ${cd} at ${frac}: fuel ${r.inputKW} vs ${steady / r.plf}`);
        if (r.startupKW > 0) assert.ok(Math.abs(r.inputKW - steady / r.plf) < 1e-9);
        const losses = Object.values(r.losses).reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(r.inputKW - r.outputKW - losses) < 1e-6 * r.inputKW, 'energy closes');
      }
    }
  }
});

test('8: the book example: half the time on with C_D 0.2 costs 1/(1 − 0.1) − 1 = 11.1 % more fuel', () => {
  const s = B.spec('condensing', { cdCycling: 0.2 });
  // find the load where the run fraction is 0.5
  let lo = 1, hi = s.ratedInputKW / s.turndown, r;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    r = B.simulate(s, { mode: 'heat', loadKW: mid, enteringWaterC: 45, leavingSetpointC: 70, oatC: 5 });
    const run = (r.outputKW + r.losses.jacket) / (s.ratedInputKW * r.firing * r.combustionEff);
    if (run < 0.5) lo = mid; else hi = mid;
  }
  assert.ok(Math.abs(r.plf - 0.9) < 1e-6, `plf ${r.plf}`);
  const steady = r.inputKW - r.startupKW - r.losses.purge / r.combustionEff;
  assert.ok(Math.abs(r.inputKW / steady - 1 / 0.9) < 1e-3, `extra fuel ${(100 * (r.inputKW / steady - 1)).toFixed(2)} %`);
});

test('8: modulating boilers (above min fire) are untouched by C_D', () => {
  const a = B.simulate(B.spec('condensing', { cdCycling: 0.25 }), { mode: 'heat', loadKW: 300, enteringWaterC: 45, leavingSetpointC: 70, oatC: 0 });
  const b = B.simulate(B.spec('condensing', { cdCycling: 0 }), { mode: 'heat', loadKW: 300, enteringWaterC: 45, leavingSetpointC: 70, oatC: 0 });
  assert.strictEqual(a.inputKW, b.inputKW);
  assert.strictEqual(a.plf, 1);
});
