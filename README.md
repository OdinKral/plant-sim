# plant-sim

A made-up college campus you can run in your browser: five buildings, their air handlers, and the heat pumps, boilers and
chillers that heat and cool them, hour by hour over a whole year. Move a setting and watch the energy, the bill and the
comfort change. A paper plate for conversations about campus heating and cooling: not a product, not a design tool.

**Live:** https://odinkral.github.io/plant-sim/ (start with "Start here" on the landing page).
**Version:** see `VERSION` (printed in every page footer) and `CHANGELOG.md`.

## Made-up data

Everything here is invented: the college (Santulana College), its town, its buildings, its machines, its weather and its
utility tariff. Nothing comes from a real site, building, meter or drawing, and no page sends anything anywhere: it all runs
in your browser. Every page footer says so.

One exception, on purpose: `cases/forum-cases.yaml` collects 61 **real**, solved troubleshooting cases from public HVAC
forums and trade articles (short quotes, linked, no names), so the fault puzzles rest on what technicians actually saw.
Method, sources and coverage: `docs/FORUM-CASES.md`.

## Run it locally

```bash
git clone https://github.com/OdinKral/plant-sim.git && cd plant-sim
./run.sh            # serves the repo root at http://127.0.0.1:8797/ (landing page; pages in /src/)  (PLANT_SIM_PORT=xxxx to change)
```

No build and no install: plain HTML and JavaScript with no libraries. Python 3 is only the static file server; any static
server works (`python3 -m http.server`). Tests need Node 20 or newer: `node --test tests/*.test.js`.

## How to cite

> plant-sim: a made-up campus energy simulator (version in `VERSION`). OdinKral, 2026. https://github.com/OdinKral/plant-sim

Please also cite the sources each screen lists for its formulas (Credits below, and the bottom of each screen).

## Licence

Code: MIT (`LICENSE`). Text, docs and pictures: CC BY 4.0 (`LICENSE-CONTENT.md`). Credit "plant-sim by OdinKral" with a link.
The status badges are graphics from an earlier project of ours, under the same CC BY 4.0.

## GitHub Pages

Pages serves this repo's `main` branch from the root. `index.html` is the landing page, every URL is relative so it works
under `/plant-sim/`, and `.nojekyll` makes Pages serve the files as they are (the help viewer `src/help.html?s=<id>` reads
`docs/help/<id>.md` directly). `404.html` catches bad links.
Check it the way Pages will see it: serve the PARENT folder and open `http://127.0.0.1:PORT/plant-sim/`.

**Page heads and footers are stamped, not hand-written.** `tools/stamp-pages.js` writes each page's title, description,
share-card tags, favicon, `<noscript>` line and the standard footer (licence + version from `VERSION`), plus `robots.txt`
and `sitemap.xml`, from one list (`PAGES`). A new page = a row there, then `node tools/stamp-pages.js`;
`tests/pages.test.js` fails if a page is out of date. The share image is `img/og-card.png` (a placeholder until the splash
images land; replace the file, the URL stays). The landing page's picture (`img/splash-landing.webp`, 2026-12-19, an iteration; made with local open models, receipt in
`img/splash-landing.receipt.md`) sits in `<figure data-splash="landing">`; `tests/splash.test.js` checks it (exists, under 200 KB, has alt text).

## Use it

- **Campus** (`campus.html`, top of the side menu, added 2026-12-18): the whole made-up campus hour by hour. A site map
  (buildings, central plant, well field; click any of them to open its own screen at the same hour), a day player and an
  outdoor-air shift or hold, a demand limit; per building the air handler's mode, airflow, coil loads and electric kW; the
  plant's units (which carry the load each hour), loop temperatures and flows, efficiencies; the day's stacks and the year's
  load-against-OAT scatter with load lines and balance point. Every hour shows its energy balance (coil loads = plant output
  + unmet; meter = sum of end uses). The chain is `src/engine/campus.js`: buildings (loads.js, driven by controls.js) →
  air handlers (ahu.js) → water loops → heat pumps, boilers, chillers → meters. The year runs first as a quick estimate,
  then through the full chain in a Web Worker (`src/campus-worker.js`, 10 to 30 s). Tests: `tests/campus.test.js`.
