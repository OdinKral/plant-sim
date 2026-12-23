# Module: The expensive afternoon (teacher)

**Contains the answers.** Students get [the handout](afternoon-waste-handout.md) only. This file is public, so use the
module for practice, or change the seed for graded work (see the end). Everything is invented.

## Card

| | |
|---|---|
| Learning goal | Use an energy balance to find and size a fault that hides behind normal comfort |
| Courses | Thermodynamics, heat transfer, HVAC or building energy, troubleshooting |
| ABET student outcomes exercised | 1 (solve problems with engineering principles), 3 (communicate), 6 (analyze data, draw conclusions) |
| Prerequisites | q = ṁ cp ΔT on a steady-flow device; reading a time plot; what a heating and a cooling coil do |
| Time | 50 minutes in class, or about 90 minutes take-home |
| Needs | A browser; a spreadsheet for the CSV; paper |
| Link | `https://odinkral.github.io/plant-sim/src/faults.html?seed=1005&level=easy` |
| Checked on | plant-sim 0.4.1, 2026-12-23 |

**Check the link before class:** the work order should read *"The energy dashboard shows AHU-1 burning gas AND running
the chiller all afternoon. Zone 1 is comfortable."* at Thu 15:00, Aug 30. If not, a later release changed the challenge.

## Running it (50 minutes)

| Minutes | Activity |
|---|---|
| 5 | Look around |
| 3 | Predict (handout §2), then compare in pairs |
| 12 | Collect |
| 18 | Q1-Q4 |
| 5 | Diagnose, make the call |
| 7 | Report, and discuss the debrief |

These times are estimates; no class has run it yet.

## Answer key (Thu 15:00)

**Readings:** heating valve 0 % · cooling valve 69 % · mixed air 75.4 °F (24.1 °C) · supply 64.0 °F (17.8 °C) · airflow
12,713 cfm (6.0 m³/s) · outdoor 73 °F (22.8 °C) · CHWS 44.1 °F (6.7 °C) · CHWR 55.9 °F (13.3 °C) · HWS 131.0 °F (55.0 °C) ·
HWR 117.6 °F (47.6 °C) · CH-1 41 kW · B-1 gas about 107 kW.

**Predict:** cooling only, if anything (the economizer is off and the supply setpoint is below mixed air). Heating: none.

**Q1.** 5.5 × 4.19 × (13.27 − 6.72) = 151 kW on the loop; less 8 kW other load = **143 kW** (about 488,000 Btu/h).
Accept 135-150 kW.

**Q2.** ṁ = 6.0 × 1.2 = 7.2 kg/s. Balance: ṁ cp (T_supply − T_mixed − 0.8) = q_heat − q_cool.
Left side = 7.2 × 1.006 × (17.79 − 24.12 − 0.8) = −52 kW. So q_heat = −52 + 143 = **91 kW** (about 312,000 Btu/h),
with the heating valve commanded **shut**. Accept 80-105 kW. Common slip: forgetting the fan, which gives about 97 kW;
accept it with the slip noted.

**Q3.** 3.0 × 4.19 × (55.01 − 47.56) = **94 kW**. They agree within a few percent. Reasons for a gap: sensor noise, pipe
losses, rounding, assumed flows.

**Q4.** Wednesday 15:00: outdoor about 71 °F (21.8 °C), CH-1 15 kW, gas 0. Extra: (41 − 15) × 0.12 + 107 × 0.04 =
3.1 + 4.3 = **about $7.40 an hour**. Accept $6.50-8.50. Fair, mostly: same building, same schedule, nearly the same
weather; not identical, since sun and outdoor air differ a little and one day is one sample.

**Q5.** **Heating valve stuck open.** Evidence: command 0 %, yet hot water cools 13 °F (7.5 K) across the loop and the
balance needs a second source of heat. Going to look shows the stem at about 75 %. Ruled out, for example:
cooling valve stuck closed (chilled water returns warm, so the coil has water); zone sensor drift (the heat is real, on
the water side); loop tuning (no oscillation). No alarm is raised: comfort is fine, which is why it can last for months.

**Q6.** A good answer names the valve or actuator, gives a cost with its basis, asks for the stem to be checked against
the command, and says the fix shows as hot water ΔT near zero with no call for heat and less chiller power.

## Rubric (20 points)

| Criterion | Full | Partial | None |
|---|---|---|---|
| Energy balance (Q1-Q2) | 6: system, signs, fan term and units all right | 3: method right, one slip | 0 |
| Cross-check and comparison (Q3-Q4) | 4: both numbers, a sensible reason, a judgment of fairness | 2 | 0 |
| Diagnosis (Q5) | 5: correct, with a rival explanation ruled out by a reading | 2: correct, no rival; or wrong but well argued | 0: a guess |
| Report (Q6) | 4: action, cost, check and proof of fix, in plain words | 2 | 0 |
| Prediction (§2) | 1: made and reasoned, right or wrong | | 0 |

The on-screen score is not graded. It counts 4 off for each step over an expert's 3, and students are asked to collect
far more than that.

## What the model simplifies

Air is sensible only (no moisture, so no latent load). The valve holds one position. One coil curve for every coil. The
building is one zone. The flows and properties in the handout are the model's own values, so agreement between Q2 and Q3
is better than a field measurement would give. Say so in the discussion.

## A fresh variant for graded work

On the fault screen, set Difficulty to Easy, type another challenge number and press **Start this one**. "Easy" holds four
different faults, so students must still diagnose. These gave the same fault when checked (0.4.1): 1011, 1015, 1016, 1019,
1029. **The numbers in this key do not apply to them**: make the call yourself first and work Q1-Q4 from your own readings.
Some are on cooler or warmer days, where hot water radiators may also take heat (below 64 °F outdoors), and then Q3 needs
rework. Only 1005 has been worked through.

## Pairs with

Before: reading a BAS trend. After: the other Easy faults, then a Medium one; the boiler screen for what the wasted gas
did at the burner.
