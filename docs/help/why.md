# Why screen: help

*What it is for:* six short lessons, each a plain-words "why" and a chart you can push around. Each one is a thing the
HVAC textbooks say, checked against the simulator's own physics and pinned by a test (`tests/why.test.js`). The campus,
its machines and its weather are made up.

## The six lessons

1. **Slowing a pump saves less than the cube law says.** The cube law (half speed, an eighth of the power) holds only when
   the pipes need no pressure at zero flow. A loop that keeps a pressure setpoint at its far end holds part of the head up,
   so half flow costs about a quarter of design power with a 35 % setpoint, not an eighth. Slide the setpoint to 0 % and the
   lines meet.
2. **A pump's efficiency moves with its operating point.** On a system curve through zero the pump's best point slides down
   with its speed, so its efficiency stays. With a setpoint it runs back on its curve, away from its best point. Motors and
   drives lose a fixed slice at any load, so at low flow they lose ground too.
3. **A condensing boiler needs low return water.** The flue gas of natural gas condenses below about 130 °F (54 °C). The
   flue leaves a few degrees above the water coming in, so the return temperature decides whether the boiler condenses.
   The chart has a knee where the flue reaches its dew point; the rating test uses 80 °F water in, colder than most
   buildings ever send back, so the rated number is not what a plant sees.
4. **Radiant floors let the water run cooler.** An emitter gives heat in proportion to its temperature above the room,
   raised to a power *n* (radiators 1.3, floors about 1.1). A floor is large, so it needs 95 °F on the coldest day where
   radiators need 180 °F; its return stays under the dew point all winter.
5. **Reading waste from the bills and the weather (energy signature).** Each month's energy per day against its
   degree-days per day makes a line: its slope is the weather's share, its height at zero the baseload. Waste that ignores
   the weather lifts only the baseload. The base temperature that fits best is near the balance point. This campus heats
   with heat pumps first, so its electric line is a V (two slopes).
6. **Colder condenser water is not always cheaper.** Colder water helps the chillers and costs tower-fan power (which grows
   with the cube of fan speed); the sum has a cheapest point. The chillers here follow the ASHRAE 90.1 Path A curves, which
   care little about condenser water near 85 °F, so the cheapest point sits warm. The "extra chiller sensitivity" slider is
   a labelled teaching knob (0 = the curves as they are): raise it and the cheapest point moves colder.

## What changed in the campus model

- The campus's hot- and chilled-water distribution pumps used a fixed 25 m head and a constant 0.65 wire-to-water
  efficiency, so half flow cost half the power. They now ride a system curve (25 m design head, 35 % held by the pressure
  setpoint) with the pump, motor and drive efficiency of lesson 1 and 2 (`src/engine/pump.js`). The design point is
  unchanged; part-load pump energy falls.

## 3 things to try

1. **Lesson 1:** set the pressure held at no flow to 0 %, then 50 %. Read how many times the cube law's promise half flow costs.
2. **Lesson 4:** set outdoor air to 0 °F and compare the two boiler efficiencies; then 50 °F. Where do radiators start condensing?
3. **Lesson 5:** add 20 kW of waste on the gas meter. The line lifts by 480 kWh a day and keeps its slope. Then move the base
   temperature and find where electricity fits best.

## Where it comes from (cited by title and page; the words and equations here are our own)

- Pumps on a system curve and pump efficiency curves: ASHRAE Handbook, HVAC Systems and Equipment 2012 (I-P), ch. 44
  Centrifugal Pumps, p. 44.9. The cube of speed: Honeywell, Engineering Manual of Automatic Control (2003), p. 344.
- Motor and drive part-load losses: our own "typical" shape (a fixed part plus a part that grows with load squared), not a book's number.
- Condensing efficiency and the 130 °F dew point: J. Siegenthaler, Modern Hydronic Heating, 3rd ed. (2012), Fig. 3-11, p. 60.
  Rated efficiencies not reached in operation: ASHRAE Handbook, HVAC Systems and Equipment 2012, ch. 32 Boilers, p. 32.6.
- Emitter exponents: Cold Climate HVAC 2018 (Springer Proceedings), PDF p. 689 (a paper's emitter model).
- Energy use against degree-days: ASHRAE Handbook, HVAC Applications 2011 (SI), ch. 36 Energy Use and Management, PDF p. 357.
- Condenser water floating between limits, tower fans from chiller load: ASHRAE Handbook, HVAC Applications 2011, ch. 47
  Design and Application of Controls, p. 47.5. Chiller curves: ASHRAE 90.1-2019 Addendum bd, Appendix J, Path A.