- **Plant simulator** (`index.html`): sliders for the weather pattern, hot-water outdoor reset, heat-pump changeover,
  boiler lockout, zone setpoints, setback, warm-up, occupancy and prices. Tiles show the week's cost, gas, electricity,
  heat-pump share and COP, boiler efficiency, CO₂ and cold occupied hours. "What changed" lists before → after when you
  let go of a slider. Five charts: temperatures, each unit's output, COP vs outdoor air, running cost, room comfort. Hover
  a chart to read one moment.
- **Campus dashboard** (`dashboard.html`): plays the same simulated week like a live feed: gauges, a glowing orb per
  building (compared with its own usual for that hour), a heat-per-square-foot ranking, plain-language sentences and a
  "one small thing" card (what 1 °F cooler would save). It uses whatever you last set on the simulator page.
- **Assumptions** (`assumptions.html`): every formula and number, in plain words.
- **Scenarios** (`scenarios.html`, added 2026-12-18): two to four scenarios (a name plus only the settings that differ) run over
  the same weather and period and compared side by side: what's different, KPIs with deltas, a "why" sentence, an overlay
  trend chart, CSV out, scenarios in and out as JSON. Runs on the campus engine (heating and cooling). Engine `src/engine/scenarios.js`; how-to in `docs/help/scenarios.md`.
  Since 0.3.0 also the five standard scores of [BOPTEST](https://github.com/ibpsa/project1-boptest) (IBPSA Project 1):
  thermal discomfort, energy, cost, CO₂ and peak electricity per m², re-implemented with credit in `src/engine/kpi.js`.
- **Ground loop** (`ground.html`, added 2026-12-18): a made-up vertical well field. Sliders for the grid, depth, spacing,
  U-tube size (HDPE SDR-11 3/4", 1", 1-1/4"), single or double U, where the pipes sit, grout and soil, ground temperature,
  water or propylene glycol, flow per bore, heating/cooling loads and hours, pumping. Every tile opens to show its
  formula, the numbers plugged in and one plain sentence; a calculation sheet runs the whole chain (fluid → Re → Nu → h →
  R_b → R_b* → ground g-function → wall and water temperatures → Δp → pump power). "Is there a best flow?" sweeps flow per
  bore (laminar band shaded, the knee, the lowest heat-pump-plus-pump power) and compares with the 2.25–3 gpm/ton rule.
  Pictures: the bore cross-section to scale, water temperature down and up the bore, the field from above, the ground's
  g-function, and up to 30 years of drift. Physics engine: `src/ground-sim.js` (browser and Node, no dependencies).
- **Electric meters** (`meters.html`, added 2026-12-18): the campus main meter, building meters and submeters by end use
  with live kW, a day stacked by end use, the 15-minute demand window (fixed or rolling) and what shedding X kW would save,
  the monthly bill from a made-up tariff with its arithmetic (energy on/off-peak, demand, ratchet, power-factor adjustment),
  load duration curve, hour-by-day heat map, buildings compared per ft². Engine: `src/engine/meters.js`; every
  instance-specific value comes from `src/config.js` (campus name, buildings, a `meters` key) over `DEFAULT_CONFIG`. Plain-words help: `docs/help/meters.md`.

- **Trend logs** (`trends.html`, added 2026-12-18): a building-automation-style trend screen over the simulated campus. Log a
  run fast (a weather year hourly, or the heating plant + four buildings at 5-minute steps for up to 120 days), pick points from
  a tree or search (up to eight; two y-axes, on/off points as lanes under the chart), zoom and pan, read a cursor value, and
  **Export CSV** (ISO timestamps, one column per point, unit in each header cell, SI or IP, 1/5/15/30-minute, hourly or daily
  roll-ups by average, min, max, last or first). Outdoor air (dry bulb, humidity, wet bulb, dew point, enthalpy) is one click.
  Engine: `src/engine/trends.js` (pure, browser and Node); naming scheme and one-line registration for other screens in
  `docs/POINTS.md`; the reusable "Export CSV" button is `src/export.js`. Help for people: `docs/help/trends.md`.
- **Why** (`why.html`, added 2026-12-19): six lessons from the HVAC books, each a plain-words "why" and a chart to play with:
  pumps vs the cube law, pump/motor/drive efficiency, the condensing knee, radiators vs radiant floors on the reset line, an
  energy signature (monthly energy vs degree-days, with waste and base temperature to move), and the tower-fan vs chiller
  trade-off for condenser water. Each is pinned to its cited book number in `tests/why.test.js`; books are cited by title
  and page only. Engines: `src/engine/pump.js` (new; the campus distribution pumps now use it), `src/engine/signature.js`
  (new), `boiler.js` EMITTERS/emitterReset, `chiller.js` cwOptimum. Help: `docs/help/why.md`. Shots: `tools/why-shots.js OUTDIR`.
- **Find the fault** (`faults.html`, added 2026-12-19): troubleshooting practice. A small made-up building (one zone, AHU-1,
  boiler B-1 + pump P-1, air-cooled chiller CH-1, 20-second steps) runs a day or two with one hidden fault from a library of 11.
  Read the work order and alarms (free), open equipment screens and trend points (1 step each), walk out for field readings
  (2 steps), then make the call. Score = right fault and few steps; the debrief replays the trend with the clues shaded
  against a healthy twin of the same days and explains the usual wrong guesses. `?seed=&level=&fault=` replays a challenge, so
  a link can be shared. Engine `src/engine/faults.js`; every fault cites its symptom source and says what is simplified
  (`docs/help/faults.md`).
- **Boiler** (`boiler.html`, added 2026-12-18): N identical "typical" hot-water boilers, condensing or not, on the shared
  engine contract. Sliders for boiler size, turndown, flue O₂ at full and low fire, flue approach, jacket loss, cycling
  water and differential, piping (primary/secondary or variable primary), staging (few at high fire or many at low fire),
  two- or three-way valves, radiator design temperatures and exponent, the reset schedule, a made-up climate and the gas
  price. Tiles open to their formula; charts: efficiency vs water into the boiler at four firing rates, dew point vs
  excess air, where the fuel goes, a day hour by hour, and the season under four reset schedules (bin method).
  Engine: `src/engine/boiler.js` (pure functions, the `Equipment` interface of docs/ENGINE.md, plus reset, emitters,
  decoupler and staging). Help for people: `docs/help/boiler.md`.
- **Chiller plant** (`chiller.html`, added 2026-12-18): 1-6 identical chillers (water-cooled centrifugal or screw, or
  air-cooled) on ASHRAE 90.1-2019 Appendix J curves, Merkel cooling towers with condenser-water reset, primary/secondary or
  variable-primary pumping, staging on load, flow or lowest plant kW, and a waterside economizer. Tiles open their maths;
  charts show kW/ton vs part load, the lift picture against Carnot, the plant power split vs load and wet bulb, tower fan
  speed, low-ΔT syndrome and pump affinity. Engine: `src/engine/chiller.js` (contract model + plant). Help: `docs/help/chiller.md`.

- **Side menu** (added 2026-12-18): every page includes `shell.js` (one line) and gets the same left menu; on a phone it
  is a drawer behind ☰. Screens not built yet open `soon.html`. How a screen joins: docs/ENGINE.md, "Screens".
- **Weather** (`weather.html`, 2026-12-18): a made-up town's year hour by hour: dry bulb, RH, wet bulb, dew point,
  humidity ratio, enthalpy, sun, wind; day/week/month/year views, a psychrometric chart with the hour marked, degree-days
  and the design days. Help: docs/help/weather.md.
- **Buildings** (`buildings.html`, 2026-12-18): the campus buildings' hourly heating and cooling loads (sensible and
  latent) split by component, design-day peaks with the hand calculation, balance point, load line, outdoor air per
  ASHRAE 62.1. Help: docs/help/buildings.md.
- **Heat pump** (`heatpump.html`, 2026-12-18): a made-up air-to-water or water-to-water heat pump (on the ground loop's
  field, or fixed source water), heating or cooling. Carnot at the water temperatures vs at the refrigerant temperatures vs
  the real COP, refrigerant temperatures and pressure ratio, compressor capacity and power from displacement, flash gas,
  the AHRI frost band, inverter part load and cycling, the balance point against a building load line with outdoor
  reset, one cold day hour by hour, heat recovery. Engine: `src/engine/heatpump.js` (equipment contract). Help: docs/help/heatpump.md.
- **Engine contract** (docs/ENGINE.md, `src/engine/contract.js`): units, the weather record, a building's hourly result,
  the equipment interface and plant sequencing that the chiller, heat-pump and boiler screens build on. Instance values
  (campus, town, buildings, tariff) live in one file, `src/config.js`.

- **Controls** (`controls.html`, added 2026-12-18): the operator's view of the campus. Week schedules you drag (occupied,
  standby, unoccupied), campus holidays and per-building exceptions, setpoints per mode with a dead band, a 16-level priority
  array (operator override at 8 beats the schedule at 16; who is in control), optimal start (first-order recovery, learned
  time constant), hot and chilled water resets as two-point lines with draggable ends, trim and respond for discharge air and
  duct static (Guideline 36 style, typical values), and a PI tuning playground (step response: stable or hunting; SIMC gains).
  "What this changes" re-runs a week of one building before/after. Changes save as a scenario (a diff of `src/config.js`)
  or as a controls block to paste into `src/config.js`. Engine: `src/engine/controls.js`; settings: the `controls` block of
  `src/config.js`; `engine/loads.js` takes them through `opts.ctl`. Help for people: `docs/help/controls.md`.

