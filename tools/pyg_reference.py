"""Reference numbers from pygfunction (BSD-3, Massimo Cimmino) for tests/ground.test.js.

pygfunction is NOT part of the page. It is only the independent check. Run in a throwaway venv:
    python3 -m venv /path/to/venv
    /path/to/venv/bin/pip install pygfunction==2.3.0
    /path/to/venv/bin/python tools/pyg_reference.py tests/fixtures/pyg-reference.json
"""
import json
import math
import sys

import numpy as np
import pygfunction as gt

out = {"pygfunction": "2.3.0", "rb": [], "rbstar": [], "hconv": [], "fric": [], "fls": [], "gfield": []}

H, Dbur, rb = 120.0, 2.0, 0.076
bh = gt.boreholes.Borehole(H, Dbur, rb, 0.0, 0.0)
IN = 0.0254
for nominal, od_in in [("3/4", 1.05), ("1", 1.315), ("1-1/4", 1.66)]:
    ro = od_in * IN / 2
    ri = ro - od_in * IN / 11
    for utype in ("single", "double"):
        nP = 4 if utype == "double" else 2
        d_tight = (math.sqrt(2) if nP == 4 else 1.0) * ro * 1.01
        d_wall = rb - ro - 0.004
        for shank, D in (("together", d_tight), ("middle", (d_tight + d_wall) / 2), ("wall", d_wall)):
            if utype == "double":
                pos = [(D, 0.0), (-D, 0.0), (0.0, D), (0.0, -D)]
            else:
                pos = [(D, 0.0), (-D, 0.0)]
            for kg, ks in ((1.4, 2.2), (0.8, 3.0)):
                Rp = 0.08
                row = {"pipe": nominal, "uType": utype, "shank": shank, "kg": kg, "ks": ks, "Rp": Rp}
                for J in (0, 3):
                    if utype == "double":
                        pipe = gt.pipes.MultipleUTube(pos, ri, ro, bh, ks, kg, Rp, nPipes=2, config="parallel", J=J)
                    else:
                        pipe = gt.pipes.SingleUTube(pos, ri, ro, bh, ks, kg, Rp, J=J)
                    row[f"Rb_J{J}"] = float(pipe.local_borehole_thermal_resistance())
                    for mflow in (0.05, 0.2, 0.6):
                        out["rbstar"].append({**{k: row[k] for k in ("pipe", "uType", "shank", "kg", "ks", "Rp")},
                                              "J": J, "mdot": mflow, "cp": 4000.0,
                                              "RbStar": float(pipe.effective_borehole_thermal_resistance(mflow, 4000.0))})
                out["rb"].append(row)

# inside-pipe film coefficient and friction factor (water at 10 °C)
rho, mu, k, cp = 999.7, 1.306e-3, 0.5799, 4192.0
ri = (1.315 * IN / 2) - 1.315 * IN / 11
for m in (0.02, 0.04, 0.3, 0.6, 1.0):
    re = 4 * m / (math.pi * 2 * ri * mu)
    out["hconv"].append({"mdot": m, "ri": ri, "rho": rho, "mu": mu, "k": k, "cp": cp, "Re": re,
                         "h": float(gt.pipes.convective_heat_transfer_coefficient_circular_pipe(m, ri, mu, rho, k, cp, 1.5e-6))})
    out["fric"].append({"mdot": m, "Re": re, "eps_over_D": 1.5e-6 / (2 * ri),
                        "f": float(gt.pipes.fluid_friction_factor_circular_pipe(m, ri, mu, rho, 1.5e-6))})

# finite line source, mean over the receiving bore (equal length and depth)
alpha = 2.2 / 2.3e6
hours = [1, 6, 24, 24 * 30, 8760, 8760 * 10, 8760 * 30]
for d in (rb, 3.0, 6.0, 12.0):
    b2 = gt.boreholes.Borehole(H, Dbur, rb, d if d != rb else 0.0, 0.0)
    for hr in hours:
        t = hr * 3600.0
        v = gt.heat_transfer.finite_line_source(t, alpha, bh, b2) if d != rb else gt.heat_transfer.finite_line_source(t, alpha, bh, bh)
        out["fls"].append({"r": d, "hours": hr, "H": H, "D": Dbur, "alpha": alpha, "h": float(v)})

# field g-functions, uniform heat rate in every bore (UHTR)
for (n1, n2, B) in ((1, 1, 6.0), (3, 3, 6.0), (4, 4, 6.0), (4, 4, 4.5), (2, 5, 8.0)):
    field = gt.boreholes.rectangle_field(n1, n2, B, B, H, Dbur, rb)
    times = np.array(hours[1:], dtype=float) * 3600.0
    g = gt.gfunction.gFunction(field, alpha, time=times, boundary_condition="UHTR", method="detailed",
                               options={"nSegments": 1, "disp": False})
    out["gfield"].append({"rows": n1, "cols": n2, "B": B, "H": H, "D": Dbur, "rb": rb, "alpha": alpha,
                          "hours": hours[1:], "g": [float(x) for x in g.gFunc]})

with open(sys.argv[1], "w") as f:
    json.dump(out, f, indent=1)
print("wrote", sys.argv[1], {k: len(v) for k, v in out.items() if isinstance(v, list)})
