# AGENTS.md: plant-sim

For agents working in this repo. Under one page. Points to the README; does not repeat it.

## Commands

```bash
# test:   node --test tests/*.test.js        (node --test tests/ fails on Node 24: it treats the folder as a file)
# run:    ./run.sh                           (127.0.0.1:8797 only; serves the repo root like Pages: /src/ holds the pages)
# pages:  serve the PARENT dir, then PLAYWRIGHT=... CHROMIUM=... node tools/pages-check.js http://127.0.0.1:PORT/plant-sim/ OUTDIR
# record: see the header of tools/record.js (plant), tools/ground-shots.js (ground loop), tools/trends-shots.js (trend logs), tools/boiler-shots.js (boiler; serves src/ itself, leaves :8797 alone), tools/chiller-shots.js (chiller; serves src/ itself), tools/scenarios-shots.js (scenarios; also a smoke test), tools/campus-shots.js (weather, buildings, menu), tools/controls-shots.js (controls), tools/heatpump-shots.js (heat pump)
# engine: docs/ENGINE.md is the contract for every campus-sim screen; instance values only in src/config.js
# refs:   tools/pyg_reference.py regenerates tests/fixtures/pyg-reference.json (pygfunction in a throwaway venv; never a page dependency)
# campus: serve the PARENT dir, then PLAYWRIGHT=... CHROMIUM=... node tools/campus-screen-shots.js http://127.0.0.1:PORT/plant-sim/ OUTDIR
# shots:  see the header of tools/meters-shots.js (electric meter screen, serves src/ on a random port)
# shots:  tools/ahu-shots.js OUTDIR (air handlers; PLAYWRIGHT= and CHROMIUM= as in its header)
# draw:   src/machines.js draws every machine picture (docs/ENGINE.md "Machine drawings"); tools/machines-shots.js URL OUTDIR [--reduced] (desktop + phone + each drawing; --reduced fails if anything moves); tools/machines-gallery.js OUT.html (edge cases from the engines, by eye)
# check:  pv check
# stamp:  node tools/stamp-pages.js   (page heads, footers, robots.txt, sitemap.xml from one list; --check in tests/pages.test.js)
```

## Never touch

- THE WALL: no real site data, point lists, station backups, building names, drawings or screenshots from
  any real site or work repo. Everything here stays invented.
- No employer, town or address anywhere (public never-list).
- Do not bind the server to anything but 127.0.0.1. Publishing (GitHub Pages) is the owner's decision; see README "GitHub Pages".

## Traps

- 2026-12-17: Playwright 1.60 in other repos wants a browser build that is not cached; pass `CHROMIUM=` to the cached
  headless shell (tools/record.js header).
- 2026-12-17: a range input fires `change` on every arrow-key press; "what changed" waits 0.4-0.7 s of stillness so one
  gesture is one entry.
- 2026-12-18: ground-sim's R_b is the order-0 multipole on purpose (transparent formula); tests pin it to pygfunction J=0
  exactly and bound the J=3 gap (5 % single U, 15 % double U). Changing the Nu transition band (we use 2300–10 000, pygfunction
  2300–4000) moves the best-flow mark: say so in the report.
- 2026-12-18: trend points are stored in SI and converted to IP only at display/export; a new unit pair needs a `CONV` entry in
  `src/engine/trends.js` and a test. Point ids are forever (docs/POINTS.md): add a new id, never rename. IndexedDB can hang under
  `--dump-dom` virtual time, so the log save is fire-and-forget and the restore is raced against a 1.5 s timer.
- 2026-12-18: meters engine = hourly leaves dealt into 12 five-minute values with a zero-mean wiggle (hourly kWh exact, minute
  detail made up). Instance values live in src/config.js (name, buildings, `meters` key) over `DEFAULT_CONFIG` (src/engine/meters.js) via `fromCampusConfig`.
  Billing demand uses the other 11 months of the same repeating year for the ratchet. `fromContract` is the swap-in for the
  real building/equipment engines. kVA never adds up the tree (kW and kVAR do).
- 2026-12-18: boiler plant staging also adds a boiler when (a) its pumps would move less than the buildings pull
  (primary/secondary) or (b) blending warms the inlet and cuts capacity below the load. Lead/lag on load alone left heat
  undelivered through reverse flow in the common pipe; tests/boiler.test.js pins both.
