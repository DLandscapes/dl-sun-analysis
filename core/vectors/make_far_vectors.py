"""Writes the shared vectors for the land outside the terrain (far_shadow in dlsun.py), and checks the reference against geometry first.
Usage: py -3.14 -B make_far_vectors.py"""
import sys, json, pathlib
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "python"))
import dlsun as ds

# a wall 1000 m high, 10 km east: its shadow's top at the middle is 1000 m less the sun's rise over 10 km, less the earth's curve (6.8 m)
wall = np.zeros((400, 400)); wall[:, 300:] = 1000.0                # cells of 100 m; the wall's edge lies between 9950 and 10050 m
got = ds.far_shadow([(wall, 100.0)], 0, (800, 800), [0.], [0.], 3.0, 90.0)[0]
want = 1000 - 10050 * np.tan(np.radians(3)) - 10050 ** 2 * .87 / 2 / 6371000
assert abs(got - want) < 10050 * .012 * np.tan(np.radians(3)) + 1, (got, want)
print(f"a wall 10 km away: {got:.1f} m, by geometry {want:.1f} m")

N, CELLS, SIZE, LIFT = 64, (20.0, 40.0, 80.0, 400.0), (300.0, 200.0), 12.0
FORMULA = "z = 400*exp(-((x-900)^2+(y+500)^2)/4e5) + 2500*exp(-((x+9000)^2+(y-4000)^2)/8e6) + 30*sin(x/150)*cos(y/210) + 40"
def land(cell):
    x, y = np.meshgrid((np.arange(N) - N / 2 + .5) * cell, (np.arange(N) - N / 2 + .5) * cell)
    return 400 * np.exp(-((x - 900) ** 2 + (y + 500) ** 2) / 4e5) + 2500 * np.exp(-((x + 9000) ** 2 + (y - 4000) ** 2) / 8e6) + 30 * np.sin(x / 150) * np.cos(y / 210) + 40
levels = [(land(c), c) for c in CELLS]
rng = np.random.default_rng(6)
rows = []
for _ in range(300):
    x, y, el, az = float(rng.uniform(-150, 150)), float(rng.uniform(-100, 100)), float(rng.choice([rng.uniform(.05, 5), rng.uniform(5, 60)])), float(rng.uniform(0, 360))
    rows.append([x, y, el, az, float(ds.far_shadow(levels, LIFT, SIZE, [x], [y], el, az)[0])])
out = dict(about="DL Sun Analysis - shared vectors 006, written by make_far_vectors.py from dlsun.py", n=N, cells=CELLS, size=SIZE, lift=LIFT, formula=FORMULA + "; x, y: metres east and south of the middle",
           columns=["x", "y", "elevation", "azimuth", "shadow height"], tolerance_m=0.01, rows=rows)
(HERE / "vectors - 006.json").write_text(json.dumps(out), encoding="utf-8")
print(len(rows), "rows; heights", round(min(r[4] for r in rows)), "to", round(max(r[4] for r in rows)))
