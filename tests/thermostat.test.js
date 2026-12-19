// Thermostat engine ("the thermostat placebo"): physics checks, the placebo itself, and the honest exceptions.
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/engine/contract.js');
const T = require('../src/engine/thermostat.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, want ${b} ± ${tol}`);

test('unit off: the room relaxes to the hand-calc balance point Tout + G/UA, with time constant C/UA', () => {
  const room = T.DEFAULTS.room;
  const r = T.run({ kind: 'single', setpointF: 200, minutes: 6000 }); // setpoint above the room: never on
  const balC = T.DEFAULTS.outdoorC + (room.gainKW * 1000) / room.uaWperK;
  near(K.U.C(r.series.at(-1).tF), balC, 1e-3, 'settles at the balance point');
  // after one time constant the gap to the balance point is 1/e of the start gap
  const tauMin = (room.capKJperK * 1000) / room.uaWperK / 60;
  const at = r.series.find((p) => p.min >= Math.round(tauMin));
  const gap0 = T.DEFAULTS.startC - balC, gap = K.U.C(at.tF) - balC;
  near(gap / gap0, Math.exp(-at.min / tauMin), 1e-6, 'exponential decay');
  assert.strictEqual(r.summary.kWh, 0, 'no energy while off');
});

test('the placebo: single-stage at 60 °F and at 72 °F are the same curve until the 72 room is satisfied', () => {
  const [a, b] = T.race({ kind: 'single', setpointsF: [72, 60] });
  assert.strictEqual(a.summary.minutesTo72, b.summary.minutesTo72, 'same minute to reach 72 °F');
  for (const p of a.series) {
    if (p.tF <= 72 - 0.5) break; // the 72 room switches off half a degree below its setpoint
    const q = b.series.find((x) => x.min === p.min);
    assert.strictEqual(q.tF, p.tF, `identical at minute ${p.min}`);
    assert.strictEqual(q.frac, p.frac, `same capacity at minute ${p.min}`);
  }
});

test('the 60 °F room overshoots far past 72 and the meter keeps counting', () => {
  const [a, b] = T.race({ kind: 'single', setpointsF: [72, 60] });
  assert.ok(b.summary.lowestF < 61, `60 room goes cold: ${b.summary.lowestF}`);
  assert.ok(a.summary.lowestF > 71, `72 room holds near 72: ${a.summary.lowestF}`);
  assert.ok(b.summary.kWh > 1.3 * a.summary.kWh, `more kWh: ${b.summary.kWh} vs ${a.summary.kWh}`);
  assert.ok(b.summary.runMinutes > a.summary.runMinutes, 'runs longer');
});

test('single-stage time to 72 is the full-capacity hand calc: t = τ · ln((T0 − Teq)/(T72 − Teq))', () => {
  const { room, equip, outdoorC, startC } = T.DEFAULTS;
  const UA = room.uaWperK, tau = (room.capKJperK * 1000) / UA;
  const Teq = outdoorC + (room.gainKW * 1000 - equip.capKW * 1000) / UA;
  const tMin = (tau * Math.log((startC - Teq) / (K.U.C(72) - Teq))) / 60;
  const r = T.run({ kind: 'single', setpointF: 60 });
  near(r.summary.minutesTo72, Math.ceil(tMin), 0, 'first whole minute at or below 72 °F');
});

test('honest exceptions: two-stage and variable speed DO reach 72 sooner with a far setpoint, never faster than full capacity', () => {
  const full = T.run({ kind: 'single', setpointF: 60 }).summary.minutesTo72;
  for (const kind of ['twostage', 'variable']) {
    const [a, b] = T.race({ kind, setpointsF: [72, 60] });
    assert.ok(a.summary.minutesTo72 !== null, `${kind} at 72 reaches 72 (no droop)`);
    assert.ok(b.summary.minutesTo72 < a.summary.minutesTo72, `${kind}: 60 beats 72 (${b.summary.minutesTo72} < ${a.summary.minutesTo72})`);
    assert.ok(b.summary.minutesTo72 >= full, `${kind}: no faster than full capacity (${b.summary.minutesTo72} >= ${full})`);
    assert.ok(b.summary.kWh > a.summary.kWh, `${kind}: and the far setpoint still costs more`);
  }
});

test('variable speed holds its setpoint without droop and stays inside its limits', () => {
  const r = T.run({ kind: 'variable', setpointF: 72, minutes: 480 });
  near(r.summary.endF, 72, 0.3, 'settles at the setpoint');
  for (const p of r.series) assert.ok(p.frac === 0 || (p.frac >= T.DEFAULTS.equip.minFrac - 1e-12 && p.frac <= 1), `frac in range at ${p.min}`);
});

test('electric power: full capacity is cap/COP + blower; variable speed is more efficient at part load', () => {
  const e = T.DEFAULTS.equip;
  near(T.electricKW('single', e, 1), e.capKW / e.copRated + e.blowerKW, 1e-12, 'single full');
  assert.strictEqual(T.electricKW('single', e, 0), 0, 'off is zero');
  const half = T.electricKW('variable', e, 0.5), fullV = T.electricKW('variable', e, 1);
  assert.ok(half < fullV / 2, 'half speed uses less than half the power');
  assert.throws(() => T.run({ kind: 'turbo', setpointF: 60 }), /unknown equipment kind/);
});
