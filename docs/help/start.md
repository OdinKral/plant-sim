# Start here

**plant-sim** is a made-up college campus you can run in your browser: five buildings, their air handlers, the hot- and
chilled-water loops, a central plant (heat pumps on a ground loop, boilers, chillers) and the electric meter, hour by hour
over a whole year. Everything is invented (the college, its town, its weather), so you can poke at it freely. It is a
teaching toy and a conversation starter, not a design tool.

## A four-step tour (about ten minutes)

1. **[Campus](campus.html)**: the whole campus at one hour. Press **Play** to watch a day, or drag the hour slider. The
   red pipes are hot water and the blue pipes are chilled water, and a thicker pipe carries more load.
2. **A building**: on the Campus map, click a building (try Birch Library). The [Buildings](buildings.html) screen shows
   where its heating and cooling load comes from: walls, windows, people and outdoor air.
3. **A machine**: back on Campus, click a machine chip (GHP-1 is a ground-source heat pump, B-1 a boiler, CH-1 a
   chiller). Each machine screen shows its insides: [Heat pump](heatpump.html), [Boiler](boiler.html),
   [Chiller plant](chiller.html), [Ground loop](ground.html).
4. **[Scenarios](scenarios.html)**: change a setting (a hotter hot-water reset, smaller heat pumps, a demand limit) and
   compare the bill, the carbon and the comfort side by side.

## Things that work on every screen

- **Click any number** in a tile or calculation table to see its formula, the numbers that went in and the answer.
- **Export CSV** under each title downloads what the screen shows now, with the units in the column headers.
- **Help for this screen** is under each title and in the menu.
- **Dotted underlines** mark a short word (COP, MBH, VAV …) where a screen first uses it: hover it, or tap it on a phone, to
  read what it means. The whole list is the [Glossary](help.html?s=glossary).
- **Copy a link to these settings** (beside the help link on the machine, building, weather and first-model screens) copies
  a link that opens the screen with your sliders where you left them, so you can send someone exactly what you are looking at.
  Campus, Electric meters and Find the fault already keep their view in the address bar.
- The menu on the left (or behind ☰ on a phone) lists every screen. The **First model (one week)** group is the simpler
  model the site began with: 4 buildings and air-source heat pumps, one week. It is kept because it is quick to play with.

## Keyboard

| Key | What it does |
|---|---|
| Tab (first press on a page) | Shows **Skip to the screen**; Enter jumps past the menu to the screen's title |
| Tab / Shift+Tab | Move between controls, links and clickable numbers |
| ← → (on a slider) | Move the slider one step; Page Up / Page Down move further |
| Enter or Space (on a number or table row) | Open its maths |
| Enter (on a table header with ↕) | Sort the table by that column; again to reverse |
| Enter (in a typed slider end) | Keep the value you typed |
| Escape (in a typed slider end) | Cancel the edit |
| Escape (phone menu open) | Close the menu and go back to ☰ |

## Units

Every machine and campus screen has a **Units: IP / SI** switch under its title. IP shows °F, MBH, tons, gpm and cfm;
SI shows °C, kW, L/s and m³/s; most numbers keep the other system beside them in smaller type. The choice is remembered
on every screen (Controls' and Trend logs' own IP / SI buttons are the same choice), your settings stay as they were, and
**Copy a link to these settings** sends the units too. 1 ton = 3.517 kW and 1 MBH = 0.293 kW.

## Where the numbers come from

Each screen cites its sources at the bottom, and its help page says what it simplifies. The landing page lists the
credits. Code is MIT-licensed and the text and pictures are CC BY 4.0.
