# Glossary

The short words of heating and cooling, in plain words. This page is the **one source**: `tools/stamp-pages.js` writes
`src/glossary.js` from it, and every screen marks the first use of each abbreviation with a dotted underline. Hover it (or tap it
on a phone) to read what it means. The units (°F, MBH, gpm …) come from the site's units table, listed at the bottom.

## Abbreviations

| Term | Meaning |
|---|---|
| AHRI | Air-Conditioning, Heating, and Refrigeration Institute: the trade body whose rating conditions machines are tested at |
| AHU | Air handling unit: the box of fans, filters and coils that conditions and moves a building's air |
| ADP | Apparatus dew point: the coldest the air could get leaving a cooling coil, where the coil surface sits |
| ASHRAE | American Society of Heating, Refrigerating and Air-Conditioning Engineers: the society whose handbooks and standards this site cites |
| BAS | Building automation system: the controllers and software that run the machines and keep the trend logs |
| CDD | Cooling degree-days: how much, and for how long, the outdoor air was above a base temperature over a period |
| CHW | Chilled water: the cold loop from the chillers to the cooling coils |
| COP | Coefficient of performance: heat moved divided by the power to move it (3 means 3 kW of heat for 1 kW of electricity) |
| CTI | Cooling Technology Institute: the body whose rating conditions cooling towers are tested at |
| CW | Condenser water: the loop that carries a chiller's rejected heat to the cooling tower |
| DP | Differential pressure: the push across a pump or between a loop's supply and return pipes |
| EIR | Energy input ratio: power in divided by cooling out, the inverse of COP |
| EWT | Entering water temperature: water arriving at a machine or coil |
| HDD | Heating degree-days: how much, and for how long, the outdoor air was below a base temperature over a period |
| HHV | Higher heating value: a fuel's heat including what condensing its flue water gives back |
| HVAC | Heating, ventilation and air conditioning |
| HW | Hot water: the heating loop from the boilers and heat pumps to the coils and radiators |
| IP | Inch-pound units: °F, Btu, gallons, feet (the US habit) |
| IPLV | Integrated part-load value: one number for a chiller's efficiency averaged over the part loads it mostly runs at |
| LWT | Leaving water temperature: water as it leaves a machine or coil |
| OA | Outdoor air: air brought in from outside for ventilation |
| OAT | Outdoor air temperature |
| PF | Power factor: real power (kW) divided by apparent power (kVA); 1 is ideal |
| PI | Proportional-integral: a control loop that acts on how far off it is now and how long it has been off |
| PID | Proportional-integral-derivative: a PI loop that also acts on how fast the error is changing |
| PLF | Part-load factor: the share of rated efficiency a machine keeps when it cycles on and off |
| PLR | Part-load ratio: the load now divided by the machine's full capacity |
| RH | Relative humidity: how much water the air holds as a share of the most it could hold at that temperature |
| SHGC | Solar heat gain coefficient: the share of sunshine on a window that ends up as heat inside |
| SI | International System of units: °C, kW, litres, metres |
| UA | Heat loss coefficient: U-value times area, the heat lost per degree of indoor-outdoor difference |
| VAV | Variable air volume: a system that changes how much air goes to each room, not its temperature alone |

## Words

| Term | Meaning |
|---|---|
| Approach | How close a coil or tower gets one fluid's temperature to the other's; a small approach means a big, effective heat exchanger |
| Balance point | The outdoor temperature at which a building's own gains just cover its losses, so it needs no heating |
| Condensing | A boiler cool enough at its flue to turn the water vapour in its exhaust back into liquid and keep that heat |
| Dew point | The temperature at which the air's water starts to condense on a surface |
| Economizer | Using cool outdoor air (or cool water) instead of running the chillers |
| Lift | The temperature a heat pump or chiller pushes heat uphill across, from where it takes it to where it puts it |
| Reheat | Warming air again after it was cooled, usually at a room's box, to keep that room from overcooling |
| Reset | Moving a setpoint with the conditions, like a hot-water temperature that falls as the outdoor air warms |
| Short-cycling | A machine turning on and off too often, which wastes energy and wears it out |
| Wet bulb | The temperature a wet surface cools to in moving air; it sets how cold a cooling tower can make water |

## Units

Every unit the site shows, as named by `src/units.js` (the units switch picks IP or SI):

<!-- units table: stamped by tools/stamp-pages.js from src/units.js NAMES -->

| Unit | Meaning |
|---|---|
| °F | degrees Fahrenheit |
| °C | degrees Celsius |
| K | kelvin: a temperature difference of one degree Celsius |
| MBH | thousand Btu per hour, a rate of heat (1 MBH = 0.293 kW) |
| kW | kilowatt, a rate of energy (heat or electricity) |
| Btu/h | British thermal units per hour, a rate of heat (3,412 Btu/h = 1 kW) |
| W | watt |
| tons | tons of cooling: 12,000 Btu/h (3.517 kW) |
| short tons | US tons of 2,000 lb (0.907 t), for CO₂ |
| t | tonnes (1,000 kg) |
| gpm | US gallons per minute, a water flow |
| L/s | litres per second |
| cfm | cubic feet per minute, an air flow |
| m³/s | cubic metres per second |
| gal | US gallons |
| L | litres |
| ft² | square feet |
| m² | square metres |
| ft | feet (also feet of water head, a pump’s push) |
| m | metres |
| in | inches |
| mm | millimetres |
| in. w.c. | inches of water column, a small air pressure (1 in. w.c. = 249 Pa) |
| Pa | pascals, a pressure |
| Btu/h·ft²·°F | U-value in IP: heat through one square foot per degree of difference |
| W/m²·K | U-value in SI: heat through one square metre per kelvin of difference |
| kW/ton | kilowatts of electricity per ton of cooling: lower is better |
| kW/kW | kilowatts of electricity per kilowatt of cooling |
| Btu/h·ft | heat per foot of pipe or bore |
| W/m | watts per metre of pipe or bore |
| Btu/h·ft·°F | thermal conductivity in IP |
| W/m·K | thermal conductivity in SI |
| gr/lb | grains of water per pound of dry air (7,000 grains = 1 lb) |
| g/kg | grams of water per kilogram of dry air |
| MMBtu | million Btu, an amount of heat (about 10 therms) |
| MWh | megawatt-hours, a thousand kWh |
| fpm | feet per minute, an air speed |
| m/s | metres per second |
| mph | miles per hour |
| Btu/lb | Btu per pound of dry air (enthalpy) |
| kJ/kg | kilojoules per kilogram of dry air (enthalpy) |
| Btu/h·ft² | sunshine (or heat) per square foot |
| W/m² | watts per square metre |
| psi | pounds per square inch, a pressure |
| kPa | kilopascals, a pressure |
| kBtu/ft² | thousand Btu per square foot of floor in a year (energy use intensity) |
| kWh/m² | kilowatt-hours per square metre of floor in a year |
| kBtu | thousand Btu, an amount of energy |
| kWh | kilowatt-hours, an amount of energy |
| gpm/ton | gallons per minute of water per ton of cooling |
| L/s per kW | litres per second per kilowatt of cooling |
| lb | pounds |
| kg | kilograms |
