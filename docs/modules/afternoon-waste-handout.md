# The expensive afternoon

*Student handout. Everything is invented: the building, the weather, the equipment and the prices.*

Name: ______________________  Date: ____________

**Open:** https://odinkral.github.io/plant-sim/src/faults.html?seed=1005&level=easy

No account and no install. A work order says an air handler has been costing too much all afternoon. Find out why, and
put a number on it.

**You will be able to:** (1) apply a steady-flow energy balance to two coils, (2) test a diagnosis against evidence,
(3) report a finding to someone who has to act on it.

## 1. Look around (5 minutes)

Open the tabs. The step counter is **not** graded. Do not press **Make the call** yet. Reloading the page starts over.

## 2. Predict (before reading any point)

It is a mild afternoon. In this air handler, which should be working: heating coil, cooling coil, both, neither? Why?

_______________________________________________________________________________

## 3. Collect

Open the **AHU-1 graphic** (Screens). Then, on **Trends**, add: mixed air, supply air, chilled water supply and return,
hot water supply and return, CH-1 power, B-1 gas. Press **Export CSV** and keep the file.

| At Thu 15:00 (latest) | Value | | Value |
|---|---|---|---|
| Heating valve command | | Cooling valve command | |
| Mixed air temperature | | Supply air temperature | |
| Supply airflow | | Outdoor air | |
| Chilled water supply | | Chilled water return | |
| Hot water supply | | Hot water return | |
| CH-1 power | | B-1 gas input | |

**Design data** (from the made-up drawings):

| | SI | IP |
|---|---|---|
| Air | ρ = 1.2 kg/m³, cp = 1.006 kJ/kg·K | q [Btu/h] = 1.08 × cfm × ΔT [°F] |
| Temperature rise across the fan | 0.8 K | 1.4 °F |
| Chilled water flow | 5.5 kg/s | 87 gpm |
| Other load on the chilled water loop | 8 kW | 27,300 Btu/h |
| Hot water pump flow | 3.0 kg/s | 48 gpm |
| Water | cp = 4.19 kJ/kg·K | q [Btu/h] = 500 × gpm × ΔT [°F] |

Radiators on the hot water loop give off nothing above 64 °F (18 °C) outdoors. The units switch is under the title.

## 4. Calculate (show your work)

**Q1.** How much heat is the **cooling coil** removing? Use the chilled water.

**Q2.** Write an energy balance on the air from mixed air to supply air, with a heating coil, a cooling coil and a fan.
How much heat must the **heating coil** be adding?

**Q3.** Check Q2 from the hot water side. Do the two agree? Give one reason two honest measurements might not.

**Q4.** In your CSV, find **Wednesday 15:00**. Compare CH-1 power and B-1 gas with Thursday. With electricity at $0.12/kWh
and gas at $0.04/kWh, what is the difference costing per hour? Is Wednesday a fair comparison? Why?

## 5. Diagnose

**Q5.** State your diagnosis. Name one other explanation you considered and the reading that rules it out. You may go and
look at the equipment.

Now press **Make the call**.

## 6. Report

**Q6.** In no more than five sentences, tell the building manager what is wrong, what it costs, what to check and how
they will know it is fixed.

**Hand in:** this sheet, and the debrief page printed or saved as PDF.
