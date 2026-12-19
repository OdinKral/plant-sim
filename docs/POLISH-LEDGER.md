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
PLAYWRIGHT=... CHROMIUM=... node tools/polish-sheet.js BEFORE_DIR AFTER_DIR OUTDIR      # before/after sheet (edit SHOTS)
pv check                                                                                 # lint, secrets, docs drift
```

`tools/pages-check.js` (links resolve under /plant-sim/, footer present) still runs as before; see AGENTS.md.

## Scoreboard

| Round | Date | Pages clean | Console errors | Sideways scroll | A11y misses | Contrast misses | SVG text | Print | Tests (pass/skip/fail) |
|---|---|---|---|---|---|---|---|---|---|
| 1 (baseline, by hand) | 2026-12-18 | 18/18 (pages-check) | 0 | 0 px everywhere | 5 unlabelled inputs, then 0 by hand checks | 1 (link blue 3.8:1, fixed) | – | – | 202/1/0 |
| 0.4.0 release tip, first ui-audit | 2026-12-19 | 1/21 | 1 (Campus on a phone not drawn within 15 s; did not repeat) | 0 views | 450 (361 hidden phone-menu Tab stops, 70 focus without a ring, 19 hidden menu button) | 24 (white on blue fills) | – | – | 277/1/0 |
| 2 | 2026-12-19 | **21/21** | 0 | 0 views | **0** | **0** | – | – | 283/1/0 (+6 in tests/polish.test.js) |
| 3 baseline (release tip 5f99bd2, round-3 checks) | 2026-12-19 | 21/21 (all checks 12/21) | 0 (2 at 15 s: Campus slow under load ~25) | 0 views | 0 | 0 | 8 (Campus chips 2.6:1, Ground in/out 2.9-4.1:1) | 9 (tiles hidden on 8 screens, 1 Controls block) | 283/1/0 |
| 3 | 2026-12-19 | **21/21 (all checks 21/21)** | 0 (slowest ready 4.2 s) | 0 views | 0 | 0 | **0** | **0** | 287/1/0 (+4 in tests/polish.test.js) |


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

## Round notes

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

1. **The units switch, as its own round** (IP / SI / both): one `UI.q(kind, si)` formatter in ui.js that reads a shell-level
   setting, then screen by screen (Campus, Boiler, Chiller, Heat pump, Ground, AHU, Buildings, Weather), each with a test that
   the switch changes its tiles. Controls and Trend logs already share `plant-sim.units`; start from that key.
2. **Loading states from one place**: `CampusShell.busy(el, text)` with `aria-busy`, for the Campus year (Download all),
   Scenarios runs and Trend-log runs; the fault line is done, the "working..." half is not.
3. **A glossary from one source** (MBH, COP, kW/ton, OAT, EWT ...) as `<abbr title>` stamped from docs/help.
4. **axe-core as a cross-check** on ui-audit (a pinned dev tool, `shield` first): ARIA roles and landmarks ui-audit does not count.
5. Canvas chart text is still unmeasured (pixels); a chart-colour check in the chart code would close it.
6. Campus map labels on a phone (carried since round 1).