Things worth trying: raise "Heat pumps off below" and watch cost fall but CO₂ rise (at $1.20/therm and $0.16/kWh, gas is
cheaper per unit of heat than a COP-2.3 heat pump); drop the cold-end supply temperature and watch the boilers condense
better but the library get cold; push the warm-up earlier and watch the cold hours vanish.

- **Air handlers** (`ahu.html`, added 2026-12-18): one made-up air handler per building (VAV with reheat, a 100 % outdoor-air
  lab unit with heat recovery, a constant-volume gym unit). Pick a unit, a design day or any day of the weather year, and an hour:
  a schematic with live values, the air's path on a psychrometric chart, the fan curve against the duct curve, outdoor air and
  economizer state over the day, coil loads and water flows (what the chilled- and hot-water plants and the meters see), and each
  VAV box. Every number opens its maths. Sliders (editable ends): supply air reset, economizer, energy recovery, static pressure
  reset, box minimums, chilled water, coil depth. Engine: `src/engine/ahu.js`; units listed in `src/config.js` (`ahus`);
  help: `docs/help/ahu.md`.

## ISA-lite

- **Goal:** the smallest real thing that makes someone say "oh, try moving that slider": a fictional campus plant
  (2 air-to-water heat pumps + 2 condensing boilers in series on one loop, 4 buildings) simulated for a week in
  milliseconds, with honest, documented physics and units.
