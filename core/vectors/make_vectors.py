"""Writes the shared vectors from the Python reference, and checks the reference itself first.
Every host (browser now, Blender and Rhino later) must reproduce `vectors - 001.json` within its tolerances.
Usage: py -3.14 -B make_vectors.py"""
import sys, json, pathlib
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "python"))
import dlsun as ds

# ---- 1. the reference against a published worked example and against geometry
# Reda and Andreas (2004), NREL's solar position algorithm, worked example: 17 October 2003, 12:30:30 local time
# (universal time minus 7 h), 39.742476 N, 105.1786 W: zenith 50.11162, azimuth 194.34024 degrees.
# ⚠ These two numbers are written from memory of that report and are NOT YET CHECKED in the report itself.
t = (np.datetime64("2003-10-17T19:30:30") - np.datetime64("1970-01-01T00:00:00")) / np.timedelta64(1, "s")
el, az, _ = ds.sun_position(t, 39.742476, -105.1786)
print(f"worked example: zenith {90 - el:.4f} (50.11162), azimuth {az:.4f} (194.34024)")
assert abs(90 - el - 50.11162) < 0.05 and abs(az - 194.34024) < 0.05, "sun position off the worked example"

wall = np.zeros((21, 41)); wall[:, 30] = 10.0                      # a wall 10 m high, 20 cells east of column 10
H = ds.horizon(wall, 1.0, 8)
assert abs(H[2, 10, 10] - np.degrees(np.arctan(10 / 20))) < 1e-4, "horizon towards a wall"      # direction 2 of 8 = east
assert H[6, 10, 10] == 0 and abs(ds.sky_view(np.zeros((4, 3, 3), np.float32)) - 1).max() == 0
print("wall and flat ground: as geometry says")

# ---- 2. the vectors
rng = np.random.default_rng(1)
sun = []
for _ in range(200):
    ts = float(rng.integers(946684800, 2524608000)); la = float(rng.uniform(-80, 80)); lo = float(rng.uniform(-180, 180))
    e, a, g = ds.sun_position(ts, la, lo)
    sun.append([ts, la, lo, float(e), float(a), float(g)])
for la in (60.0, 68.17, 69.65, 78.2):                               # the north, through one year
    for d in range(0, 365, 9):
        ts = 1767225600.0 + d * 86400 + 37800
        e, a, g = ds.sun_position(ts, la, 14.2)
        sun.append([ts, la, 14.2, float(e), float(a), float(g)])

R, C, CELL, NDIR = 30, 40, 2.0, 16                                 # a small made-up terrain, by formula
r, c = np.mgrid[0:R, 0:C]
z = 20 * np.exp(-((c - 12) ** 2 + (r - 10) ** 2) / 40) + 0.3 * c + 5 * np.sin(r / 3)
H = ds.horizon(z, CELL, NDIR)
LAT, LON, DAY0 = 68.17, 14.2, 1773964800                            # 2026-03-20 00:00 universal time
share, up = ds.lit_share(H, LAT, LON, DAY0, DAY0 + 86400, 1800)
cell = (12, 20)
cal = ds.calendar(H[:, cell[0], cell[1]], LAT, LON, 1767225600, 365, 3600)
out = dict(
    about="DL Sun Analysis - shared vectors 001, written by make_vectors.py from the Python reference dlsun.py",
    sun=dict(columns=["unix_s", "lat", "lon", "elevation", "azimuth", "geometric"], tolerance_deg=1e-6, rows=sun),
    terrain=dict(rows=R, cols=C, cell=CELL, n_dir=NDIR,
                 formula="z = 20*exp(-((c-12)^2+(r-10)^2)/40) + 0.3*c + 5*sin(r/3), r = row from the north, c = column",
                 tolerance_deg=1e-3, horizon=np.round(H.reshape(NDIR, -1).astype(float), 5).tolist(),
                 sky_view=np.round(ds.sky_view(H).ravel().astype(float), 6).tolist(),
                 lit=dict(lat=LAT, lon=LON, start_s=DAY0, end_s=DAY0 + 86400, step_s=1800, up=int(up),
                          share=np.round(share.ravel(), 4).tolist(), tolerance_percent=1e-3),
                 calendar=dict(cell=cell[0] * C + cell[1], year_start_s=1767225600, days=365, step_s=3600,
                               counts=[int((cal == k).sum()) for k in range(3)],
                               values="".join(map(str, cal.ravel().tolist())))))
p = HERE / "vectors - 001.json"
p.write_text(json.dumps(out), encoding="utf-8")
print(len(sun), "sun rows; terrain", R, "x", C, "; lit steps up", up, "; calendar counts", out["terrain"]["calendar"]["counts"], "->", p.name, p.stat().st_size, "bytes")
