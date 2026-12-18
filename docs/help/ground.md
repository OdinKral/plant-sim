# Ground loop: help (for people)

*Everything on this screen is invented: the well field, the loads and the building.*

## What it shows

**The field at the design hour** is drawn from the side: the heat pump, the two headers (to the field and back) and one U
per bore (two for a double U), up to 8 bores; nothing else is piped. The water moves at its real flow (faster dashes, more flow; no dashes, no flow), each pipe is coloured by its temperature (blue cold, red hot, the strip on the drawing is the key), and fans, compressors and pumps turn only while they run. Click a number on it to open its maths. If your device asks for less motion, the drawing holds still and keeps every number. On a phone, swipe it sideways.

A **ground loop** is a field of deep vertical holes (bores), each with a U-shaped plastic pipe grouted in. Water, or water
with antifreeze (glycol), is pumped down and back up. In winter it picks up the earth's heat for the heat pumps, and in summer
it gives heat back.

- **Is there a best flow?** More flow makes the water turbulent and better at picking up heat, but the pump works harder.
  The chart shows both, and the mark is where the trade-off balances.
- **Inside one bore**: a cross-section of the pipes, the grout and the ground, with the heat path's resistances.
- **The field from above**: the bores and their spacing. Close bores steal each other's heat over the years.
- **The long run**: how the ground temperature drifts over months and years when more heat is taken out than put back.
- **Calculation sheet**: every number for the design hour. Click a row to see its formula.

## Settings

The sliders on the left set the field (number of bores, depth, spacing), the pipe and grout, the fluid (water or glycol),
the flow and the load. Each slider's ends can be typed over: click the small grey numbers.

## What it simplifies

The bore's thermal resistance uses the simplest textbook (order-0 multipole) formula, so it can be followed by hand. The
tests compare it with the pygfunction reference (it errs on the safe side: within 5 % for a single U-tube, up to about 15 % for a double one). The long-run
response is a finite line source with the same heat rate in every bore (it matches pygfunction to 0.1 %); real fields
share heat unevenly, about 5–10 % after decades. The Campus screen uses a simpler formula for its
ground-loop water temperature than this screen does.

## Sources

The bottom of the screen lists every formula's source ("Where the formulas come from").