- **Out of scope:** (for the first plant page; cooling, chillers, pumps and fans arrived with the campus step, 2026-12-18) domestic hot water, part-load cycling losses, real weather
  files, any real site's data, points or drawings, a server, accounts, hosting.
- **The wall:** everything is invented (Santulana College, named in `src/config.js`; its buildings, sizes, schedules, weather). Nothing was copied
  from any real site's data, drawings or documents.
- **Checks:** heat is conserved on both sides (plant output = coil heat ± loop storage; coil heat + gains = losses ±
  building storage) for all four weather presets; a headless smoke test loads both pages.
- **Ground loop checks (2026-12-18):** `tests/ground.test.js` checks erf/E1 and water properties against tables, Gnielinski
  against a hand calculation, and the pipe film, friction, R_b, R_b*, finite line source and field g-functions against
  **pygfunction 2.3.0** (frozen in `tests/fixtures/pyg-reference.json`, made by `tools/pyg_reference.py` in a throwaway
  venv; pygfunction is a reference only, never loaded by the page). Also: the two-leg solution conserves energy, R_b*
  equals Hellström's η·coth η, balanced loads do not drift.
- **Boiler checks (2026-12-18):** `tests/boiler.test.js`: IAPWS-IF97 Region 4 against its verification tables 35/36;
  methane stoichiometry (CO₂ max 11.7 %, 3 % O₂ ≈ 15 % excess air, HHV − LHV = 2 h_fg); the Purdue ME 418 methane furnace
  example (efficiency vs exhaust 100–200 °F within ±0.75 pt, dew point vs excess air); rated point (80 °F in / 180 °F out,
  DOE / AHRI 1500) in the mid-90s; CO₂ within 2 % of EPA's 53.06 kg/MMBtu; every result passes the contract checker;
  fuel in = heat out + losses to 1e-6; decoupler mixing, staging and valve behaviour.

