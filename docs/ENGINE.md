# ENGINE.md: the campus-sim contract (v1.0.0, 2026-12-18)

The shapes every engine in the campus sim speaks, so the building, chiller, heat-pump, boiler and campus pieces
can be built in parallel and snapped together. The code version is `src/engine/contract.js` (checkers you can
call in tests); `tests/contract.test.js` shows one pure-function test per interface. Everything that runs on it is
invented: no real site, building, equipment or weather station.

## Units and time

- **SI inside every engine:** °C, kW (heat rates, electric and fuel power), kg/s (water), m³/s (air), m², W/m²·K,
  humidity ratio in kg water / kg dry air, pressure in Pa. **The reader picks IP or SI** (since 2026-12-19, polish r4): the
  shell's switch, kept in localStorage `plant-sim.units`, carried by share links as `?units=`. A screen never writes a unit by
  hand: it passes the engine value and a kind to `src/units.js` (`Units.q('T', c)`, `qq`, `qs`, `v`, `back`, `sym`,
  `slider` for a slider written in IP display units, `rangeKey` for custom ranges), and its SCREENS row in shell.js says
  `units: true`; a row in `tests/units-screens.test.js` checks it. Engine-side conversions stay in `contract.U`.
- **Timestep: one hour.** A year is 8760 hours; hour 0 is Jan 1, 00:00-01:00, a Monday (`dow` 0 = Monday). A
  design day is 24 hours. Engines are pure functions of their inputs for one hour; anything that carries over
  (thermal mass, runtime, lead rotation) is state the caller passes back in.
- Water: cp = 4.186 kJ/kg·K (`CP_WATER`). Air: cp = 1.006 kJ/kg·K, ρ = 1.204 kg/m³ at standard conditions.

## 1. Weather record (one hour)

```
{ hour, month 1-12, day 1-31, hourOfDay 0-23, dow 0-6 (0 = Mon),
  tdb °C, rh 0-1, twb °C (≤ tdb), w kg/kg,
  solar: { N, E, S, W, H } W/m² total on each vertical face and the horizontal,
  wind m/s (optional in the contract; the generator always fills it) }
```
The generator also fills `tdp` (dew point °C), `h` (enthalpy kJ/kg dry air), `p` (Pa), `sunAltDeg` and `cloud` (0-1).
Made by `src/engine/weather.js` (`year(opts)` → 8760 records, `designDay('heating'|'cooling')` → 24).
`checkWeather(r)` returns a list of problems (empty = good).

## 2. Building → hourly loads

A building engine takes a building description, a weather record and its own carried state, and returns one hour:
```
{ hour, heatKW, coolSensKW, coolLatKW, coolKW (= sens + lat),
  hwSupplyC, hwReturnC   (hot water the coils want),
  chwSupplyC, chwReturnC (chilled water the coils want),
  airflowM3s, oaFrac 0-1, tZoneC,
  components: { conduction, solar, people, lights, equipment, infiltration, ventilation, ... } kW }
```
Sign of `components`: + = heat gained by the space, − = lost. Loads are what the **coils must deliver** (ventilation
air treated at the AHU counts). Made by `src/engine/loads.js`; checker `checkBuildingHour(r)`.

## 3. Equipment interface (chiller, heat pump, boiler, ...)

An equipment model is a plain object of pure functions; the unit's size and curves are its `spec`:
```
model = { kind: 'chiller'|'heatpump'|'boiler'|...,
          capacityKW(spec, cond) -> kW available at these conditions,
          simulate(spec, input) -> result }

input  = { mode: 'heat'|'cool', loadKW ≥ 0, enteringWaterC, leavingSetpointC,
           flowKgS (optional: unit picks from its design ΔT), oatC, owbC (optional) }

result = { outputKW, inputKW, fuel: 'elec'|'gas',
           efficiency   (COP for electric units; thermal efficiency 0-1, HHV, for fuel),
           kwPerTon     (chillers; else null),
           leavingWaterC, flowKgS, staging (0 = off, 1.. stages on), unmetKW,
           rejectKW (optional: heat to air, tower or ground), notes: [plain sentences] }
```
Rules the checker (`checkEquipmentResult(input, result)`) enforces: `outputKW + unmetKW = loadKW`; the leaving
temperature agrees with Q = m·cp·ΔT to 1 %; electric COP = output / input; fuel efficiency in (0, 1].
Extra fields a unit may take or give (optional, ignored by the checker): the heat pump (`engine/heatpump.js`) takes
`rh` (outdoor relative humidity 0-1, for frost), `sourceEnteringC` and `sourceFlowKgS` (water-source), and returns
`detail` (refrigerant temperatures, pressure ratio, efficiencies, defrost, speed, cycling) for the page to open up.
Each machine agent writes its model in `src/engine/<kind>.js` (UMD, like `contract.js`) and one test that runs its
results through `checkEquipmentResult`.

