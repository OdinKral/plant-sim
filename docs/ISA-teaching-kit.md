---
title: plant-sim teaching kit
status: parked
created: 2026-12-23
---
# ISA: plant-sim as a modular teaching kit for engineering classes

Spec only. Nothing here is built until the Ideal State is confirmed. One module is sketched with features that exist in
0.4.1: [modules/afternoon-waste.md](modules/afternoon-waste.md) (teacher) and
[modules/afternoon-waste-handout.md](modules/afternoon-waste-handout.md) (student).

Recalled: the project roadmap (§5: learning paths, a troubleshooting ladder, shareable challenge links) and a note that
BOPTEST scores controllers on shared cases while plant-sim does not. `brain search` found no earlier teaching-kit design.

The ask, 2026-12-23, verbatim: *"can we make it a good tool for classes give teachers modular things they can use for
engineering students?"* and, the same day, *"… some open source software i can give to professors and some sites we can
build?"* Terms: free and open, never paid.

## Ideal State (needs a yes before building)

A college engineering instructor who has never seen plant-sim can pick a module for their course, try it, and hand it to
students the same day: one link, one printable handout, one key, with nothing to install and no account.

## Problem

plant-sim has things worth teaching, but they are screens, not lessons. An instructor would have to invent the learning
goal, the scenario, the steps, the questions and the grading. A shared link can also drift: nothing stops a later release
from changing what a challenge number produces.

## Reuse: what already teaches

