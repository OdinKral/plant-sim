# Find the fault: help (for people)

*Everything on this screen is invented: a made-up building, made-up weather, made-up equipment.*

## What it shows

A small building runs for a day or two with **one hidden fault**. You get a work order (what people complained about), the
building automation front end (alarms, equipment screens, trends), and a pair of boots: you can walk out and look at the real
thing. When you think you know, make the call. The debrief shows what was wrong, where the clues were on the trends, the wrong
guesses people usually make, and where the model is simplified.

How a challenge goes:

1. **Pick a difficulty** (easy, medium, hard or random) and press **New challenge**, or type a challenge number and press
   **Start this one**. The same number always gives the same building, day and fault, so **Share link** lets two people try the
   same one and compare steps.
2. **Read the work order and the alarms** (free). An alarm is where you start looking, not the answer; some faults never raise one.
3. **Open screens and trend points** (1 step each, the first time). Trends go back to midnight the day before (the whole weekend
   for a Monday ticket). **Export CSV** saves the points on your trend, one row a minute, as the BAS read them.
4. **Go and look** (2 steps each): a handheld thermometer, a look at a valve stem or damper blades, refrigerant gauges, the pump's
   rotation, the coil face, the burner. These show the truth, not what a sensor says.
5. **Make the call.** One answer. Score: 100 at a good tech's number of steps, 4 off for each extra step, never below 20 when you
   are right; 0 when you are not.

## The building and its physics, in plain words

- **One zone, one air handler (AHU-1).** The room is one lump of thermal mass that gains heat from people, lights and sun and
  loses it through its walls. The air handler mixes outdoor and return air, heats it, cools it, and blows it in. A zone loop sets
  the supply-air setpoint; a supply-air loop moves one split-range signal through the heating valve, the economizer damper and
  the cooling valve. The model is **sensible only**: it does not dehumidify.
- **Hot water:** a condensing boiler (B-1) that modulates 20-100 % and cycles on and off below that, with a differential and an
  anti-short-cycle timer; a constant-speed pump (P-1); outdoor-air reset of the supply temperature. Every burner start costs fuel:
  purge air and re-warming the heat exchanger.
- **Chilled water:** an air-cooled chiller (CH-1). Its refrigerant side (evaporator saturation, suction pressure, superheat) comes
  from the water temperatures and the load, with R-134a's saturation curve.
- **Sensors read truth plus a little noise.** A failed or drifting sensor reads something else, and every sequence that uses it
  believes it. That is why the field readings matter.
- **The healthy twin:** the debrief runs the same days with nothing wrong, so "normal" is a line you can see.

## The faults

| Fault | What changes in the physics | Source for the symptom model |
|---|---|---|
| Heating valve stuck open | the coil keeps heating whatever the command; cooling fights it | NIST APAR rule set (House, Vaezi-Nejad & Whitcomb, ASHRAE Transactions 2001) |
| Cooling valve stuck closed | no chilled water through the coil; chilled water ΔT near zero | NIST APAR rule set |
| Zone sensor drifting (reads low) | the loop holds a lying reading at setpoint; return air disagrees | APAR, ASHRAE Guideline 36-2021 sensor comparisons |
| Zone sensor flatlined | the reading stops changing; the loop stops reacting to the room | Guideline 36-2021 (stale values) |
| Outdoor air sensor out of range | reads −40: reset, lockouts and economizer all think it is winter | controller input practice; Guideline 36-2021 range checks |
| Boiler short-cycling | differential 0.5 °C and no minimum cycle time: many starts an hour | Wijeysundera, *Principles of HVAC* (2016), p. 642 (cycling losses) |
| Pump running backwards | about 50 % flow at 60 % head; the far coil starves | Pumps & Systems rule of thumb |
| Chiller low on refrigerant | starved evaporator: low suction, high superheat, low subcooling, less capacity | ASHRAE research project RP-1043 (Herrick Laboratories, Purdue, 1999) |
| Cooling coil fouled | pressure drop up, airflow down, less heat moved | Siegel, Walker & Sherman, LBNL-49757 (2002) |
| Economizer damper stuck at minimum | the command says open, the mixed air says otherwise | APAR; Guideline 36-2021 economizer checks |
| Occupancy override left on | priority 8 beats the schedule at 16 all weekend | BACnet priority array (ASHRAE Standard 135) |

Each fault's debrief names its own simplifications (fixed severities, made-up splits, one coil shape for every coil).

## Three things to try

1. **Play a hard one twice.** First as you would at work. Then with the same challenge number, only trends and no trips to the
   equipment. Which clue would have saved you the most steps?
2. **Learn "normal" first.** In any challenge, trend the supply air, mixed air and return air together. Where should supply air
   sit compared with mixed air when the coils are off? (The fan adds a little heat. If supply reads *below* mixed with both
   valves shut, a sensor is lying.)
3. **Send a friend the link.** Same building, same fault, same numbers: who needs fewer steps?