## 4. Plants: how equipment combines (the sequencing hook)

```
runPlant(units, input, strategy?)   units = [{ id, model, spec }] in lead-first order
strategy(units, input) -> [loadKW asked of each unit]
```
Default strategy `leadLag`: stage units on in order until the running capacity covers the load, then every running
unit carries the same fraction of its capacity. Units are in **parallel** on a common header: each sees the plant's
entering water; the plant's leaving water is the flow-weighted mix. Returns
`{ outputKW, unmetKW, inputKW: { elec, gas }, leavingWaterC, flowKgS, units: [results], notes }`.
Other strategies (most-efficient-first, heat pumps before boilers by outdoor air, series piping) are new functions
with the same signature; series piping is a strategy that calls `simulate` on unit 2 with unit 1's leaving water.

## 5. Screens: how a new page joins the side menu

Every page includes the shared shell with **one line**, as the first thing in `<body>`:
```html
<script src="shell.js"></script>
```
`src/shell.js` draws the left side menu (collapsible on a wide screen, a drawer behind ☰ on a phone) and loads
`shell.css` itself. The menu is the `SCREENS` list at the top of `shell.js`:
```js
{ id: 'chiller', label: 'Chiller', href: 'chiller.html', built: false, note: 'Step 2: the chiller engine' },
```
To add your screen: make `src/<id>.html` with the one-line include, then in `SCREENS` set `built: true` on your entry
(or add one). While `built` is false the menu links to `soon.html?s=<id>`, a placeholder that shows the note.
The current page is highlighted from its file name.
Since 2026-12-18 (polish) a screen also needs: `help: '<id>'` in its `SCREENS` entry plus `docs/help/<id>.md` (the menu and
the line under the title link to `help.html?s=<id>`), and a row in `PAGES` in `tools/stamp-pages.js`, then
`node tools/stamp-pages.js` (title, description, share tags, favicon, `<noscript>`, the standard footer). `tests/pages.test.js`
fails if either is missing. Put the footer line `<footer class="muted">Made-up data, for learning.</footer>` in the page; the stamp fills it.
Since 2026-12-19 (polish round 2): if the screen saves its settings in localStorage, list those keys in its `SCREENS` entry
(`keys: ['<id>-params', '<id>-ranges']`) and it gets "Copy a link to these settings" for free (`?set=`, written before your
script runs). If it keeps its view in the address bar instead (Campus, Meters, Find the fault), leave `keys` out. Give the page
exactly one `<h1>` (the skip link lands on it), white text only on `var(--fill)`, and no `outline: none` on focus; then run
`tools/ui-audit.js --compare` against the last ledger row (docs/POLISH-LEDGER.md).
Since 2026-12-19 (polish round 3): a table of like rows (buildings, units, zones) gets click-to-sort headers and a header that
stays in view by adding `data-sort="<unique-name>"` to the `<table>` (header row = the last `<thead>` row, or a first row of
`<th>`); the pick survives your redraws. Never on a step-by-step sheet. Uncaught errors already show a line on your screen
(`CampusShell.fault(msg)` shows one yourself). Text on a chart-colour fill uses `var(--on-s1)` / `--on-s2` / `--on-s7`.

## 9. Electric meters (src/engine/meters.js, 2026-12-18)

Meter tree (campus main → plant and buildings → end-use submeters) on hourly electric inputs. Electric inputs come from the
contract: building `components.lights` and `components.equipment`, fans from `airflowM3s`, and equipment `result.inputKW`
where `fuel === 'elec'`; `Engine.meters.fromContract(cfg, buildingHours, plantUnits)` maps them to the leaf ids the tree
uses. Instance values (campus, buildings, tariff, power factors, losses) live in `DEFAULT_CONFIG`; help for humans is
`docs/help/meters.md`. Trend points: `registerTrends(registry, model)` adds `CAMPUS/METERS/<NODE>/KW|KVAR|PF`.
Building blocks for a screen (see `weather.html` / `buildings.html` as worked examples): `src/ui.js` (`UI.controls`
for sliders, checkboxes and selects; `UI.tiles` for numbers that open to show `{ eq: [[label, text]], plain }`, the
show-the-math pattern) and `src/plot.js` (`Plot.line`, `Plot.stack`, `Plot.scatter`, `Plot.psych`, SVG, colours from
style.css). Set `document.body.dataset.ready = '1'` when drawn, for the smoke test. Each screen has a help page for
people in `docs/help/<id>.md`: what it shows, the physics in plain words, three things to try.

