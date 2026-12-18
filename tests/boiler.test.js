// Boiler engine: numeric checks against published values, the contract, and energy balance.
// Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/engine/contract.js');
const B = require('../src/engine/boiler.js');
const F2C = (f) => (f - 32) / 1.8;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, want ${b} ± ${tol}`);

test('IAPWS-IF97 Region 4 matches the official verification tables (35 and 36)', () => {
  // IAPWS R7-97(2012), Table 35: ps(300 K) = 0.353658941e-2 MPa, ps(500 K) = 0.263889776e1, ps(600 K) = 0.123443146e2
  near(B.psatKPa(300 - 273.15), 3.53658941, 1e-6, 'ps(300 K)');
  near(B.psatKPa(500 - 273.15), 2638.89776, 1e-3, 'ps(500 K)');
  near(B.psatKPa(600 - 273.15), 12344.3146, 1e-2, 'ps(600 K)');
  // Table 36: Ts(0.1 MPa) = 372.755919 K, Ts(1 MPa) = 453.035632 K, Ts(10 MPa) = 584.149488 K
  near(B.tsatC(100) + 273.15, 372.755919, 1e-5, 'Ts(0.1 MPa)');
  near(B.tsatC(1000) + 273.15, 453.035632, 1e-5, 'Ts(1 MPa)');
  near(B.tsatC(10000) + 273.15, 584.149488, 1e-5, 'Ts(10 MPa)');
});

test('combustion stoichiometry: CO2 max, O2 vs excess air, HHV − LHV = 2 · h_fg', () => {
  const c0 = B.combustion(1);
  near(c0.co2DryPct, 100 / 8.52, 1e-9, 'CO2 max for methane = 1/(1+7.52) = 11.7 % dry');
  const lam = B.lambdaFromO2(0.03);
  near(B.combustion(lam).o2DryPct, 3, 1e-9, 'O2 round trip');
  near(lam - 1, 0.149, 0.002, '3 % O2 dry ≈ 15 % excess air for natural gas');
  const f = B.DEFAULTS.fuel;
  near(f.hhvKJmol - f.lhvKJmol, 2 * B.hfgKJmol(25), 0.5, 'HHV − LHV = latent heat of 2 mol water at 25 °C');
});

test('flue dew point vs excess air: Purdue ME 418 methane example (0 % ≈ 139 °F, 50 % ≈ 125 °F)', () => {
  // Purdue ME 418, "Methane Furnace Combustion Example" (J. Braun, 2024): dew point chart 140 → 125 °F over E = 0 → 0.5.
  const dewF = (e) => B.combustion(1 + e).dewPointC * 1.8 + 32;
  near(dewF(0), 139, 1.5, 'stoichiometric');
  near(dewF(0.5), 125, 1.5, '50 % excess air');
  assert.ok(dewF(0) > dewF(0.2) && dewF(0.2) > dewF(0.5), 'more excess air → lower dew point');
});

test('efficiency vs flue temperature: Purdue ME 418 table (20 % excess air, 70 °F air, HHV 23,900 Btu/lbm)', () => {
  // Their parametric table, Tex °F → furnace efficiency (2 decimals). HHV 23,900 Btu/lbm × 16.043 = 891.8 kJ/mol.
  const table = [[100, 0.96], [105, 0.95], [110, 0.94], [115, 0.93], [120, 0.92], [125, 0.91], [130, 0.89], [135, 0.88],
    [140, 0.88], [150, 0.88], [160, 0.88], [170, 0.88], [180, 0.87], [190, 0.87], [200, 0.87]];
  for (const [tf, eff] of table) {
    const got = B.flueLosses(1.2, F2C(tf), { airC: F2C(70), hhvKJmol: 891.8 }).eff;
    near(got, eff, 0.0075, `efficiency at ${tf} °F`); // their table rounds to 0.01
  }
});

test('typical boilers land where published curves and the DOE rating point put them', () => {
  const c = B.spec('condensing'), n = B.spec('noncondensing');
  // Rated (80 °F in, 180 °F out, DOE 81 FR 79224 / AHRI 1500): condensing boilers rate in the mid-90s.
  const rc = B.ratedPoint(c);
  assert.ok(rc.efficiency > 0.94 && rc.efficiency < 0.98, `condensing rated ${rc.efficiency}`);
  // Field: condensing boiler with 160 °F return is no better than ~88 % (no condensing).
  const hot = B.combustionEff(c, 1, F2C(160)).eff;
  assert.ok(hot > 0.85 && hot < 0.89, `condensing at 160 °F return ${hot}`);
  // Non-condensing: 80-84 % thermal (the DOE minimum for small gas hot-water boilers is in this band).
  const nc = B.combustionEff(n, 1, F2C(160)).eff;
  assert.ok(nc > 0.80 && nc < 0.85, `non-condensing ${nc}`);
  // Low fire beats full fire when condensing (smaller approach); the gap closes above the dew point.
  assert.ok(B.combustionEff(c, 0.1, F2C(90)).eff > B.combustionEff(c, 1, F2C(90)).eff + 0.005);
  assert.ok(Math.abs(B.combustionEff(c, 0.1, F2C(170)).eff - B.combustionEff(c, 1, F2C(170)).eff) < 0.005);
});

test('instance config feeds the plant defaults, and that plant meets its load from design day to mild', () => {
  const cfg = require('../src/config.js');
  const p = B.DEFAULTS.plant;
  assert.equal(p.designOatC, cfg.design.heating.tdb);
  assert.equal(p.emitter.designSupplyC, cfg.loads.hwDesignC);
  assert.equal(p.prices.gasPerTherm, cfg.tariff.gasPerTherm);
  assert.equal(p.count, cfg.equipment.filter((e) => e.kind === 'boiler').length);
  for (let t = p.designOatC; t < p.lockoutOatC; t += 1) {
    const h = B.plantHour(p, { oatC: t });
    assert.ok(h.unmetKW < 1, `config plant meets the load at ${t.toFixed(1)} °C (unmet ${h.unmetKW.toFixed(2)} kW)`);
  }
});

test('one boiler passes the contract checker: modulating, cycling, capped, no flow', () => {
  const s = B.spec('condensing');
  const cases = [
    { mode: 'heat', loadKW: 300, enteringWaterC: 40, leavingSetpointC: 60, oatC: 0 },
    { mode: 'heat', loadKW: 20, enteringWaterC: 40, leavingSetpointC: 60, oatC: 12 },
    { mode: 'heat', loadKW: 900, enteringWaterC: 40, leavingSetpointC: 80, oatC: -20 },
    { mode: 'heat', loadKW: 300, enteringWaterC: 40, leavingSetpointC: 60, oatC: 0, flowKgS: 0.5 },
  ];
  for (const inp of cases) {
    const r = B.simulate(s, inp);
    assert.deepEqual(K.checkEquipmentResult(inp, r), [], JSON.stringify(inp));
  }
  assert.ok(B.simulate(s, cases[1]).cyclesPerHour > 0, 'below min fire it cycles');
  assert.ok(B.simulate(s, cases[2]).unmetKW > 0, 'over capacity → unmet');
  assert.equal(B.simulate(s, cases[3]).outputKW, 0, 'below minimum flow the burner stays off');
});

test('energy closes: fuel in = heat out + flue + drain + jacket + purge (every hour of a cold-to-mild sweep)', () => {
  for (const type of ['condensing', 'noncondensing']) {
    const s = B.spec(type);
    for (const load of [5, 30, 58, 200, 500]) {
      const r = B.simulate(s, { mode: 'heat', loadKW: load, enteringWaterC: 45, leavingSetpointC: 80, oatC: 0 });
      const losses = Object.values(r.losses).reduce((a, b) => a + b, 0);
      near(r.inputKW, r.outputKW + losses, 1e-6 * r.inputKW, `${type} at ${load} kW`);
    }
  }
  const p = B.FALLBACK_PLANT; // pinned 180/150 °F plant, independent of the instance config
  const hours = Array.from({ length: 48 }, (_, i) => ({ oatC: -18 + i * 0.75 }));
  const { totals } = B.seasonRun(p, hours);
  near(totals.gasKWh, totals.outKWh + totals.lossKWh, 1e-6 * totals.gasKWh, 'plant season');
});

test('CO2: methane stoichiometry is within 2 % of EPA natural gas 53.06 kg/MMBtu', () => {
  const kgPerMMBtu = (44.01 / 1000 / B.DEFAULTS.fuel.hhvKJmol) * 1055056; // kg CO2 per MJ × MJ per MMBtu
  near(kgPerMMBtu, 52.14, 0.05, 'pure methane');
  assert.ok(Math.abs(kgPerMMBtu / 53.06 - 1) < 0.02);
  const r = B.simulate(B.spec('condensing'), { mode: 'heat', loadKW: 293.071, enteringWaterC: 40, leavingSetpointC: 70, oatC: 0 });
  near(r.co2KgH, r.gasThermsH * 5.306, 1e-9, 'therms × 5.306 kg');
});

test('plant: reset, decoupler blending and staging behave the way the physics says', () => {
  const p = B.FALLBACK_PLANT; // pinned 180/150 °F plant, independent of the instance config
  near(B.resetSetpoint(p.reset, F2C(0)), F2C(180), 1e-9, 'reset at 0 °F');
  near(B.resetSetpoint(p.reset, F2C(30)), F2C(150), 1e-9, 'reset midpoint');
  near(B.resetSetpoint(p.reset, F2C(80)), F2C(120), 1e-9, 'reset flat above');
  // Decoupler: 10 kg/s primary, 6 kg/s secondary, 80 °C out, 50 °C back → (6·50 + 4·80)/10 = 62 °C in.
  near(B.decouple(10, 6, 80, 50).boilerInC, 62, 1e-12, 'blend');
  near(B.decouple(6, 10, 80, 50).supplyC, 68, 1e-12, 'reverse flow cools the supply: (6·80 + 4·50)/10');
  // At design the emitters return the design return temperature.
  const d = B.plantHour(p, { oatC: p.designOatC });
  near(d.building.returnC, p.emitter.designReturnC, 0.05, 'design return');
  assert.equal(d.unmetKW < 1, true, 'design load met');
  // Primary/secondary blending raises the boiler inlet above the building return; variable primary does not.
  const mild = { oatC: F2C(40) };
  const ps = B.plantHour(p, mild), vp = B.plantHour({ ...p, piping: 'variable-primary' }, mild);
  assert.ok(ps.decoupler.boilerInC > ps.building.returnC + 3);
  assert.ok(vp.decoupler.boilerInC < ps.decoupler.boilerInC && vp.efficiency > ps.efficiency);
  // Many at low fire runs more boilers at a lower firing rate.
  const few = B.plantHour({ ...p, piping: 'variable-primary' }, mild);
  const many = B.plantHour({ ...p, piping: 'variable-primary', staging: 'manyLowFire' }, mild);
  assert.ok(many.boilersOn > few.boilersOn && many.firing < few.firing);
  // Three-way valves return hotter water than two-way at part load.
  const three = B.plantHour({ ...p, valves: 'three-way' }, mild);
  assert.ok(three.building.returnC > ps.building.returnC + 5);
  // Primary/secondary never lets the buildings out-pull the boiler pumps when a spare boiler exists (staged for flow).
  for (let f = 0; f <= 60; f += 2) {
    const h = B.plantHour(p, { oatC: F2C(f) });
    if (h.boilersOn > 0 && h.boilersOn < p.count) assert.ok(h.primaryKgS >= h.building.secKgS - 1e-9, `primary ≥ secondary at ${f} °F`);
    assert.ok(h.unmetKW < 1, `default plant meets the load at ${f} °F (unmet ${h.unmetKW})`);
  }
  // Contract strategy runs through runPlant and conserves energy.
  const units = [1, 2, 3].map((i) => ({ id: 'B' + i, model: B.model, spec: B.spec('condensing') }));
  const inp = { mode: 'heat', loadKW: 300, enteringWaterC: 40, leavingSetpointC: 80, oatC: 5, flowKgS: 8 };
  const r = K.runPlant(units, inp, B.manyLowFire);
  near(r.outputKW + r.unmetKW, 300, 1e-6, 'plant balance');
  assert.equal(r.units.filter((u) => !u.off).length, 3);
});
