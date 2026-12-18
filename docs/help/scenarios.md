# Scenarios: compare settings side by side

Screen: `scenarios.html` (side menu, Campus group). Engine: `src/engine/scenarios.js`. Everything is made up.

## What a scenario is

A name, a note and a **diff**: only the settings that differ from the base. The base is the instance as configured
(`src/config.js`). So a scenario file stays short, and
"what's different" is simply its diff.

## Using the screen

1. Pick a **period**: a winter day, the coldest design day, a winter week, the hottest design day, a summer week, or a
   whole year (all 8,760 hours of the made-up weather, about 10 to 30 seconds per scenario; the scenarios run side by side). Every scenario runs the same
   weather. Runs that are not a whole year start from a warm-up (the 14 days before, or the design day repeated) that is
   not counted.
2. Tick two to four scenarios. The first ticked is the base for the "change" numbers.
3. Read the table. The **What's different** row lists only the changed settings. Every result shows its number and, for
   the others, the change as a number, a percent, and the words "better" or "worse" with an arrow (never colour alone).
   "Better" means lower for cost, carbon, energy, demand and unmet heating or cooling; higher for efficiencies.
   Heat-pump share, shed electricity, peak loads and the weather are shown without a verdict. A number that is itself a
   percent (heat-pump share, boiler efficiency) changes in **points**: 97 % to 10 % is "−88 points", not "−90 %".
   A "–" means the number cannot be given: for example, chiller plant kW/ton needs at least 100 ton-hours of cooling, so a
   winter week (a few hours of trim cooling) shows "–" instead of a misleading figure.
4. **Why** gives one sentence per scenario: its biggest change in the main numbers, whether electricity or gas moved,
   what changed in the settings.
5. **Trend overlay** draws any trend point for each scenario (hourly average, daily for a year) in °F / MBH / tons / kW.
   Lines differ in colour and dash.
6. **Edit** a scenario to change its settings; a changed row is highlighted and has a "reset" button back to the base.
   Temperatures are typed in °F. **Rename**, **Duplicate**, **Delete** work as you expect. The base cannot be edited or
   deleted. "Restore starter scenarios" brings back any starter you deleted.
7. **Standard scores** (under Why) gives the same runs the five core scores of
   [BOPTEST](https://github.com/ibpsa/project1-boptest), the controller test bench of IBPSA Project 1, with its names and
   units, so a scenario reads "X % better than the base" the way a controls paper would say it. See below.
8. **Export comparison CSV** writes the settings that differ, every result with its change, the standard scores, and the
   chosen overlay point over time (CRLF, opens in a spreadsheet).

## Sharing scenarios

**Export JSON** writes every scenario except the base to `campus-scenarios.json`
(`{ format: "campus-scenarios", version: 2, scenarios: [{ id, name, note, diff }] }`). **Import JSON** reads such a file
and adds its scenarios. Unknown settings, out-of-range values and entries without a name are dropped and listed (a
version-1 file, from before the campus engine, keeps nothing: its settings were the old plant sim's); an id that is already
in use gets a fresh one, so nothing is overwritten. Scenarios live in this browser (`localStorage` key
`campus-scenarios-v2`); nothing leaves the machine.

## What a run is

Keys in a diff are **config paths** (`controls.resets.hw.y1`, `tariff.elecPerKWh`, `campus.extra.0.spec.nominalKW`, the same dotted
paths `engine/controls.js` diff/apply and the Controls screen use) plus one run option, `demandLimitKW`. A run applies the
diff to a copy of `src/config.js`, builds the campus (`Engine.campus.build`) and runs it hour by hour over the period
(`Engine.campus.run`). Every number comes from the campus engine: buildings, air handlers, heat pumps on the ground loop,
boilers, chillers, towers, pumps and the meter. Each run's hourly energy balance is checked (the largest residual is under 1 %
and is returned as `maxResidFrac`).

## Starter scenarios

| Name | Diff | What to expect |
|---|---|---|
| Base | none | the instance as it is |
| Hotter hot-water reset | hot water supply +10 K at both ends (140 to 158 °F cold end) | heat pumps top out at their leaving-water limit and drop out; boilers carry the load; some heating goes unmet |
| Stronger chilled water reset | chilled water 14 °C mild end (was 10), 8.5 °C hot (was 6.7) | chillers lift less: a few tenths of a percent on the year |
| Smaller ground-source heat pumps | 285 kW each instead of 570 | boilers trim more heating: more gas, less electricity |
| Demand limiting | meter capped at 700 kW | chillers give up cooling on the hottest hours: shed kWh and unmet cooling rise |

## Results (KPIs)

Energy bill (electricity and gas at the config tariff), carbon, site energy (electricity + gas as kWh), electricity, gas,
peak hourly electric demand, heat pump seasonal COP, boiler seasonal efficiency, heat share from heat pumps, chiller plant
kW per ton, heating and cooling the plant could not supply, electricity shed by demand limiting, peak heating load, peak
cooling load, coldest outdoor air. Demand is the campus meter's hourly average (the meters screen has 15-minute windows
and demand charges; the bill here is energy only).

