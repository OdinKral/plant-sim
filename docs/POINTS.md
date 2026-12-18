# POINTS.md: naming and registering trendable points (2026-12-18)

A **point** is one named number a screen produces (a temperature, a kW, a pump's on/off). Every point has one id,
and the trend screen, the CSV export and any agent find it by that id. Code: `src/engine/trends.js`.
Everything is invented data.

## The id

```
<SCOPE>/<EQUIPMENT>/<POINT>          upper case; A-Z 0-9 _ -  ; 2 to 6 parts separated by /
CAMPUS/WEATHER/OAT                   outdoor air dry bulb
CAMPUS/ALDER/ZONE_T                  Alder Hall zone temperature
CAMPUS/ALDER/AHU-1/SAT               supply air temperature of Alder's AHU-1
PLANT/CH-1/KW_PER_TON                chiller 1 efficiency
PLANT/HHW/SUP_T                      hot-water loop supply temperature
```

- **SCOPE** is `CAMPUS` (weather, buildings, whole-campus totals) or `PLANT` (central plant and its loops). A building
  is the second part under `CAMPUS`, named by its short id in upper case (`ALDER`, `BIRCH`, `CEDAR`, `DUNMORE`; the ids in
  `src/config.js` when it lands).
- **EQUIPMENT** is a unit name with its number: `CH-1`, `HP-2`, `BLR-1`, `AHU-1`, `P-3`, `GL` (ground loop), `CHW`, `HHW`, `CW`
  (loops), `WEATHER`, `ELEC`, `GAS`. Hyphen between type and number, like a drawing tag.
- **POINT** is the measurement, short, `_` between words. Use the same word for the same thing everywhere:

| Point | Means | SI unit stored | IP shown |
|---|---|---|---|
| `OAT` `RAT` `SAT` `MAT` `EWT` `LWT` `SUP_T` `RET_T` `ZONE_T` `*_SP` | temperatures and their setpoints | `degC` | `degF` |
| `DELTA_T` | a temperature difference | `ddegC` | `ddegF` |
| `RH` `OA_FRAC` `PLR` `VALVE` `SPEED` | percent | `%` | `%` |
| `KW` `HEAT` `COOL` `ELEC` `GAS` | power, heat rate, fuel rate | `kW` | `MBH` (or `ton`, set `ipUnit: 'ton'`) |
| `KWH` | energy | `kWh` | `kWh` |
| `FLOW` | water flow | `kg/s` | `gpm` |
| `AIRFLOW` | air flow | `m3/s` | `cfm` |
| `KW_PER_TON` `COP` `EFF` | efficiency | `kW/ton`, `COP`, `%` | same |
| `W` `DEWPT` `WETBULB` `ENTH` | humidity ratio, dew point, wet bulb, enthalpy | `kg/kg`, `degC`, `degC`, `kJ/kg` | `gr/lb`, `degF`, `degF`, `Btu/lb` |
| `RUN` `STATUS` `OCC` `ALARM` | on/off | binary | binary |
| `STAGE` `MODE` | stage or mode number | multistate (`states: ['Off','Low','High']`) | same |

Values are stored **in SI** (docs/ENGINE.md); the page and the CSV convert to IP on request.
Efficiency, percent, COP and state points have the same unit in both systems.

### Air handlers (engine/ahu.js, 2026-12-18)

`CAMPUS/<BUILDING>/AHU-1/<POINT>` for each unit in `src/config.js` `ahus`. Points: `SAT` `SAT_SP` `MAT` `RAT` (degC), `OA_FRAC`
`SF_SPEED` (%), `AIRFLOW` (m3/s), `FAN_KW` (kW, supply + return/exhaust fan: the meters' number), `COOL` `HEAT` (kW; HEAT = AHU
heating + preheat + dehumidify reheat + box reheat, all hot water), `CHW_FLOW` `HW_FLOW` (kg/s), `ECON` `RUN` (binary). The list
and read functions: `Engine.ahu.points(spec)` (`[kind, id, unit, description, read]`, reading `ctx.ahu[spec.pointBase]`);
the plants' and meters' numbers for one hour: `Engine.ahu.handoff(result)`.

## Registering a point: one line

In your screen's module, once, when it loads:

```js
const Trends = (typeof Engine !== 'undefined' ? Engine.trends : require('./trends.js'));   // browser or Node
const t = Trends.shared.forScreen('chiller');      // the shared registry, bound to your screen id

t.analog('PLANT/CH-1/KW',          'kW',  'chiller 1 electric input',    (c) => c.plant.units[0].inputKW);
t.analog('PLANT/CH-1/KW_PER_TON',  'kW/ton', 'chiller 1 efficiency',     (c) => c.plant.units[0].kwPerTon);
t.binary('PLANT/CH-1/RUN',                'chiller 1 running',           (c) => c.plant.units[0].staging > 0);
t.multi ('PLANT/CH-1/STAGE', ['Off','1','2'], 'chiller 1 compressors on', (c) => c.plant.units[0].staging);
```

`read(ctx)` gets whatever context the run loop passes to `recorder.sample(tMin, ctx)`; return a number (SI), or a boolean
for binary. A read that throws is recorded as a blank (NaN), not an error. The five arguments are: id, unit, a plain
description (it is searched, write it for a person), and the read function. Optional last argument:
`{ ipUnit: 'ton', name: 'Chiller 1 power', isDefault: true }`.

**The shared registry.** `Engine.trends.shared` is the one registry the trend screen reads (browser). In Node tests make
your own with `createRegistry()`. Points with no `read` can be fed directly: `recorder.set(tMin, { 'PLANT/CH-1/KW': 120 })`.

## The run loop

```js
const reg = Engine.trends.shared;                  // all screens' points
const rec = Engine.trends.createRecorder(reg);     // recorder.store holds the log
for (let h = 0; h < 8760; h++) {
  const ctx = { weather: wx[h], bldgs: ..., plant: ... };   // your engine's hour
  rec.sample(h * 60, ctx);                         // minutes since 2029-01-01 00:00 (Monday); hour h of the contract = minute 60 h
}
```

The trend screen adds a **source** for each thing it can run fast (`Engine.trends.sources.push({ id, label, ... })`, see
ENGINE.md "Trends"): a source says which points it feeds and how to run N days.

## Rules

1. One id, one meaning, forever. Renaming a point breaks every saved CSV and agent script: add a new id, keep the old.
2. Ids are made up, never real tag names from a real site.
3. Units are the SI strings in the table; pick `ipUnit` only from `Engine.trends.CONV` (e.g. `kW>ton`). A new unit pair goes
   in `CONV` with a test.
4. Defaults on the trend screen's first load are the outdoor-air points (`isDefault: true`).