## Instance config (one object per campus)

Everything that makes one instance itself lives in **`src/config.js`** (`window.CampusConfig` in the browser,
`require('../config.js')` in Node): the campus name and display units, the made-up town (latitude, elevation), the
weather generator's knobs and the design days, the setpoints and water temperatures every building starts from, the
list of buildings (`{ id, name, type, over }`), the plant's equipment (`{ id, kind, spec }`, step 2 adds these), and the
tariff. Engines take their defaults from it and hold only the method. A page loads it before the engines:
```html
<script src="config.js"></script>
<script src="engine/psychro.js"></script> ... <script src="engine/loads.js"></script>
```
Rules, so the app can later be containerized with several instances (2026-12-18): relative URLs only, no
host or port in any page or script; nothing instance-specific outside `config.js`; until your module reads from it,
keep your defaults in one block at its top. Building ids are upper case because they appear in point names.

## Point names (adopted from campus-trends' `docs/POINTS.md`, 2026-12-18)

`<SCOPE>/<EQUIPMENT>/<POINT>`: upper case, `A-Z 0-9 _ -`, 2 to 6 parts; SCOPE is `CAMPUS` or `PLANT`. Values are
stored in SI, converted to IP on display and CSV export. Examples: `CAMPUS/WEATHER/OAT`, `CAMPUS/ALDER/ZONE_T`,
`PLANT/CH-1/KW_PER_TON`. `contract.checkPointId(id)` checks one. The contract's own records map to points as
`contract.WEATHER_POINTS` (`tdb → CAMPUS/WEATHER/OAT`, `rh → .../RH`, `twb → .../WETBULB`, `tdp → .../DEWPT`,
`w → .../W`, `h → .../ENTH`, `wind → .../WIND`, `solar.H → .../SOLAR_H`) and `contract.BUILDING_POINTS`
(`heatKW → CAMPUS/<ID>/HEAT`, `coolKW → COOL`, `tZoneC → ZONE_T`, `oaFrac → OA_FRAC` (×100: points store percent), ...).
Machines use `PLANT/<unit id>/<POINT>` with the unit ids from `config.equipment`. The full table, the registry and the
recorder are campus-trends' (`src/engine/trends.js`, `docs/POINTS.md`).

## Air handlers (engine/ahu.js, added 2026-12-18)

`Engine.ahu.units()` builds one spec per entry in `config.ahus`; `hour(spec, weather, roomFromLoads(buildingHour, weather))` runs
one hour on top of the building engine's room balance; `day(spec, yearRecords, startHour)` and `designDay(spec, dayRecords)` run 24.
`handoff(result)` is what the plants and meters take: `{ fanElecKW, humidElecKW, chw: { loadKW, flowKgS, supplyC, returnC },
hw: { ... } }` (SI, contract units). The chilled water a unit sends back (`chw.returnC`, `flowKgS`) is the chiller's
`enteringWaterC` and flow once a campus run sums the units; hot water likewise for the boiler or heat pump.

## Machine drawings (src/machines.js, added 2026-12-18, branch feat/machines-1218)

One shared style for every machine picture: the Air handlers drawing's (plain boxes, line pipes, dashes that move with the
flow). `Machines.chiller(plantHour)`, `boiler(plantHour, count)`, `heatpump({ r, inp, mode, source, srcC, oatC, ground })`,
`wellField(GroundSim.run(p), p)` and `campusPlant(hour, campus)` each take the engine's own result and return an SVG string;
`Machines.mount(host, svg, openMath)` puts it on the page and sends clicks on a number to the page's maths. The mapping is
pure and pinned by tests/machines.test.js: `flowDur(flow / design flow)` (1.2 s at design, the AHU pace; no flow, no dashes),
`tempColor(°C)` (one fixed blue→violet→red ramp, 0–82 °C, so the same water looks the same everywhere), `spinDur(speed)`,
`flameScale(firing, onFraction)`, `valveOpen(x)`. A new machine screen adds one drawing function here, a `machine-card` in its
page and one `mount` call in its render; style.css stops every animation under prefers-reduced-motion.

