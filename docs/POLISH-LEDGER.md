# Polish ledger: the UI ratchet

One row per polish round. The numbers only move one way; a round that makes one worse says why.
Every check that was once done by hand is now a script, so the next round starts by running them.

## How to take the numbers (one command each)

```bash
# scoreboard: errors, sideways scroll, a11y misses, contrast misses, every page at desktop light, desktop dark and phone;
# since round 3 also SVG text contrast and a print pass (A4), and ready time; AUDIT_ROOT=<checkout> audits another tree
PLAYWRIGHT=... CHROMIUM=... node tools/ui-audit.js OUTDIR [--compare OLD/audit.json]   # exits 1 if any total got worse
node --test tests/*.test.js                                                              # tests
node tools/stamp-pages.js --check                                                       # page heads + footers current
PLAYWRIGHT=... CHROMIUM=... node tools/flows-check.js                                   # keyboard, share, sort, fault flows
PLAYWRIGHT=... CHROMIUM=... node tools/axe-check.js OUTDIR [--compare OLD/axe.json]     # axe-core cross-check (round 7); exits 1 if worse
PLAYWRIGHT=... CHROMIUM=... node tools/glossary-check.js [OUTDIR]                       # glossary: same text with and without (round 6)
PLAYWRIGHT=... CHROMIUM=... node tools/polish-sheet.js BEFORE_DIR AFTER_DIR OUTDIR      # before/after sheet (edit SHOTS)
pv check                                                                                 # lint, secrets, docs drift
```

`tools/pages-check.js` (links resolve under /plant-sim/, footer present) still runs as before; see AGENTS.md.

## Scoreboard

| Round | Date | Pages clean | Console errors | Sideways scroll | A11y misses | Contrast misses | SVG text | Print | Tests (pass/skip/fail) | axe (nodes; pages clean) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 (baseline, by hand) | 2026-12-18 | 18/18 (pages-check) | 0 | 0 px everywhere | 5 unlabelled inputs, then 0 by hand checks | 1 (link blue 3.8:1, fixed) | – | – | 202/1/0 |
| 0.4.0 release tip, first ui-audit | 2026-12-19 | 1/21 | 1 (Campus on a phone not drawn within 15 s; did not repeat) | 0 views | 450 (361 hidden phone-menu Tab stops, 70 focus without a ring, 19 hidden menu button) | 24 (white on blue fills) | – | – | 277/1/0 |
| 2 | 2026-12-19 | **21/21** | 0 | 0 views | **0** | **0** | – | – | 283/1/0 (+6 in tests/polish.test.js) |
| 3 baseline (release tip 5f99bd2, round-3 checks) | 2026-12-19 | 21/21 (all checks 12/21) | 0 (2 at 15 s: Campus slow under load ~25) | 0 views | 0 | 0 | 8 (Campus chips 2.6:1, Ground in/out 2.9-4.1:1) | 9 (tiles hidden on 8 screens, 1 Controls block) | 283/1/0 |
| 3 | 2026-12-19 | **21/21 (all checks 21/21)** | 0 (slowest ready 4.2 s) | 0 views | 0 | 0 | **0** | **0** | 287/1/0 (+4 in tests/polish.test.js) |
| 4 baseline (round-3 tip 949f507, round-3 checks) | 2026-12-19 | 21/21 (all checks 21/21) | 0 | 0 views | 0 | 0 | 0 | 0 | 287/1/0 (round 3's run; same code) |
| 4 | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 7.2 s, load ~35) | 0 views | 0 | 0 | 0 | 0 | **295/0/0** (+7: tests/units.test.js 5, tests/units-screens.test.js 2; round 3's one skip did not skip) |
| 5 baseline (round-4 tip d9afd40, round-4 checks) | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 3.3 s) | 0 views | 0 | 0 | 0 | 0 | 295/0/0 (round 4's run; same code) |
| 5 | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 6.8 s) | 0 views | 0 | 0 | 0 | 0 | **297/0/0** (+2: units.test.js mass kinds, polish.test.js busy line; units-screens grew 4 rows) |
| 6 baseline (round-5 tip 4e7b00d, round 5's after-audit: same code, same ui-audit) | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 6.8 s) | 0 views | 0 | 0 | 0 | 0 | 297/0/0 (round 5's run) |
| 6 | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 2.2 s) | 0 views | 0 | 0 | 0 | 0 | **303/0/0** (+6 tests/glossary.test.js; flows 37/37 with flow 9; glossary-check 90/90, 79 marks on 21 pages) |
| 7 baseline (round-6 tip f08ee0e; ui-audit = round 6's after-audit, same code; axe first run) | 2026-12-19 | 21/21 (all checks 21/21) | 0 | 0 views | 0 | 0 | 0 | 0 | 303/0/0 (round 6's run) | 413 on 18 pages; 3/21 (region 162, target-size 87, color-contrast 52, duplicate footer 30+30, name mismatch 18, no main 15, scroll box 7, skip link 6, nested link 3, empty th 3) |
| 7 | 2026-12-19 | 21/21 (all checks 21/21) | 0 (slowest ready 2.3 s) | 0 views | 0 | 0 | 0 | 0 | **306/0/0** (+3 tests/polish.test.js r7 guards; flows 42/42 with flow 10; glossary-check 90/90, 78 marks) | **0; 21/21** |


