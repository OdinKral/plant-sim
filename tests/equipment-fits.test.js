// docs/data/equipment-fits.json: generic fitted equipment numbers (docs/EQUIPMENT-NUMBERS.md). Pins the shape and the physics sanity.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const f = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'data', 'equipment-fits.json'), 'utf8'));

test('VAV velocity constant is in the physical range', () => {
  for (const k of Object.values(f.vav_velocity_at_1inwg_fpm)) assert.ok(k.min >= 2200 && k.max <= 3200);
  assert.ok(Math.abs(f.vav_min_cfm_over_K.median - Math.sqrt(0.03)) < 0.005);
});
test('boiler curves: condensing gain, knee near the dew point', () => {
  for (const c of Object.values(f.boiler_logistic_fits)) {
    assert.ok(c.eta_high > c.eta_low + 7 && c.eta_high < 100);
    assert.ok(c.T0_F >= 105 && c.T0_F <= 120);
  }
});
test('heat pump: COP falls as it gets colder; NREL retention matches the report (48-68 %)', () => {
  const c = f.heatpump_airsource_curves.median_demand_COP;
  assert.ok(c['-3'] < c['17'] && c['17'] < c['47']);
  assert.ok(f.nrel_capacity_retention_5F.min >= 0.47 && f.nrel_capacity_retention_5F.max <= 0.69);
});
test('fan laws: collapsed curves are tight and start at shutoff', () => {
  for (const m of Object.values(f.fan_curve_collapsed)) {
    assert.ok(m.P_over_P0_median[0] > 0.98);
    for (let i = 0; i < m.x_Q_over_Qmax.length; i++) assert.ok(m.P_over_P0_max[i] - m.P_over_P0_min[i] < 0.06);
  }
});

test('towers, airfoil fan, desiccant: sane ranges', () => {
  const t = f.tower_nominal_ratings;
  assert.ok(t.airflow_per_ton.min >= 150 && t.airflow_per_ton.max <= 350);
  assert.ok(t.fan_hp_per_ton.median > 0.02 && t.fan_hp_per_ton.median < 0.1);
  const a = f.fan_curve_collapsed_airfoil;
  assert.ok(a.P_over_P0_median[1] < 1 && a.P_over_P0_median[19] > 0 && a.P_over_P0_median[19] < 0.2);
  for (let i = 1; i < 20; i++) assert.ok(a.P_over_P0_median[i] < a.P_over_P0_median[i - 1] || i === 1);
  assert.ok(f.desiccant_wheel.n === 54 && f.desiccant_wheel.moisture_removal_fraction_median > 0.4);
  assert.ok(f.unitvent_parameters.freezestat_cut_out.value === 38);
});