## Checks

`node --test tests/*.test.js`: contract (this file's shapes), psychrometrics against ASHRAE table values, the
building RC model's energy balance, a hand-calculated design load for one box, and a headless smoke of every page.

## 6. Trends: make your outputs trendable with one line each (added 2026-12-18, branch feat/trends-1218)

Every output you want on the trend screen or in a CSV is a **point**: an id like `PLANT/CH-1/KW_PER_TON`, a unit, a description,
and a function that reads it from your hour's result. Naming scheme and the full table: `docs/POINTS.md`. Code: `src/engine/trends.js`.
```js
const t = Engine.trends.shared.forScreen('chiller');      // browser; in Node: require('./trends.js').shared
t.analog('PLANT/CH-1/KW', 'kW', 'chiller 1 electric input', (ctx) => ctx.plant.units[0].inputKW);
t.binary('PLANT/CH-1/RUN', 'chiller 1 running', (ctx) => ctx.plant.units[0].staging > 0);
```
SI values only; the screen and the CSV convert to IP. To let the trend screen run your engine fast, push a source:
`Engine.trends.sources.push({ id, label, points: [ids], maxDays, async run({ startDay, days }, recorder, progress) { for (...) { recorder.sample(hour * 60, ctx); await progress(frac); } } })`.
Time is minutes since 2029-01-01 00:00 (a Monday): contract hour `h` is minute `60 * h`.

## 7. Scenarios (added 2026-12-18; runs on the campus engine since feat/scenarios-campus-1218)

`src/engine/scenarios.js` (+ `scenarios.html`, `scenarios-worker.js`): a scenario is a name plus a diff of config paths
(the same dotted paths as `controls.diff/apply`) and the run option `demandLimitKW`. A run is `controls.apply(config, diff)` ->
`campus.build({ config })` -> `campus.run(campus, recs, { demandLimitKW, warm, cycles })`; KPIs come from the hours it returns.
To expose a new setting add it to `SETTINGS`. Details: `docs/help/scenarios.md`.

### 7a. BOPTEST-style KPIs (added 2026-12-18, branch feat/kpi-1218)

`src/engine/kpi.js`: `kpi.of(campus, hours)` gives BOPTEST's five core KPIs with BOPTEST's names and normalising
(`tdis_tot` K·h/zone, `ener_tot` kWh/m², `cost_tot` $/m², `emis_tot` kgCO₂/m², `pele_tot` kW/m²), plus unmet plant heat
and cooling per m² as context. `kpi.compare(base, test)` scores a run against a baseline (better / worse / same, as words);
`kpi.table(cmp)` gives report rows. The comfort band follows occupancy (`r.occ > 0.05`), not the controller's schedule;
default 21–24 °C occupied, 15–30 °C unoccupied (BOPTEST bestest_hydronic cases). Hourly steps, so peaks are hourly means
(BOPTEST: 15-minute). Unmet plant heat does not feed back into `r.tZoneC`, so `tdis_tot` under-counts a short plant.
`kpi.discomfortOf(hours)` scores one zone's hourly rows `{ tZoneC, occ }` (the Buildings screen's comfort line).
On screens since 2026-12-18 (r2): `scenarios.runOne` returns them as `result.boptest`, the Scenarios screen shows a
"Standard scores" table with the credit, and the CSV carries them. Test: `tests/kpi.test.js`, which also holds the base
campus to under 0.5 K·h/zone (every zone under 1) in a winter week and a summer week, checks every base schedule covers
the hours people are in, and that campus holidays close the buildings.