- **Outcome 2026-12-18 (pages-ready):** "hosting" moved from out of scope to prepared, not published: landing page, footers,
  every page checked headless under `/plant-sim/` (0 errors), never-list scrub clean in the tree, licence left as a proposal.
  Remains: the owner's yes, a licence pick, and whether to publish the history or one clean commit (older commits still name
  local paths and other repo names). Lesson: tool headers with real paths leak; use placeholders from the start.

- **Outcome 2026-12-18 (campus integration):** ten branches merged on `integrate/campus-1218` (not main); the Campus screen
  runs the whole chain with only pumps, towers and ground temperature standing in; the energy balance closes to ~1e-14 % every
  hour of a design day and a year (`tests/campus.test.js`); 171 tests; all 17 pages clean under `/plant-sim/`. Lesson: a
  module that is fine alone (an AHU state with wet bulb on every call) can dominate a campus year; profile at the seam.

- **Outcome 2026-12-18 (polish, 0.2.0):** published, then polished. Achieved: a newcomer path (landing tour, help on every
  screen), the first model labelled, no sideways scroll on phones, AA link contrast, stamped page heads and footers
  (`tools/stamp-pages.js`, checked by `tests/pages.test.js`), and 202 of 203 tests passing (1 skipped). Remains: a site-wide units
  switch, an automated accessibility audit, and a larger campus map on phones. Lessons: a help file nobody can open is no help at all,
  so link it from the screen; a true number can still mislead (kW/ton over a few ton-hours), so rate only above a floor.
  Did an earlier lesson recur? Partly: the "tool headers with real paths" lesson held (scrub clean), but help paths written as
  plain text were the same kind of slip: pointing at a file instead of linking it.
