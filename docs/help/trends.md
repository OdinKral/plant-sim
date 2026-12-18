# Trend logs: help (for people)

*Everything on this screen is invented: a made-up college, a made-up town's weather.*

## What it shows

A **trend log** is how a building operator reads a building over time: pick some points (an outdoor temperature, a heat pump's
output, a room's temperature), pick a time range, and see them as lines. This screen does that for the simulated campus,
and lets you save what you see as a **CSV file** you can open in a spreadsheet.

Three steps, left to right:

1. **Log a run.** Choose what to simulate (a weather year, or the heating plant with four buildings), a start date and a length
   (a day, a week, a month, a year). The simulation runs in a second or two and every point is recorded at each step.
2. **Pick points.** Tick them in the tree (campus → building → point, plant → machine → point) or search ("dew point", "heat pump").
   Up to eight at a time. *Outdoor air* is always on top: temperature, humidity, wet bulb, dew point and enthalpy, one click each.
3. **Read and export.** Hover the chart to read a time. Wheel zooms, drag pans, double-click shows the whole log (phones: use
   the + − buttons and drag). The table underneath gives min, average and max for what is on screen. **Export CSV** saves
   exactly the points and time range you are looking at (or the whole log, your choice).

## The physics, in plain words

- **Outdoor air** is described by a few numbers. *Dry bulb* is the plain thermometer reading. *Relative humidity* is how full
  of water vapour the air is compared with the most it could hold at that temperature. *Dew point* is the temperature at which
  the air would be full: if a pipe is colder than that, it sweats. *Wet bulb* is what a wet-wicked thermometer reads, because
  evaporation cools it; a cooling tower can never cool water below it, so it matters for chillers. *Enthalpy* is the total
  heat in a pound of air, warmth and moisture together; an economizer compares outdoor and indoor enthalpy to decide whether
  outside air is "free cooling" or extra work.
- **Rolling up.** A day of 5-minute readings is 288 numbers. "Hourly" or "daily" replaces each hour or day with one number:
  the *average* (the default), the *minimum*, the *maximum*, or the *last* value. On/off points use the last value by
  default; choose *average* to read them as "on 52 % of the time", or *maximum* for "was on at any time".
- **Units.** The simulation works in SI (°C, kW, kg/s). Press **IP** or **SI** to show °F, MBH, tons, gpm, cfm or the metric
  originals. The CSV header says which: `CAMPUS/WEATHER/OAT [degF]`.
- **Point names** read like a building automation system: `CAMPUS/ALDER/ZONE_T` is Alder Hall's room temperature,
  `PLANT/HP-1/HEAT` is heat pump 1's output. The scheme is in `docs/POINTS.md`.
- **On/off lanes.** On/off and stage points are drawn as little strips under the chart so they never hide the lines.

## Three things to try

1. **Find the dew-point squeeze.** Open the weather year, show *outdoor temperature* and *dew point*, zoom to a week in July.
   Watch the gap between them open in the afternoon and close at dawn. When they touch, it is foggy or raining; that is the day
   a cooling coil works hardest removing water.
2. **Catch the heat pump giving up.** Run the *heating plant* for a week of *Cold snap*, show *PLANT/HP-1/HEAT*, *PLANT/HP/COP* and the
   outdoor temperature (right axis). As it gets colder the heat pump's COP falls, then it locks out and the boilers take over.
3. **Take your data elsewhere.** Zoom to one week, choose *hourly*, press Export CSV, and open the file in a spreadsheet: one
   column per point, units in the header, ISO timestamps. Try the "Excel-friendly time" box if your program does not read the `T`.

## Good to know

- Your last log and your chosen points are kept in this browser only; nothing is sent anywhere.
- The weather here is a stand-in generator until the campus weather engine is joined; the plant run derives humidity from
  temperature. The status line under *Log a run* says which.
- A screen that adds new points (a chiller, a heat pump) shows up in the tree automatically, "not in this log" until you
  run something that feeds it.
