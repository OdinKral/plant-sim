/* engine/faults.js: troubleshooting mode. A small made-up building (one zone, one air handler AHU-1, one hot-water loop with
 * boiler B-1 and pump P-1, one chilled-water loop with air-cooled chiller CH-1) runs in 20-second steps for a day or two,
 * with one hidden fault. The fault changes the PHYSICS (a valve that does not move, a sensor that lies, a pump that turns the
 * wrong way); everything the person sees (points, trends, alarms, field readings) follows from that physics, never from the
 * fault's name. Seeded: the same seed gives the same fault, day and numbers, so a challenge can be shared as a link.
 *
 * The model, in our own words (SI inside; the page shows IP):
 *   Zone: one lumped mass C·dTz/dt = UA(Toa − Tz) + gains (people/lights by schedule, sun on the roof) + supply air ṁ·cp·(Tsa − Tz).
 *   AHU: mixing box (outdoor-air fraction = actual damper position, linear: real dampers are not), heating coil, cooling coil
 *     (SENSIBLE ONLY: no dehumidification in this model), draw-through fan adds 0.8 K. Coil leaving air
 *     T = Tin ± ε·g(f)·(Twater − Tin), g(f) = (1 − e^(−3f))/(1 − e^(−3)) for water-flow fraction f: the usual "most of the heat
 *     at the first part of the flow" coil shape, simplified. Valve and damper actuators move at most a full stroke in 90 s.
 *   Controls: weekday schedule 06:00-18:00, night setback with night cycle, zone PI → supply-air setpoint → supply-air PI on
 *     one split-range signal (heating valve, economizer damper, cooling valve), outdoor-air reset of hot water, boiler on/off
 *     below min fire with a differential and an anti-short-cycle timer, chiller lockout below 12 °C outdoor air.
 *   Boiler: modulating 20-100 % (turndown 5:1); efficiency from engine/boiler.js combustionEff at the return temperature;
 *     the gas meter adds the cycling penalty of improvement 8 (PLF = 1 − C_D·(1 − run fraction), each hour it cycled).
 *   Chiller: evaporator saturation = CHWS − approach(load); suction pressure from an R-134a saturation fit
 *     (ln p = 15.536 − 2692/T, fitted to the NIST Chemistry WebBook saturation table at −10, 0 and 10 °C, within 1 %);
 *     COP = 0.5 × Carnot between evaporator and condenser saturation (condenser = outdoor air + 14 K, air-cooled).
 *   Sensors read truth + white noise (σ 0.08 K) unless the fault says otherwise.
 * Fault symptom models and their sources are in LIBRARY below (each entry: physics, symptoms, source, simplified).
 * Browser: window.Engine.faults. Node: module.exports.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = node ? factory(require('./weather.js'), require('./boiler.js'), require('./contract.js'))
    : factory(root.Engine.weather, root.Engine.boiler, root.Engine.contract);
  if (node) module.exports = api;
  else { root.Engine = root.Engine || {}; root.Engine.faults = api; }
})(typeof self !== 'undefined' ? self : this, function (W, B, K) {
  'use strict';
  const CP_W = K.CP_WATER, CP_A = 1.006;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const g = (f) => (1 - Math.exp(-3 * clamp(f, 0, 1))) / (1 - Math.exp(-3));

  // ======================= the practice building: every number made up, "typical" =======================
  const BLD = {
    zone: { UA: 2.0, C: 120000, gainsOccKW: 30, gainsUnoccKW: 4, solarKWperWm2: 0.035, rat: 0.5 }, // kW/K, kJ/K, kW, K
    ahu: { flowM3s: 6, rho: 1.2, fanHeatK: 0.8, coilDpPa: 150, minOA: 0.2, epsH: 0.45, epsC: 0.72, strokeS: 90,
      satMinC: 12.8, satMaxC: 35, econHiC: 18 },
    sched: { occStartH: 6, occEndH: 18, days: [0, 1, 2, 3, 4] }, // Mon..Fri (0 = Monday)
    sp: { occHeat: 21, occCool: 24, unoccHeat: 15.5, unoccCool: 29.5, nightCycleK: 2 },
    hw: { massKg: 1500, pumpKgS: 3.0, dpKPa: 75, pumpKW: 2.2, coilKgS: 1.5, radKgS: 1.2, radKWperK: 1.8, radBaseC: 18,
      reset: { oatLo: -18, hwsHi: 82, oatHi: 16, hwsLo: 55 }, wwsdC: 24, lossKW: 2 },
    // per start: pre+post purge at full-fire airflow (as engine/boiler.js works it out) + re-warming heat-exchanger metal that cooled
    // while off (made up: 250 kg of steel, c 0.46 kJ/kg·K, cools up to 15 K with a 10-minute time constant)
    boiler: { outKW: 200, turndown: 5, diffK: 5.6, minCycleMin: 10, purgeS: 60, metalKg: 250, metalCool: { maxK: 15, tauMin: 10 } },
    chw: { massKg: 1200, flowKgS: 5.5, spC: 6.7, capKW: 180, lockoutC: 12, condAboveOAK: 14, tripEvapC: -1, tripMin: 15,
      superheatK: 5, subcoolK: 8, pumpKW: 3 },
    noise: 0.08,
  };
  const DT = 20; // s
  const MIN = 60 / DT; // steps a minute

  /** R-134a saturation pressure, kPa absolute, from the two-constant fit above. */
  const r134aKPa = (tC) => Math.exp(15.536 - 2692 / (tC + 273.15));

  // ======================= points the BAS shows (ids in the docs/POINTS.md style) =======================
  // kind: 't' temperature, 'dt' temperature difference, 'pct', 'bin', 'kw', 'pa', 'kpa', 'flowA' (m³/s), 'flowW' (kg/s), 'mode', 'n'
  const POINTS = [
    ['CAMPUS/WEATHER/OAT', 't', 'Outdoor air temperature', 'ahu'],
    ['CAMPUS/ZONE-1/ZN_T', 't', 'Zone temperature', 'ahu'],
    ['CAMPUS/ZONE-1/ZN_HTG_SP', 't', 'Zone heating setpoint (active)', 'sched'],
    ['CAMPUS/ZONE-1/ZN_CLG_SP', 't', 'Zone cooling setpoint (active)', 'sched'],
    ['CAMPUS/AHU-1/OCC', 'mode', 'Occupancy mode (0 unocc, 1 occ, 2 night cycle)', 'sched'],
    ['CAMPUS/AHU-1/SF_S', 'bin', 'Supply fan status', 'ahu'],
    ['CAMPUS/AHU-1/SA_FLOW', 'flowA', 'Supply airflow', 'ahu'],
    ['CAMPUS/AHU-1/COIL_DP', 'pa', 'Cooling coil air pressure drop', 'ahu'],
    ['CAMPUS/AHU-1/OA_DMPR', 'pct', 'Outdoor air damper command', 'ahu'],
    ['CAMPUS/AHU-1/ECON', 'bin', 'Economizer enabled', 'ahu'],
    ['CAMPUS/AHU-1/MA_T', 't', 'Mixed air temperature', 'ahu'],
    ['CAMPUS/AHU-1/RA_T', 't', 'Return air temperature', 'ahu'],
    ['CAMPUS/AHU-1/SA_T', 't', 'Supply (discharge) air temperature', 'ahu'],
    ['CAMPUS/AHU-1/SA_SP', 't', 'Supply air temperature setpoint', 'ahu'],
    ['CAMPUS/AHU-1/HTG_VLV', 'pct', 'Heating valve command', 'ahu'],
    ['CAMPUS/AHU-1/CLG_VLV', 'pct', 'Cooling valve command', 'ahu'],
    ['PLANT/HW/HWS_T', 't', 'Hot water supply temperature', 'hw'],
    ['PLANT/HW/HWR_T', 't', 'Hot water return temperature', 'hw'],
    ['PLANT/HW/HWS_SP', 't', 'Hot water supply setpoint (reset)', 'hw'],
    ['PLANT/HW/DP', 'kpa', 'Hot water loop differential pressure', 'hw'],
    ['PLANT/P-1/S', 'bin', 'Hot water pump status', 'hw'],
    ['PLANT/P-1/KW', 'kw', 'Hot water pump power', 'hw'],
    ['PLANT/B-1/S', 'bin', 'Boiler burner status', 'hw'],
    ['PLANT/B-1/FIRE', 'pct', 'Boiler firing rate', 'hw'],
    ['PLANT/B-1/STARTS', 'n', 'Burner starts (counter)', 'hw'],
    ['PLANT/B-1/GAS', 'kw', 'Gas input, hourly meter (average kW)', 'hw'],
    ['PLANT/CHW/CHWS_T', 't', 'Chilled water supply temperature', 'chw'],
    ['PLANT/CHW/CHWR_T', 't', 'Chilled water return temperature', 'chw'],
    ['PLANT/CH-1/S', 'bin', 'Chiller running', 'chw'],
    ['PLANT/CH-1/KW', 'kw', 'Chiller power', 'chw'],
    ['PLANT/CH-1/EVAP_SAT', 't', 'Evaporator saturation temperature (chiller panel)', 'panel'],
    ['PLANT/CH-1/SUCT_P', 'kpa', 'Suction pressure, gauge (chiller panel)', 'panel'],
    ['PLANT/CH-1/SUPERHEAT', 'dt', 'Suction superheat (chiller panel)', 'panel'],
  ].map(([id, kind, label, screen]) => ({ id, kind, label, screen }));
  const PIDX = Object.fromEntries(POINTS.map((p, i) => [p.id, i]));

  // ======================= the fault library =======================
  // effect: what the run does differently. season: which days suit it. clue(run) → windows to mark in the debrief.
  const LIBRARY = [
    { id: 'htg-valve-open', name: 'Heating valve stuck open', equip: 'AHU-1', level: 'easy', season: 'shoulder',
      ticket: 'The energy dashboard shows AHU-1 burning gas AND running the chiller all afternoon. Zone 1 is comfortable.',
      physics: 'The heating coil valve stopped at about 70 % open (a seized stem or a slipped actuator coupling). Hot water keeps heating the air whatever the controller asks, so the cooling coil has to take that heat back out: heating and cooling at once.',
      symptoms: ['Heating valve command 0 % while hot water still cools across the loop (return well below supply)', 'Cooling valve open much more than the weather explains; the chiller works on a mild afternoon', 'Gas burning on a mild afternoon with the AHU "not heating"'],
      tempting: [['clg-valve-closed', 'The cooling valve is at 100 % and the air is still warm, which looks like a cooling problem. But chilled water return is warm (the coil is working hard), not equal to supply.'],
        ['zone-drift', 'Heat with no reason invites blaming a sensor; but the zone, return and handheld agree, and the coil really is heating (hot water return drops).']],
      source: 'NIST APAR rule set (House, Vaezi-Nejad & Whitcomb, ASHRAE Transactions 107(1), 2001): rules on heating and cooling at once and on supply air vs mixed air by operating mode; ASHRAE Guideline 36 AHU fault conditions follow the same mass-and-energy-balance idea.',
      simplified: 'The valve holds one position; real seized valves can creep. The coil curve is one shape for every coil.' },
    { id: 'clg-valve-closed', name: 'Cooling valve stuck closed', equip: 'AHU-1', level: 'easy', season: 'hot',
      ticket: 'Zone 1 is hot this afternoon: people have propped the doors open.',
      physics: 'The chilled-water valve will not open (failed actuator, stem seized shut). The controller asks for 100 % but no chilled water flows through the coil.',
      symptoms: ['Cooling valve command 100 % for hours', 'Supply air only a little below mixed air (fan heat even pushes it above)', 'Chilled water return almost equal to supply: the chiller has no load and barely runs'],
      tempting: [['ch-lowcharge', 'Warm air and a "chiller problem" go together in people\'s heads. But chilled water supply is AT setpoint: the plant is fine, the water just is not going through this coil.'],
        ['coil-fouled', 'A dirty coil also cools poorly, but it still takes some heat: chilled water ΔT would be small, not zero, and the coil pressure drop would be high.']],
      source: 'NIST APAR rule set (House, Vaezi-Nejad & Whitcomb 2001): in mechanical cooling, supply air should be well below mixed air; a coil with the valve "open" and no water-side temperature rise is not getting water.',
      simplified: 'Fully shut (no leak-by). The chiller has only this coil and a small fixed load.' },
    { id: 'zone-drift', name: 'Zone sensor drifting (reads low)', equip: 'ZONE-1', level: 'hard', season: 'shoulder',
      ticket: 'Zone 1 has been getting warmer for a couple of days. Nobody changed anything, and the BAS says the room is at setpoint.',
      physics: 'The zone temperature sensor reads low, by a little more each hour (a failing thermistor, a damaged lead, or a loose terminal adding resistance). The zone loop holds the READING at setpoint, so the real room sits warmer than the BAS thinks.',
      symptoms: ['Zone temperature "at setpoint" while people complain', 'Return air temperature, which normally reads about half a degree above the zone, pulls further above it hour by hour', 'A handheld in the room reads several degrees warmer than the BAS'],
      tempting: [['coil-fouled', 'A warm room with the cooling working looks like a coil that cannot cool; but supply air meets its setpoint and the coil pressure drop is normal.'],
        ['zone-flatline', 'A lying zone sensor, yes, but this one still moves and wiggles: it is drifting, not frozen.']],
      source: 'NIST APAR (House, Vaezi-Nejad & Whitcomb 2001) and ASHRAE Guideline 36-2021 compare sensors that should agree (here zone and return air) to catch drift; sensor drift as a common, slow fault: Building Re-tuning training, Pacific Northwest National Laboratory.',
      simplified: 'The drift is a straight line in time, capped at 4 K; real drift can step or wander. Return air is the zone plus a fixed 0.5 K.' },
    { id: 'zone-flatline', name: 'Zone sensor failed (flatlined)', equip: 'ZONE-1', level: 'medium', season: 'cold',
      ticket: 'Zone 1 is roasting today and people have opened the windows. The BAS shows the room cold and heating hard.',
      physics: 'The zone sensor stopped updating (a failed transmitter or a network device holding its last value). The zone loop sees the same number all day, so it stops reacting to the real room.',
      symptoms: ['Zone temperature trend perfectly flat since the night: not even the usual small noise', 'Return air (which follows the real room) climbs far above the zone reading', 'The zone loop asks for full heat all day; a handheld in the room reads far from the BAS value'],
      tempting: [['override', 'Odd comfort with "nothing wrong on the screen" makes people check overrides first; the schedule and priority array are clean.'],
        ['htg-valve-open', 'Too much heat points at the heating valve; but the valve command itself is at 100 %: the controller is asking for the heat.']],
      source: 'ASHRAE Guideline 36-2021 and common BAS practice: a value that does not change is a failure mode of its own (a "stale" or "frozen" point); APAR-style rules catch it only indirectly.',
      simplified: 'The reading freezes at one value exactly; some failures read a fixed wrong value with noise.' },
    { id: 'oat-open', name: 'Outdoor air sensor failed (out of range)', equip: 'WEATHER', level: 'easy', season: 'shoulder',
      ticket: 'The mechanical room is roasting and the hot-water pipes are too hot to touch. It is a mild day.',
      physics: 'The outdoor air sensor wire is open: the BAS reads the bottom of the sensor\'s range, −40 °C (−40 °F). Every sequence that uses outdoor air believes it is deep winter: hot water reset goes to maximum, the chiller is locked out, the economizer thinks outdoor air is free cooling.',
      symptoms: ['Outdoor air reads −40 exactly, with no noise (and an out-of-range alarm, if anyone set one up)', 'Hot water setpoint at its maximum on a mild day', 'Chiller off all day (low outdoor-air lockout); the economizer thinks every degree outside is free cooling'],
      tempting: [['clg-valve-closed', 'The cooling valve is at 100 % and supply air is warm. But chilled water is warm too: the chiller never started.'],
        ['ch-lowcharge', 'Warm chilled water looks like a chiller fault, but the chiller is not running at all (status off, 0 kW).']],
      source: 'Thermistor and RTD inputs read the end of their range on an open circuit (controller input practice); ASHRAE Guideline 36-2021 requires out-of-range checks on analog inputs.',
      simplified: 'The reading is exactly −40.0; real controllers may show a fault flag instead.' },
    { id: 'boiler-shortcycle', name: 'Boiler short-cycling', equip: 'B-1', level: 'medium', season: 'mild',
      ticket: 'The boiler keeps clicking on and off. The service tech replaced an ignitor last month and is asking why it is wearing out.',
      physics: 'Yesterday someone set the boiler\'s on/off differential to 0.5 °C (1 °F) and turned the anti-short-cycle timer off during a controls change. When the load is under the burner\'s minimum fire, it heats the loop past setpoint in a couple of minutes, stops, and starts again: many starts an hour. Every start throws heat away: the fan purges the firebox with air before and after the burn, and the heat exchanger metal, cooled between burns, must be warmed again.',
      symptoms: ['Burner status toggling many times an hour; the starts counter climbs fast', 'Hot water supply a fast, narrow sawtooth around setpoint', 'Gas per unit of heat up a little (a few percent: each start throws away purge air and re-warming); the bigger cost is wear on ignitors, relays and valves'],
      tempting: [['decoy-flame', 'A burner that keeps going off looks like a flame-safeguard problem. But a flame failure locks the boiler out with an alarm; here it restarts every time, right on the temperature.'],
        ['decoy-oversized', 'An oversized boiler does short-cycle on mild days; that is part of it. The tell is the setup screen: a 0.5 °C differential and no minimum cycle time. Yesterday morning it was cycling about once an hour on the same kind of load.']],
      source: 'Cycling losses: Wijeysundera, Principles of HVAC (2016), p. 642 (C_D 0.15-0.25); on/off cycle rate from a water mass and a differential: the classic thermostat result used in engine/boiler.js.',
      simplified: 'One lumped loop water mass; the hourly gas meter applies one C_D (0.2) to the hours that cycled.' },
    { id: 'pump-reverse', name: 'Hot water pump running backwards', equip: 'P-1', level: 'hard', season: 'cold',
      ticket: 'Zone 1 was slow to warm up this morning and the heating valve is wide open. The hot water pump motor was replaced last week.',
      physics: 'After the motor change two phases were swapped, so the pump turns the wrong way. A centrifugal pump turning backwards still pumps, but only about half its flow at about 60 % of its head. The far end of the loop (AHU-1\'s coil) gets the least.',
      symptoms: ['Loop differential pressure about 60 % of normal (low-DP alarm)', 'Heating valve at 100 % and supply air under setpoint during warm-up', 'Wide hot water ΔT: return much colder than usual, because each kilogram of water gives up more heat', 'The pump status says ON and the boiler is not at full fire: the plant has heat to give'],
      tempting: [['decoy-air', 'Air in the loop also lowers pressure and flow; but air is noisy and comes and goes, and it would not start the day the motor was changed.'],
        ['htg-valve-open', 'The heating coil seems to "not work", so the valve gets blamed; but the hot water return shows the coil IS taking heat, just from too little water.'],
        ['decoy-undersized', 'Cannot keep up on a cold morning sounds like small equipment; yet it kept up last winter, and the boiler sits at part fire.']],
      source: 'Pumps & Systems (pumpsandsystems.com, "Why your pump operating curve..."): a pump run in reverse gives about 50 % of its flow at about 60 % of its head as a rule of thumb, less with higher specific speed. WaterWorld notes it happens most at first start-up.',
      simplified: 'Flow 50 %, head 60 %, and a made-up split that gives the far coil 25 % of its design water. Pump power shown 80 % of normal (made up: power in reverse varies by pump).' },
    { id: 'ch-lowcharge', name: 'Chiller low on refrigerant', equip: 'CH-1', level: 'hard', season: 'veryhot',
      ticket: 'Warm afternoons in Zone 1 on hot days. Mornings are fine.',
      physics: 'A slow leak has left the chiller short of refrigerant. The evaporator is starved: less of it is wetted, so the refrigerant must run colder to move the same heat, the vapour leaves with extra superheat, and capacity falls. On the hottest hours the evaporator can get cold enough to trip the low-suction safety.',
      symptoms: ['Chilled water supply rises above setpoint at the afternoon peak', 'Low evaporator saturation temperature and suction pressure; wide approach (water minus refrigerant)', 'High superheat and LOW subcooling on the gauges (the pair that says "undercharged")', 'Possibly a low-suction trip in the afternoon'],
      tempting: [['coil-fouled', 'Warm afternoons with the cooling valve wide open look like a coil problem; but the coil pressure drop and airflow are normal, and the chilled water itself is too warm.'],
        ['decoy-undersized', 'It "only happens on hot days", like an undersized chiller; but a short chiller still has normal superheat and suction pressure.']],
      source: 'ASHRAE research project RP-1043 (final report 1999, Ray W. Herrick Laboratories, Purdue University) measured chiller faults including refrigerant undercharge; superheat-and-subcooling diagnosis is standard refrigeration service practice.',
      simplified: 'Capacity 60 % of normal, approach +2 K plus 3 K more at full load; superheat and subcooling made up within typical service ranges. Air-cooled condenser at outdoor air + 14 K.' },
    { id: 'coil-fouled', name: 'Cooling coil fouled (dirty)', equip: 'AHU-1', level: 'medium', season: 'hot',
      ticket: 'Zone 1 warm on hot afternoons, and the air from the diffusers feels weak.',
      physics: 'Years of dust on the coil fins (filter bypass) roughly double the coil\'s air pressure drop. The fan moves less air, and the dirt insulates the fins, so the coil hands less heat to the water.',
      symptoms: ['Coil pressure drop about twice the clean value', 'Supply airflow down about 18 % with the fan at the same speed', 'Cooling valve at 100 % at the peak with SMALL chilled water ΔT; chilled water supply is at setpoint'],
      tempting: [['ch-lowcharge', 'Warm afternoons point at the chiller; but chilled water supply holds setpoint and the chiller has spare capacity.'],
        ['clg-valve-closed', 'The coil does little, but chilled water return does rise: water flows, the coil just does not use it well.']],
      source: 'Siegel, Walker & Sherman, "Dirty Air Conditioners: Energy Implications of Coil Fouling", LBNL-49757 (ACEEE Summer Study 2002): fouling raises pressure drop (doubling in about 7-11 years) and cuts airflow and capacity.',
      simplified: 'Coil effectiveness × 0.7 and airflow × 0.82, fixed. The airflow loss also weakens heating, which this hot day hides.' },
    { id: 'econ-stuck', name: 'Economizer damper stuck at minimum', equip: 'AHU-1', level: 'medium', season: 'mild',
      ticket: 'Why is the chiller running when it is 55 °F (13 °C) outside?',
      physics: 'The outdoor air damper\'s linkage slipped, so the blades stay at minimum position whatever the command. On a cool day the economizer asks for 100 % outdoor air but gets 20 %, so the cooling coil and chiller do work the outdoor air should have done.',
      symptoms: ['Economizer enabled and damper command 100 %, yet mixed air stays close to return air', 'The outdoor-air fraction worked out from temperatures, (MA − RA)/(OA − RA), stays near 20 %', 'Cooling valve open and the chiller on in cool weather'],
      tempting: [['zone-drift', 'If mixed air "looks wrong", a sensor gets the blame; but three sensors (outdoor, return, mixed) agree with each other and with a handheld.'],
        ['override', 'A chiller on in cool weather makes people look at the schedule; the schedule is normal.']],
      source: 'NIST APAR (House et al. 2001) found an outdoor-air damper stuck (open) in field data by the mixed-air balance; ASHRAE Guideline 36-2021 economizer fault conditions compare the outdoor-air fraction from temperatures with the command.',
      simplified: 'Outdoor-air fraction is linear in damper position; real dampers and mixing boxes are not, and mixed-air sensors stratify.' },
    { id: 'override', name: 'Occupancy override left on', equip: 'AHU-1', level: 'easy', season: 'weekend',
      ticket: 'Monday: the weekend gas and electric meter readings are way up. Nothing was booked in the building.',
      physics: 'Someone put AHU-1 in "occupied" at priority 8 (manual operator) for a Friday-evening event and never released it. Priority 8 beats the schedule at 16, so the unit ran occupied all weekend.',
      symptoms: ['Occupancy mode 1 (occupied) all Saturday and Sunday', 'Fan on, outdoor air at minimum, boiler firing through the weekend nights', 'Priority array: priority 8 holds "occupied"; the schedule at 16 says unoccupied'],
      tempting: [['decoy-schedule', 'The schedule is the usual suspect, and the schedule screen looks wrong at first glance; but the weekday table is right: something above it wins.'],
        ['boiler-shortcycle', 'High gas could be cycling losses; but the burner runs steadily, it is the hours that are wrong.']],
      source: 'BACnet priority array (ASHRAE Standard 135): the lowest-numbered occupied slot wins; operator overrides at 8 outrank schedules at 16 until released.',
      simplified: 'One override, one unit. Real sites often have dozens of forgotten ones.' },
  ];
  // Wrong answers people often give that are not in this round's physics (picked only to be explained in the debrief).
  const DECOYS = [
    { id: 'decoy-tuning', name: 'Loop tuning (hunting controller)', why: 'A hunting loop swings both ways around setpoint on a regular period; here the error sits on one side.' },
    { id: 'decoy-undersized', name: 'Equipment undersized for the day', why: 'Undersized equipment runs flat out with normal internals (pressures, superheat, ΔT); and the same equipment coped before.' },
    { id: 'decoy-air', name: 'Air in the hot water loop', why: 'Air makes noise and comes and goes; it does not hold a steady 60 % pressure from the moment a motor was changed.' },
    { id: 'decoy-oversized', name: 'Boiler oversized for the load', why: 'Oversizing makes cycling likely, but the same boiler cycled about once an hour before the controls change; the differential and timer are what changed.' },
    { id: 'decoy-flame', name: 'Burner flame failure', why: 'A flame failure ends in a lockout alarm and a manual reset; a burner that restarts on temperature every few minutes is controlled, not failing.' },
    { id: 'decoy-schedule', name: 'Wrong schedule', why: 'The schedule table is right; the priority array shows something above it in control.' },
  ];
  const ALL_CHOICES = LIBRARY.map((f) => ({ id: f.id, name: f.name, equip: f.equip })).concat(DECOYS.map((d) => ({ id: d.id, name: d.name, equip: '' })));
  const byId = (id) => LIBRARY.find((f) => f.id === id) || null;

  // ======================= days that suit each fault =======================
  let YEAR = null;
  const year = () => (YEAR = YEAR || W.year());
  const SEASON = {
    cold: (d) => d.dow < 5 && d.min < -8 && d.max < 2,
    hot: (d) => d.dow < 5 && d.max > 27,
    veryhot: (d) => d.dow < 5 && d.max > 30, // the low-charge chiller only runs short of capacity on the hottest days
    shoulder: (d) => d.dow < 5 && d.min > 2 && d.max > 15 && d.max < 26,
    mild: (d) => d.dow < 5 && d.max > 9 && d.max < 16 && d.min > 0,
    weekend: (d) => d.dow === 0 && d.dayIdx > 7, // a Monday; the run covers the weekend before it
  };
  function days() {
    const y = year(), out = [];
    for (let i = 0; i < 365; i++) {
      const hs = y.slice(i * 24, i * 24 + 24);
      out.push({ dayIdx: i, dow: hs[0].dow, month: hs[0].month, day: hs[0].day, min: Math.min(...hs.map((h) => h.tdb)), max: Math.max(...hs.map((h) => h.tdb)) });
    }
    return out;
  }

  // ======================= scenario from a seed =======================
  const LEVELS = ['easy', 'medium', 'hard'];
  /** Same seed (and level) → same fault, day, onset and severity. level 'random' (or unknown) draws from all faults. */
  function scenario(seed, level, forceFault) {
    const s = (seed >>> 0) || 1;
    const r = W.rng(s * 2654435761 >>> 0);
    const pool = forceFault ? [byId(forceFault)] : LIBRARY.filter((f) => !LEVELS.includes(level) || f.level === level);
    const f = pool[Math.floor(r() * pool.length) % pool.length];
    const cands = days().filter(SEASON[f.season]);
    const d = cands[Math.floor(r() * cands.length) % cands.length];
    const weekend = f.season === 'weekend';
    const startMin = (d.dayIdx - (weekend ? 2 : 1)) * 1440; // from midnight the day before (Saturday for the weekend case)
    const nowH = weekend ? 9 : f.season === 'hot' || f.season === 'veryhot' || f.id === 'htg-valve-open' || f.id === 'oat-open' ? 15 : f.id === 'pump-reverse' ? 9 : 14;
    const endMin = d.dayIdx * 1440 + nowH * 60;
    // onset: before the shift, at a seeded time on the first day (the override: Friday 19:00, before the run starts)
    // onset: 'early' = 01:00-05:00 on the ticket day; 'yesterday' = 02:00-10:00 the day before; 'before' = already there when the run starts
    const ON = { 'htg-valve-open': 'early', 'clg-valve-closed': 'early', 'zone-drift': 'yesterday', 'zone-flatline': 'early', 'oat-open': 'early',
      'boiler-shortcycle': 'yesterday', 'pump-reverse': 'before', 'ch-lowcharge': 'before', 'coil-fouled': 'before', 'econ-stuck': 'yesterday', override: 'before' }[f.id];
    const onsetMin = ON === 'before' ? startMin - 5 * 60 : ON === 'early' ? d.dayIdx * 1440 + Math.round((1 + r() * 4) * 60) : startMin + Math.round((2 + r() * 8) * 60);
    return { seed: s, level: LEVELS.includes(level) ? level : 'random', fault: f.id, dayIdx: d.dayIdx, month: d.month, day: d.day,
      startMin, endMin, onsetMin, sev: 0.85 + 0.3 * r(), noiseSeed: Math.floor(r() * 1e9) };
  }

  // ======================= the run =======================
  function wxAt(min) {
    const y = year(), hf = min / 60 - 0.5; // hourly records are hour means: centre them
    const i0 = Math.max(0, Math.floor(hf)), f = clamp(hf - i0, 0, 1);
    const a = y[i0 % 8760], b = y[(i0 + 1) % 8760];
    return { tdb: a.tdb + f * (b.tdb - a.tdb), solarH: a.solar.H + f * (b.solar.H - a.solar.H) };
  }
  function line(r, x) { const f = clamp((x - r.oatLo) / (r.oatHi - r.oatLo), 0, 1); return r.hwsHi + f * (r.hwsLo - r.hwsHi); }
  const boilerSpec = B.spec('condensing');
  /** Fuel thrown away by one burner start, kJ: purge air (full-fire airflow for purgeS, leaving near water temperature, the
   *  engine/boiler.js method) + warming the heat-exchanger metal back up after offMin minutes off. Per start, so more starts
   *  cost more: the hourly C_D on the boiler screen lumps the same losses into one number. */
  function startLossKJ(waterC, offMin) {
    const BO = BLD.boiler, inKW = BO.outKW / 0.9;
    const op = B.operatingPoint(boilerSpec, 1, waterC);
    const airKgS = (inKW / B.DEFAULTS.fuel.hhvKJmol) * 2 * op.lambda * 4.76 * 0.02897;
    const purge = airKgS * 1.006 * Math.max(0, waterC - 20) * BO.purgeS;
    const coolK = BO.metalCool.maxK * (1 - Math.exp(-Math.max(0, offMin) / BO.metalCool.tauMin));
    return purge + BO.metalKg * 0.46 * coolK;
  }

  /** Run a scenario (or { fault: null } for a healthy building over the same days). Returns minute samples of every point,
   *  the truth behind the sensors, alarms and the state at "now" for field readings. */
  function run(sc) {
    const F = sc.fault, on = (id) => F === id && true;
    const Z = BLD.zone, A = BLD.ahu, HW = BLD.hw, BO = BLD.boiler, CH = BLD.chw;
    const rnd = W.rng(sc.noiseSeed || 7);
    let spare = null;
    const gauss = () => { if (spare !== null) { const v = spare; spare = null; return v; } let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); const m = Math.sqrt(-2 * Math.log(u)); spare = m * Math.sin(2 * Math.PI * v); return m * Math.cos(2 * Math.PI * v); };
    const nMin = sc.endMin - sc.startMin + 1;
    const data = POINTS.map(() => new Float32Array(nMin));
    const truth = { SA_T: new Float32Array(nMin), ZN_T: new Float32Array(nMin), OAT: new Float32Array(nMin), OA_FRAC: new Float32Array(nMin), HTG_POS: new Float32Array(nMin), CLG_POS: new Float32Array(nMin) };
    // state
    const w0 = wxAt(sc.startMin);
    let tz = 20, hws = 60, chws = CH.spC + 2, chwr = chws;
    let iZone = 0, iSat = 0, split = 100; // zone PI integral (%), supply-air PI integral, split-range signal 0-300
    let vH = 0, vC = 0, dmp = 0; // actual positions 0-1 
    let satLag = 20;
    let burner = false, fireFrac = 0, iFire = 0, lastSwitch = -1e9, starts = 0;
    let chOn = false, tripUntil = -1, nightCycle = false;
    let startKJ = 0, gasHourKJ = 0, steadyGasKJ = 0, onStepsHour = 0, startsHour = 0, gasShownKW = 0, hourMark = Math.floor(sc.startMin / 60);
    const alarms = [], active = {};
    const flatZone = { v: null };
    let wasOcc = false, occSince = -1e9;
    const t0 = sc.startMin;
    let last = null;
    const occAt = (min) => {
      const day = Math.floor(min / 1440), dow = ((day % 7) + 7) % 7, h = (min % 1440) / 60;
      const sch = BLD.sched.days.includes(dow) && h >= BLD.sched.occStartH && h < BLD.sched.occEndH;
      const ov = on('override') && min >= sc.onsetMin;
      return { sch, occ: ov ? true : sch, who: ov ? 'manual operator (priority 8)' : 'schedule (priority 16)', level: ov ? 8 : 16 };
    };
    const raise = (key, cond, holdMin, min, text, point) => {
      if (!active[key]) active[key] = { since: null, open: null };
      const a = active[key];
      if (cond) { if (a.since === null) a.since = min; if (!a.open && min - a.since >= holdMin) { a.open = { t: min, text, point, cleared: null }; alarms.push(a.open); } }
      else { a.since = null; if (a.open) { a.open.cleared = min; a.open = null; } }
    };
    const steps = (nMin - 1) * MIN;
    const WARM = 1440 * MIN; // one day of warm-up before the first recorded minute: masses and loops start settled
    for (let k = -WARM; k <= steps; k++) {
      if (k === 0) { starts = 0; for (const key in active) delete active[key]; }
      const min = t0 + k / MIN, mi = Math.round(k / MIN);
      const wx = wxAt(min), oat = wx.tdb;
      const fOn = F && min >= sc.onsetMin; // fault active
      const sev = sc.sev || 1;
      // ---- sensors (what the BAS reads)
      const oatRead = fOn && F === 'oat-open' ? -40 : oat + BLD.noise * gauss();
      let znRead = tz + BLD.noise * gauss();
      if (fOn && F === 'zone-drift') znRead -= Math.min(4, 0.12 * sev * (min - sc.onsetMin) / 60); // reads low, 0.12 K more each hour, to 4 K
      if (fOn && F === 'zone-flatline') { if (flatZone.v === null) flatZone.v = Math.round(znRead * 10) / 10; znRead = flatZone.v; }
      // ---- schedule and setpoints
      const oc = occAt(min);
      const heatSp = oc.occ ? BLD.sp.occHeat : BLD.sp.unoccHeat, coolSp = oc.occ ? BLD.sp.occCool : BLD.sp.unoccCool;
      if (!oc.occ) { if (znRead < heatSp) nightCycle = true; else if (znRead > heatSp + BLD.sp.nightCycleK) nightCycle = false; } else nightCycle = false;
      const fan = oc.occ || nightCycle;
      const flowFrac = fOn && F === 'coil-fouled' ? 0.82 : 1;
      const mA = fan ? A.flowM3s * A.rho * flowFrac : 0, mcA = mA * CP_A;
      // ---- zone loop → supply-air setpoint (PI, conditional integration)
      const eH = heatSp - znRead, eC = znRead - coolSp;
      const ez = eH > 0 ? eH : eC > 0 ? -eC : 0; // + = needs heat
      let uz = 40 * ez + iZone;
      const satz = uz > 100 || uz < -100; uz = clamp(uz, -100, 100);
      if (fan && !(satz && Math.sign(ez) === Math.sign(uz))) iZone += 40 * ez * DT / 900;
      if (!fan) iZone *= 0.98;
      iZone = clamp(iZone, -100, 100);
      const satSp = uz >= 0 ? 18 + (A.satMaxC - 18) * uz / 100 : 18 + (A.satMinC - 18) * (-uz) / 100;
      // ---- air side (truth)
      const rat = tz + Z.rat;
      const econ = fan && oc.occ && oatRead < A.econHiC && oatRead < rat - 1;
      // ---- supply-air PI on the split-range signal (0-100 heating valve 100→0, 100-200 damper, 200-300 cooling valve)
      const satReadPrev = last ? last.satRead : satSp;
      const es = satReadPrev - satSp; // + = too warm → raise the signal
      let s = 150 + 4 * es + iSat;
      const sats = s > 300 || s < 0; s = clamp(s, 0, 300);
      if (fan && !(sats && Math.sign(es) === Math.sign(s - 150))) iSat += 4 * es * DT / 180;
      if (!fan) iSat *= 0.98;
      iSat = clamp(iSat, -150, 150);
      split = fan ? s : 100;
      // dead bands of 10 between the stages, so heating and cooling never touch
      let cmdH = clamp((90 - split) / 90, 0, 1), cmdC, cmdD;
      if (econ) { cmdD = Math.max(A.minOA, clamp((split - 100) / 100, 0, 1)); cmdC = clamp((split - 210) / 90, 0, 1); }
      else { cmdD = oc.occ ? A.minOA : 0; cmdC = clamp((split - 110) / 190, 0, 1); }
      if (!fan) { cmdH = 0; cmdC = 0; cmdD = 0; }
      // actuators: 90 s full stroke; faults hold the real position
      const rate = DT / A.strokeS;
      vH = clamp(cmdH, vH - rate, vH + rate); vC = clamp(cmdC, vC - rate, vC + rate); dmp = clamp(cmdD, dmp - rate, dmp + rate);
      if (fOn && F === 'htg-valve-open') vH = 0.6 + 0.15 * sev;
      if (fOn && F === 'clg-valve-closed') vC = 0;
      if (fOn && F === 'econ-stuck') dmp = Math.min(dmp, A.minOA);
      const oaf = fan ? dmp : 0;
      const mat = oaf * oat + (1 - oaf) * rat;
      // hot water to the coil: the pump's flow and the far-end share
      const hwEnable = oatRead < HW.wwsdC;
      const pumpOn = hwEnable;
      const rev = fOn && F === 'pump-reverse';
      const pf = pumpOn ? (rev ? 0.5 : 1) : 0, branch = rev ? 0.25 : pf, radShare = rev ? 0.65 : pf;
      const fH = vH * branch;
      const tAfterH = mA > 0 ? mat + A.epsH * g(fH) * (hws - mat) : mat;
      const qCoilH = mcA * (tAfterH - mat);
      // chilled water to the coil
      const epsC = A.epsC * (fOn && F === 'coil-fouled' ? 0.7 : 1);
      const tAfterC = mA > 0 && chws < tAfterH ? tAfterH - epsC * g(vC) * (tAfterH - chws) : tAfterH;
      const qCoilC = mcA * (tAfterH - tAfterC);
      satLag += ((fan ? tAfterC + A.fanHeatK : tz) - satLag) * DT / 60; // coil and duct: about a minute to respond
      const sat = satLag;
      let satRead = sat + BLD.noise * gauss();

      // ---- zone
      const gains = (oc.occ && oc.sch ? Z.gainsOccKW : Z.gainsUnoccKW) + Z.solarKWperWm2 * wx.solarH;
      const qZone = Z.UA * (oat - tz) + gains + (fan ? mcA * (sat - tz) : 0);
      tz += qZone * DT / Z.C;
      // ---- hot water loop and boiler
      const hwsSp = line(HW.reset, oatRead);
      const mCoilW = HW.coilKgS * fH;
      const qRad = pumpOn ? Math.max(0, HW.radKWperK * (HW.radBaseC - oat)) * g(radShare) * clamp((hws - 30) / (hwsSp - 30 || 1), 0, 1.3) : 0;
      const mRad = HW.radKgS * radShare;
      const mP = HW.pumpKgS * pf;
      const tRetCoil = mCoilW > 1e-6 ? hws - qCoilH / (mCoilW * CP_W) : hws;
      const tRetRad = mRad > 1e-6 ? hws - qRad / (mRad * CP_W) : hws;
      const byp = Math.max(0, mP - mCoilW - mRad);
      const hwr = mP > 1e-6 ? (mCoilW * tRetCoil + mRad * tRetRad + byp * hws) / (mCoilW + mRad + byp) : hws;
      // boiler: modulate on HWS; below min fire, on/off with the differential and anti-short-cycle
      const diff = fOn && F === 'boiler-shortcycle' ? 0.5 : BO.diffK, minCyc = fOn && F === 'boiler-shortcycle' ? 0 : BO.minCycleMin;
      const minF = 1 / BO.turndown;
      const eB = hwsSp - hws;
      let want = clamp(0.5 + 0.08 * eB + iFire, 0, 1);
      if (burner) iFire = clamp(iFire + 0.08 * eB * DT / 300, -0.5, 0.5);
      const sinceSwitch = min - lastSwitch;
      if (!hwEnable || !pumpOn) { if (burner) { burner = false; lastSwitch = min; } }
      else if (burner) { if (want <= minF && hws > hwsSp + diff / 2 && sinceSwitch >= minCyc / 2) { burner = false; lastSwitch = min; iFire = 0; } }
      else if (hws < hwsSp - diff / 2 && sinceSwitch >= minCyc / 2) { burner = true; startKJ += startLossKJ(hws, min - lastSwitch); lastSwitch = min; starts++; startsHour++; iFire = -0.3; want = clamp(0.5 + 0.08 * eB + iFire, 0, 1); }
      fireFrac = burner ? Math.max(minF, want) : 0;
      const qBoiler = fireFrac * BO.outKW;
      const eff = fireFrac > 0 ? B.combustionEff(boilerSpec, fireFrac, hwr).eff : 1;
      if (fireFrac > 0) { steadyGasKJ += (qBoiler / eff) * DT; onStepsHour++; }
      hws += (qBoiler - qCoilH - qRad - (pumpOn ? HW.lossKW : 0.3 * HW.lossKW * clamp((hws - 20) / 40, 0, 1))) * DT / (HW.massKg * CP_W);
      if (!pumpOn) hws += (20 - hws) * DT / 36000; // slow cool-down when the plant is off
      // ---- chilled water loop and chiller (air-cooled)
      const chEnable = fan && oatRead > CH.lockoutC;
      const lowCharge = fOn && F === 'ch-lowcharge';
      const cap = CH.capKW * (lowCharge ? 0.6 : 1);
      if (tripUntil > min) chOn = false; else chOn = chEnable;
      const loadC = qCoilC + (chOn ? 8 : 0); // a small fixed load elsewhere on the loop while it runs
      chwr = chws + loadC / (CH.flowKgS * CP_W);
      let qCh = 0, plr = 0, evapSat = chws, kwCh = 0;
      if (chOn) {
        qCh = Math.min(cap, Math.max(0, CH.flowKgS * CP_W * (chwr - CH.spC)));
        plr = qCh / CH.capKW;
        const lvg = chwr - qCh / (CH.flowKgS * CP_W);
        chws += (lvg - chws) * DT / 120;
        evapSat = chws - (1.5 + 3 * plr) - (lowCharge ? 2 + 3 * plr : 0);
        const cond = oat + CH.condAboveOAK;
        const cop = 0.5 * (evapSat + 273.15) / Math.max(5, cond - evapSat);
        kwCh = qCh / cop + CH.pumpKW;
        if (evapSat < CH.tripEvapC) { tripUntil = min + CH.tripMin; chOn = false; }
      } else {
        chws += (chwr - chws) * DT / 600 + (Math.max(chws, oat) > chws ? (Math.min(oat, 24) - chws) * DT / 20000 : 0);
        evapSat = chws; // refrigerant sits at the water temperature when off
      }
      const superheat = chOn ? CH.superheatK + (lowCharge ? 9 + 4 * plr : 0) : 0;
      // ---- gas meter: hourly, steady fuel ÷ PLF when the hour cycled (improvement 8)
      const hourNow = Math.floor(min / 60);
      if (hourNow !== hourMark || k === steps) {
        const stepsInHour = 3600 / DT, runFrac = onStepsHour / stepsInHour;
        void runFrac;
        gasShownKW = (steadyGasKJ + startKJ) / 3600; startKJ = 0;
        gasHourKJ = 0; steadyGasKJ = 0; onStepsHour = 0; startsHour = 0; hourMark = hourNow;
      }
      // ---- alarms (from readings only)
      if (k >= 0 && k % MIN === 0) {
        if (oc.occ && !wasOcc) occSince = min; wasOcc = oc.occ;
        const settled = oc.occ && min - occSince >= 120; // alarm delay after start-up (warm-up and pull-down), as BAS alarm setups usually have
        raise('zn-hi', settled && znRead > coolSp + 1.5, 30, min, 'Zone 1 temperature high', 'CAMPUS/ZONE-1/ZN_T');
        raise('zn-lo', settled && znRead < heatSp - 1.5, 30, min, 'Zone 1 temperature low', 'CAMPUS/ZONE-1/ZN_T');
        raise('sat-dev', fan && settled && Math.abs(satRead - satSp) > 2.5, 20, min, 'AHU-1 supply air temperature off setpoint', 'CAMPUS/AHU-1/SA_T');
        raise('oat-range', oatRead < -35 || oatRead > 50, 1, min, 'Outdoor air temperature sensor out of range', 'CAMPUS/WEATHER/OAT');
        raise('hw-dp', pumpOn && HW.dpKPa * (rev ? 0.6 : 1) < 0.7 * HW.dpKPa, 10, min, 'Hot water differential pressure low', 'PLANT/HW/DP');
        raise('chws-hi', chOn && chws > CH.spC + 2, 15, min, 'Chilled water supply temperature high', 'PLANT/CHW/CHWS_T');
        raise('ch-trip', tripUntil > min, 0, min, 'CH-1 low suction pressure trip (auto restart in 15 min)', 'PLANT/CH-1/SUCT_P');
      }
      last = { satRead };
      // ---- record once a minute
      if (k >= 0 && k % MIN === 0) {
        const v = {
          'CAMPUS/WEATHER/OAT': oatRead, 'CAMPUS/ZONE-1/ZN_T': znRead, 'CAMPUS/ZONE-1/ZN_HTG_SP': heatSp, 'CAMPUS/ZONE-1/ZN_CLG_SP': coolSp,
          'CAMPUS/AHU-1/OCC': oc.occ ? 1 : nightCycle ? 2 : 0, 'CAMPUS/AHU-1/SF_S': fan ? 1 : 0, 'CAMPUS/AHU-1/SA_FLOW': fan ? A.flowM3s * flowFrac : 0,
          'CAMPUS/AHU-1/COIL_DP': fan ? A.coilDpPa * (fOn && F === 'coil-fouled' ? 2.0 * flowFrac * flowFrac : 1) + 3 * gauss() : 0,
          'CAMPUS/AHU-1/OA_DMPR': 100 * cmdD, 'CAMPUS/AHU-1/ECON': econ ? 1 : 0,
          'CAMPUS/AHU-1/MA_T': (fan ? mat : tz) + BLD.noise * gauss(), 'CAMPUS/AHU-1/RA_T': rat + BLD.noise * gauss(), 'CAMPUS/AHU-1/SA_T': satRead,
          'CAMPUS/AHU-1/SA_SP': satSp, 'CAMPUS/AHU-1/HTG_VLV': 100 * cmdH, 'CAMPUS/AHU-1/CLG_VLV': 100 * cmdC,
          'PLANT/HW/HWS_T': hws + BLD.noise * gauss(), 'PLANT/HW/HWR_T': hwr + BLD.noise * gauss(), 'PLANT/HW/HWS_SP': hwsSp,
          'PLANT/HW/DP': pumpOn ? HW.dpKPa * (rev ? 0.6 : 1) * (0.97 + 0.03 * (1 - vH)) + 0.4 * gauss() : 0,
          'PLANT/P-1/S': pumpOn ? 1 : 0, 'PLANT/P-1/KW': pumpOn ? HW.pumpKW * (rev ? 0.8 : 1) : 0,
          'PLANT/B-1/S': burner ? 1 : 0, 'PLANT/B-1/FIRE': 100 * fireFrac, 'PLANT/B-1/STARTS': starts, 'PLANT/B-1/GAS': gasShownKW,
          'PLANT/CHW/CHWS_T': chws + BLD.noise * gauss(), 'PLANT/CHW/CHWR_T': chwr + BLD.noise * gauss(), 'PLANT/CH-1/S': chOn ? 1 : 0, 'PLANT/CH-1/KW': kwCh,
          'PLANT/CH-1/EVAP_SAT': evapSat, 'PLANT/CH-1/SUCT_P': r134aKPa(evapSat) - 101.325, 'PLANT/CH-1/SUPERHEAT': superheat,
        };
        for (const p of POINTS) data[PIDX[p.id]][mi] = v[p.id];
        truth.SA_T[mi] = sat; truth.ZN_T[mi] = tz; truth.OAT[mi] = oat; truth.OA_FRAC[mi] = oaf; truth.HTG_POS[mi] = vH; truth.CLG_POS[mi] = vC;
      }
      if (k === steps) {
        last.now = { sat, tz, oat, vH, vC, dmp, oaf, rev, pumpOn, burner, starts, chOn, evapSat, superheat,
          subcool: chOn ? (lowCharge ? 1.5 : CH.subcoolK) : null, suctKPa: r134aKPa(evapSat) - 101.325, fouled: F === 'coil-fouled' && fOn,
          diff, minCyc, hwsSp, override: oc.level === 8, who: oc.who, occ: oc.occ, sch: oc.sch };
      }
    }
    return { sc, t0, n: nMin, points: POINTS, data, truth, alarms, now: last.now };
  }

  // ======================= what a person can look at, and what it costs =======================
  const SCREENS = [
    { id: 'ahu', label: 'AHU-1 graphic', cost: 1 },
    { id: 'hw', label: 'Hot water plant graphic', cost: 1 },
    { id: 'chw', label: 'Chilled water plant graphic', cost: 1 },
    { id: 'panel', label: 'CH-1 chiller panel (integration points)', cost: 1 },
    { id: 'sched', label: 'Schedule and priority array (AHU-1 occupancy)', cost: 1 },
    { id: 'setup', label: 'Boiler B-1 controller setup', cost: 1 },
  ];
  /** Field readings at "now": walk out with a meter. Each costs 2 steps (you had to go there). */
  const READINGS = [
    { id: 'thermo-duct', label: 'Handheld thermometer in the supply duct', cost: 2, read: (r) => ({ t: r.now.sat, text: 'Supply air (handheld)' }) },
    { id: 'thermo-zone', label: 'Handheld thermometer in Zone 1', cost: 2, read: (r) => ({ t: r.now.tz, text: 'Zone 1 air (handheld)' }) },
    { id: 'thermo-oa', label: 'Handheld thermometer outdoors (shade)', cost: 2, read: (r) => ({ t: r.now.oat, text: 'Outdoor air (handheld)' }) },
    { id: 'stem-htg', label: 'Look at the heating valve stem', cost: 2, read: (r) => ({ pct: 100 * r.now.vH, text: 'Heating valve stem position (by eye, ±10 %)' }) },
    { id: 'stem-clg', label: 'Look at the cooling valve stem', cost: 2, read: (r) => ({ pct: 100 * r.now.vC, text: 'Cooling valve stem position (by eye, ±10 %)' }) },
    { id: 'linkage', label: 'Look at the outdoor air damper blades', cost: 2, read: (r) => ({ pct: 100 * r.now.dmp, text: 'Outdoor air damper blades (by eye, ±10 %)' }) },
    { id: 'rotation', label: 'Check P-1 rotation against the arrow on the casing', cost: 2, read: (r) => ({ say: !r.now.pumpOn ? 'P-1 is off: nothing to see.' : r.now.rev ? 'The motor fan turns AGAINST the arrow on the pump casing.' : 'The motor fan turns the way the casing arrow points.' }) },
    { id: 'gauges', label: 'Put refrigerant gauges on CH-1', cost: 2, read: (r) => ({ say: !r.now.chOn ? 'CH-1 is not running: pressures equalised, nothing to read.' : `Suction ${(r.now.suctKPa).toFixed(0)} kPa gauge, superheat ${r.now.superheat.toFixed(1)} K, subcooling ${r.now.subcool.toFixed(1)} K.`, si: r.now.chOn ? { suct: r.now.suctKPa, sh: r.now.superheat, sc: r.now.subcool } : null }) },
    { id: 'coilface', label: 'Open the AHU-1 access door and look at the coil face', cost: 2, read: (r) => ({ say: r.now.fouled ? 'A grey felt of dust across the fins; light barely shows through.' : 'Light dust; you can see light through the fins.' }) },
    { id: 'burner', label: 'Stand at B-1 for ten minutes and watch the burner', cost: 2, read: (r) => {
      const i = r.n - 1, s0 = r.data[PIDX['PLANT/B-1/STARTS']][Math.max(0, i - 10)], s1 = r.data[PIDX['PLANT/B-1/STARTS']][i];
      return { say: `In ten minutes the burner started ${Math.round(s1 - s0)} time(s).` }; } },
  ];
  /** Score: right answer = 100 minus 4 a step over par, floor 20; wrong = 0. Par = the fewest steps a good tech needs. */
  const PAR = { 'htg-valve-open': 3, 'clg-valve-closed': 3, 'zone-drift': 4, 'zone-flatline': 4, 'oat-open': 2, 'boiler-shortcycle': 3,
    'pump-reverse': 5, 'ch-lowcharge': 5, 'coil-fouled': 4, 'econ-stuck': 4, override: 2 };
  function score(faultId, guessId, steps) {
    const right = faultId === guessId;
    const par = PAR[faultId] || 4;
    return { right, par, steps, score: right ? Math.max(20, 100 - 4 * Math.max(0, steps - par)) : 0 };
  }

  // ======================= debrief: where the clues showed, from the run itself =======================
  function series(r, id) { return r.data[PIDX[id]]; }
  /** Minute windows [from, to] where pred(i) holds for at least minLen minutes. */
  function windows(r, pred, minLen) {
    const out = []; let s = null;
    for (let i = 0; i < r.n; i++) { const ok = pred(i); if (ok && s === null) s = i; if ((!ok || i === r.n - 1) && s !== null) { const e = ok ? i : i - 1; if (e - s + 1 >= (minLen || 1)) out.push([s, e]); s = null; } }
    // one story, one mark: join windows less than 20 minutes apart
    const merged = [];
    for (const w of out) { const p = merged[merged.length - 1]; if (p && w[0] - p[1] < 20) p[1] = w[1]; else merged.push(w.slice()); }
    return merged;
  }
  /** Clue windows from the run; h (the healthy twin) lets a clue say "more than normal". */
  function clues(r, h) {
    const S = (id) => series(r, id), f = r.sc.fault;
    const sat = S('CAMPUS/AHU-1/SA_T'), sp = S('CAMPUS/AHU-1/SA_SP'), mat = S('CAMPUS/AHU-1/MA_T'), rat = S('CAMPUS/AHU-1/RA_T'), oat = S('CAMPUS/WEATHER/OAT');
    const htg = S('CAMPUS/AHU-1/HTG_VLV'), clg = S('CAMPUS/AHU-1/CLG_VLV'), fan = S('CAMPUS/AHU-1/SF_S');
    const chws = S('PLANT/CHW/CHWS_T'), chwr = S('PLANT/CHW/CHWR_T'), zn = S('CAMPUS/ZONE-1/ZN_T');
    const out = [];
    const add = (point, w, text) => { if (w.length) out.push({ point, windows: w, text }); };
    if (f === 'htg-valve-open') {
      add('CAMPUS/AHU-1/HTG_VLV', windows(r, (i) => fan[i] && htg[i] < 1 && r.truth.HTG_POS[i] > 0.5, 15), 'Heating valve commanded shut, yet the coil kept heating.');
      add('CAMPUS/AHU-1/CLG_VLV', windows(r, (i) => fan[i] && clg[i] > 95, 15), 'Cooling valve pinned at 100 %: it is fighting the heating coil.');
      add('PLANT/HW/HWR_T', windows(r, (i) => fan[i] && htg[i] < 1 && S('PLANT/HW/HWR_T')[i] > S('PLANT/HW/HWS_T')[i] - 12 && S('PLANT/HW/HWS_T')[i] - S('PLANT/HW/HWR_T')[i] > 3, 30), 'Hot water still cooling across the loop with the AHU valve "shut".');
    } else if (f === 'clg-valve-closed') {
      add('CAMPUS/AHU-1/CLG_VLV', windows(r, (i) => clg[i] > 95, 20), 'Cooling valve at 100 % for hours.');
      add('PLANT/CHW/CHWR_T', windows(r, (i) => clg[i] > 95 && chwr[i] - chws[i] < 1, 20), 'Chilled water return ≈ supply: no heat picked up at the coil.');
      add('CAMPUS/AHU-1/SA_T', windows(r, (i) => clg[i] > 95 && sat[i] > mat[i], 20), 'Supply air above mixed air with "full cooling": only fan heat.');
    } else if (f === 'zone-drift') {
      add('CAMPUS/AHU-1/RA_T', windows(r, (i) => fan[i] && rat[i] - zn[i] > 1.5, 30), 'Return air pulls away from the zone reading: normally about 0.5 K apart, here more each hour.');
      add('CAMPUS/ZONE-1/ZN_T', windows(r, (i) => fan[i] && rat[i] - zn[i] > 1.5 && Math.abs(zn[i] - S('CAMPUS/ZONE-1/ZN_CLG_SP')[i]) < 0.6, 30), 'The zone reading sits at setpoint while the room (by return air) is warm.');
    } else if (f === 'zone-flatline') {
      add('CAMPUS/ZONE-1/ZN_T', windows(r, (i) => i > 0 && zn[i] === zn[i - 1], 30), 'Zone temperature exactly constant: no noise at all. Real sensors wiggle.');
      add('CAMPUS/AHU-1/RA_T', windows(r, (i) => fan[i] && rat[i] - zn[i] > 2, 30), 'Return air (the real room) far above the frozen zone reading.');
      add('CAMPUS/AHU-1/HTG_VLV', windows(r, (i) => fan[i] && htg[i] > 95 && rat[i] > 24, 30), 'Full heat into a room that is already hot.');
    } else if (f === 'oat-open') {
      add('CAMPUS/WEATHER/OAT', windows(r, (i) => oat[i] === -40, 5), 'Outdoor air −40 exactly: the bottom of the sensor range.');
      add('PLANT/HW/HWS_SP', windows(r, (i) => oat[i] === -40, 5), 'Hot water reset at maximum on a mild day.');
      add('PLANT/CH-1/S', windows(r, (i) => oat[i] === -40 && clg[i] > 50 && !S('PLANT/CH-1/S')[i], 15), 'Chiller locked out (believes it is freezing) while the cooling valve asks for full cooling.');
    } else if (f === 'boiler-shortcycle') {
      const st = S('PLANT/B-1/STARTS');
      add('PLANT/B-1/STARTS', windows(r, (i) => i >= 60 && st[i] - st[i - 60] >= 6, 30), 'Six or more burner starts an hour.');
      add('PLANT/B-1/S', windows(r, (i) => i >= 60 && st[i] - st[i - 60] >= 6, 30), 'Burner status toggling on a short period.');
    } else if (f === 'pump-reverse') {
      const dp = S('PLANT/HW/DP');
      add('PLANT/HW/DP', windows(r, (i) => dp[i] > 0 && dp[i] < 0.7 * BLD.hw.dpKPa, 10), 'Loop differential pressure about 60 % of normal, with the pump "on".');
      add('CAMPUS/AHU-1/HTG_VLV', windows(r, (i) => htg[i] > 95 && sat[i] < sp[i] - 1.5, 10), 'Heating valve at 100 %, supply air still short of setpoint.');
      add('PLANT/HW/HWR_T', windows(r, (i) => htg[i] > 95 && S('PLANT/HW/HWS_T')[i] - S('PLANT/HW/HWR_T')[i] > 15, 10), 'Very wide hot water ΔT: too little water, each kilogram cooled hard.');
    } else if (f === 'ch-lowcharge') {
      const es = S('PLANT/CH-1/EVAP_SAT'), sh = S('PLANT/CH-1/SUPERHEAT');
      add('PLANT/CH-1/SUPERHEAT', windows(r, (i) => sh[i] > 10, 15), 'Superheat far above the usual ~5 K: a starved evaporator.');
      add('PLANT/CH-1/EVAP_SAT', windows(r, (i) => S('PLANT/CH-1/S')[i] && chws[i] - es[i] > 6, 15), 'Wide approach: refrigerant much colder than the leaving water.');
      add('PLANT/CHW/CHWS_T', windows(r, (i) => chws[i] > BLD.chw.spC + 1.5 && sh[i] > 10, 10), 'Chilled water supply rises above setpoint at the peak.');
    } else if (f === 'coil-fouled') {
      const dp = S('CAMPUS/AHU-1/COIL_DP');
      add('CAMPUS/AHU-1/COIL_DP', windows(r, (i) => dp[i] > 1.25 * BLD.ahu.coilDpPa, 10), 'Coil pressure drop well up (twice the clean value at the same airflow; less airflow hides some of it).');
      add('CAMPUS/AHU-1/SA_FLOW', windows(r, (i) => fan[i] && S('CAMPUS/AHU-1/SA_FLOW')[i] < 0.9 * BLD.ahu.flowM3s, 10), 'Airflow down with the fan at the same speed.');
      add('PLANT/CHW/CHWR_T', windows(r, (i) => clg[i] > 95 && chwr[i] - chws[i] < 4 && chws[i] < BLD.chw.spC + 1, 15), 'Valve wide open, small chilled water ΔT, plant at setpoint: the coil is not using the water.');
    } else if (f === 'econ-stuck') {
      const lowOA = (i) => S('CAMPUS/AHU-1/ECON')[i] && S('CAMPUS/AHU-1/OA_DMPR')[i] > 60 && Math.abs(oat[i] - rat[i]) > 4 && (mat[i] - rat[i]) / (oat[i] - rat[i]) < 0.35;
      add('CAMPUS/AHU-1/OA_DMPR', windows(r, lowOA, 15), 'Economizer commands the damper well open...');
      add('CAMPUS/AHU-1/MA_T', windows(r, lowOA, 15), 'Mixed air stays near return: (MA − RA)/(OA − RA) ≈ 20 %, not the 60-100 % commanded.');
      const hk = h ? h.data[PIDX['PLANT/CH-1/KW']] : null;
      add('PLANT/CH-1/KW', windows(r, (i) => oat[i] < 16 && S('PLANT/CH-1/KW')[i] > (hk ? hk[i] : 0) + 5, 15), 'Chiller doing real work in cool weather (more than the healthy unit would).');
    } else if (f === 'override') {
      const occ = S('CAMPUS/AHU-1/OCC');
      add('CAMPUS/AHU-1/OCC', windows(r, (i) => occ[i] === 1 && (Math.floor((r.t0 + i) / 1440) % 7) >= 5, 60), 'Occupied all weekend: the schedule says unoccupied.');
      const hg = h ? h.data[PIDX['PLANT/B-1/GAS']] : null;
      add('PLANT/B-1/GAS', windows(r, (i) => (Math.floor((r.t0 + i) / 1440) % 7) >= 5 && S('PLANT/B-1/GAS')[i] > (hg ? hg[i] : 0) + 10, 60), 'More gas through the weekend than an unoccupied building burns.');
    }
    return out;
  }

  /** Healthy twin: the same days with no fault, for "what normal looks like" in the debrief. */
  const healthy = (sc) => run(Object.assign({}, sc, { fault: null }));

  return { BLD, POINTS, PIDX, LIBRARY, DECOYS, ALL_CHOICES, SCREENS, READINGS, PAR, LEVELS, byId, scenario, run, healthy, clues, score, r134aKPa, days, g };
});
