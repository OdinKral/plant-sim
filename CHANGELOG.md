# Changelog

All data in plant-sim is made up. Versions are in `VERSION` and printed in every page footer.

## Unreleased (feat/machines-1218)

- **Machine drawings** on Chiller plant, Boilers, Heat pump, Ground loop and Campus: one plain drawing per screen in the Air
  handlers drawing's style (textbook symbols, no maker's machine), drawn from the live values. Water moves at its flow, pipes
  are coloured by temperature, fans/compressors/pumps turn only while they run, the burner flame follows firing, and numbers
  on the drawing open their maths. Reduced motion holds everything still; on a phone the drawing swipes sideways inside its
  card. Code in `src/machines.js`, tests in `tests/machines.test.js`.

## 0.2.0, 2026-12-18: polish

- **Landing page**: says what this is in one sentence, with a four-step "Start here" tour (Campus → a building → a machine
  → Scenarios) and the screens grouped as in the menu.
- **Help on every screen**: a "Help for this screen" link under each title and in the menu opens the screen's help
  (`src/help.html?s=<screen>`). New help for Campus, Ground loop, the first model and a Start-here page, with the
  keyboard keys.
- **The first model is labelled**: Plant, Dashboard and How it works are the simpler one-week model (4 buildings, air-source
  heat pumps). The menu groups them as "First model (one week)" and each of those screens says so. Controls moved to the
  Campus group.
- **Phones**: no screen scrolls sideways any more (Air handlers, Buildings, Campus, How it works, Trend logs, Controls), and
  wide tables scroll inside their own box. On Campus the map comes before the settings.
- **Campus**: the year's status line counts the seconds while the full year runs, and says how long it took.
- **Scenarios**: chiller plant kW/ton shows "–" when the chillers made fewer than 100 ton-hours. A winter week showed
  21.41 kW/ton: the arithmetic was right, but it read like a broken plant.
- **Accessibility**: one visible keyboard focus ring everywhere; calculation rows open with Enter or Space; status and
  comfort badges always sit next to their words.
- **Boring but useful**: page titles, descriptions and share-card tags on every page; an SVG favicon; a 404 page;
  robots.txt and sitemap.xml; a print style for the calculation sheets; a message when JavaScript is off; one footer
  line with the licence and this version; the IP/SI choice shared between Controls and Trend logs.

## 0.1.0, 2026-12-18: first public version

Santulana College, a made-up campus: five buildings, air handlers, hot- and chilled-water loops, ground-source heat pumps,
boilers, chillers and meters, hour by hour over a year, plus the first one-week plant model, the dashboard and the
ground loop.
