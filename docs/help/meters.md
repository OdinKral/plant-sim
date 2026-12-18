# Electric meters: help (campus sim, everything made up)

Screen: `meters.html` (side menu: Campus → Electric meters). Written 2026-12-18.

## What it shows

The campus's electricity the way a utility and a facilities manager see it:

1. **The meter tree.** One main meter at the utility service entrance. Under it the central plant and each building have their own meter, and under those are submeters by end use (lighting, plug loads, fans, pumps, chillers, cooling tower, heat pumps, boiler auxiliaries, other). Numbers are kilowatts at the hour you pick with the Day and Hour sliders. Click a row to see its arithmetic and to look at that meter in every picture below.
2. **One day, stacked by end use.** Each column is a 15-minute average. The stack shows what the power went to.
3. **Demand.** Which 15 minutes set the month's peak, and what shedding some kilowatts would save.
4. **The bill,** month by month, line by line, with the arithmetic.
5. **Load duration curve.** Every hour of the year sorted busiest to quietest.
6. **Heat map.** Hour of day across, day of year down the page's width; dark is busy.
7. **Buildings per square foot.** Which building uses more than its size explains.

Everything on the screen is invented: the campus, the weather, the utility ("Valley Power") and every rate.

## The physics and the money, in plain words

- **kW is a rate, kWh is an amount.** 100 kW for 2 hours is 200 kWh. The utility charges for both.
- **Demand is the highest *average* over a short interval, not the highest instant.** Most tariffs use 15 minutes. A *fixed block* meter averages clock-aligned quarter-hours (:00–:15, :15–:30 …). A *rolling* meter re-averages the last 15 minutes every few minutes, so it can catch a high stretch that straddles the clock marks. The rolling answer is never lower than the fixed one.
- **A demand charge** is billed per kW of the month's highest interval, so one hot quarter-hour can cost as much as weeks of steady use. **Load factor** = kWh ÷ (peak kW × hours): 100 % would be a perfectly flat load.
- **A ratchet** means the bill is never lower than a percentage (here 80 %) of the highest peak of the other months. One hot first day of term then sets a floor for the whole year. That is why shedding load in a summer month can save nothing: the floor, not that month's peak, sets the bill.
- **Power factor.** Motors and drivers draw some power that does no work (kVAR) but still loads the wires. kVA = √(kW² + kVAR²); PF = kW ÷ kVA. kW and kVAR add up the tree; **kVA does not** (two loads with different PFs make a smaller kVA together than their kVAs added). Some tariffs bill extra when PF is below 0.90; ours can (switch it on and off).
- **Roll-ups close.** A parent meter reads the sum of its children plus an "unmetered" row (wiring and small loads nobody metered). At the main meter there is also a "losses" row: the transformer and cable heat, computed from the load flowing (a fixed part plus a part that grows with the square of the load).
- **Inside the hour is invented.** The building and equipment models are hourly. The 15-minute shape is a made-up wiggle that keeps each hour's kWh exact. Treat minute-level detail as illustration.

## 3 things to try

1. **Find the hour that costs the most.** Press *Jump to the campus peak*, then open section 3. Click the top moments in the list and see how few different days there are. Slide *what if we shed* to 25 kW and read how many quarter-hours must be cut and what it saves for the month and for the year.
2. **Turn the ratchet off** (section 4, "Ratchet on"). Watch the summer and winter bills drop to what each month's own peak earns, and the red "lifted by the ratchet" slices vanish. Then turn it back on and shed 25 kW in a *summer* month: nothing is saved, because the floor from September sets the bill.
3. **Pick the central plant** in the tree (click "Central plant"), then choose a July day and a January day. Chillers fill the summer stack, heat pumps fill the winter one. Then try *rolling* instead of *fixed block* in section 3 and see how much higher the same month's peak gets.

## Settings that belong to one campus

All instance-specific values (campus name, buildings and their sizes, equipment sizes, power factors, losses, the tariff, the weather preset) live in one object: `DEFAULT_CONFIG` at the top of `src/engine/meters.js`. A different campus gives its own object (the page reads `window.CampusConfig.meters` when the shared config file exists). Nothing else changes. All URLs are relative; there is no host or port in the files.

## Sources for the demand and ratchet rules

- EIA glossary: [demand](https://www.eia.gov/tools/glossary/index.php?id=demand), [demand interval](https://www.eia.gov/tools/glossary/index.php?id=Demand+interval) (usually 15, 30 or 60 minutes).
- Lawrence Berkeley National Laboratory: [commercial demand charge briefing](https://eta-publications.lbl.gov/sites/default/files/comdemandcharge-briefing.pdf) (interval lengths vary by tariff).
- PNNL FEDS: [what is a demand ratchet](https://feds.pnnl.gov/faq/what-demand-ratchet) (larger of this month's peak and a percentage, often 80 %, of the previous 11 months).

Each real tariff's own wording governs. Rolling-versus-fixed definitions were not found in a standard's text in the 2026-12-18 search (ANSI C12.1 not read); the page states them as practice, not as a standard's wording.
