"""Checks the energy part of the Python reference, then writes `vectors - 003.json` from it.
Usage: py -3.14 -B make_energy_vectors.py  (after make_object_vectors.py: it takes the objects of vectors 002)"""
import sys, json, pathlib
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "python"))
import dlsun as ds

O = json.loads((HERE / "vectors - 002.json").read_text(encoding="utf-8"))
tris = np.array(O["tris"]).reshape(-1, 3, 3)
B = np.radians(np.arange(10) * 10)
sky = [(10 * i + 5, 10 * k + 5, (np.sin(B[i + 1]) - np.sin(B[i])) / 18) for i in range(9) for k in range(36)]
LINKE, ALT, dirs, whole, beams = 2.0, 100.0, [], 0.0, 0.0
for t in np.arange(O["start_s"], O["end_s"], O["step_s"]) + O["step_s"] / 2:
    el, az, _ = ds.sun_position(t, O["lat"], O["lon"])
    b, d = ds.clear_sky(t, el, ALT, LINKE)
    if el > 0:
        k = O["step_s"] / 3.6e6
        dirs.append((float(el), float(az), float(b) * k)); whole += float(d) * k; beams += float(b) * k * np.sin(el * ds.RAD)
dirs += [(e, a, w * whole) for e, a, w in sky]

# ---- against geometry: open level ground gets beam times sine plus the sky's light; a slope turned away from a low sun no beam
open_, up = np.zeros((16, 1)), np.array([[0.0, 1, 0]])
far = tris + [1e6, 0, 0]
got = ds.gather(dirs, np.zeros((1, 3)), up, open_, far, True, True)[0][0]
print(f"open level ground: {got:.4f} kWh/m2 (beam + sky {beams + whole:.4f})")
assert abs(got / (beams + whole) - 1) < 0.005
assert ds.gather([(20, 180, 1)], np.zeros((1, 3)), np.array([[0, np.cos(1.0), -np.sin(1.0)]]), open_, far, True, True)[0][0] == 0

# ---- the vectors
R, C, CELL, NDIR = 30, 40, 2.0, 16
r, c = np.mgrid[0:R, 0:C]
z = 20 * np.exp(-((c - 12) ** 2 + (r - 10) ** 2) / 40) + 0.3 * c + 5 * np.sin(r / 3)
n = ds.slopes(z, CELL)
ground = ds.gather(dirs, np.c_[((c + 0.5) * CELL).ravel(), z.ravel(), ((r + 0.5) * CELL).ravel()], n, ds.horizon(z, CELL, NDIR).reshape(NDIR, -1), tris, True, True)[0]
cen, nor = ds.faces(tris)
face = ds.gather(dirs, cen, nor, ds.horizon_at(z, CELL, cen, NDIR), tris, True)[0]
rng, rows = np.random.default_rng(3), []
for _ in range(100):
    t, e, a, l = float(rng.integers(946684800, 2524608000)), float(rng.uniform(0.1, 89)), float(rng.uniform(0, 3500)), float(rng.uniform(1.2, 6))
    rows.append([t, e, a, l, *(float(x) for x in ds.clear_sky(t, e, a, l))])
m, h = np.mgrid[0:12, 0:24]                                         # a made-up weather record
direct = np.maximum(0, 150 * np.sin((m + 1) / 13 * np.pi) * np.sin((h - 4) / 16 * np.pi))
diffuse = 0.8 * direct + 2
shares = ds.cloud_shares(direct, diffuse, O["lat"], O["lon"], ALT)
f = HERE / "vectors - 003.json"
f.write_text(json.dumps(dict(about="DL Sun Analysis - shared vectors 003, energy, written by make_energy_vectors.py; terrain as in 001, objects as in 002",
                             clear_sky=dict(columns=["unix_s", "elevation", "altitude", "linke", "beam", "sky"], rows=rows),
                             clouds=dict(altitude=ALT, direct=direct.ravel().tolist(), diffuse=diffuse.ravel().tolist(),
                                         beam=shares[0].ravel().tolist(), sky=shares[1].ravel().tolist()),
                             dirs=[x for d in dirs for x in d], ground=np.round(ground, 6).tolist(), face=np.round(face, 6).tolist())), encoding="utf-8")
print("written:", f.name, f.stat().st_size, "bytes")
