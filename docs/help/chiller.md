# Chiller plant screen (`chiller.html`)

A made-up chilled-water plant: one to six identical chillers in parallel, a cooling tower cell for each, and the pumps
between them. Pick the kind of chiller, set this hour's campus load and weather, and see what the plant does and what it
costs in kW. Everything here is invented. The chiller curves are ASHRAE's generic "minimally compliant" sets, not any
maker's machine.

## What it shows

- **Tiles:** plant kW/ton (chillers + tower fans + pumps), chillers alone, how many chillers run and why (load or flow),
  load on each chiller, condenser water, ΔT across the chillers, the supply water the buildings get, refrigerant lift and
  how close the chiller gets to Carnot, tower fan speed and approach, pump power, free cooling and load not met.
  **Click any tile** to see its formula, the numbers that went in, and one plain sentence.
- **The plant this hour:** a plain drawing of one chiller (evaporator, compressor, condenser, expansion valve), the cooling
  tower, the pumps and the decoupler between the plant and the buildings. the water moves at its real flow (faster dashes, more flow; no dashes, no flow), each pipe is coloured by its temperature (blue cold, red hot, the strip on the drawing is the key), and fans, compressors and pumps turn only while they run. Click a number on it to open its maths. If your device asks for less motion, the drawing holds still and keeps every number. On a phone, swipe it sideways.
- **Charts:** kW/ton against part load at several condenser temperatures; the lift picture (COP against lift, with the
  Carnot ceiling); the plant's power split against load; kW/ton against wet bulb; tower approach and fan power against fan
  speed; two low-ΔT charts; and pump power against flow (the cube law, with and without a pressure setpoint).
- **Calculation sheet:** the whole chain for this hour, from the load to the meter. Click a row to open it.

## The physics in plain words

- **A chiller is a heat pump running uphill.** It takes heat out of the chilled water and dumps it, plus all the
  electricity it used, into the condenser water (or the outdoor air for an air-cooled machine).
- **Lift is the hill.** The gap between the refrigerant's condensing and evaporating temperatures. Less lift, less work.
  Warmer chilled water and colder condenser water both cut lift. Carnot sets the ceiling; real machines reach about half
  to two-thirds of it.
- **Part load:** capacity and power follow three curves (temperatures and load) from ASHRAE 90.1. The tests check that
  they reproduce the published full-load and IPLV ratings.
- **The tower** cools water toward the outdoor wet bulb but never reaches it (the "approach"). The fan sets the airflow:
  half speed gives half the air for one-eighth of the power.
- **Low ΔT syndrome:** if the coils send water back only a little warmer, the same load needs much more water. Then more
  chillers run for flow, not load, each one lightly loaded. If they do not start, warm return water flows backwards
  through the decoupler and the buildings get warmer supply water.
- **Free cooling:** on cold days the tower alone can make water cold enough to pre-cool the return through a plate heat
  exchanger, so the chillers do less or stop.

## Three things to try

1. **Make low ΔT happen.** Drag "ΔT the coils give back" from 10 °F to 4 °F and watch a chiller start for flow. Then set
   staging to "on load only": the supply water to the buildings warms up and load goes unmet.
2. **Reset the condenser water.** Set the wet bulb to 55 °F and switch condenser water reset off and on. The chillers use
   less power, the tower fans more. On the lift chart the "now" dot moves left.
3. **Find free cooling.** Turn the economizer on, set the load to 300 tons and lower the wet bulb from 60 °F. Below
   about 45 °F the tower carries part of the load, and lower still all of it.

## Limits

One hour at a time and steady state: no thermal mass, no start-up, no cycling losses beyond false-loading. Identical
chillers only. The economizer gets all tower cells but one. When the chillers' ΔT is low, the coils' return temperature
is held at the slider value. Not a design tool.
