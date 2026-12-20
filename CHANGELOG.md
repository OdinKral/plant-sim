# Changelog

All data in plant-sim is made up. Versions are in `VERSION` and printed in every page footer.

## 0.4.1, 2026-12-20: easier to read and reach, and units that follow the switch

Rounds 4 to 7 of the polish, newest first. Nothing about the model changed; every number is the same.

### Round 7: accessibility and the glossary from the keyboard

- **Glossary from the keyboard**: under each screen's help line, "Terms on this screen" opens a list of the marked words and
  what they mean. It is one Tab stop, and it works with a screen reader.
- **Easier to read and to reach**:
  - Units that are off (Campus) and controls that do not apply in the current mode (Heat pump, Chiller plant) are now grey,
    not faded. Faded text was too pale to read.
  - The tree headings on Controls and Trend logs, and the lesson links on Why, are larger tap targets.
  - On a phone, a wide table that scrolls sideways can be reached with Tab and scrolled with the arrow keys.
- **Screen readers**: every page has one main region and one site footer. The skip link works on every page. The campus map
  reads each building's three lines. Two table columns that had no heading now have one.

### Round 6: a glossary (2026-12-19)

- **A glossary**: the short words of heating and cooling (COP, MBH, AHU, VAV, EWT, IPLV …) are underlined with dots where a
  screen first uses them. Hover to read what one means, or tap it on a phone. The whole list, with plain-words terms (lift,
  approach, economizer …) and every unit the site shows, is under Help → Glossary.
- **The last fixed units follow the switch**: the Campus CO₂ tiles (kg and tonnes, or lb and short tons), the refrigerant
  gauges reading in Find the fault, and the temperatures in the Why lessons' text. CO₂ in IP now says "short tons" on
  every screen, so it is never mistaken for tons of cooling.

### Round 5: units on the last screens (2026-12-19)

- **The Units switch reaches the last screens**: Why (six lessons), Find the fault, and the first model (Plant, Dashboard).
  Find the fault redraws in place, so an open challenge, its steps and its debrief survive a switch. CO₂ now reads in
  tonnes or short tons, and there is a mass kind (kg or lb).
- **"Working on it" looks the same everywhere**: the Campus full-chain year, Campus "Download all", Scenarios runs and
  Trend-log runs show one status line that counts the seconds after two, and mark what is being remade as busy for screen
  readers. The line stops moving if you ask for reduced motion, and it does not print.

### Round 4: the Units switch (2026-12-19)

- **IP or SI, everywhere**: a Units switch under every machine and campus screen's title (Boiler, Chiller plant, Heat pump,
  Ground loop, Air handlers, Buildings, Weather, Campus, Electric meters, Controls, Trend logs). Tiles, sliders (their ends and
  steps too), calculation sheets, tables, sentences, charts, the psychrometric chart and the machine drawings all follow it.
  The pick is remembered, it is the same pick as Controls' and Trend logs' own buttons, and "Copy a link to these settings"
  carries it (`?units=SI`). Your settings are kept when you switch. Billing and mass units (therms, $, lb of CO₂) and the
  wording of rating standards (AHRI 80 °F in) stay as they are.
- On the Plant screen, "Copy a link to these settings" works again (its click was lost when the first-model note was added).

## 0.4.0, 2026-12-19: why things happen, and finding what broke

Polish round 3:

- **Sortable tables**: click (or Enter on) a header to sort Campus buildings and plant units, Meters buildings, Air-handler zones,
  the Boiler season table, Trend-log statistics and Find-the-fault alarms; again to reverse. The header row stays in view while
  you scroll the page. Calculation sheets keep their step order.
- **When something breaks, the screen says so**: one line under the title instead of a half-drawn screen and silence.
- **Printing** keeps the number tiles (they were hidden on eight screens) and the table headers.
- **Contrast in drawings**: the Campus plant chips (B-1, B-2 were 2.6:1) and the Ground loop's in/out labels now pass AA.
- `tools/ui-audit.js` also counts SVG text contrast and a print pass, and records how long each page took to draw;
  `tools/flows-check.js` walks a sort and a fault; `tools/polish-sheet.js` makes the before/after sheet.

Polish round 2:

- **Copy a link to these settings** on the eight screens that keep their sliders in the browser (air handlers, boiler,
  buildings, chiller plant, ground loop, heat pump, weather, the first model): the link opens the screen as you left it.
  Only that screen's own settings are read from a link, and only numbers, true/false and short plain words.
- **Keyboard**: the first Tab on every screen offers "Skip to the screen"; on a phone the closed menu is no longer 20 hidden
  Tab stops, opening it moves focus in and Escape hands it back to ☰ (which now says whether the menu is open).
  Typed slider ends keep the focus ring.