- 2026-12-18: chiller-app.js sliders hold DISPLAY units (°F, ft, %) and convert with ui/back; a % slider whose min/max were
  written as fractions clamped pump efficiency to 0.85 % and showed 4,000 kW of pumps. Keep min/max in display units.
- 2026-12-18: engine/chiller.js reads psychrometrics from engine/psychro.js, which has no enhancement factor (about -0.4 % on W_s
  vs the ASHRAE table); load contract.js and psychro.js before chiller.js in a page.
- 2026-12-18: scenarios.js runs the campus engine (`campus.build({config: controls.apply(cfg, diff)})` + `campus.run`); diff keys are
  config paths, `demandLimitKW` is a run option; a whole year is ~1.4 s per scenario in Node, so the page uses one Web Worker each.
  Scenario names come from imported files: the page only ever sets them as text, never HTML.
- 2026-12-18: `contract.U.btuh` / `U.mbh` take **kW**, not W; the Buildings page first showed Btu/h 1000x too big from passing W.
- 2026-12-18: psychro.js leaves out the enhancement factor (ideal-gas Eq. 22): W at saturation is ~0.4 % under ASHRAE Table 2; the test allows 0.6 % on purpose.
- 2026-12-18: loads.js puts minimum outdoor air INSIDE the room balance (a conductance to outdoors); outside it, a room floating on its own gains still "needed" heat for its air. The balance-point test caught it.
- 2026-12-18: controls drive the building model only through `opts.ctl` (engine/controls.js `loadsHook`); without it loads.js
  behaves as before. A mode override at priority 8 stays until released: the preview runs it all week on purpose.
- 2026-12-18: src/xychart.js is the chiller's file, adopted byte-identical by the heat-pump screen (two add/add copies
  would conflict). It has no shaded bands; use marks. Change it in one branch only.
- 2026-12-18: heat-pump compressor power is displacement-based (polytropic work / isentropic efficiency). Deriving it as
  W = Q_evap/(COP - 1) from an imposed COP made capacity spike to 6x nominal near the envelope; tests pin it.
- 2026-12-18: engine/ahu.js redoes the room's moisture balance (people + infiltration at the real room humidity) and ignores
  loads.js's own simple ventilation term, so AHU coil loads differ from `loads.step` coolKW/heatKW on purpose. Coils are sized
  WITHOUT energy-recovery credit (they must carry the unit if the wheel stops). States may be supersaturated (fog) after mixing:
  `ahu.st` does not clamp W, so the water balance closes.
- 2026-12-18: the campus chain is `src/engine/campus.js` (build/hour/run/summary): building loads → `ahu.hour` coil loads → loops →
  plant → meters. Loop loads are COIL loads (reheat, preheat, fan heat), not room loads; `sumB(h, k)` sums `x.coil[k]`. A new
  module goes in by replacing its adapter in `build()`/`hour()` and its row in `campus.adapters`; `tests/campus.test.js` holds
  the 1 % hourly balance. Pages that run campus.js in a browser must load ahu.js (and the worker's importScripts too).
- 2026-12-18: ahu.js state helpers compute rh/dew point/wet bulb lazily (getters); the eager wet-bulb bisection made a campus
  year 47 s. Keep new per-state fields lazy if they are display-only.
- 2026-12-18: page heads and the standard footer are STAMPED (tools/stamp-pages.js); hand edits between the `stamp:head` markers
  or to the `site-foot` footer are overwritten. A new screen needs a `PAGES` row, a `help:` id in shell.js and docs/help/<id>.md.
- 2026-12-18: the heat-pump page runs a ground-source unit as a WATER spec (heatpump-app.js specOf); `H.defaultSpec('ground')` returns
  an AIR spec (anything but 'water' is air). Feed tools and tests the page's way, or the source-side numbers come back null.
- 2026-12-18: people come from the building TYPE's profile (engine/loads.js TYPES occ), the schedule from config controls; they
  are separate on purpose, so the comfort KPI can catch a bad schedule. Editing a base schedule? Keep 'occ' over every hour with
  people (tests/kpi.test.js checks it), or the base campus stops scoring 0 K·h.
