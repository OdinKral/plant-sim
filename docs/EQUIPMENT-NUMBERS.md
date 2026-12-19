# Equipment numbers for the genome builders

Made 2026-12-19. **Generic fitted parameters, not maker tables.** Every number below is a range, a fit or a median taken
over several makers' published data, and cites its sources by title and document number. No maker table is copied here.
The maker-derived tables (one number per row, with page, method and belief) stay private. Machine-readable copy:
[`data/equipment-fits.json`](data/equipment-fits.json). Public field data: [`data/nrel-heatpump-field.csv`](data/nrel-heatpump-field.csv)
(US Government work, NREL/TP-5500-84745, Winkler and Ramaraj, 2023, free at osti.gov/biblio/1973090).

How sure: fitted from text tables = good; fitted from chart images read by eye = rough (±0.2–0.5 points). Each row says which.
Values describe *typical commercial equipment of the kinds cited*, not any one product.

## VAV terminal: flow sensor

- Flow = K · √ΔP (ΔP in in. wg at the sensor), K in cfm at 1.0 in. wg.
- K = v · A, where A is the inlet area (ft²) and v the "velocity at 1 in. wg":
  one maker uses exactly 2625 fpm for every size; another's multipoint sensors run 2315–2966 fpm (median 2709),
  cross-flow sensors 2315–3075 fpm (median 2828). A third maker's flow-ring chart (vector lines, slope 2.00 on log-log) gives 2600–3200 fpm, median 2696; the 4 and 5 in sizes run high (3048, 3198).
  **Use 2700 fpm ± 15 %** when a maker is not named (small 4–5 in inlets up to 3200).
