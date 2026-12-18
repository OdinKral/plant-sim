# Project card: plant-sim

Last checked: 2026-12-18 (polish-1218: help viewer, stamped page heads/footers, VERSION + CHANGELOG; live at https://odinkral.github.io/plant-sim/)

## Run

`./run.sh` serves the repo root on http://127.0.0.1:8797/ (Python's static server), the same layout GitHub Pages would serve: `/` is the landing page, the pages are under `/src/` (campus: /src/campus.html; ground loop: /src/ground.html; electric meters: /src/meters.html, help docs/help/meters.md; boiler: /src/boiler.html; chiller plant: /src/chiller.html; air handlers: /src/ahu.html; weather: /src/weather.html; building loads: /src/buildings.html). Help for any screen: /src/help.html?s=<id> (reads docs/help/<id>.md). Version: `VERSION`, shown in every footer. Tests: `node --test tests/*.test.js`.

## Data & keys

Campus screen (`campus.html`): no storage; state in the URL (?day=heating|cooling|N&hour=&shift=&hold=&limit=). none: no data stores, no keys. Every number is invented; instance values live in `src/config.js`, the old plant page's in `src/sim.js`. Meter screen: no storage; its state is in the URL (?day=&hour=&node=&month=&shave=&type=&len=). Browser localStorage key
`plant-sim-params` holds the last slider settings; `ground-loop-params` the ground-loop page's (`ground.html?reset` ignores it); `chiller-params` and `chiller-ranges` the chiller page's (`chiller.html?reset` ignores them).
Trend page (`trends.html`): localStorage `campus-trends:settings` (units, shown points, interval) and an IndexedDB database `campus-trends`
(the last log, under ~40 MB); both browser-only, cleared by clearing site data. The prefix is `CFG.prefix` at the top of `src/trends-app.js`.
`boiler-params` and `boiler-ranges` hold the boiler page's settings and slider ranges (`boiler.html?reset` ignores them). The
boiler page's instance values (design day, water temperatures, tariff, the B-1..B-3 units) come from `src/config.js`; the method's own
fallbacks and the "typical" unit shapes are the one `DEFAULTS` block at the top of `src/engine/boiler.js`.
Scenarios page: `campus-scenarios-v2` (saved scenarios, config-path diffs; v1 was the old plant-sim keys and is not read), `campus-scenarios-selected`, `campus-scenarios-period`, `campus-scenarios-point`.
Also: `campus-weather-params` (weather.html), `campus-buildings-params` (buildings.html), `campus-shell-collapsed` (side menu); `?reset` ignores the first two. The campus-sim engines (`src/engine/*.js`) take their instance values from `src/config.js`.
Controls page (`controls.html`): localStorage `campus-sim.controls.working.v1` (your unsaved changes, a diff of the `controls` block
of `src/config.js`), `campus-sim.scenarios.v1` (saved scenarios: `[{ name, created, from, diff }]`, diff paths from the config root),
`campus-sim.controls.units`, and `plant-sim.units` (the IP/SI choice Controls and Trend logs share). Browser-only; nothing is written to disk.
Heat pump page (/src/heatpump.html): `heatpump-params` and `heatpump-ranges` (it also reads `ground-loop-params` for the ground-source option; `?reset` ignores them).
Air handlers (`ahu.html`): localStorage `ahu-params` (settings) and `ahu-ranges` (custom slider ends); `ahu.html?reset` ignores both.

## Licences

Our own code; no third-party code bundled or installed. Chiller curve coefficients are published by ASHRAE (90.1-2019 Addendum bd, Appendix J) as simulation inputs and cited at the use. pygfunction (BSD-3) is used only offline to make the test fixture, never shipped. `src/engine/kpi.js` re-implements BOPTEST's KPI definitions (IBPSA, BSD-3-style licence, read at v0.9.0 `kpis/kpi_calculator.py`); no BOPTEST code is copied, credit in the file header. Licence (chosen 2026-12-18): code MIT (`LICENSE`), text/docs/pictures CC BY 4.0 (`LICENSE-CONTENT.md`). Published 2026-12-18 as one clean commit; later changes are normal commits, pushed by the owner. The status badges in `src/img/status/` are graphics from an earlier project of ours (CC BY 4.0 here). The machine drawings (src/machines.js, 2026-12-18) are our own, drawn in code from textbook symbols (CC BY 4.0 as pictures); the earlier project's unit-ventilator cutaway was not used (a different machine and a different, fixed-colour style).
Dashboard ideas credited to Oberlin College's Environmental Dashboard / Lucid in the README.

## Security note

Static files only, bound to 127.0.0.1 locally; published on GitHub Pages (public, static, no forms, no outside requests). No input leaves the browser. No secrets.
