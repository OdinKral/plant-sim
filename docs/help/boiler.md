# Boiler screen: help

*What it is for:* building a feel for why a hot-water boiler plant's efficiency lives and dies on the temperature of the
water coming back to it. Everything is made up: the plant, the campus, the climate, the "typical" boilers.

## What the screen shows

- **The plant this hour:** a plain drawing of one boiler (burner, heat exchanger, flue, gas and air), the primary and
  secondary pumps and the common pipe between them. The flame grows with the firing rate and blinks when the burner cycles; the water moves at its real flow (faster dashes, more flow; no dashes, no flow), each pipe is coloured by its temperature (blue cold, red hot, the strip on the drawing is the key), and fans, compressors and pumps turn only while they run. Click a number on it to open its maths. If your device asks for less motion, the drawing holds still and keeps every number. On a phone, swipe it sideways.
- **The hour you pick** (outdoor air slider): the heating load, the supply temperature the reset schedule asks for, the
  water coming back from the buildings, the water actually entering the boilers, the flue gas temperature next to its dew
  point, how many boilers run and how hard, efficiency, gas, CO₂ and cycling. Click any tile to see its formula, the
  numbers that went in, and one plain sentence.
- **Why condensing needs cold return water:** efficiency against the water entering the boiler at four firing rates
  (with the 80 °F rating-test point marked), and the flue gas dew point against excess air.
- **Where the fuel goes:** heat into the water, latent heat lost up the flue, hot dry flue gas, jacket and purge losses, and the
  other start-up losses of cycling (C_D).
- **Why short-cycling wastes fuel:** one boiler's efficiency across low loads, with no C_D, this page's C_D and C_D 0.25.
- **One day, hour by hour:** temperatures, efficiency and firing, boilers on and cycles, gas.
- **The season:** four reset schedules compared over a made-up year (efficiency, hours condensing, gas, cost, CO₂, heat not
  delivered), and season efficiency against the mild-weather supply temperature for both pipings.
- **Calculation sheet:** the whole chain from the weather to the gas meter.

## The physics in plain words

1. Natural gas is mostly methane. Burning one molecule makes one CO₂ and **two water** molecules. With the extra air a
   burner needs, the water vapour is about 15 % of the flue gas, so it condenses below about **130 °F (54 °C)**.
2. Condensing gives back the vapour's latent heat, about a tenth of the fuel. That is the whole difference between
   ~87 % and ~95 %.
3. The flue gas leaves a few degrees above the **coldest water it touches: the water coming in**. So the return
   temperature, not the supply, decides whether a boiler condenses.
4. More excess air dilutes the vapour, which lowers the dew point and carries more heat up the flue.
5. At low fire the same heat exchanger handles less gas, so the flue leaves colder (better). Below the burner's
   minimum fire it has to cycle on and off. The casing loses heat all the time, and every restart blows cold air through.
   Each start also costs fuel (purge air, warming metal and water back up); books lump it all into one cycling degradation
   coefficient C_D (0.15-0.25, Wijeysundera 2016, p. 642): fuel = steady fuel ÷ (1 − C_D·(1 − run fraction)). This page uses
   0.2; the **Why short-cycling wastes fuel** chart and the C_D slider show it (added 2026-12-19).
6. Outdoor reset lowers the supply in mild weather. Radiators give off heat in proportion to how far their water is above
   the room, so cooler supply means the valves open further and the water comes back colder.
7. **Primary/secondary piping** lets the boiler pumps move more water than the buildings use. The extra hot water runs
   through the common pipe and *warms the boiler inlet*, which can undo the reset. Three-way valves do the same at each coil.

## Three things to try

1. **Kill condensing with a decoupler.** Primary/secondary, 40 °F outside: compare "Into the boiler" with "Back from the
   buildings". Switch to variable primary and watch the efficiency and the season's condensing hours jump.
2. **Few at high fire or many at low fire?** With variable primary, choose "many at low fire": gentler burners, colder flue,
   better efficiency. Go back to primary/secondary: every extra boiler adds its own pump flow, and the blending eats the gain.
3. **Reset deep, then find the floor.** Drag "Supply at mild weather" down. The season table shows efficiency and
   condensing hours rising until the radiators can no longer put out enough heat ("heat not delivered"). Then try
   three-way valves.

## How sure is it?

The combustion, dew point and efficiency-by-losses are checked against a textbook example and the IAPWS steam equations.
The heat exchanger's approach temperature, jacket loss and cycling constants are *typical*, not any product's. The
screen's "How sure is this?" table gives each piece with what it leaves out.