- **Contrast**: white text now sits on one darker blue (`--fill`, 5.9:1) in both themes: Controls' "Run before / after" and
  occupied blocks, Trend logs' "Run and log", the landing's "Open the campus" and step numbers, Export on hover. The
  "Mechanical cooling" badge uses the link blue.
- **Less motion** when the system asks for it: transitions and animations stop everywhere, not only in the machine drawings.
- `tools/ui-audit.js` (the polish scoreboard: errors, sideways scroll, a11y and contrast misses on every page at three sizes)
  and `tools/flows-check.js` (skip link, phone menu, shared link); the ratchet lives in `docs/POLISH-LEDGER.md`.

New screens and engines:

- **Landing picture**: a painted cutaway of the made-up quad (buildings above, a row of ground-loop wells below) replaces the line drawing
  in the landing page's picture slot. An iteration; a better round is planned. Receipt: `img/splash-landing.receipt.md`.
- **Landing cards** for the two new screens: **Why (six lessons)** and **Find the fault**.
- **Thermostat demo engine** ("the thermostat placebo"): one made-up room and cooling unit, minute by minute, in
  `src/engine/thermostat.js`. For an on/off unit, a 60 °F setpoint reaches 72 °F at the same minute as a 72 °F setpoint, then
  overshoots and uses more electricity; two-stage and variable-speed units are the honest exceptions. `tools/thermostat-demo.js
  OUTDIR` writes charts (SVG), CSV and a summary. Tests in `tests/thermostat.test.js`. No screen yet.
- **Forum cases** (`cases/forum-cases.yaml`, `docs/FORUM-CASES.md`): 61 solved troubleshooting cases from public forums,
  each cited with a link and a short attributed quote, checked by `tools/forum-cases.py`. Data and docs only; no screen yet.
- **Equipment numbers** (`docs/EQUIPMENT-NUMBERS.md`, `docs/data/equipment-fits.json`): generic fitted ranges for VAV
  K-factors, boiler efficiency vs return water, chiller part load, heat-pump curves, fans, towers, unit ventilators and
  desiccant wheels, with sources by title and number (no maker table copied), plus measured heat-pump field values from a
  public NREL report (`docs/data/nrel-heatpump-field.csv`). Data and docs only; checked by `tests/equipment-fits.test.js`.
- **Why screen** (`why.html`): six lessons from the HVAC books, each a plain-words "why" and a chart to play with, each pinned
  to its cited number by a test (`tests/why.test.js`): pumps vs the cube law; pump, motor and drive efficiency; the condensing
  knee near 130 °F and why rated efficiency is not reached; radiators (n = 1.3) vs radiant floors (n ≈ 1.1) on the reset line;
  an energy signature of the campus year; tower fans vs chillers for condenser water. Books cited by title and page only.
- **Campus pumps ride the system curve.** The hot- and chilled-water distribution pumps used a fixed 25 m head, so half flow
  cost half the power. They now follow a system curve with a 35 % pressure floor and pump/motor/drive efficiency that moves
  with the operating point (`src/engine/pump.js`). Design-point power is unchanged; part-load pump energy falls.
- `chiller.js` gains `cwOptimum` (condenser-water sweep at fixed staging) and a `fixedN` plant option; `boiler.js` gains
  `EMITTERS`, `emitterSupplyC`, `emitterReset`; `xychart.js` gains dot-only series (`points: true`).
- **Find the fault** (new screen, `faults.html`): a small made-up building runs a day or two with one hidden fault, from a
  library of 11 (stuck valves, a drifting, a frozen and an out-of-range sensor, a short-cycling boiler, a pump turning
  backwards, a chiller low on refrigerant, a fouled coil, a stuck economizer damper, a forgotten override). Read the work
  order, the alarms, equipment screens and trends; walk out for readings; make the call. Each step counts. The debrief
  replays the trend with the clues shaded against a healthy twin of the same days, and explains the usual wrong guesses.
  A challenge number replays the same building and fault, so a link can be shared. Each fault cites its symptom source and
  says what is simplified. Trends export as CSV, one row a minute.
- **Why a pinned valve makes a loop overshoot** (Controls screen, each PI loop): a step size, an anti-windup switch, a
  "valve stuck for" time and a **Windup test** button, with a "why" panel (Åström & Hägglund, *Advanced PID Control*, §3.5,
  p. 76). Default results are unchanged; tests pin that anti-windup off overshoots far more after a stuck valve frees.
