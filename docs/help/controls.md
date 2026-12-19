# Controls: help (for people)

*Everything on this screen is invented: a made-up college, made-up schedules, "typical" sequences. Nothing comes from a real site.*

## What it shows

The operator's view of a building automation system, in one place: **when** each building is occupied (schedules), **what
temperature** it should hold (setpoints), **how the water and air temperatures move with the weather** (resets), and **how the
control loops behave** (PI tuning). Change anything and the bottom card re-runs a week of that building before and after, so
you see what it costs or saves.

- **Left: the points tree.** Campus (holidays, default setpoints, optimal start), each building (schedule, setpoints, override),
  the plant (hot and chilled water resets), the air handlers (trim and respond), and the PI loops. An orange dot = changed.
- **Middle: the panel** for what you picked.
- **What this changes:** pick a building and a week; it runs the building model with `config.js` as served ("before") and with
  your changes ("after"): zone temperature, heating and cooling energy, peak heating, occupied and warm-up hours, and hours the
  room was off its setpoint while occupied. Green = better, red = worse, always with the number.
- **Your changes:** the list of what differs from `src/config.js`. Save them as a **scenario** (the scenarios screen compares
  them side by side), copy a **controls block** to paste into `src/config.js` (that makes them the campus defaults), or put
  everything back.

## The panels

- **Schedule.** A week grid like a BAS schedule object. Blue = occupied, amber = standby, grey = unoccupied (night setback).
  Drag a block to move it, drag its ends to stretch it (15-minute steps), click empty time to add two occupied hours,
  double-click to switch occupied ↔ standby, × to delete, or type the day (`06:30-18:00 occ, 18:00-21:00 standby`).
  The base schedules are **occupied whenever people are in** (more than 5 % of the building's people, from its type's
  profile on the Buildings screen); standby is only for empty evening hours. Standby and unoccupied bring in no outdoor
  air and use the setback, so a schedule that ends while people stay makes them cold, unventilated and counted as
  discomfort on the Scenarios screen's standard scores (fixed 2026-12-18, when that score first ran).
  **Holidays** (campus-wide) make the day unoccupied, and the building is closed: nobody comes in. A building that runs
  through holidays (the residence hall) keeps its people.
  **Exceptions** belong to one building and beat both ("open day on 15 March, 09:00-13:00"). *Check a moment* tells you the
  mode at any date and time and which rule decided it.
- **Setpoints.** Heating and cooling for each mode. Cooling must sit at least the dead band above heating, or the two would
  fight; if you squeeze it, the controller pushes cooling up and the screen says so. Occupied heating 21 °C (69.8 °F) and
  cooling 24 °C (75.2 °F) are the edges of the comfort band the standard scores use, so the base campus scores no
  discomfort. Every building uses the campus setpoints (the gym had its own 19 °C until 2026-12-18).
- **Override (priority array).** Like BACnet's 16 command priorities: the schedule writes at 16, an operator at 8; the strongest
  filled slot wins until it is released. Try overriding a building to occupied and look at the week: it runs all weekend.
  That is the classic forgotten override.
- **Optimal start.** Before an occupied block the building warms up from night setback at full heat, with no outdoor air.
  How early: t = τ · ln((T_eq − T₀)/(T_eq − T_set)), where T_eq is where full heat would take the room. τ (hours) starts from
  the building's own time constant and is learned from each morning. Colder nights → earlier start, up to the "latest start".
- **Hot water / chilled water reset.** A straight line between two points, flat outside them. Drag the ends. Cooler water in
  mild weather means less loss and better boiler condensing; warmer chilled water on mild days means an easier chiller.
- **Trim and respond** (discharge air temperature, duct static pressure), ASHRAE Guideline 36 style with typical numbers. Every
  few minutes, count the zones that are short (requests); ignore the first few; with none, trim a little; with some, respond
  by requests × a step, capped. The setpoint drifts down to the least pressure (or the warmest air) that still keeps the
  neediest zone happy. The chart runs a made-up day of requests.
- **PI loops.** A PI controller on a made-up process (gain, time constant, dead time). Move the P gain and integral time and
  watch the step response: *stable*, *oscillatory but settles*, or *hunting*. **Make it hunt** shows what too much gain and too
  little integral time do (the output slams 0-100 %, the valve wears out). **SIMC gains** (Skogestad 2003) is a safe start.
  **Windup test** (2026-12-19): a setpoint step while the valve is stuck, then freed, with anti-windup switched off. The output
  rides to 100 %, the integral keeps growing, and when the valve frees the loop overshoots far past setpoint; the grey line is
  the same loop with anti-windup on. You can also set the step size, the stuck time and the switch yourself. The "why" panel
  under the charts explains it (Åström & Hägglund, *Advanced PID Control*, §3.5, p. 76).

## Units

IP (°F, in. w.c., MMBtu, MBH) or SI (°C, Pa, kWh, kW): the button at the top of the tree. Everything is stored in SI.

## Where your changes live

In this browser only (localStorage `campus-sim.controls.working.v1`) until you save a scenario (`campus-sim.scenarios.v1`) or
paste the controls block into `src/config.js`. Other screens read `src/config.js` as served.

## Things to try

1. Alder Hall, week of 15 January: add a 2-hour Saturday morning block. Heating goes up by more than two hours' worth: the
   building has to warm up from its weekend setback first (watch the warm-up hours).
2. Turn optimal start off (Campus → Optimal start) and compare hours off setpoint on a cold Monday.
3. Hot water reset: drag the mild end from 43 °C down to 35 °C. Then open the PI loop "Hot water supply" and make it hunt.