- **Outcome 2026-12-19 (forum cases):** 61 real, solved cases from public forums and trade articles (`cases/forum-cases.yaml`,
  `docs/FORUM-CASES.md`), every quote re-read against its page, plus ten proposed Find the fault puzzles (not built). Remains:
  boilers, VAV and hydronics at 7 cases; no solved tower, flow-switch or parallel fan-box case; most cases single-source.
  Lesson: research agents read forum replies through summarisers, so the quote check must re-read the raw page (defuddle
  shows only a HeatingHelp thread's first post); that check now lives in `tools/forum-cases.py --verify`.

- **Outcome 2026-12-19 (physics round 3):** the Why screen's six lessons, each pinned to its cited book number
  (`tests/why.test.js`, 15 tests); campus distribution pumps on a system curve (year pump energy −5.9 %, balance still ~1e-16);
  242 of 243 tests pass (1 skipped). Remains: emitter choice as a campus/controls setting, a landing card for Why, a published
  VSD chiller curve set for lesson 6. Lessons: a sweep that lets the plant restage shows the staging jump, not the trade-off, so
  hold staging fixed when teaching one variable; and a published curve set can be nearly flat in the input you want to teach
  (90.1 Path A vs condenser water), so read what it says before writing the lesson. Earlier lesson recurred? No: help is linked
  from the menu, and paths in tool headers stay placeholders.
- **Outcome 2026-12-19 (release 0.4.0):** physics round 3, Find the fault (with the windup test and boiler C_D), the painted
  landing, the thermostat demo engine and the forum cases on one release; landing cards for Why and Find the fault. 272 of 273
  tests pass (1 skipped). Lessons: two branches that each add one menu row can merge cleanly and still split a menu group in
  two, so look at the menu after a merge, not only the diff; and a receipt can carry a local folder path just like a tool
  header, so the scrub reads receipts too. Earlier lesson recurred? Yes, the local-path one, caught by the publish scrub.
- **Outcome 2026-12-19 (polish round 2):** the polish checks became scripts (`tools/ui-audit.js` scoreboard,
  `tools/flows-check.js`, `tools/publish-scrub.py`) and a ledger (`docs/POLISH-LEDGER.md`). Measured on the 0.4.0 tip, then fixed:
  hidden phone-menu links were 20 invisible Tab stops on every page, typed slider ends and a date field had no focus ring,
  white-on-blue buttons were under AA. Added a skip link, reduced motion everywhere, and "Copy a link to these settings" on eight
  screens. Remains: a site-wide units switch, one table helper (sticky header, sort), loading and error states (ranked in the
  ledger). Lessons: hand checks vanish with the scratchpad that ran them, so a round's checks must land as scripts; and a menu
  hidden with a transform is still in the Tab order, so hide it for real (`visibility`). Earlier lesson recurred? Yes: round 1's
  "0 a11y misses" was true for what it checked by hand, and the script found 450 it never looked for.
- **Outcome 2026-12-19 (polish round 3):** one table helper (sort + sticky header on 7 tables, `data-sort`), one fault line for
  uncaught errors, print keeps the number tiles, AA text in the Campus and Ground drawings. The audit grew SVG-text and print
  checks and a ready-time measurement; the before/after sheet is a script. Remains: the site-wide units switch (deferred: it
  touches every screen's strings and wants its own round), loading states, a glossary. Lessons: a fixed 15 s ready timeout
  turned machine load into "errors" twice, so ready time is now measured, not judged; and a print sheet that hid `button`
  hid every number, because the numbers are buttons. Earlier lesson recurred? Yes: the new checks found 17 misses that
  round 2's "21/21 clean" could not see, the same shape as round 1's "0".
- **Outcome 2026-12-19 (polish round 4):** the site-wide units switch, done whole: `src/units.js` (one module, by kind), the
  IP/SI switch on 11 screens (remembered, shared with Controls' and Trend logs' own buttons, carried by share links), and
  every machine and campus screen moved onto it with a test row each (`tests/units-screens.test.js`, which also fails if a
  `units: true` screen has no row). Remains: Why, Find the fault and the first model (round 5's #1), loading states, a
  glossary. Lessons: a unit kind must say which ENGINE unit it takes (helpers caught W passed where kW was meant, and params
  stored in tons and gpm, not SI); and rewriting HTML to prepend a note silently dropped a button's click. Earlier lesson
  recurred? Yes, the round-2 one: a check by hand (does Plant's share button copy?) found a bug no script looked for; it is
  flows-check flow 7 now.
- **Outcome 2026-12-19 (polish round 5):** the units switch now reaches every screen with numbers (Why, Find the fault, Plant,
  Dashboard; a `mass` and a `tonne` kind), and long runs say "working on it" through one shell helper,
  `CampusShell.busy` (aria-busy, one status line, a seconds clock; Campus year and Download all, Scenarios, Trend logs).
  Remains: a glossary, axe-core as a second opinion, canvas chart text, the fixed °F prose in why.html and the engine's
  fault texts. Lessons: an IP-stored model (the first model) can join the switch by converting at the edge, so saved
  settings and share links keep working; a busy line must not dim what it covers (dimmed numbers fail AA). Earlier lesson
  recurred? Partly: round 4's "a row per screen" test caught the half-finished state (a screen flagged with no row yet)
  while helpers worked in parallel, which is what it is for.
- **Outcome 2026-12-19 (polish round 6):** one glossary from one source each (docs/help/glossary.md for abbreviations and words,
  src/units.js NAMES for units), stamped to src/glossary.js; the shell marks each term's first use as `<abbr>` on every
  screen, with a tap tip on touch screens and Help → Glossary. The last fixed units joined the switch: Campus CO₂, the Find
  the fault gauges reading, and why.html's prose numbers (`Units.prose`). Remains: keyboard reach for the glossary meanings,
  axe-core, canvas chart text, in-place units for the reloading screens. Lessons: marking text at run time can break a screen
  that writes `el.firstChild.textContent`, so the marker never splits such a node and tools/glossary-check.js proves every page
  reads the same with and without it. Earlier lesson recurred? Yes, round 3's: a blocked file in the check set off the fault
  line, so the first "with vs without" comparison failed on every page until the check served an empty glossary instead.
- **Outcome 2026-12-19 (polish round 7):** axe-core (pinned 4.14.1, a dev tool outside the repo) now cross-checks ui-audit
  through `tools/axe-check.js`. It found 413 problems on 18 of 21 pages that ui-audit scored clean, and they are now 0 on 21/21:
  - one main landmark per page, with each screen's own note inside it;
  - skip links whose href resolves;
  - "off" rows and controls in grey ink instead of opacity (they were near 2:1);
  - 24 px tree and lesson targets;
  - no empty table headers;
  - the campus map named by its own text.
  The glossary is now reachable from the keyboard ("Terms on this screen", one Tab stop), and sideways-scrolling boxes on a
  phone get a Tab stop. Remains: canvas chart text, in-place units, the glossary's plain words on screens. Lesson: a home-made
  audit sees only what we thought to count (here opacity and landmarks), so a second, independent tool gets the same ratchet.
  Earlier lesson recurred? Round 3's "21/21 clean was blind": the same blindness, found by a different method this time.

## Test

```bash
node --test tests/*.test.js
```

The smoke test needs a Chromium: it finds Playwright's cached headless shell, or `chromium` on PATH, or `CHROMIUM=/path`.

## Screenshots and video

`tools/record.js` drives the page with Playwright (not a dependency here: `PLAYWRIGHT=` points at an existing install,
see the header of the file). The 2026-12-17 set is in the shots folder you pass.
`tools/trends-shots.js` drives the trend screen (screenshots + a real CSV download); `tools/ground-shots.js` takes the ground-loop page's views the same way; the 2026-12-18 set is in the shots folder you pass.
`tools/meters-shots.js` does the meter screen (one picture per section, light or dark; 2026-12-18 set in the shots folder you pass).
`tools/boiler-shots.js OUTDIR` serves `src/` itself on a free port and shoots the boiler page; the 2026-12-18 set is in the shots folder you pass.
`tools/heatpump-shots.js` serves `src/` on a random port and shoots the heat-pump screen's views (air, hot water, ground source, cooling); the 2026-12-18 set is in the shots folder you pass.
`tools/campus-shots.js` serves `src/` on its own random port and shoots the Weather and Buildings screens, the side menu and the phone drawer, failing on any page error; the 2026-12-18 set is in the shots folder you pass.
`tools/campus-screen-shots.js` shoots the Campus screen after its full-chain year lands (design days, a demand limit, a colder day, phone width); `tools/pages-check.js` loads every screen under `/plant-sim/` and fails on any error. The 2026-12-18 set is in the shots folder you pass.
`tools/controls-shots.js` drives the controls screen with real drags and clicks and checks each gesture (set in the shots folder you pass).
`tools/faults-shots.js OUTDIR [--video]` plays one challenge (economizer stuck, seed 2026) like a tech would, a wrong call on a phone, and the windup and cycling "why" panels; 10 checks, fails on any page error; the 2026-12-19 set and a 40 s recording are in the shots folder you pass.

## How it breaks

- Campus (`campus.js`): tower fans, condenser pumps and the ground loop's water temperature are still small named formulas (no
  module yet); the hot- and chilled-water pumps ride a system curve (`engine/pump.js`, 2026-12-19) sized to the design-day
  peaks, so an hour whose coil load beats the design peak runs the pump past its design point; heat pumps and boilers sit in parallel on one header, so a heat pump's leaving water (about 130 °F at most) can sit
  under the wanted supply while the boilers add the rest of the heat; the heating load line is fit over every heating hour,
  summer reheat included.
- The heat pumps use the campus-sim engine (engine/heatpump.js): typical textbook shapes, not a manufacturer's table; inside generic published ranges at A7/W35, A7/W55 and A-7/W35, about 10 % low at A-7/W55.
- Rooms are single lumps: no solar gain, no zoning inside a building.
- Ground loop: R_b uses the line-source (order-0 multipole) formulas: within 5 % of the full multipole for a single U,
  up to 14 % high for a double U in poor grout. The borehole wall is one temperature top to bottom; no groundwater flow;
  glycol properties are our fits (viscosity ±15 %). The page's "How sure is this?" table lists every model.
- Boiler: gas is pure methane; the flue's approach above the inlet water rises linearly from min to full fire (a typical
  shape, not a product's); jacket, purge and cycling constants are typical; identical boilers; boiler pumps at a fixed
  design flow (no pump curves); the campus load depends on outdoor air only. The plant's first boiler table (`src/sim.js`
  `boilerEff`) is still what the Plant page uses; the campus step will switch it to `src/engine/boiler.js`.
- Settings carry from the simulator page to the dashboard through the browser's localStorage; a private window starts fresh.

## Credits

- Psychrometrics (`src/engine/psychro.js`): ASHRAE Handbook—Fundamentals ch. 1; the code is reused from our own
  hvac-toolbox (`tools/dehum.html`). Building loads: ISO 13790 / 52016 simple hourly method, ASHRAE Fundamentals ch. 18,
  ASHRAE 62.1 outdoor-air rates. Full list on the Weather and Buildings pages.

- Ground loop: formulas from Incropera et al., Gnielinski (2013), Swamee & Jain (1976), Hellström (1991), Claesson &
  Hellström (2011), Zeng et al. (2003), Claesson & Javed (2011), Eskilson (1987), Kavanaugh & Rafferty (2014); full list
  on the page. Checked against pygfunction (Massimo Cimmino, BSD-3), which is not bundled.
- Pipe friction follows the approach of our earlier hvac-flow-sim (Darcy-Weisbach with Swamee-Jain); written fresh here.

- The dashboard view takes its ideas (building orbs that glow by use compared with typical, gauges that feel live,
  building comparisons, plain-language messages, a community framing) from **Oberlin College's Environmental Dashboard**
  and the building orbs developed there with **Lucid** (see https://www.oberlin.edu/news/environmental-engagement-goes-community-wide
  and https://www.oberlin.edu/news/lucid-visual). Our own design and code; none of their art, logos or layout.
- Landing picture: generated by us with local open-weight models (Z-Image-Turbo, FLUX.2 klein; Apache-2.0), CC BY 4.0 here; prompts and steps in `img/splash-landing.receipt.md`.
- Chart colours: the validated default categorical palette of the dataviz skill.
- Antecedent in our own work: an earlier strategy simulator of ours (a Python plant model with a similar COP and condensing
  approach); this repo was written fresh.