- **Why short-cycling wastes fuel** (Boiler screen): boilers now carry a cycling degradation coefficient C_D (0.2, inside
  the 0.15-0.25 range of Wijeysundera 2016, p. 642), as the heat pump already did: part-load factor
  PLF = 1 − C_D·(1 − run fraction) below minimum fire. The purge loss the page already worked out counts as one piece of
  that lump, never twice; the rest shows as "other start-up losses". A C_D slider and an efficiency-vs-load chart show it.
  Cycling hours now burn more gas than in 0.3.0 (about 11 % more at half-time running).

## 0.3.0, 2026-12-18: the sim keeps its people comfortable, and says so

- **Standard scores**: the Scenarios screen now shows the five core scores of BOPTEST, the controller test bench of IBPSA
  Project 1 (thermal discomfort `tdis_tot`, energy `ener_tot`, cost `cost_tot`, CO₂ `emis_tot`, peak electricity
  `pele_tot`), with plain names, units, the change against the first scenario as a word, and which buildings drifted.
  Definitions re-implemented from BOPTEST with credit; the CSV carries them too. Each building on the Buildings screen
  gets one comfort line.
- **Fixed: Dunmore Gym was held at 19 °C while people were in**, 2 °C under the comfort band, and a campus-wide setpoint
  change skipped it. It now uses the campus setpoints (21 °C heating, 24 °C cooling).
- **Fixed: schedules ended while people were still in.** Elm Science's evening and weekend lab users, the office's
  stragglers, the library's late hours and Friday nights, and the gym's Sunday all sat in standby or setback with no
  outdoor air. Every base schedule is now occupied whenever people are in; standby is only for empty hours.
- **Fixed: campus holidays closed the schedules but not the buildings.** People still came in on the ten holidays, to
  cold rooms. A holiday now closes the building (the residence hall stays open).
- The base campus scores 0 K·h of discomfort in a winter week, a summer week and the whole year (tested). Being
  comfortable costs about 8 % more energy and 5 % more on the bill in a winter week than the old, chilly base.
- **Scenarios**: a percent result (heat-pump share, boiler efficiency) changes in points: "−88 points", not "−88 (−90%)".
- **Campus map**: "heating (warm-up)" no longer runs out of its building card.
- Help: the whole-year run takes 10 to 30 seconds per scenario (it said about a second); the air handlers are simulated,
  not stood in for.
- **Machine drawings** on Chiller plant, Boilers, Heat pump, Ground loop and Campus: one plain drawing per screen in the Air
  handlers drawing's style (textbook symbols, no maker's machine), drawn from the live values. Water moves at its flow, pipes
  are coloured by temperature, fans/compressors/pumps turn only while they run, the burner flame follows firing, and numbers
  on the drawing open their maths. Reduced motion holds everything still; on a phone the drawing swipes sideways inside its
  card. Code in `src/machines.js`, tests in `tests/machines.test.js`.

## 0.2.0, 2026-12-18: polish

- **Landing page**: says what this is in one sentence, with a four-step "Start here" tour (Campus → a building → a machine
  → Scenarios) and the screens grouped as in the menu.
- **Help on every screen**: a "Help for this screen" link under each title and in the menu opens the screen's help
  (`src/help.html?s=<screen>`). New help for Campus, Ground loop, the first model and a Start-here page, with the
  keyboard keys.
- **The first model is labelled**: Plant, Dashboard and How it works are the simpler one-week model (4 buildings, air-source
  heat pumps). The menu groups them as "First model (one week)" and each of those screens says so. Controls moved to the
  Campus group.
- **Phones**: no screen scrolls sideways any more (Air handlers, Buildings, Campus, How it works, Trend logs, Controls), and
  wide tables scroll inside their own box. On Campus the map comes before the settings.
- **Campus**: the year's status line counts the seconds while the full year runs, and says how long it took.
- **Scenarios**: chiller plant kW/ton shows "–" when the chillers made fewer than 100 ton-hours. A winter week showed
  21.41 kW/ton: the arithmetic was right, but it read like a broken plant.
- **Accessibility**: one visible keyboard focus ring everywhere; calculation rows open with Enter or Space; status and
  comfort badges always sit next to their words.
- **Boring but useful**: page titles, descriptions and share-card tags on every page; an SVG favicon; a 404 page;
  robots.txt and sitemap.xml; a print style for the calculation sheets; a message when JavaScript is off; one footer
  line with the licence and this version; the IP/SI choice shared between Controls and Trend logs.

## 0.1.0, 2026-12-18: first public version

Santulana College, a made-up campus: five buildings, air handlers, hot- and chilled-water loops, ground-source heat pumps,
boilers, chillers and meters, hour by hour over a year, plus the first one-week plant model, the dashboard and the
ground loop.
