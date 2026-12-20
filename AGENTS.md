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
# faults: tools/faults-shots.js OUTDIR [--video] (plays one troubleshooting challenge + the windup and cycling panels; PLAYWRIGHT= and CHROMIUM= as above)
# cases:  python3 tools/forum-cases.py [--table | --verify CACHE_DIR]   (real forum cases, cases/forum-cases.yaml; PyYAML; method in docs/FORUM-CASES.md)
# demo:   node tools/thermostat-demo.js OUTDIR   (thermostat placebo: placebo.svg, exception.svg, CSV, summary.json; docs/ENGINE.md section 11)
# check:  pv check
# why:    PLAYWRIGHT=... CHROMIUM=... node tools/why-shots.js OUTDIR   (the six lessons; fails on page errors or a NaN in an answer)
# stamp:  node tools/stamp-pages.js   (page heads, footers, robots.txt, sitemap.xml from one list; --check in tests/pages.test.js)
# audit:  PLAYWRIGHT=... CHROMIUM=... node tools/ui-audit.js OUTDIR [--compare OLD/audit.json]   (polish scoreboard; serves the repo itself; ~10 min; ledger in docs/POLISH-LEDGER.md)
# flows:  PLAYWRIGHT=... CHROMIUM=... node tools/flows-check.js   (skip link, phone menu focus, shared-settings link, sort, fault line, units switch, busy line, prose units + CO₂, terms list + scroll boxes)
# units:  UNITS_ONLY=boiler,... node --test tests/units-screens.test.js   (each screen in IP and SI; a row per screen on units.js)
# sheet:  PLAYWRIGHT=... CHROMIUM=... node tools/polish-sheet.js BEFORE_DIR AFTER_DIR OUTDIR   (before/after sheet; edit SHOTS for the round)
# gloss:  PLAYWRIGHT=... CHROMIUM=... node tools/glossary-check.js [OUTDIR]   (every page reads the same with and without the glossary; marks per page; phone tap)
# axe:    PLAYWRIGHT=... CHROMIUM=... [AXE=.../axe.min.js] node tools/axe-check.js OUTDIR [--only ...] [--compare OLD/axe.json]   (axe-core beside ui-audit; ~2.5 min; install line in its header)
# scrub:  SCRUB_CHECKS_DIR=... SCRUB_EXTRA=... python3 tools/publish-scrub.py [BASE_REF]   (never-list; term lists stay private, see its header)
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
- 2026-12-19: campus distribution pumps use engine/pump.js (system curve, 35 % DP floor, pump/motor/drive efficiency); without
  pump.js loaded they fall back to fixed head and 0.65. A page or worker that runs campus.js must load engine/pump.js first, or
  its pump kWh silently differ from the Campus screen. Design flow = design-day peak load / (cp·ΔT).
- 2026-12-19: chiller.js cwOptimum holds the reset run's chiller count (`fixedN`) across its sweep. Without it the "cheapest"
  condenser water was a restaging jump (a third chiller and tower cell), not the fan-vs-lift trade-off. The 90.1 Path A
  centrifugal curves make chiller kW nearly flat in condenser water (~0.3 %/°F), so the optimum sits warm; `extraPerK` is a
  labelled teaching knob, not physics.
- 2026-12-19: src/xychart.js gained `points: true` series (dots, no line); it is shared by the chiller and heat-pump screens,
  so change it in one branch at a time.
- 2026-12-19: engine/faults.js is its OWN practice building (one zone, AHU-1, B-1/P-1, CH-1, 20 s steps), not the campus
  chain: faults like short-cycling and hunting need minutes, the campus is hourly. Alarms and clues are computed from READINGS
  only, never from the fault id; tests/faults.test.js holds every fault to >= 2 clue kinds and its healthy twin to none and to
  zero alarms. Tuning the building (UA, mass, coil sizes, gains) moves those: rerun that test. A clue that also fires on the
  healthy twin is not a clue: compare against `h` (clues(r, h)).
- 2026-12-19: boiler C_D (engine/boiler.js cdCycling) is a lump that INCLUDES the purge it already computed: `startupKW` is
  only what the lump adds beyond purge. The fault sim instead charges each start (purge + re-warming metal), because the C_D
  lump does not grow with the number of starts and short-cycling would cost nothing extra.
