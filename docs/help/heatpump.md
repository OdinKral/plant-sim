# Heat pump screen (help)

**What it shows.** One made-up heat pump, either air-to-water (it takes heat from the outdoor air) or water-to-water
(it takes heat from the ground loop, or from water at a temperature you set). It can make hot water (heating) or chilled
water (cooling). The tiles at the top are this hour: the real COP, the best COP physics allows (Carnot), how much of
that the machine gets, its capacity right now, the electricity it draws, the refrigerant's hot and cold temperatures,
the pressure ratio, any capacity lost to frost, the outdoor temperature below which backup heat must help (the balance
point), how much backup that is on the coldest design day, and what a heat-recovery unit would get. Click any tile,
or any row of the calculation sheet, to see its formula, the numbers that went in, and one plain sentence on what it means.

**The heat pump this hour** is a plain drawing: the building's water on the left, the source (outdoor air, the ground loop
or source water) on the right, and the refrigerant loop between them through the compressor and the expansion valve. Which
exchanger is the condenser flips with the mode, and so does the refrigerant's direction (a reversing valve does that in a
real unit). The water moves at its real flow (faster dashes, more flow; no dashes, no flow), each pipe is coloured by its temperature (blue cold, red hot, the strip on the drawing is the key), and fans, compressors and pumps turn only while they run. Click a number on it to open its maths. If your device asks for less motion, the drawing holds still and keeps every number. On a phone, swipe it sideways.

Below the tiles:
- **Carnot and the real machine:** COP against outdoor air (or source water) at three water temperatures; the real COP
  next to the two Carnot ceilings (at the water temperatures and at the refrigerant temperatures); the share of Carnot
  the machine gets and where the rest goes; the frost band (air-source only); and COP as the load drops.
- **The balance point:** what the heat pump can give against what a made-up building needs, across outdoor temperatures,
  and who carries the load (heat pump first, backup takes the rest).
- **One cold day:** the building's heat, the heat pump's share and the backup, hour by hour; COP each hour; outdoor air
  and the hot-water supply temperature.
- **Heat recovery:** a water-to-water unit lifting heat from the chilled-water loop straight into the hot-water loop.

**The physics in plain words.** Heat only flows downhill, from hot to cold. A heat pump makes it flow uphill by
boiling a refrigerant where it is cold (taking heat in), squeezing the vapour so it gets hotter than the water it heats,
and condensing it there (giving the heat out). The squeeze costs electricity. The bigger the lift from the cold side to
the hot side, the more it costs: that is the Carnot limit, and it is why cool hot water and warm source water both help.
Real machines get roughly a third to a half of Carnot. Some is lost because the refrigerant must be colder than the air and
hotter than the water (the approaches), some in the compressor, some because hot liquid partly boils away when it
passes the expansion valve (flash gas). In the cold the suction gas is thin, so each turn of the compressor moves less
refrigerant: capacity falls just when the building needs more, and below the balance point backup heat makes up the
difference. Between about 17 °F and 45 °F an air-source coil frosts over and has to stop and melt the ice; the worst is
near 35 °F, and moist air frosts more. A ground loop stays near the ground's temperature, so a water-to-water unit
does not lose capacity in the cold.

**Three things to try.**
1. **Turn up the hot water.** Leave the outdoor air at 32 °F and drag "Hot water leaving" from 95 °F to 140 °F. The
   condensing temperature and pressure ratio climb, the real COP falls faster than Carnot, and the balance point slides
   warmer. Turn outdoor reset on and off to see how much cooler water in mild weather saves.
2. **Walk through the frost band.** With humidity at 85 %, drag "Outdoor air" from 50 °F down to 0 °F. The "lost to
   defrost" tile appears below 45 °F, is worst at 35 °F, and is gone by 17 °F. Drop the humidity to 50 % and it shrinks.
3. **Put it on the ground loop.** Switch "Heat comes from" to the ground loop. The capacity line goes flat and the
   balance point drops a long way. Raise "Size" until backup at design reads zero, then shrink the field on the Ground
   loop screen and come back.

**How sure is it?** See the table at the bottom of the screen. Carnot, the energy balance and the refrigerant's
pressures are checked against published values; the compressor and frost models are typical textbook shapes tuned to
land inside generic published ranges, not any maker's ratings. Not a design tool. Everything is invented.
