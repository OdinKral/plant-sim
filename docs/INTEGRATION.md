# Integration log: integrate/campus-1218

Branch `integrate/campus-1218`, made 2026-12-18 from `feat/building-loads-1218` (aab2673) by campus-integrate.
Not merged to main, not pushed, not published: those wait for the owner's yes (publishing = one clean orphan commit, run by the
owner). Tests are `node --test tests/*.test.js`, all of them, after every merge.

| # | Branch | Tip merged | Conflicts | Seam fixes on this branch | Tests after |
|---|--------|-----------|-----------|---------------------------|-------------|
| 1 | pages-ready-1218 | b80f827 | none | | (run with 2) |
| 2 | feat/trends-1218 | ceb0ad8 | AGENTS.md, README.md (command/shots lines) | | 65/65 |
| – | licence (owner: "MIT and CC BY") | a33990b | | LICENSE (MIT, OdinKral 2026), LICENSE-CONTENT.md (CC BY 4.0), proposal deleted, landing footer names both | 65/65 |
| – | rename (owner: "santulana college") | e95c34f | | config.js instance → Santulana College; shell.js fills `[data-campus-name]` and `title[data-campus-title]` from config; index/dashboard/assumptions load config.js; landing says the name is invented (संतुलन, "balance") | 65/65 |
| 3 | feat/meters-1218 | 08f2f59 | AGENTS.md, README.md, PROJECT-CARD.md | footer added to meters.html and trends.html (both predate pages-ready) | 82/82 |
| 4 | feat/boiler-1218 | c2dd8de | AGENTS.md, README.md, PROJECT-CARD.md | footer on boiler.html | 92/92 |
| 5 | feat/chiller-1218 | c3c1b2e | AGENTS.md, README.md, PROJECT-CARD.md, config.js (equipment: boilers + chillers both kept), style.css | footer on chiller.html; campus.js reads config `tons` as the engine's `tonsEach`; campus.js stages chillers on min(curve capacity, design-flow capacity) (see below) | 102/102 |
| 6 | feat/scenarios-1218 | 26f0a57 | AGENTS.md, PROJECT-CARD.md | footer on scenarios.html | 113/113 |
| 7 | feat/building-loads-1218 | c1f57f1 | AGENTS.md, README.md, ENGINE.md, PROJECT-CARD.md, shell.js (menu: both sides' entries, stale weather placeholder dropped), style.css, smoke.test.js | footers on weather.html, buildings.html; smoke test's placeholder check reads an unbuilt screen from shell.js instead of assuming chiller | 113/113 |
| 8 | feat/controls-1218 | 4828d9e | AGENTS.md, README.md, PROJECT-CARD.md, config.js (stale instance line dropped) | campus.js drives loads through `controls.loadsHook` (optimal start: the heating design day's 129 kWh unmet at 8 am went to 0) | 140/140 |
| 9 | feat/heatpump-1218 | 63dc2ee | AGENTS.md, README.md, PROJECT-CARD.md, config.js (HP units inside the equipment array), smoke.test.js (duplicate `soon` block) | `config.campus` names the campus plant (ground-source GHP-1/2, 570 kW each, + B-1..3, CH-1..3; the two 100 kW air units stay for the Plant page); heatpump.js loaded before sim.js on scenarios (page + worker) and trends | 153/153 |
| 10 | feat/ahu-1218 | f121520 | AGENTS.md, README.md, PROJECT-CARD.md, shell.js (menu) | footer on ahu.html; Air handlers under Loads; campus.js puts `ahu.hour` between buildings and loops (loop loads = coil loads), fan + humidifier power on the meter | 166/166 |
| 11 | feat/scenarios-campus-1218 | 61391fc | none | scenarios tests follow the real AHU (below); ahu.js loaded on the scenarios page + worker | 171/171 |

## Seams worth remembering

- **Docs conflict on every merge.** Every branch rewrote the same `# run:` / `# record:` lines in AGENTS.md and the Run / Data
  lines of PROJECT-CARD.md from the pre-pages-ready layout. Resolved by keeping both sides' content and the pages-ready
  wording (the server serves the repo root; pages under `/src/`). A union script (keep ours, then theirs' new lines) did the
  additive hunks; the replaced lines were fixed by hand.
- **Footers.** pages-check requires the footer "Made-up data, for learning. Not affiliated with any institution." Every
  screen built before pages-ready landed lacked it; added on this branch.
- **Chiller staging (campus level).** `contract.leadLag` stages on `capacityKW`; in cool condenser water a chiller's curve
  capacity (~1,260 kW) is above what its design evaporator flow can carry across the loop's 5.6 K (~1,231 kW), so the
  second chiller never came on and 18 summer hours left up to 37 kW unmet. `campus.js` now stages on the smaller of the two
  (`flowCapped`); the chiller engine's own `plantHour` already does this with its "loadflow" staging.
- **Morning warm-up beats the design peak.** On the heating design day the 8 am recovery from night setback asks 2,817 kW
  against a 2,273 kW steady design peak (heat pumps 1,136 kW + three boilers ~1,550 kW at 60 °C), so 129 kWh goes unmet that
  hour (38 kWh over the whole year). Real behaviour, shown on the campus screen; not hidden.
  **Update:** after controls merged (optimal start), unmet heat on the design day and over the year is 0.

## Seams from merges 8-11 and the campus screen

- **Campus plant.** Config's two heat pumps are 100 kW air-source demo units for the Plant page; the campus needs the ground
  source. `config.campus = { plantIds, extra }` picks B-1..3 and CH-1..3 from `equipment` and adds GHP-1/2 (water source,
  570 kW). Decision by the integrator, logged here; owner (campus-loads / config) may move it.
- **Hooks for scenarios.** `campus.js` honours `controls.resets.chw` on the chilled-water loop (supply = min of the cooling
  buildings' reset) and takes `demandLimitKW` as a run option (chillers shed until the meter is under the limit; unmet
  cooling is shown; balance closes). campus-scenarios then moved `runOne` onto `campus.build/run` (merge 11).
- **AHU in the chain.** With real air handlers the loops carry coil loads: VAV reheat in summer, preheat, fan heat. Two
  scenarios tests asserted the old room-load world and were rewritten on this branch (logged in the test file):
  (a) January has a little cooling: Cedar House's unit (no economizer, energy-recovery wheel) trims mixed air the wheel
  over-warmed on mild afternoons (22 h, 181 kWh in two weeks). For the AHU owner: a real unit would modulate the wheel first.
  (b) A warmer chilled-water reset now cuts energy, bill and peak but can RAISE kW/ton (less latent removed, chillers lower
  on their curve), so the test checks energy, bill and peak.
- **Speed.** A campus year with the AHU took 47 s; 90 % was `ahu.js` computing wet bulb (a bisection) for every air state.
  rh / dew point / wet bulb are now lazy getters and the number formatter is reused: identical results, year 11 s, suite
  68 s -> 20 s. The Campus page shows a quick estimate (AHU simplified, labelled) and replaces it with the full-chain year
  from `campus-worker.js`.
- **pages-check.** Covers every `src/*.html` plus the landing page, waits for `data-ready` on pages that set it, resolves
  SVG `<a>` links. Last run: 17 pages, 0 errors under `/plant-sim/`.
- **Gym CHW dT (AHU report).** Left with the AHU owner; the campus loop uses design dT for flow and the balance does not depend on it.