## Standard scores (BOPTEST core KPIs)

| Plain name | BOPTEST name | Unit | What it adds up |
|---|---|---|---|
| Thermal discomfort | `tdis_tot` | K·h per building | how far each room is below or above the comfort band, hour by hour, summed and divided by the number of buildings |
| Energy use | `ener_tot` | kWh/m² | all site energy (electricity and gas) per square metre of floor |
| Operational cost | `cost_tot` | $/m² | the bill per square metre (BOPTEST uses euros; ours is the made-up tariff) |
| CO₂ emissions | `emis_tot` | kgCO₂/m² | carbon per square metre |
| Peak electricity | `pele_tot` | kW/m² | the highest hour of campus electric demand per square metre |

The comfort band is 21–24 °C (69.8–75.2 °F) when people are in a building and 15–30 °C (59–86 °F) when it is empty. It follows
the **people**, not the schedule, so a scenario cannot make discomfort vanish by calling an hour unoccupied. The base
campus scores 0 K·h in a winter week, a summer week and the whole year (tested). Under the table, the screen names each
building that drifted and by how much. Definitions re-implemented from BOPTEST (`kpis/kpi_calculator.py`, v0.9.0,
BSD-3-style licence); no BOPTEST code is copied. Differences: hourly steps (BOPTEST: 15-minute peaks), and heat the plant
could not supply does not cool the rooms, so watch "heating the plant could not supply" next to discomfort.
Engine: `src/engine/kpi.js`; every run's result carries them as `boptest`.

## Limits

- Equipment sizes: only the two ground-source heat pumps are editable; other units are addressed by position in
  `config.equipment`, which a screen cannot safely edit. Add a setting to `SETTINGS` in `src/engine/scenarios.js` to expose one.
- The campus engine still stands in for pumps, tower fans and the ground-loop water temperature (`adapters` on every result).
- A setting that an engine does not model carries `modeled: false`: it is shown with a tag and has no effect. None are
  flagged today.

## For agents

```js
const S = require('./src/engine/scenarios.js');       // Node; in the browser window.Engine.scenarios
const base = S.baseSettings();
const r = S.runOne(S.apply(base, { 'controls.resets.hw.y1': 70 }), { period: 'week' });   // { kpis, boptest, series, adapters, maxResidFrac }
S.diff(base, full); S.checkDiff(diff); S.importJSON(text); S.exportJSON(list);
S.compare(results, 0); S.comparisonCSV(scenarios, results, base, { pointId });
```

`runAll(scenarios, base, { period, runner })` takes a pluggable runner; the screen sends each run to a Web Worker
(`src/scenarios-worker.js`) and falls back to the main thread. Tests: `tests/scenarios.test.js`.
Screenshots and smoke: `tools/scenarios-shots.js` (header has the command).
