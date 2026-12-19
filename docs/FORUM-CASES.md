# Forum cases: real troubleshooting, cited

`cases/forum-cases.yaml` holds **61 real, solved HVAC troubleshooting cases** gathered 2026-12-19 from public technician forums
and trade articles, sorted by equipment family. They ground the Find the fault puzzles (and anything else here that claims
"this happens in the field") in what people actually saw, checked, guessed wrong and fixed. No page loads this file; it is
research for people and agents writing puzzles.

Check it: `python3 tools/forum-cases.py` (schema, ids, quote length, no @handles); `--table` prints the coverage table below;
`--verify DIR` re-reads every source page with defuddle (cached in DIR) and tests each quote word for word.

## Method

1. Search (built-in web search) per family: boilers, air handlers and economizers, VAV boxes, heat pumps, chillers and
   towers, pumps and hydronics, controls/sensors/networks. One research agent per family, same brief.
2. Read public pages only: robots.txt checked first, no logins, CAPTCHAs or paywalls, one page at a time.
3. Keep a case only if it closed: the fix was reported working, or the cause was confirmed. Every case carries a `status`:
   - `solved` (43): the fix was applied in this case and reported working (by the poster or the article's author).
   - `solved-peer` (10): another poster in the same thread had the same symptom and reports this fix worked for them.
   - `cause-confirmed` (8): the cause was confirmed (by the maker, the thread or the author), but no fix was reported.
4. Belief 0-1 per case (pramana): one forum thread 0.3-0.5; a trade article, or a thread plus an independent second source,
   0.5-0.65. Nothing here is above 0.65: these are field stories, not measurements.
5. Quotes verified: all 75 were re-read against their pages on 2026-12-19 (66 with defuddle; the 9 HeatingHelp ones in the raw
   thread HTML, because defuddle returns only a thread's first post there). All 75 match word for word.
6. `would_show` is the trend or reading that would have shown the fault early. Where the source did not say it, it ends in
   "(inferred)": our reasoning, not the poster's.

## Sources

75 sources: 53 forum posts, 22 trade articles. HVAC-Talk 38, HeatingHelp (The Wall) 11, ACHR News 9, Consulting-Specifying
Engineer 4, Plumbing & Mechanical / PHCP Pros 4, HPAC 2, Contracting Business 2, DIY Chatroom 2, NEBB 1, TractorByNet 1,
Straight Dope 1. Dates span 2004-2026 (some trade pages give none: `unknown`).
Not reached: Reddit (the search tool does not return it), Eng-Tips and the Schneider community (403 to our readers),
some manufacturer PDFs (403/406).

## Licences and privacy

The quotes belong to their authors. We keep each one short (at most 25 words), paraphrase everything else in our own words,
and always link to the source. The CC BY 4.0 licence on this repo's text (`LICENSE-CONTENT.md`) covers our paraphrase, the
schema and the analysis. It does not cover the quoted words. No usernames, handles, poster companies or towns are recorded.
Product names (boiler or chiller models) stay where the thread names them, because the fault often depends on the model.

## Schema

One list `cases:`; each item:

| field | what |
|---|---|
| `id` | `fc-<family>-NN` |
| `family` | boilers, ahu, vav, heatpump, chiller, hydronics, controls |
| `equipment` | genome-style subtype, e.g. `boiler/condensing`, `ahu/oa100`, `vav/fan-powered-series`, `heatpump/ground`, `chiller/centrifugal`, `hydronics/primary-secondary`, `controls/network` |
| `status` | solved, solved-peer, cause-confirmed (above) |
| `symptom_class` | one or two of: no-heat, no-cool, short-cycling, hunting, high-energy, noise, trip-lockout, low-flow, sensor-wrong, comms-loss, humidity, pressure, leak-water |
| `symptom` | what the occupant or tech saw |
| `checks` | what was checked, in the order reported |
| `wrong_guesses` | guesses and parts swapped that did not fix it |
| `root_cause`, `fix` | as reported |
| `would_show` | the trend or reading that would have shown it ("(inferred)" = ours) |
| `solved_evidence` | what in the source shows it closed |
| `sources` | `url`, `site`, `kind` (forum/trade/bulletin/guide), `date`, `quote` (verbatim, ≤ 25 words) |
| `belief`, `belief_why` | 0-1 and one line why |
| `in_find_the_fault` | an existing puzzle id when the **mechanism** is the same (not just the symptom), else null |

## Coverage (family × symptom; a case can count twice)

| family | cases | no-heat | no-cool | short-cycling | hunting | high-energy | noise | trip-lockout | low-flow | sensor-wrong | comms-loss | humidity | pressure | leak-water |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| boilers | 7 | 3 |  | 2 |  | 1 |  | 4 |  |  |  |  | 1 |  |
| ahu | 9 |  | 4 |  | 1 | 2 |  | 5 | 1 |  |  | 1 | 3 | 1 |
| vav | 7 | 3 | 1 |  | 2 | 3 |  | 1 | 2 | 1 |  |  |  |  |
| heatpump | 10 | 5 | 2 | 2 |  | 1 |  | 6 | 3 |  |  |  |  |  |
| chiller | 11 |  | 2 |  | 1 | 3 | 1 | 9 | 1 | 2 |  |  | 3 |  |
| hydronics | 7 | 1 | 1 |  |  | 3 | 1 |  | 3 | 1 |  | 1 | 1 | 1 |
| controls | 10 | 1 | 2 |  | 1 | 1 |  |  |  | 3 | 5 |  |  |  |

Subtypes: boiler condensing 4, steam 2, non-condensing 1; AHU VAV 4, constant volume 3, 100 % outdoor air 2; VAV cooling-only 2,
hot-water reheat 2, electric reheat 2, fan-powered series 1; heat pump ground 4, air 4, VRF 1, water-loop 1; chiller
centrifugal 8, screw 2, air-cooled 1; pumps 5, primary/secondary 2; controls network 5, actuator 3, sensor 2.

Already in Find the fault (same mechanism): boiler-shortcycle (fc-boilers-05), htg-valve-open (fc-vav-04, at a VAV reheat
valve), ch-lowcharge (fc-chiller-05, -10), pump-reverse (fc-hydronics-07), override (fc-controls-06, -07). The other 54
cases are new ground.

## Gaps

- **Below ~8 cases:** boilers, VAV, hydronics (7 each). Many HeatingHelp and HVAC-Talk threads were open questions with no outcome.
- **No solved case found:** cooling towers (fan, fouling, basin, bypass); chiller flow-switch or freeze trips; air-cooled
  condenser fans and head pressure; fan-powered **parallel** boxes; VAV minimums set wrong and k-factor balancing against a
  hood; static-pressure or PID hunting fixed by tuning; BACnet/IP broadcast storms; duplicate MS/TP MAC addresses; energy-recovery
  wheels, belts, filters; DST/schedule events.
- **Dropped (not closed), 9:** a steam kettling flush where the poster did not know which step worked; a wood-boiler design
  column; a VAV reheat valve and a parallel fan-box backdraft damper with no report back; a VAV damper-slip "field practice"
  note; a ghost-flow zone valve and a return-protection valve recommended but never reported installed; a mixing-valve
  design problem; an occupied-setpoint override with no report back.
- **Belief is low on purpose:** most cases rest on one thread. A second independent source per case is the cheapest upgrade.

## Ten proposed Find the fault puzzles (proposals only, not built)

Each names its cases, what the learner sees, the test that cracks it and a decoy from the existing library. "Fits" = runs on
today's practice building (AHU-1, Zone 1, B-1 + P-1, air-cooled CH-1).

1. **Chilled-water strainer plugged** (fc-ahu-07; fc-hydronics-02 for low dP at normal pump flow). Cooling valve 100 %,
   supply air warm, coil water ΔT wide. Test: strainer dP gauge. Decoy: coil-fouled (which keeps a normal water ΔT). Fits.
2. **Hot-water setpoint cut too low** (fc-vav-02). Morning zones cool with the heating valve wide open; HW supply sits at
   90 °F. Test: HW supply trend and B-1 controller setup. Decoy: clg-valve-closed / a stuck heating valve. Fits.
3. **Outdoor sensor reads warm (sun or masonry)** (fc-controls-08; fc-heatpump-07 for a jittering OA input). Outdoor reset
   gives water too cool on cold sunny mornings. Test: handheld outdoor thermometer in shade. Decoy: oat-open (that one fails out
   of range; this one is plausible). Fits.
4. **Leftover mixed-air low limit in the program** (fc-ahu-03; fc-ahu-04 for an outdoor-air override left on). On cold
   days the OA damper slams shut and return static trips. Test: read the sequence/program; trend MAT vs damper. Decoy:
   econ-stuck (the damper moves fine above 42 °F). Fits with a program view.
5. **Freezestat trips from a slow heating loop** (fc-ahu-01, fc-ahu-05). 100 % OA unit trips below ~18 °F; the heating valve
   overshoots and undershoots with a long lag. Test: a 1-minute trend of valve vs discharge. Decoy: decoy-tuning flips
   here (it *is* the answer). Needs a freezestat point and an OA-100 variant.
6. **Air-cooled condenser starved (dirty coil or hot-air recirculation)** (fc-chiller-06, -11 for high lift;
   fc-heatpump-10 for exhaust across a coil). On hot afternoons CH-1 is capacity-limited, high head, COP down. Test:
   condenser entering-air temperature vs outdoor air. Decoy: ch-lowcharge (normal subcooling here). Fits.
7. **Chilled-water flow overridden high / DP setpoint far above design** (fc-hydronics-01, fc-chiller-09). Low ΔT, both
   pumps run, chiller trips on low evaporator pressure or low flow. Test: priority array on the pump command; DP setpoint vs
   design. Decoy: decoy-undersized. Fits with a pump-command point.
8. **Waterlogged expansion tank** (fc-hydronics-03). HW pressure swings from near 0 cold to relief pressure hot, gurgling
   at start. Test: tank tap / pre-charge check, pressure trend. Decoy: decoy-air (here the air comes *with* the swing).
   Needs a loop pressure point.
9. **Intermittent flow-switch or safety glitch** (fc-heatpump-09, fc-heatpump-03, fc-chiller-04). CH-1 drops out for one
   anti-short-cycle period every few minutes; status points never show it at normal trend speed. Test: a min-max (fast)
   capture of the safety input. Decoy: ch-lowcharge. Fits; teaches trend resolution.
10. **Condensate trap plugged on a condensing boiler** (fc-boilers-02; fc-boilers-03 for vent recirculation). B-1 purges,
    tries three times, locks out; no heat. Test: the boiler's pressure-switch status during start, then the condensate drain.
    Decoy: decoy-flame (a lockout does happen here, but the cause is air-side, not the flame rod). Fits with a B-1 lockout code.

Next after these: VAV puzzles (fc-vav-01 area/diameter config, fc-vav-03 airflow switch, fc-vav-06 series fan speed) once the
VAV genome lands; MS/TP puzzles (fc-controls-04 Max Masters, -05 Max Info Frames) for a networks screen.
