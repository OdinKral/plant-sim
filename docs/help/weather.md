# Weather screen (help)

**What it shows.** The outdoor air of a made-up cold-climate town, hour by hour for a whole year. Pick a day and an
hour on the left; the tiles show that hour's dry bulb, relative humidity, wet bulb, dew point, humidity ratio,
enthalpy, sun and wind. Click any tile to see its formula with the numbers plugged in.

Below the tiles:
- **Over time:** the same quantities over a day, a week, a month or the year (daily averages, lows and highs).
- **Psychrometric chart:** each hour of that window as a faint dot, the picked hour as a big dot, the two design
  days as labelled dots. The black curve is saturation (100 % RH); the grey curves are 20, 40, 60 and 80 % RH.
- **The year:** heating and cooling degree-days, the coldest and hottest 0.4 % of hours against the design days.
- **Design days:** the invented heating and cooling design days the Buildings screen sizes loads against.

**The physics in plain words.** Air holds water vapour, and warmer air can hold more. Relative humidity says how full
it is; the humidity ratio says how much water is actually there (grains per pound of dry air), and it does not change
when air is only warmed or cooled. The dew point is where water starts to condense; the wet bulb is what a wet wick
cools to as it evaporates; enthalpy is all the heat in the air, the water's included. Those are the numbers a cooling
coil, a cooling tower and a humidifier work with.

**Three things to try.**
1. Pick a January morning, then a July afternoon. In winter the dry bulb, wet bulb and dew point sit close together; in
   summer they spread apart.
2. Switch to the year view and look at the psychrometric chart: summer hours bend up along the saturation curve. Every
   hour above about 65 grains brings a moisture load to the cooling coil.
3. Raise "weather systems swing": the coldest 0.4 % of hours falls below the design day. That is why design days come
   from statistics, not from the single worst hour.

**Where the numbers come from.** The town and its weather are invented (src/config.js). The formulas are ASHRAE
Handbook—Fundamentals chapter 1 (psychrometrics) and chapter 14 (design-day shape); the sun is a simple clear-sky model.
Not data from any weather station.