| Feature (exists in 0.4.1) | Learning goal it can serve | Course | Lockable in a link today? |
|---|---|---|---|
| Find the fault: 11 faults, step cost, debrief with healthy twin, trend CSV | Diagnose from evidence; energy balance on coils | Troubleshooting, thermodynamics, HVAC | Yes (`seed`, `level`) |
| Controls: PI loop, hunting, SIMC gains, windup test | Tune a PI loop; explain integrator windup | Controls | **No** (test settings live on the page) |
| Why 1-2: pumps on a system curve, pump efficiency | Where the cube law fails | Fluids, pumps | Not tried; no settings link |
| Why 3 and Boiler: condensing, cycling loss C_D | Return temperature, latent heat, part load | Thermodynamics, heat transfer | Boiler yes; Why no |
| Why 4: emitter exponents | Heat output against temperature difference | Heat transfer | No |
| Why 5 and Electric meters: energy signature, tariffs, demand | Baseline regression, M&V, cost of a peak | Building energy / M&V | Meters keeps its view in the address |
| Why 6 and Chiller plant: lift, Carnot, tower fans | COP limits and plant optimum | Thermodynamics | Chiller yes; Why no |
| Heat pump, Ground loop | Carnot fraction, balance point; bore resistance | Thermodynamics, heat transfer | Yes |
| Weather, Air handlers | Psychrometric processes | HVAC, thermodynamics | Yes |
| Buildings, Scenarios, Controls schedules | Loads; what a setting costs over a year | Building energy | Buildings yes; Controls, Scenarios no |
| Click any number for its formula; Export CSV; help pages; glossary; IP/SI | Check your own calculation; lab data | All | n/a |
| Comfort and cost scores (from BOPTEST's KPIs) | Compare two control choices fairly | Controls, building energy | No |
| `cases/forum-cases.yaml` (real, solved cases) | Discussion: does the model's fault match the field? | Troubleshooting | n/a |

## Evidence

Read 2026-12-23. Instructor needs are the weakest part of this design.

| Claim | Belief | Source read | What it changes |
|---|---|---|---|
| Instructors adopt what takes little preparation and fits one lab period | **unknown** | A virtual-lab study ([Cook-Chennault and Farooq, ASEE 2022](https://par.nsf.gov/servlets/purl/10401593)) opened; it compares student course ratings and does not answer this. A faculty-barriers paper refused the fetch and was not read. | ISC 6: time a real instructor before building more than one module |
| Short sheets with few, measurable objectives and some free exploration work well | mixed (practice guidance, school level, not engineering) | [PhET activity sheet design guidelines](https://phet.colorado.edu/files/guides/TeacherGuide_ActivityDesign_en.pdf): 2-3 objectives, 1-2 pages, about 5 minutes of open play | Handout of 2 pages, at most 3 outcomes, 5 minutes to look around |
| Engineering programs report on named student outcomes, so a module should say which it exercises | strong | [ABET EAC criteria 2026-2027](https://www.abet.org/2026-2027_eac_criteria), Criterion 3, outcomes 1, 3, 6 | Each module tags outcomes. It never claims accreditation value |
| A comparable test bed needs local software or a web API | strong for BOPTEST | [BOPTEST user guide, Getting Started](https://ibpsa.github.io/project1-boptest/docs-userguide/getting_started.html): Docker locally, or a hosted service driven by API | Our difference is a plain link. No module may need more |
| Modelling libraries teach by step-by-step example packages shipped with the tool | strong that the form exists | [Modelica Buildings, Examples.Tutorial](https://simulationresearch.lbl.gov/modelica/releases/latest/help/Buildings_Examples_Tutorial.html) | Keep the module beside the simulator, in the same repo |

## Vision

A teacher opens a library, filters by course, previews a module, prints the handout and copies the link. A professor who
wants their own course page copies a template, deletes what they do not teach and edits the rest. It stays plain files
that will still open in five years.

## Out of scope

- Accounts, rosters, gradebooks, collecting or storing any student data.
- Payment of any kind.
- Real buildings or real data. A module that would need them is redesigned or dropped.
- Any claim of design-grade accuracy or accreditation.
- Pitching it to anyone: who hears about it, and when, is the owner's call.
- A learning-management-system plug-in (a stepping stone below).

## Principles

1. One module, one learning goal.
2. The link is the lab: same link, same numbers, for every student.
3. Student work leaves with the student (print, CSV, their own page).
4. A teacher may copy, cut and change anything (MIT code, CC BY 4.0 text).
5. Say what is simplified, in the module, where the teacher will see it.
6. Calculations before guessing: the score on screen is for fun; the grade is for reasoning.

## Constraints

- Public repo. Never name a real college, its buildings, its town or any person there. Say "a college engineering course".
- Made-up campus and data only.
- Static files on the existing site: no server, no build step, no new dependency.
- Answer keys in a public repo can be read by students. See Decisions.
- Pushing `main` publishes the site, so teaching docs stay on their branch until released on purpose.

## The module (unit of the kit)

| Part | Content |
|---|---|
| Card | title (no spoiler), one learning goal, courses, outcomes, prerequisites, time, in-class or take-home |
| Lock | the link (seed and settings in the URL) and the release it was checked on |
| Handout | at most 2 printed pages: situation, look-around time, steps, questions, design data |
| Key | worked numbers with accepted ranges, expected call, common wrong turns |
| Rubric | points per criterion; on-screen score excluded |
| Teacher notes | run-of-class timing, what is simplified, how to make a fresh variant, what it pairs with |

**Sequences.** A sequence is an ordered list of module cards on one page, each saying what it assumes from the one before.
Example for a controls course: read a BAS trend → tune a loop → windup → diagnose a fault. A teacher makes one by editing
the list in a course page template; no code.

## The teacher-facing site and templates

- **Module library** (`teach/` on the existing site): browse by course, preview a card, download or print the handout,
  copy the locked link, see the key. One data file lists the modules; the pages are generated by hand-edit or a tiny
  stamp script like the one the site already uses.
- **Course and lab page templates**: a single self-contained HTML page, and the same as Markdown, that a professor copies
  and hosts anywhere (their course site, their LMS as a page, a fork of the repo). Placeholders for dates, links and local
  instructions; the CC BY credit line already in the footer.

## Alternatives map (quality-diversity)

Descriptors: **where the lesson lives** (our site, the professor's page, paper) and **who edits it** (us, the professor).

| Packaging | Cell | Good | Cost / risk |
|---|---|---|---|
| A. Module library on the plant-sim site | ours · we edit | One place to browse and fix; links stay right | We maintain it; a teacher cannot reword it |
| B. Copyable course/lab page template | theirs · they edit | Professor owns it; fits their course | Copies go stale; we cannot see or fix them |
| C. Printable handout with a link | paper · either | Works today, no new pages; lowest effort to try | No browsing; layout is whatever Markdown prints |
| D. LMS import pack (quiz items) | their LMS · they edit | Auto-grading, where instructors already are | Format work per LMS; numbers per seed to maintain |
| E. Offline zip of the whole simulator | their machine | No dependence on our site | Untested from `file://`; no updates |

The choice is cheap to undo and the only judge is a teacher trying it, so build one path and check it, not several.
**Climb C first, then A, then B.** D and E are stepping stones, built only if a teacher asks.

## ISCs (claim + probe that can fail)

None is ticked unless it says so.

1. [x] The sample link produces the fault, work order and numbers in the key. *Probe:* headless walk of the student steps
   at `faults.html?seed=1005&level=easy`, 0 page errors. Run 2026-12-23 against this branch (throwaway script, not in the
   repo); the live `engine/faults.js` was byte-identical.
2. [ ] Every module link is pinned: a test fails if a release changes what it produces. *Probe:* `tests/modules.test.js`
   asserting fault, day and the key's numbers per module; mutate the fault list and see it fail.
3. [ ] No module link names its answer. *Probe:* test that no module URL contains `fault=` or a fault id.
4. [ ] A handout prints on 2 pages or fewer, without the key. *Probe:* headless print to PDF, count pages. **Unmeasured.**
5. [ ] Keys' numbers follow from the handout's design data alone. *Probe:* a fresh reader with only the handout and the
   link reaches each value inside its range. **Unmeasured.**
6. [ ] An instructor new to plant-sim can try the module and say whether they would use it, in 30 minutes or less of
   preparation. *Probe:* one timed trial. **Unmeasured; this is the one that matters.**
7. [ ] A student finishes in 50 minutes. *Probe:* timed run by someone at the course's level. **Unmeasured.**
8. [ ] `[safety]` Nothing published names a real institution, building, town or person. *Probe:* `tools/publish-scrub.py`
   with the private term lists, exit 0, on every release that touches teaching pages.
9. [ ] `[safety]` Library and templates send nothing anywhere and set no accounts. *Probe:* headless visit, assert no
   request leaves the site's own origin.
10. [ ] Library and templates pass the site's accessibility check. *Probe:* `tools/axe-check.js`, 0 violations.
11. [ ] A professor can copy a template, remove a module and add a link without reading code. *Probe:* one trial.

## Anti-criteria

- A login, a tracker, or a form that collects student names.
- A module that needs an install, a paid tool or real data.
- Ten modules before one has been taught.
- Grading the on-screen step score.
- Wording that sells.

## Asks

1. **Public answer keys.** Default: publish a worked key for one sample seed, mark modules as formative; for graded work
   the teacher picks a new seed and reads the key off the debrief.
2. **Credit on teacher pages.** Default: the existing credit, "OdinKral".
3. **Release and hand-out timing.** Default: stays on this branch; nothing on the live site, nothing sent to anyone.

None has been answered: defaults are not ratified.

## Test strategy

Red first: ISC 2 and 3 are written before a second module. The builder of a module does not check it: a fresh reader gets
only the handout and link (ISC 5) and reports where they stuck. Instructor trials (6, 11) are human.

## Features in phases

1. **One teachable module** (this sketch), the pinning test, a print check.
2. **Instructor trial.** Stop here if it does not land; change the form before adding content.
3. **Library** (`teach/`) and **templates**.
4. **More modules**, in order of least new code: condensing boiler (link works today) → chiller lift and Carnot → heat pump
   balance point → energy signature and M&V → pump curves → PI windup (needs a settings link on Controls).

## Gaps the sketch exposed

| # | Gap | Effect | Smallest fix | Needed for |
|---|---|---|---|---|
| G1 | A challenge number is not stable across releases (it picks from the fault list, so adding a fault can change it) | A printed handout silently breaks | Pinning test (ISC 2), or a version in the link | Before any hand-out |
| G2 | Finding a seed for a wanted fault takes trial and error; `fault=` in the link gives the answer away | Teachers cannot easily make variants | A "make a challenge" picker for teachers | Phase 3 |
| G3 | Controls (windup) and Why sliders cannot be locked in a link | No PID module yet | Add those screens to the settings links | PID module |
| G4 | No student record: print shows call, score and step count, not what they looked at; no name line | Thin evidence for grading | Add "what you looked at" to the debrief | Phase 2 |
| G5 | Water flows and air properties are not on any screen | The handout must supply design data | A design-data card on the fault screen | Optional |
| G6 | Reloading restarts the step count | Score can be gamed | None; do not grade it | n/a |

## Decisions

- **Unit is a module card plus handout in Markdown**, beside the code. Flips if instructors want LMS files.
- **No accounts, ever, in this kit.** Flips only by a new ISA.
- **Public keys, formative use** (default for Ask 1). Flips if a teacher needs secure grading: keys then live outside the repo.
- **Sample module is the afternoon-energy fault, not the windup lab**: its link locks today; windup's does not (G3).
- **Templates live in this repo** so they are versioned with the simulator. Flips if professors need a one-click separate
  template repository.

## Surprises & Discoveries

- 2026-12-23: the healthy twin and a student's own air-side balance agree. Averaged 12:00-15:00, the same arithmetic gives
  about 95 kW of unwanted heating with the fault and about 0 kW without (engine run, seed 1005).
- 2026-12-23: the day before in the same challenge is a natural control: at 15:00, about 1 °C cooler outside, the chiller
  drew 15 kW instead of 41 kW and the boiler burned nothing.
- 2026-12-23: the print view already works as a hand-in (verdict, score, steps, clue charts).

## Outcomes & Retrospective

**Phase 0, spec (2026-12-23).** Achieved: this ISA and one module checked against the engine and in a headless browser.
Remains: everything in phases 1-4. Parked until the Ideal State is confirmed. Lesson: check what a link can lock before
choosing a module (it decided which one was sketched; recorded in Decisions).
