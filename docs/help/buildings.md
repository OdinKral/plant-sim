# Buildings screen (help)

**What it shows.** One made-up building from the campus (an office, a library, a residence hall, a gym, a teaching lab)
run hour by hour through a made-up year. Tiles at the top: the design heating and cooling loads, the balance point,
the heating and cooling over the year, the outdoor air it needs, and how slowly it cools down. Click any tile to see
its formula, the numbers that went in, and one plain sentence on what it means.

Under the tiles, one **comfort line**: how many hours of the year the room sits outside the comfort band (69.8–75.2 °F
while people are in, 59–86 °F when empty) and the discomfort score in K·h, the same `tdis` score the Scenarios screen
shows for the whole campus (from BOPTEST). With the type's own setpoints it is 0; lower the heating setpoint on the left
to see it grow. This screen runs the building alone, on its type's schedule, without the campus calendar or holidays.

Below that:
- **One day, piece by piece:** each hour's heat gains (sun, people, lights, plug loads) above zero and losses (walls
  and windows, leaks, outdoor air) below zero, with the building's mass soaking heat up or giving it back. The black
  line is what the coils must do.
- **Design days:** the hottest design day, hour by hour, with the moisture (latent) load as its own bar.
- **Load against outdoor air:** every other hour of the year as a dot. Heating hours fall along a line; where it
  reaches zero is near the balance point.

**The physics in plain words.** Heat leaks out through each surface at a rate of U × area × temperature
difference, and through leaks and fresh air at a rate set by how much air moves. People, lights, computers and sun
add heat. Some of that heat goes straight into the room air; some soaks into the floors and walls first and comes out
hours later, which is why the afternoon sun still matters in the evening. The heating or cooling coil makes up the
difference to hold the room between its heating and cooling setpoints. Outdoor air brings water as well as heat: in
summer the coil has to condense it out (the latent load).

**Three things to try.**
1. Pick Elm Science (the lab, all outdoor air) and open the heating design tile: ventilation is most of the load.
   Turn heat recovery off and watch the year's heating jump.
2. On Alder Hall, set the day to mid-April. People, lights and sun push the building into cooling on a 50 °F day.
   Turn the economizer off: now the cooling coil has to do what free outdoor air did.
3. On the gym, turn on demand-controlled ventilation and watch the year's heating fall. Then raise the window U-value:
   the balance point climbs, so the building needs heat on milder days.

**How sure is it?** See the table at the bottom of the screen. In short: a one-zone, one-mass model after ISO 13790,
checked for energy balance every hour and against a hand calculation to 1 %. Not a design tool. Everything is invented.