Round 1's numbers came from hand-run checks (labels, focus, contrast maths, overflow) that did not survive the
round; `tools/ui-audit.js` counts more things (every Tab stop, dark mode, every text node), so its first row is the
honest baseline and is higher than round 1's "0".

## Lessons that became a script or a template

| Round | Lesson | Where it landed |
|---|---|---|
| 1 | Page heads, footers, sitemap drift when written by hand | `tools/stamp-pages.js`, checked by tests/pages.test.js |
| 1 | Links break under the /plant-sim/ subpath | `tools/pages-check.js` |
| 1 | A file over 500 KB slips in | tests/pages.test.js page-weight test |
| 2 | Round 1's hand checks were lost with its scratchpad | `tools/ui-audit.js` + this ledger |
| 2 | A transform-hidden drawer stays in the Tab order | shell.css `visibility`; flows-check + tests/polish.test.js |
| 2 | White text on the chart blue fails AA | `--fill`; tests/polish.test.js greps for white on --s1/--link |
| 2 | The keyboard and share flows need a browser to prove | `tools/flows-check.js` |
| 2 | The scrub wrapper lived in a scratchpad each release | `tools/publish-scrub.py` (term lists stay private, by env var) |
| 3 | A 15 s ready timeout turned machine load into "errors" (twice) | ui-audit records `readyMs`, fails only at 45 s |
| 3 | "21/21 clean" was blind to SVG text and print | ui-audit `svgContrast` + `print`; `pagesCleanAll` |
| 3 | `button` in the print hide list hid the numbers | tests/polish.test.js print test; AGENTS trap |
| 3 | The before/after sheet was made by hand | `tools/polish-sheet.js` |
| 3 | Sorting and the fault line need a browser to prove | `tools/flows-check.js` flows 4 and 5 |
| 4 | Every screen wrote "IP (SI)" by hand, so a units switch meant editing every string | `src/units.js` (kinds; q/qq/qs/slider/rangeKey); ENGINE.md contract |
| 4 | "The switch reaches every screen" needs a check per screen, and a new screen must not skip it | `tests/units-screens.test.js` (a row per screen; every `units: true` screen must have one) |
| 4 | The switch, a reload, another screen and a share link only prove themselves in a browser | `tools/flows-check.js` flow 6 |
| 4 | Rewriting a note's innerHTML dropped the Plant page's share click (nobody saw it for a day) | shell.js prepends; flows-check flow 7 |
| 4 | The before/after sheet compares one page in two checkouts, but r4's "after" is a mode | `polish-sheet.js` `afterQuery` |
| 5 | Each long run said "working" its own way (a button label, a span, its own clock), and nothing told a screen reader | `CampusShell.busy` in shell.js; tests/polish.test.js; flows-check flow 8 |
| 5 | A row in the units test needs the page's own link (Find the fault opens a challenge from ?seed=) | units-screens rows take `query` |
| 6 | Jargon was explained (or not) screen by screen; a glossary written twice drifts | docs/help/glossary.md + units.js NAMES → `stamp-pages.js` → src/glossary.js; tests/glossary.test.js (every symbol named, every abbreviation in use) |
| 6 | Marking text at run time can double a line a screen rewrites through `el.firstChild.textContent` | shell.js never splits such a node; `tools/glossary-check.js` (same text with and without, every page) |
| 6 | Numbers in a page's static prose could not follow the switch | `Units.prose` + `<span data-units data-si>`; tests/glossary.test.js holds the IP words equal to the maths |
| 6 | Blocking a file in a check sets off the fault line and fails every page | glossary-check serves an empty glossary instead (noted in its header) |
| 7 | Our own audit saw only what we thought to count: 413 axe findings hid behind "21/21, every total 0" | `tools/axe-check.js` (axe-core 4.14.1, pinned, outside the repo) with `--compare`, a ledger column |
| 7 | Opacity dims text below AA, and ui-audit reads colours, not opacity | style.css `.off` (grey ink); tests/polish.test.js greps for `.off { opacity` and `row.style.opacity` |
| 7 | A page's own note `<footer>` at body level is a second contentinfo; five pages had no main | page notes inside main (or `role="none"`), `role="main"` on grid pages' containers; tests/polish.test.js landmark test |
| 7 | A phone scroll box with nothing focusable cannot be scrolled from the keyboard | shell.js `scrollBoxes()` (a Tab stop while it scrolls); flows-check flow 10 |
| 7 | A new check script needs its own negative control: the first flow 10 "focused" a non-focusable `<h1>` and pressed Enter on a link | flow 10 starts from the skip link and never presses Enter on a miss |