- Round inlets 4–16 in.: K ≈ 10.6 · D^2.14 (D in inches), n = 10 sizes, from the multipoint table.
- Lowest controllable flow: the signal of 0.03 in. wg, so min cfm ≈ 0.173 · K (matches the maker's printed minimums within rounding).
- Sources: Nailor IOM-VAVK (6/24/2024) and IOM-VAVK-2; Krueger SDIOM, Dual Duct IOM and "Terminal Unit Engineering a2" (text layer, belief 0.9); Trane VAV-PRC011AG-EN fig. 16 (vector lines, belief 0.85).
- Not done: Titus (K not printed); Price (bot wall).

## Boilers: condensing efficiency

Thermal efficiency η(T_return, load) = η_low + (η_high − η_low) / (1 + exp((T_return − T0)/w)), T in °F.

| Source family, load | η_low | η_high | T0 °F | w °F | rms error (pts) |
|---|---|---|---|---|---|
| 10:1 turndown, modulating, 10 % firing | 87.0 | 99.0 | 113 | 12 | 0.25 |
| same, 50 % | 86.9 | 98.2 | 113 | 11 | 0.22 |
| same, 100 % | 86.8 | 97.9 | 111 | 12 | 0.16 |
| 16:1 stainless condensing, 7 % | 88.0 | 98.5 | 112 | 12 | 0.54 |
| same, 40 % | 88.0 | 97.8 | 110 | 13 | 0.51 |
| same, 100 % | 88.0 | 96.1 | 110 | 13 | 0.45 |

Reading: the knee is near 110–113 °F return (the flue-gas dew point region); above ~140 °F return the boiler is non-condensing at 87–88 %.
Lower fire gives 1–2 points more when condensing. Turndown of the kinds cited: 10:1 to 20:1 (derived from min/max input).
Sources: Lochinvar Knight XL brochure LOC_C_KBX_G_BR_1011 (chart p2); Viessmann Vitocrossal 300 CA3 TDM 5788 974-10 (chart p3); AERCO Benchmark TDS 57922 (turndown, rated thermal 93.5–96.8 %).
Method: **chart images read by eye**, then fitted. Belief 0.65–0.7.
Not done: Cleaver-Brooks (bot wall); Weil-McLain and Burnham charts.

## Chillers: part load

- IPLV (AHRI 550/590): IPLV = 0.01·A + 0.42·B + 0.45·C + 0.12·D, at 100/75/50/25 % load with condenser water 85/75/65/65 °F
  (Trane ASHRAE Journal Dec 2009 reprint; same formula in Daikin AG 31-002). Belief 0.95.
- Air-cooled scroll, 2 circuits: EER/EER_full ≈ 1 + 0.0178·(95 − T_ambient °F) + 0.159·(1 − capacity/capacity_full)
  (54 part-load points, rms 0.115 in the ratio). Reading: efficiency gain at part load is mostly the cooler ambient the rating assumes.
  IPLV of the models cited: 13.1–14.6 EER (R-22). Source: York/JCI 150.62-EG1 part-load ratings (R-22 and R-407C). Belief 0.85.
- Fan and auxiliary power in those units is 9–11 kW on the large sizes (derived: tons·12/EER − compressor kW).

## Heat pumps

Air source, cold-climate variable speed, 4.5 ton (Carrier 27VNA1 product data 27VNA1-03PD, net integrated capacity, defrost subtracted):

| Outdoor °F | −3 | 7 | 17 | 27 | 37 | 47 | 57 | 67 |
|---|---|---|---|---|---|---|---|---|
| Max-demand capacity ÷ peak | 0.75 | 0.84 | 0.83 | 0.95 | 0.99 | 0.85 | 0.97 | 1.00 |
| COP, median demand | 2.43 | 2.96 | 3.45 | 3.94 | 4.47 | 5.11 | 5.55 | 6.03 |
| COP, max demand | 2.11 | 2.44 | 3.36 | 3.32 | 3.71 | 3.52 | 4.82 | 5.29 |

(Indoor 70 °F, efficiency mode. COP computed from the maker's capacity and kW, which include outdoor fan and indoor blower.
The maker caps max-demand capacity at mild temperatures, so use ratios to the peak, not to 47 °F.) Belief 0.8.

Field data (NREL, 13 ducted cold-climate heat pumps, northwestern US sites, winter 2021–22):
- Capacity at 5 °F ÷ nominal at 47 °F (maker data): 0.48–0.68, median 0.575.
- Time in defrost: 0.3–6.3 % (median 0.95 %); defrost energy over 20 % of compressor heating energy at 4 of 12 sites.
- Seasonal compressor-heating COP: 1.7–3.5 (mean 2.5).

Water source (Bosch CL series AHRI/ISO 13256-1 ratings, copper coil, 13 sizes, medians): heating COP 3.5 / 4.3 / 4.6 at 32 / 50 / 68 °F entering water;
cooling EER 14.7 / 19.0 at 77 / 59 °F, 13.6 at 86 °F. Belief 0.85.

## AHU fans (forward-curved)

From vector-drawn fan charts (digitised exactly, not by eye): Carrier 39L-12PD p7 (size 12) and 39M-22PD p10 (size 30).
- Fan laws hold: shutoff pressure ÷ rpm² constant within 3 % (size 12) to 9 % (size 30); the curves for different rpm collapse to one curve
  when plotted as P/P0 against Q/Qmax (spread ±3 %).
- Collapsed forward-curved curve, P/P0 at Q/Qmax = 0, 0.1 … 0.9: size 12: 1.00 0.82 0.75 0.74 0.75 0.72 0.65 0.57 0.48 0.33;
  size 30: 1.00 0.84 0.82 0.86 0.88 0.86 0.78 0.67 0.54 0.35. A dip near 0.2–0.3 and a hump near 0.4 is real for forward-curved wheels.
- P0 (in. wg) = 2.7e-6 · rpm² (size 12), 5.0e-6 · rpm² (size 30); Qmax (kcfm) = 0.0103 · rpm (size 12), 0.0256 · rpm (size 30).
- Check: the maker's worked example reproduces (1010 rpm at 15,000 cfm). The size 12 text says 1372 rpm; the chart legend says 1333 and the curves agree with the legend.
- Airfoil (plenum) fan, Daikin Vision CAT 565-10 p42, 44.5 in wheel: 11 unlabelled rpm curves obey the affinity laws to 0.7 %. Collapsed P/P0 at Q/Qmax = 0.05, 0.1 … 0.95 (P0 taken at 0.1 kcfm):
  0.92 0.86 0.80 0.74 0.69 0.64 0.60 0.56 0.52 0.48 0.44 0.39 0.34 0.30 0.25 0.20 0.16 0.11 0.06 (spread ±0.01): nearly a straight line, unlike the forward-curved wheel.
  Rating box check: 48,400 cfm × 5.01 in ÷ (6356 × 0.737) = 51.8 bhp, as printed. Max speed is 1.28 × the rated-point speed (1146 / 892).
- Not done: Trane AHU fan curves (the catalog has no vector chart); other Daikin sizes (one example curve per catalog).

## Energy recovery ventilators

- Wheel temperature effectiveness at nominal airflow: 69–73 % across four sizes (Daikin MEA ERV series), the same at three outdoor conditions
  (the maker prints one number). A residential core: sensible efficiency 69 % at 50 cfm falling to 65 % at 70 cfm (Nailor Integral TRM, CAN/CSA C439).
- **Gap:** no effectiveness-versus-airflow curve for wheels exists in the text of the documents we hold. AHRI Directory (ERV, AHRI 1060) has it
  by model but sits behind a bot check (not bypassed; listed for a person to fetch).

## Cooling towers (nominal ratings)

EVAPCO AT-series (616 models, 2018 engineering data; nominal = 3 gpm/ton, 95/85/78 °F): airflow 190–300 cfm/ton (median 226, 10–90 % range 203–267);
nameplate fan motor 0.015–0.098 hp/ton (median 0.049, 10–90 % range 0.030–0.075). Absorbed power is lower than nameplate.
Fan laws (BAC J23): cfm ∝ rpm, hp ∝ cfm³. A cooling-tower ton is 15,000 Btu/h (refrigeration ton plus 25 % heat of compression); heat rejected = gpm × range °F × 500.
Not done: approach versus wet bulb (the maker's tables are images).

## Unit ventilators (cycle parameters, Daikin CAT 1660-3)

ASHRAE Cycle II: outdoor-air damper closed during warm-up (room 3 °F or more below heating setpoint), then minimum outdoor air; economizer above the cooling setpoint;
discharge-air low limit 55 °F (heating first, then close the damper toward minimum). Freezestat cuts out below 38 ± 2 °F, resets above 45 ± 2 °F (damper closes, hot-water valve opens).
DX low-temperature switch cuts out at ≥ 28 ± 3 °F, cuts in about 48 ± 3 °F; no DX cooling below 60 °F outdoor (use the economizer). Variable airflow EC motor 50–100 % over 2–10 VDC.
End-of-cycle valve opens 2 °F off setpoint. Mixed air: outdoor fraction = (T_room − T_mix) / (T_room − T_out). **The catalog's own example is wrong**: it prints 12.5 % for a 10 °F day
(60 °F mix, 70 °F room); the energy balance gives 16.7 % (its 30 °F example, 25 %, is right).

## Humidification and dehumidification

- Desiccant wheel (Munters DDS, six wheel sizes, nine entering states): moisture removed 35–82 % of entering grains (median 52 %), leaving air about 43 °F warmer (median).
  Latent load = 0.68 × cfm × Δgrains (the maker's formula; it reproduces all 54 printed points to 1 %).
- Adiabatic humidifier in an air handler or duct: capacity needed = load ÷ evaporation efficiency (DriSteem example: 385 lb/h ÷ 0.70 = 550 lb/h at 4 ft, 500 fpm, 55 °F leaving air). The efficiency nomogram is a raster image; one example only.
- Steam dispersion: non-wetting distance about 48 in with a single tube, 6–24 in with multiple tubes and a condensate header (DriSteem HDG p58–59; figure text).
- Not done: steam load tables, reheat energy (physics, not tables).

## Not done (and why)

Trane AHU fan curves (no vector chart), tower approach tables (images), the adiabatic efficiency nomogram (raster).
Bot walls left alone: AHRI Directory, Price, Condair/Nortec, Cleaver-Brooks.

## Re-running

The extraction scripts (one per table) and the fit script live with the private maker library, not in this repo; they re-run in seconds.
The private tables carry value, unit, maker document and number, page, method and a belief for every row, and a spot-check record.