- 2026-12-19: a screen that keeps settings in localStorage lists its keys in shell.js SCREENS (`keys: [...]`) to get "Copy a link to
  these settings"; rename a key in the app and tests/polish.test.js fails until the row matches. A ?set= link is outside input:
  shell.js keeps only numbers, true/false and short plain words, so a setting that is free text (a name) will not travel by link.
- 2026-12-19: the print sheet (style.css `@media print`) hides `button:not(.tile):not(.shell-sort)`, never bare `button`: the
  number tiles and sortable headers ARE buttons, and a bare `button` printed eight screens without their numbers.
- 2026-12-19: tools/ui-audit.js waits up to 45 s for data-ready and records `readyMs`; at 15 s, machine load (load average ~25)
  made Campus count as an error. `AUDIT_ROOT=<checkout>` audits another tree (the release tip) with today's checks.
- 2026-12-19: white text goes on `var(--fill)`, never `--s1`/`--link` (4.1:1 light, 3.4:1 dark); tests/polish.test.js greps for it.
- 2026-12-19: units go through src/units.js by KIND, and the value passed must be in the kind's `base` (engine) unit: `flow`
  takes kg/s, `lps` L/s, `P`/`cool` kW (not W), `head` kPa. A screen whose sliders were built in one system reloads on a
  switch (params are stored in SI, so nothing is lost); custom slider ranges are kept per system (`<key>-ranges-si`).
- 2026-12-19: a run that takes more than a moment says so through `CampusShell.busy(region, text, {status})` (shell.js), never its
  own label or clock: it sets aria-busy on the region and one role=status line, and returns done(msg). Call done() in a
  `finally`, or body[data-busy] stays above 0 and flows-check flow 8 fails. The region is NOT dimmed on purpose (dimmed numbers fail AA).
- 2026-12-19: the glossary is STAMPED: abbreviations and words live in docs/help/glossary.md, unit names in src/units.js NAMES
  (+ GLOSS_MARK for the units a screen marks); `node tools/stamp-pages.js` writes src/glossary.js and the help page's units table,
  never edit those by hand. A new unit symbol without a NAMES entry fails tests/glossary.test.js; so does an abbreviation no
  screen or help page writes. shell.js wraps a term's first use in `<abbr data-gloss>` but never splits a text node that is
  its parent's first child among others, because buildings/weather/controls rewrite `el.firstChild.textContent` (a split
  there doubles the text). Keep that guard; to keep a region unmarked, give it `data-no-gloss`. Values (a number and its unit)
  and `<output>` readouts are never marked. A test that regex-matches a `--dump-dom` page must unwrap `<abbr data-gloss>` first
  (smoke.test.js and units-screens.test.js do), or "get COP" no longer matches.
- 2026-12-19: a number written into a page's HTML prose follows the switch only when marked
  `<span data-units="T" data-si="54.444">130 °F</span>` (units.js `prose`; `data-both` for "IP (SI)"). The words inside are the IP
  reading and tests/glossary.test.js holds them equal, so a page still reads right without JavaScript. A rating standard's
  own wording (AHRI "80 °F in") and a citation stay unmarked.
- 2026-12-19: on a lab worker (`heavy --remote worker -- node --test ...`) the copy has no .git, so tests/pages.test.js "page
  weight" (it runs `git ls-files`) fails there and only there; the *-smoke and units-screens tests need Playwright and stay local.
- 2026-12-19: axe-core is a DEV tool pinned at 4.14.1 in ~/.cache/plant-sim-tools (install line in tools/axe-check.js), injected
  into the headless page only. Never add it to a page or vendor it into the repo (MPL-2.0, and the site stays dependency-free).
- 2026-12-19: one main landmark per page. A screen's own note footer sits INSIDE its `<main>` (style.css spans it across the
  grid), or says `role="none"` when the main is a `div role="main"` (Dashboard). A body-level footer besides the stamped
  `site-foot` is a second contentinfo; tests/polish.test.js fails on it. Pages whose `main` CSS grid would break use
  `role="main"` on their existing container, never a new `<main>`.
- 2026-12-19: "not in use right now" is `.off` (style.css: grey `--ink2` ink, sliders greyed), never `opacity`: opacity .45 put
  labels near 2:1 and ui-audit reads colours, not opacity. tests/polish.test.js greps for `.off { opacity` and `row.style.opacity`.
- 2026-12-19: an SVG link whose visible text is several `<text>` lines takes its name from them; do not add an aria-label that
  rephrases them (axe label-content-name-mismatch). An svg that holds links is `role="group"`, not `role="img"`.
