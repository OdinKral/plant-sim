# Air handlers: help (for people)

*Everything on this screen is invented: a made-up college, its buildings, its air handlers and its town's weather.
The campus name comes from `src/config.js`.*

## What it shows

An **air handler** (AHU) is the big box that breathes for a building. It pulls in outdoor air, mixes it with air coming
back from the rooms, cleans it, heats or cools it, sometimes dries or wets it, and a fan pushes it down the ducts to the
rooms. This screen runs one of the campus's five made-up units for one day and shows any hour:

| Building | Unit | What kind |
|---|---|---|
| Office | AHU-1 | VAV with reheat, dry-bulb economizer |
| Library | AHU-1 | VAV with reheat, enthalpy economizer, steam humidifier, dehumidify-and-reheat (books like steady humidity) |
| Residence hall | AHU-1 | VAV with reheat, enthalpy wheel, no economizer (try adding one) |
| Gym | AHU-1 | Constant volume, single zone, dry-bulb economizer |
| Science labs | AHU-1 | 100 % outdoor air, run-around heat recovery, VAV boxes with reheat |

Pick a unit, a day (the hot design day, the coldest design day, or any day of the weather year) and an hour.
**Click any number** (a tile, a value on the drawing, a row of the box table) to open its maths: the formula, the
numbers that went in, the answer, and one sentence on what it means.

- **The unit**: our own simple drawing. Blue dashes = supply air moving, orange = return and relief air. Boxes outlined
  in blue are working this hour.
- **Psychrometric chart**: dry bulb across, moisture up. The numbered points are the air's path through the unit this hour
  (outdoor → recovery → mixed → coils → fan); *R* is the return air. The orange dashed line is the mixing line (the mixed
  air always lies on it). The pink line is what the rooms do to the supply air. *ADP* is the cooling coil's apparatus dew
  point.
- **Supply fan**: grey lines are the fan at 40-100 % speed; the orange line is the duct system; the red dot is where
  they meet (the airflow, pressure and power you get). The dashed line is the duct system if the static pressure
  setpoint never came down.
- **Outdoor air over the day**: outdoor temperature and how much outdoor air the unit takes. Green bands = economizer
  (free cooling), blue = chiller cooling, orange = heating. Click the chart to jump to an hour.
- **Coils and fans over the day**: what the chilled-water plant, the hot-water plant and the electric meter see.
- **VAV boxes**: each zone's load, airflow, reheat and the temperature of the air leaving the box.

The left panel's sliders change the unit: supply air reset, economizer type and high limit, recovery device and how
good it is, duct static pressure reset, box minimums, chilled-water temperature, how deep the cooling coil is. Each
slider's ends can be typed over (click the small grey numbers); *reset ranges* puts them back. `ahu.html?reset` starts
fresh.

## The physics, in plain words

- **Mixing.** Outdoor and return air blend by weight: the result is a weighted average of their moisture and their heat
  (ASHRAE's adiabatic mixing). Very cold outdoor air meeting warm return air can make a mist; the page says so.
- **Minimum outdoor air (ASHRAE 62.1).** Each zone needs air for its people (R_p per person) and for its floor (R_a per
  area). With many zones on one fan, the zone that needs the largest share of outdoor air in its supply sets the
  *system ventilation efficiency* E_v, and the unit has to take in more than the plain sum. Raising the box minimums
  raises E_v.
- **Economizer.** When the outdoor air is cool enough, open the outdoor damper and cool with it instead of chilled water.
  A *dry-bulb* economizer stops above a fixed temperature (70 °F is typical for a cold, humid climate); a *differential
  enthalpy* one stops when outdoor air carries more total heat (warmth plus moisture) than the return air.
- **Energy recovery.** A wheel or plate swaps heat (a wheel also swaps moisture) between the exhaust and the incoming
  outdoor air. On the coldest days the outdoor air is preheated a little so the exhaust side does not frost up. Recovery
  is bypassed when free cooling is wanted.
- **Cooling coil.** The coil surface sits at the *apparatus dew point*. Air leaving the coil is part surface air, part
  air that slipped past (the *bypass factor*). If the surface is below the air's dew point, water condenses: latent
  cooling, and condensate in the drain pan. The chilled water warms more at part load (a bigger ΔT) because the coil has
  surface to spare. With warm chilled water the coil cannot reach its setpoint and the page says so.
- **Heating coil.** Effectiveness-NTU: the valve opens until the coil delivers exactly the heat needed.
- **Fans.** A fan curve, a duct curve, and the point where they cross. Slow the fan and flow falls with speed,
  pressure with its square, power with its cube (the *affinity laws*). Static pressure reset lowers the duct setpoint
  until the widest-open box is about 90 % open, which is where most of a VAV fan's savings come from. All fan power
  ends up as heat in the air.
- **VAV boxes and reheat.** Each box opens for cooling down to a minimum. At the minimum, cold supply air can overcool a
  quiet room, so the box reheats it. Cooling the air and then reheating it costs energy; supply air reset (warmer supply
  air in cool weather) trims it.
- **Night cycle.** An empty building below its setback runs with the outdoor air shut and warm supply air.
- **The balance.** Every hour the page checks that energy and water in equal energy and water out. The tile says
  *closes* when they do.

## Three things to try

1. Residence hall, a day in April: the unit runs the chiller at 45 °F outdoors because it has no economizer. Set
   *Economizer* to *fixed dry bulb* and watch the blue bands turn green and the cooling coil go quiet.
2. Office, cooling design day: turn *Duct static pressure reset* off. The orange system curve jumps up to the dashed
   one, and fan kW rises at every part-load hour.
3. Library, cooling design day: drop *VAV box minimum* to 20 %. Less reheat, but E_v falls and the unit needs more
   outdoor air (the 62.1 tile). Then try the gym: a constant-volume unit can't dry the air at part load. Look at the
   return-air humidity.

## Sources

ASHRAE Handbook, Fundamentals, Psychrometrics (2001 SI ch. 6 / later editions ch. 1: Eqs. for mixing, heating, cooling
with condensate, steam injection; the tests check Examples 2-5). ASHRAE Standard 62.1 Ventilation Rate Procedure
(Tables 6.2.2.1, 6.2.2.2, 6.2.5.2). ASHRAE 90.1 economizer high limits (quoted as typical). ASHRAE Systems &
Equipment (air-to-air energy recovery). Incropera, *Fundamentals of Heat and Mass Transfer*, ch. 11 (ε-NTU). Our own
earlier work: hvac-flow-sim (fan, coil, VAV terminal models) and hvac-toolbox (ADP picture), rewritten here.