## Round notes

### Round 7 (2026-12-19)

Round 6's #1 (a second opinion: the new QD cell, a different METHOD of measuring) and #2 (the ratchet):

- **axe-core beside ui-audit**: `tools/axe-check.js` walks the same 21 pages at desktop light, dark and phone with WCAG 2.x
  A/AA + best-practice rules. First run: 413 findings on 18 pages that ui-audit scored clean. Most came from shared structure,
  so a few fixes cleared many pages. After: 0 on 21/21. axe's "needs review" (~1,590 nodes, mostly contrast over images and
  gradients) is recorded and never counted; ui-audit measures contrast itself.
- Fixes, by reach:
  - Landmarks: five pages had no main (`role="main"` on their existing container, because `main` is a CSS grid here), and ten
    pages had a second body-level footer (now inside main).
  - Skip link: Meters' and Soon's `href="#screen"` went nowhere. It worked by its click handler only, so the href was wrong
    without JS.
  - "Off" in grey ink instead of opacity: Campus unit rows, Heat pump and Chiller controls (they were near 2:1).
  - 24 px targets: the Controls and Trend logs trees, the Why lesson links.
  - Two empty `<th>`s on Controls.
  - The campus map: links named by their own text, and `role="group"` (an `img` cannot hold links).
- **Glossary from the keyboard** (round 6's #2): "Terms on this screen", one `<details>` under the help line, built from the
  page's marks when opened. One Tab stop, not one per term. The glossary no longer marks inside `<summary>`, because a tap
  there also opened the section (78 marks, was 79: Controls' "PI" summary).
- **Phone scroll boxes**: a box that scrolls sideways with nothing focusable inside gets a Tab stop while it scrolls
  (shell.js `scrollBoxes`, once a second at most).
- Left on purpose: axe "needs review" items; the `.blk .x` close glyph's .8 opacity on Controls (axe passes it).

### Round 6 (2026-12-19)

Round 5's #1 (the new QD cell) and #2 (the ratchet):

- **One glossary** (new cell): 32 abbreviations and 10 words in docs/help/glossary.md, every unit symbol named in units.js
  `NAMES` (12 hard ones in `GLOSS_MARK` are marked on screens). stamp-pages.js writes src/glossary.js and the help page's
  units table. shell.js wraps each term's first use on a page in `<abbr data-gloss title>`, again after a redraw, never inside
  controls, links, drawings, the menu or the footer, and never by splitting a first-child text node. On a touch screen a tap
  opens the meaning beside the term. Help → Glossary in the menu. 79 marks over 21 pages (values like "1,000 MBH" and slider readouts are never marked).
- **The last fixed units**: Campus CO₂ tiles (`mass`, `tonne`), the Find the fault gauges reading (from the reading's own SI
  numbers; the engine's text stays for tests), why.html's prose temperatures through `Units.prose`. `tonne` now reads
  "short tons" in IP everywhere, so CO₂ is never "tons" beside tons of cooling (Plant and Dashboard said "tons").
- Left on purpose: AHRI's "80 °F in" and the cited "near 130 °F" in why.html; the CO₂ factors in the maths boxes (lb/kWh,
  lb/therm, as config.js writes them); billing units; CSV exports; engine fault texts.
- Keyboard users reach a meaning only through Help → Glossary (no Tab stop per term, on purpose: ~5 extra stops a screen).

### Round 5 (2026-12-19)

Round 4's #1 and #2, the ratchet only (no new QD cell this round):

- **Units on the last screens**: Why (state in SI, sliders through `Units.slider`, the chiller sensitivity now per K),
  Find the fault (its own SHOW/AXIS/UNIT tables now route through units.js; it registers `Units.onChange` and redraws in
  place, so an open challenge and its debrief survive a switch), Plant and Dashboard (the first model stays °F inside and in
  storage; conversion at the display edge, so saved settings and ?set= links are unchanged). New kinds: `mass`, `tonne`.
- **One busy line**: `CampusShell.busy(region, text, {status})` marks the region aria-busy, shows one role=status line that
  counts seconds after 2 s, and returns done(msg). On the Campus full-chain year (it replaced that screen's own clock),
  Campus Download all, Scenarios runs and Trend-log runs. Not dimmed (dimmed numbers fail AA); stops under reduced motion;
  hidden in print.
- Left on purpose: billing units (therms, $, kWh), the engine's own fault texts (tests hold them), why.html's lesson prose,
  CSV exports.
- Work split: the lead built the kinds, the busy helper and its checks; three helpers moved Why, Find the fault and the first
  model in parallel, each adding its own test row.

### Round 4 (2026-12-19)

One thing, done whole: **the site-wide units switch** (round 2's and round 3's #1).

- `src/units.js`: one module. A screen passes the ENGINE value (SI) and a kind (`T`, `dT`, `P`, `cool`, `flow`, `air`, `head`,
  `pa`, `grains`, `enth`, `energy`, `eui`, ... 29 kinds); it gets words back in the reader's units, the other system beside where
  the screen showed both. Sliders written in IP display units are seen through `Units.slider` (round ends, round steps);
  custom ranges are kept per system.
- The pick: the shell's switch under the title of 11 screens, kept in `plant-sim.units` (the key Controls and Trend logs already
  shared; their own buttons are now the same pick and redraw in place). Other screens reload on a switch: params are SI, so
  nothing is lost. Share links carry `?units=`.
- Moved onto it: Boiler, Chiller plant, Heat pump, Ground loop, Air handlers (and the AHU engine's maths box and notes),
  Buildings, Weather (and the psychrometric chart, now on a °C / g/kg grid in SI), Campus, Electric meters (per-area numbers),
  Controls, Trend logs, and the machine drawings (machines.js). In IP the screens read as before (helpers diffed IP DOM vs HEAD).
- Left on purpose: billing and mass units (therms, $, lb CO₂), a standard's own wording (AHRI "80 °F in", CTI 95/85/78 °F),
  CSV exports (their headers already name units), the Why, Find the fault and first-model screens (round 5).
- Work split: the lead built the module, the switch, Boiler (the template) and the checks; three helpers moved 2-3 screens each
  in parallel, each adding its own test row.

### Round 3 (2026-12-19)

Ran round 2's scripts first (baseline above), then grew the audit where it was blind, then fixed by leverage:

- **One table helper** (shell.js, `table[data-sort]`): click or Enter on a header sorts, again reverses, `aria-sort` says which;
  the header row stays in view where the table is not in its own scroll box; the pick survives a screen redrawing the table.
  Seven tables of like rows opt in (Campus buildings + units, Meters buildings, AHU zones, Boiler season, Trend stats, alarms).
  Step-by-step sheets never do (a test checks).
- **One fault line** (shell.js): an uncaught error or failed promise shows one `role=alert` line under the title, instead of a
  half-drawn screen and silence. Screens that already handle their failures are unchanged.
- **Print keeps the numbers**: the print sheet hid every `button`, and the number tiles are buttons, so eight screens printed
  without their numbers. Found by the new print pass, not by eye.
- **Drawings pass AA**: Campus plant chips use `--on-s1/2/7` text; Ground's in/out labels are ink with a coloured arrow.
- **Audit grew**: SVG text contrast (with the shape under each label), a print pass at A4, ready time measured (45 s ceiling).
  The Controls schedule block (`overflow: hidden`, a deliberate clip) was counted once as "cut off on paper"; the print rule now
  counts only scroll boxes, so the 9 -> 0 print change is 8 fixes and 1 narrowed rule.
- **Deferred: the site-wide units switch** (round 2's #1). Every machine screen writes "IP (SI)" into its own strings
  (boiler-app alone has dozens), so a real switch means a formatter per screen and a test per screen: a round of its own,
  not a corner of this one.


### Round 2 (2026-12-19)

Measured first (the 0.4.0 tip), then fixed by leverage, widest reach first:

- **Keyboard path in the shared menu** (every page): "Skip to the screen" is the first Tab stop; on a phone the closed
  drawer is hidden for real, so its 20 links are no longer invisible Tab stops; opening it moves focus in, Escape hands it
  back to the menu button, and the button carries `aria-expanded`.
- **Focus ring everywhere**: typed slider ends (`.rb`) and date fields no longer drop it.
- **Contrast**: one `--fill` colour for white text (5.9:1 in both themes).
- **Reduced motion** site-wide.
- **New QD cell: shareable settings.** "Copy a link to these settings" on the eight screens that keep their sliders in
  localStorage. It is a new cell, not the ratchet: a cross-screen state feature rather than a fix.

Before/after sheet and every shot: kept privately with the round report (shots are not published).

## Next round (ranked)

(Round 7 did round 6's #1 axe-core and #2 keyboard glossary.)

1. **Triage axe's "needs review"** (~1,590 nodes): sample them by rule, turn what is real into fixes or ui-audit checks, and
   mark the rest as known (an allow list with reasons) so the number can become a ratchet too.
2. **One walk, two judges**: fold axe into ui-audit's page walk (same server, same ready wait), so the round's audit runs
   once (~10 min, not ~12.5) and the two can never audit different states of a page.
3. **Units in place, not by reload**, for the screens that still reload (Why, Plant, Dashboard and the r4 machine screens):
   Find the fault showed it is clean when a screen draws from one function. Pairs with versioned share links.
4. **The glossary's plain words on screens** (lift, approach, economizer, reset …): they are on the help page only. Marking
   words is riskier than abbreviations (common English), so it wants a per-word "only in this phrase" rule first.
5. Canvas chart text is still unmeasured (pixels); a chart-colour check in the chart code would close it.
6. Campus map labels on a phone (carried since round 1).