## 8. Controls: schedules, setpoints, resets, loops (added 2026-12-18, branch feat/controls-1218)
Settings live in the `controls` block of `src/config.js` (week schedules `[startH, endH, 'occ'|'standby']` Mon..Sun, holidays,
setpoints per mode, optimal start, `resets.hw/chw` two-point lines, `resets.dat/static` trim-and-respond, `loops` PI + process).
The method is `src/engine/controls.js` (pure, UMD). A building engine takes them through one option:
```js
L.run(building, recs, { ctl: Engine.controls.loadsHook(CampusConfig.controls) })   // per hour: mode, setpoints, hw/chw supply
```
`hourControl(ctl, id, wx, { tZoneC, tauH })` → `{ mode: 'occ'|'standby'|'unocc'|'warmup', occupied, heatSetC, coolSetC,
hwSupplyC, chwSupplyC, who, level, source }`. Without `opts.ctl` the loads engine is unchanged (type schedules, `config.loads`).
**People follow the type profile, not the schedule** (so a schedule can be wrong, and the comfort KPI sees it). Two links,
2026-12-18: the base schedules are `occ` wherever the profile has people (over 5 %), and `campus.build` copies the campus
holidays onto each building (`b.holidays`, empty when the building `ignoreHolidays`), so `loads` puts nobody in on a holiday.
**Scenario record** (what the controls screen saves, for the scenarios screen): localStorage `campus-sim.scenarios.v1` =
`[{ name, created, from, diff }]`, `diff` a flat map of dotted paths from the config root to new values (arrays whole), e.g.
`{ "controls.setpoints.occHeatC": 20 }`; `controls.apply(config, diff)` rebuilds the edited config, `controls.diff(a, b)` makes one.

## 7. Export CSV on every screen (2026-12-18)

Every screen has the same "Export CSV" button under its title (`Export.screen`, src/export.js) and, where it has a sweep or a second table, an extra
button. A screen's builder is `src/engine/export-<screen>.js` (pure, registers with `Engine.exports`, src/engine/exports.js); the page hands it
what it holds. Rules: ISO `Timestamp` first (a table that is not hourly names its own first column), a `[unit]` in every other header cell, IP as
displayed (`units: 'SI'` for SI), file `<instance>-<screen>[-<part>]-<date>.csv`. The Campus screen also has "Download all (year, hourly)": every
trend point the campus run fills (outdoor air, loads, plants, meters, the electric-meter tree), header cells in the Trend logs format. Tests:
`tests/export-<screen>.test.js` (header, row count, round trip) and `tests/export-smoke.test.js` (clicks every button in headless Chromium; needs
`PLAYWRIGHT=` and `CHROMIUM=`, skips without them).

## 10. Troubleshooting mode (src/engine/faults.js, added 2026-12-19, branch feat/faults-r3-1219)

A separate practice building (one zone, AHU-1, boiler B-1 with pump P-1, air-cooled chiller CH-1) stepped every 20 s, because
faults like short-cycling need minutes and the campus chain is hourly. It borrows the boiler's combustion efficiency and purge
method from engine/boiler.js and the weather year from engine/weather.js. `scenario(seed, level, fault?)` → a replayable challenge
(fault, day, onset, severity); `run(sc)` → minute samples of every point in `POINTS` (what the BAS READS), `truth`, `alarms`
(from readings only) and `now` (for field readings); `healthy(sc)` is the same days without the fault; `clues(r, h)` gives the
minute windows each fault's clue shows in, never shown by the healthy twin; `score(fault, guess, steps)`. `LIBRARY` holds each
fault's physics, symptoms, ticket, tempting wrong guesses, source and simplifications; `DECOYS` are wrong answers to explain.
Screen: src/faults.html + src/faults-app.js; CSV: engine/export-faults.js; tests: tests/faults.test.js; shots: tools/faults-shots.js.
## 11. Thermostat demo: one room, minute steps (2026-12-19, branch feat/thermostat-demo-1219)

`src/engine/thermostat.js` is a side engine, outside the hourly campus contract: one lumped room (C, UA, steady gain), one
cooling unit (`single` on/off, `twostage` 65 %/100 %, `variable` PI 30-100 %), a thermostat with a 1 °F differential, a
one-minute step solved exactly for each step. `run({kind, setpointF})` and `race({kind, setpointsF})` return the room temperature,
capacity and electric kW each minute plus a summary (minute it reaches 72 °F, kWh, lowest °F). It shows "the thermostat placebo":
for on/off equipment a 60 °F setpoint reaches 72 °F at the same minute as a 72 °F setpoint, then overshoots and costs more;
two-stage and variable speed are the honest exceptions (a far setpoint holds full capacity longer), never faster than full.
`tools/thermostat-demo.js OUTDIR` writes the charts (SVG), CSV and summary.json used by the post. Tests: `tests/thermostat.test.js`.
No page yet (a stepping stone). All values invented (`DEFAULTS`).
