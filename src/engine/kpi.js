/* engine/kpi.js: BOPTEST-style core KPIs for a campus run, and a side-by-side score against a baseline. Pure, no DOM.
 *
 * Why: plant-sim could show a plant but not say "this control sequence is X % better than the baseline".
 * BOPTEST (IBPSA, github.com/ibpsa/project1-boptest, kpis/kpi_calculator.py, read 2026-12-18 at v0.9.0) scores a
 * controller with a fixed set of core KPIs. We compute the same five, with the same names and the same normalising:
 *
 *   tdis_tot  thermal discomfort   K·h per zone      integral of how far each zone's air is below the lower or above
 *                                                    the upper comfort bound, summed over zones, divided by the zone count
 *   ener_tot  energy use           kWh/m²            all site energy (electricity + gas) over the floor area
 *   cost_tot  operational cost     $/m²              the campus bill over the floor area (BOPTEST: EUR/m²; ours is the
 *                                                    invented tariff in src/config.js, so dollars)
 *   emis_tot  CO2 emissions        kgCO2/m²          campus carbon over the floor area
 *   pele_tot  peak electricity     kW/m²             highest electric demand over the floor area
 *
 * Differences from BOPTEST, on purpose (say them when you quote a score):
 *   - plant-sim steps hourly, so integrals are 1 h rectangles and the peak is an hourly mean (BOPTEST: trapezoids over
 *     the simulation output, peaks over 15-minute means).
 *   - The comfort band follows OCCUPANCY (people in the building, r.occ > 0.05), not the controller's own schedule, so a
 *     controller cannot move the goalposts by calling an hour unoccupied. Default band = BOPTEST's bestest_hydronic cases:
 *     21–24 °C occupied, 15–30 °C unoccupied.
 *   - The zone temperature is the loads model's room air (r.tZoneC). Heat the PLANT could not supply does not feed back
 *     into that temperature, so tdis_tot under-counts when the plant is short. kpi.of() therefore also returns the plant's
 *     unmet heat and cooling, per m², next to the five.
 *
 * Use: const k = Engine.kpi.of(campus, run.hours); const s = Engine.kpi.compare(baseK, testK);
 * Everything is invented data. Browser: window.Engine.kpi. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory();
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.kpi = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KG_PER_LB = 0.45359237;
  const BAND = { occ: [21, 24], unocc: [15, 30] }; // °C, BOPTEST bestest_hydronic(_heat_pump) comfort bounds

  // better: 'lower' for all five (BOPTEST's core KPIs are all costs)
  const KPIS = [
    { key: 'tdis_tot', label: 'Thermal discomfort', unit: 'K\u00b7h/zone', fmt: 2, better: 'lower' },
    { key: 'ener_tot', label: 'Energy use', unit: 'kWh/m\u00b2', fmt: 3, better: 'lower' },
    { key: 'cost_tot', label: 'Operational cost', unit: '$/m\u00b2', fmt: 4, better: 'lower' },
    { key: 'emis_tot', label: 'CO\u2082 emissions', unit: 'kgCO\u2082/m\u00b2', fmt: 3, better: 'lower' },
    { key: 'pele_tot', label: 'Peak electricity', unit: 'kW/m\u00b2', fmt: 4, better: 'lower' },
  ];
  const KPI = Object.fromEntries(KPIS.map((k) => [k.key, k]));

  /** floor area of the campus, m² (sum of every building's derived floor area) */
  function areaM2(campus) {
    return campus.buildings.reduce((s, b) => s + ((b.d && b.d.A) || 0), 0);
  }

  /** discomfort of one zone-hour against the band, K (1 h step, so also K·h) */
  function zoneDev(tC, occupied, band) {
    const [lo, hi] = occupied ? band.occ : band.unocc;
    return Math.max(0, lo - tC) + Math.max(0, tC - hi);
  }

  /** discomfort of ONE zone over hourly rows { tZoneC, occ } (a loads.js run, or one building of a campus run):
   *  { tdis K·h, coldKh, hotKh, hoursOut (hours more than 0.05 K outside), occHours (hours with people in) }. */
  function discomfortOf(hours, o) {
    const band = (o && o.band) || BAND;
    let tdis = 0, coldKh = 0, hotKh = 0, hoursOut = 0, occHours = 0;
    for (const r of hours) {
      const occupied = r.occ > 0.05;
      if (occupied) occHours++;
      const [lo, hi] = occupied ? band.occ : band.unocc;
      const cold = Math.max(0, lo - r.tZoneC), hot = Math.max(0, r.tZoneC - hi);
      tdis += cold + hot; coldKh += cold; hotKh += hot;
      if (cold + hot > 0.05) hoursOut++; // an hour counts as outside at 0.05 K (a 69.8 °F setpoint is 20.99999 °C)
    }
    return { tdis, coldKh, hotKh, hoursOut, occHours };
  }

  /** the five KPIs (plus context) from a campus run.
   *  campus: Engine.campus.build(...); hours: Engine.campus.run(...).hours; o: { band } */
  function of(campus, hours, o) {
    const band = (o && o.band) || BAND;
    const A = areaM2(campus);
    if (!(A > 0)) throw new Error('kpi: campus has no floor area');
    if (!hours.length) throw new Error('kpi: no hours');
    const nZ = hours[0].buildings.length;
    const perZone = new Array(nZ).fill(0);
    let elec = 0, gas = 0, cost = 0, co2Lb = 0, peak = 0, unmetH = 0, unmetC = 0;
    for (const h of hours) {
      h.buildings.forEach((x, i) => { perZone[i] += zoneDev(x.r.tZoneC, x.r.occ > 0.05, band); });
      elec += h.meter.elecKW; gas += h.meter.gasKW; cost += h.meter.cost; co2Lb += h.meter.co2Lb;
      peak = Math.max(peak, h.meter.elecKW);
      unmetH += h.plant.heatUnmet; unmetC += h.plant.coolUnmet;
    }
    return {
      tdis_tot: perZone.reduce((s, v) => s + v, 0) / nZ,
      ener_tot: (elec + gas) / A,
      cost_tot: cost / A,
      emis_tot: (co2Lb * KG_PER_LB) / A,
      pele_tot: peak / A,
      // context, not scored
      tdis_zones: Object.fromEntries(hours[0].buildings.map((x, i) => [x.id, perZone[i]])),
      unmetHeat_tot: unmetH / A, unmetCool_tot: unmetC / A,
      areaM2: A, zones: nZ, hours: hours.length, stepH: 1, band,
    };
  }

  /** a test run's KPIs against a baseline's: per KPI { base, test, delta, pct, verdict } where verdict is a word
   *  ('better' | 'worse' | 'same'), so colour is never alone. Same within 0.5 % (or both under 1e-9) is 'same'. */
  function compare(base, test) {
    const out = {};
    for (const k of KPIS) {
      const b = base[k.key], t = test[k.key];
      const delta = t - b;
      const pct = Math.abs(b) > 1e-9 ? (100 * delta) / Math.abs(b) : null;
      const tiny = Math.abs(delta) <= Math.max(1e-9, 0.005 * Math.abs(b));
      out[k.key] = { base: b, test: t, delta, pct, verdict: tiny ? 'same' : (delta < 0) === (k.better === 'lower') ? 'better' : 'worse' };
    }
    return out;
  }

  /** a plain table (array of rows) for a report or CSV: label, unit, base, test, change % */
  function table(cmp) {
    return KPIS.map((k) => {
      const c = cmp[k.key];
      return [k.label, k.unit, c.base.toFixed(k.fmt), c.test.toFixed(k.fmt), c.pct === null ? 'n/a' : `${c.pct >= 0 ? '+' : ''}${c.pct.toFixed(1)} %`, c.verdict];
    });
  }

  return { KPIS, KPI, BAND, KG_PER_LB, areaM2, zoneDev, discomfortOf, of, compare, table };
});
