/* config.js: everything that makes ONE campus-sim instance itself. Change this file (or serve a different one) to
 * make another campus; the engines and pages read their defaults from here and nowhere else.
 * docs/ENGINE.md, "Instance config". Everything here is invented.
 * Browser: window.CampusConfig. Node: module.exports.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CampusConfig = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    version: 1,
    instance: { id: 'santulana', campus: 'Santulana College', note: 'An invented campus for learning; not a real site. Santulana (संतुलन) is Sanskrit for "balance".', units: 'IP' },

    // The made-up town and its weather generator (engine/weather.js).
    town: { name: 'Fenwick Hollow', latDeg: 44, elevM: 300 },
    weather: { seed: 7, meanC: 6.5, seasonAmpC: 16, dayAmpWinterC: 4.5, dayAmpSummerC: 6.0, wanderC: 5.5, dewMeanC: 1.5, dewAmpC: 12.5,
      windMeanMs: 4.2 },
    design: {
      heating: { tdb: -23, label: '99.6 % heating', note: 'Colder than this only about 35 hours in a typical year.' },
      cooling: { tdb: 31, mcwb: 22, range: 11, month: 7, day: 21, label: '0.4 % cooling', note: 'Hotter than this only about 35 hours in a typical year.' },
    },

    // Setpoints and water temperatures every building starts from (engine/loads.js COMMON); a building may override any.
    loads: { heatC: 21, coolC: 24, setback: true, heatSetbackC: 15.5, coolSetbackC: 29.5, hwDesignC: 60, hwMildC: 43, hwDT: 11,
      chwC: 6.7, chwDT: 5.6, peopleSensW: 75, peopleLatW: 55, dcv: false },

    // The campus: id (upper case, used in point names CAMPUS/<ID>/...), name, type from engine/loads.js TYPES, overrides.
    buildings: [
      { id: 'ALDER', name: 'Alder Hall', type: 'office', over: {} },
      { id: 'BIRCH', name: 'Birch Library', type: 'library', over: {} },
      { id: 'CEDAR', name: 'Cedar House', type: 'dorm', over: {} },
      { id: 'DUNMORE', name: 'Dunmore Gym', type: 'gym', over: {} },
      { id: 'ELM', name: 'Elm Science', type: 'lab', over: {} },
    ],

    // Air handlers (engine/ahu.js), one per building. kind: vav | oa100 | cv. econ: drybulb | enthalpy | none.
    // erv: wheel | plate | runaround. Point names CAMPUS/<building>/<id>/... Invented units.
    ahus: [
      { id: 'AHU-1', building: 'ALDER', kind: 'vav', econ: 'drybulb' },
      { id: 'AHU-1', building: 'BIRCH', kind: 'vav', econ: 'enthalpy', humidify: true, dehum: true, boxMinFrac: 0.45 },
      { id: 'AHU-1', building: 'CEDAR', kind: 'vav', econ: 'none', erv: 'wheel' },
      { id: 'AHU-1', building: 'DUNMORE', kind: 'cv', econ: 'drybulb' },
      { id: 'AHU-1', building: 'ELM', kind: 'oa100', erv: 'runaround', dehum: true },
    ],

    // Central plant equipment: step 2 agents add their units here ({ id: 'CH-1', kind: 'chiller', spec: {...} }).
    equipment: [
      // boilers (campus-boiler, 2026-12-18): three typical condensing boilers, 2,000 MBH input each; designLoadKW = the plant's design heating load
      { id: 'B-1', kind: 'boiler', spec: { type: 'condensing', ratedInputKW: 586, designLoadKW: 1200 } },
      { id: 'B-2', kind: 'boiler', spec: { type: 'condensing', ratedInputKW: 586, designLoadKW: 1200 } },
      { id: 'B-3', kind: 'boiler', spec: { type: 'condensing', ratedInputKW: 586, designLoadKW: 1200 } },
      // chiller plant (engine/chiller.js): identical units in parallel; spec.type 'centrifugal' | 'screw' | 'aircooled'
      { id: 'CH-1', kind: 'chiller', spec: { type: 'centrifugal', tons: 350 } },
      { id: 'CH-2', kind: 'chiller', spec: { type: 'centrifugal', tons: 350 } },
      { id: 'CH-3', kind: 'chiller', spec: { type: 'centrifugal', tons: 350 } },
      // heat pumps (campus-heatpump, 2026-12-18, engine/heatpump.js): air-to-water, heating capacity at A7/W35;
      // spec.source 'air' | 'water'; any defaultSpec field (minSpeed, maxLwtC, boost, prMax, ...) may be overridden here
      { id: 'HP-1', kind: 'heatpump', spec: { source: 'air', nominalKW: 100 } },
      { id: 'HP-2', kind: 'heatpump', spec: { source: 'air', nominalKW: 100 } },
    ],

    // Controls (engine/controls.js, screen controls.html): schedules, setpoints, resets, PI loops. Invented, "typical".
    // week = Mon..Sun, each a list of [startHour, endHour, 'occ' | 'standby']; uncovered time is unoccupied.
    // Rule (2026-12-18, plant-sim-r2): 'occ' covers every hour the building type's people profile (engine/loads.js TYPES occ)
    // has people in (over 5 %); standby is only for empty hours. Standby and unoccupied run no outdoor air and a setback, so
    // people in those hours are cold and unventilated (the comfort KPI, engine/kpi.js, found this). tests/kpi.test.js checks it.
    controls: {
      defaultWeek: [
        [[6.5, 20, 'occ'], [20, 21, 'standby']], [[6.5, 20, 'occ'], [20, 21, 'standby']], [[6.5, 20, 'occ'], [20, 21, 'standby']],
        [[6.5, 20, 'occ'], [20, 21, 'standby']], [[6.5, 20, 'occ']], [], [],
      ],
      holidays: [
        { month: 1, day: 1, name: 'New Year' }, { month: 5, day: 28, name: 'Spring holiday' }, { month: 7, day: 4, name: 'Midsummer' },
        { month: 9, day: 3, name: 'Labour day' }, { month: 11, day: 22, name: 'Harvest day' }, { month: 11, day: 23, name: 'Harvest day 2' },
        { month: 12, day: 24, name: 'Winter break' }, { month: 12, day: 25, name: 'Winter break' }, { month: 12, day: 26, name: 'Winter break' },
        { month: 12, day: 31, name: 'Winter break' },
      ],
      setpoints: { occHeatC: 21, occCoolC: 24, stbyHeatC: 19.5, stbyCoolC: 26, unoccHeatC: 15.5, unoccCoolC: 29.5, deadbandMinK: 1.1 },
      optimalStart: { on: true, maxH: 4, tauH: 60, oversize: 1.15, designInC: 21, designOutC: -23, learnAlpha: 0.3 },
      buildings: {
        ALDER: {},
        BIRCH: { week: [[[7.5, 23, 'occ']], [[7.5, 23, 'occ']], [[7.5, 23, 'occ']], [[7.5, 23, 'occ']], [[7.5, 23, 'occ']], [[9.5, 20, 'occ']], [[9.5, 20, 'occ']]] },
        CEDAR: { week: [[[0, 24, 'occ']], [[0, 24, 'occ']], [[0, 24, 'occ']], [[0, 24, 'occ']], [[0, 24, 'occ']], [[0, 24, 'occ']], [[0, 24, 'occ']]], ignoreHolidays: true },
        // Dunmore used the campus setpoints' 21 °C since 2026-12-18 (it had its own 19 °C heating / 24.5 °C cooling, outside
        // the 21–24 °C comfort band, and a campus-wide setpoint change skipped it).
        DUNMORE: { week: [[[5.5, 22, 'occ']], [[5.5, 22, 'occ']], [[5.5, 22, 'occ']], [[5.5, 22, 'occ']], [[5.5, 22, 'occ']], [[7.5, 18, 'occ']], [[7.5, 18, 'occ']]] },
        ELM: { week: [[[7, 21, 'occ'], [21, 22, 'standby']], [[7, 21, 'occ'], [21, 22, 'standby']], [[7, 21, 'occ'], [21, 22, 'standby']], [[7, 21, 'occ'], [21, 22, 'standby']], [[7, 21, 'occ']], [[9.5, 16, 'occ']], [[9.5, 16, 'occ']]] },
      },
      resets: {
        hw: { x1: -23, y1: 60, x2: 15, y2: 43, input: 'OAT', label: 'Hot water supply from outdoor air' },
        chw: { x1: 15.5, y1: 10, x2: 29.5, y2: 6.7, input: 'OAT', label: 'Chilled water supply from outdoor air' },
        dat: { init: 15.5, spMin: 12.8, spMax: 18.3, trim: 0.1, res: -0.15, resMax: -0.55, ignore: 2, periodMin: 2, unit: 'C',
          label: 'Discharge air temperature (trim and respond, cooling requests)' },
        static: { init: 250, spMin: 25, spMax: 375, trim: -10, res: 15, resMax: 32, ignore: 2, periodMin: 2, unit: 'Pa',
          label: 'Duct static pressure (trim and respond, pressure requests)' },
      },
      loops: [
        { id: 'AHU-DAT', label: 'AHU discharge air temperature -> cooling valve', unit: 'K', kp: 4, tiS: 120, process: { K: 0.12, tauS: 90, deadS: 20 } },
        { id: 'AHU-SP', label: 'Duct static pressure -> supply fan speed', unit: 'Pa', kp: 0.08, tiS: 12, process: { K: 4.5, tauS: 6, deadS: 1.5 } },
        { id: 'HW-SUPPLY', label: 'Hot water supply -> boiler firing rate', unit: 'K', kp: 3, tiS: 240, process: { K: 0.4, tauS: 180, deadS: 45 } },
        { id: 'ZONE-T', label: 'Zone temperature -> VAV reheat valve', unit: 'K', kp: 20, tiS: 900, process: { K: 0.05, tauS: 600, deadS: 60 } },
      ],
    },

    // The Campus screen's central plant (engine/campus.js, 2026-12-18): which `equipment` units serve the five buildings, plus the
    // ground-source heat pumps on the well field, sized for the campus (the HP-1/HP-2 above are the heat-pump screen's air-source demo).
    // Heat pumps lead, boilers trim; chillers staged on capacity and flow.
    campus: {
      plantIds: ['B-1', 'B-2', 'B-3', 'CH-1', 'CH-2', 'CH-3'],
      extra: [
        { id: 'GHP-1', kind: 'heatpump', spec: { source: 'water', nominalKW: 570 } },
        { id: 'GHP-2', kind: 'heatpump', spec: { source: 'water', nominalKW: 570 } },
      ],
    },

    // Prices and carbon (match the plant page's defaults).
    tariff: { elecPerKWh: 0.16, gasPerTherm: 1.20, co2LbPerKWh: 0.8, co2LbPerTherm: 11.7 },
  };
});
