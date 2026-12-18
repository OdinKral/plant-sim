# Campus: help (for people)

*Everything on this screen is invented: a made-up college, its five buildings, its plant and its town's weather.*

## What it shows

**The machines** (under "Central plant this hour") draw the plant at the hour you pick: the well field and the heat pumps,
the boilers after them on the hot-water supply, the chillers and the cooling tower on chilled water. It follows the hour
slider and Play. The water moves at its real flow (faster dashes, more flow; no dashes, no flow), each pipe is coloured by its temperature (blue cold, red hot, the strip on the drawing is the key), and fans, compressors and pumps turn only while they run. Click a number on it to open its maths. If your device asks for less motion, the drawing holds still and keeps every number. On a phone, swipe it sideways.

The whole campus at one hour, with every part connected: the **buildings** make heating and cooling loads, their **air
handlers** turn those into coil loads, the **hot-water and chilled-water loops** carry them to the **central plant**, and the
plant's machines (two ground-source heat pumps, three boilers, three chillers) make the heat and the cooling. The **electric
meter** and the gas meter add it all up. Every hour the screen checks that the energy balances: what the buildings need equals
what the machines make, plus anything they could not make ("unmet").

- **The site map**: red pipes carry hot water and blue pipes chilled water, and a thicker pipe carries more load. Click a
  building to open it on the Buildings screen at the same day and hour, a machine chip (GHP, B, CH) to open that machine,
  or the well field to open the Ground loop.
- **Tiles**: outdoor air, loads, the heat pumps' share, electricity, gas, CO₂ and cost this hour. Click one to see its
  formula.
- **Energy balance this hour**: the check, in kW, for heat, cooling and electricity.
- **Tables**: each building and its air handler, each machine (what it makes, what it uses, how efficient it is, the water
  temperature it sends out), and each loop.
- **The day**: stacked bars of which machine carries the load each hour, the loop temperatures, and electricity by end use.
- **The year**: every hour of the year as a dot, load against outdoor air. Where the heating line crosses zero is the
  campus *balance point*. The year first appears as a quick estimate, then the full model replaces it after 10 to 30 seconds
  (the line under the chart counts the seconds).

## Settings (left, or below on a phone)

- **Which day / Day of the year**: a design day (the coldest or hottest the plant is sized for) or any day of the
  weather year.
- **Shift every hour by**: makes the whole weather colder or warmer by that many degrees.
- **Hold the outdoor air at one temperature**: a steady test, as if the weather stood still.
- **Electric demand limit**: above it, the chillers give up cooling until the meter is under the limit. The peak drops and
  the rooms run warm.

The address bar keeps the settings, so a link opens the same view: `campus.html?day=cooling&hour=15&limit=700`
(`day` = heating, cooling or a day number 1–365; `hour` 0–23; `shift` in °F; `hold` in °F; `limit` in kW).

## Three things to try

1. **Watch the morning warm-up.** Pick the heating design day and play the early hours. The air handlers switch to warm-up
   before people arrive, so the plant ramps up early.
2. **Watch the heat pumps hand over.** Pick a January day and slide the outdoor air colder. The heat pumps carry less and
   the boilers more, and the gas, CO₂ and bill tiles follow.
3. **Move the balance point.** In the year chart, shift the outdoor air warmer. The heating dots slide left and cooling
   grows.

## What it simplifies

Pumps run at a fixed head, the tower fans are a simple formula, and the ground-loop water temperature is a formula too,
not the Ground loop screen's full model. All the machines feed one common header in parallel. A real hybrid plant would put
the boilers after the heat pumps, which matters on the coldest hours (the table shows the supply temperature falling short).
"How sure is this?" at the bottom of the screen lists every layer, what it simplifies and how it is checked.

## Keyboard

Tab reaches the Play button, the hour slider, every map item and every tile. The arrow keys move a slider, and Enter opens a
tile's maths. The full list is on [Start here](help.html?s=start).
