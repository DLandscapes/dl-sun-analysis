"""Checks the object part of the Python reference against geometry, then writes `vectors - 002.json` from it.
Usage: py -3.14 -B make_object_vectors.py"""
import sys, json, pathlib
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "python"))
import dlsun as ds

QUADS = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]


def box(cx, cz, y, w, d, h, turn=0):
    a = np.radians(turn)
    c = np.array([[sx * w / 2, yy, sz * d / 2] for yy in (0, h) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    c = np.c_[c[:, 0] * np.cos(a) - c[:, 2] * np.sin(a) + cx, c[:, 1] + y, c[:, 0] * np.sin(a) + c[:, 2] * np.cos(a) + cz]
    return np.array([c[list(t)] for q in QUADS for t in (q[:3], (q[0], q[2], q[3]))])


# ---- 1. against geometry: a box 10 m high on flat ground, sun in the south at 30 degrees: shadow 10 / tan 30 = 17.32 m north
b = box(0, 0, 0, 10, 10, 10)
up = np.array([[0.0, 1, 0]])
p = np.array([[0, 0, -5 - L] for L in (17.2, 17.4)], float)
assert ds.blocked(b, p, ds.toward(30, 180)).tolist() == [True, False], "length of a box's shadow"
cen, nor = ds.faces(b)
flat = np.zeros((8, len(cen)))
lit, lost = ds.gather([(30, 180, 1)], cen, nor, flat, b)
south, roof = cen[:, 2] > 4.9, cen[:, 1] > 9.9
assert (lit == (south | roof)).all(), "a box in the sun: only the south wall and the roof are lit"
lit2, _ = ds.gather([(30, 180, 1)], cen, -nor, flat, b)
assert (lit2 == lit).all(), "the winding must not matter"
B = np.radians(np.arange(10) * 10)
sky = [(10 * i + 5, 10 * k + 5, (np.sin(B[i + 1]) - np.sin(B[i])) / 18) for i in range(9) for k in range(36)]
far = box(1e5, 0, 0, 1, 1, 1)
for name, n, want in (("level ground", [0, 1, 0], 1.0), ("a wall", [0, 0, 1], 0.5), ("a 45 degree roof", [0, 2 ** -0.5, 2 ** -0.5], (1 + 2 ** -0.5) / 2)):
    got = 0
    for el, az, w in sky:                                           # only the side the normal looks to
        got += w * max(0, float(np.array(n) @ ds.toward(el, az)))
    print(f"open sky seen by {name}: {got:.4f} (geometry {want:.4f})")
    assert abs(got - want) < 0.01
print("shadow length, lit faces, winding, open sky: as geometry says")

# ---- 2. the vectors: the made-up terrain of vectors 001 with a turned building, a tree and a half-buried box
R, C, CELL, NDIR = 30, 40, 2.0, 16
r, c = np.mgrid[0:R, 0:C]
z = 20 * np.exp(-((c - 12) ** 2 + (r - 10) ** 2) / 40) + 0.3 * c + 5 * np.sin(r / 3)
tris = np.concatenate([box(50, 30, 4, 12, 8, 9, 25), box(30, 44, 5, 0.4, 0.4, 3), box(30, 44, 8, 4, 4, 5, 45), box(64, 12, 2, 6, 6, 6, 10)])
tris = tris.astype(np.float32).astype(float)
LAT, LON, DAY0, STEP = 68.17, 14.2, 1773964800, 1800
dirs = []
for t in np.arange(DAY0, DAY0 + 86400, STEP):
    el, az, _ = ds.sun_position(t + STEP / 2, LAT, LON)
    if el > 0:
        dirs.append((float(el), float(az), 1))
ground = np.c_[((c + 0.5) * CELL).ravel(), z.ravel(), ((r + 0.5) * CELL).ravel()]
upn = np.tile([0.0, 1, 0], (len(ground), 1))
gH = ds.horizon(z, CELL, NDIR).reshape(NDIR, -1)
glit, glost = ds.gather(dirs, ground, upn, gH, tris)
cen, nor = ds.faces(tris)
fH = ds.horizon_at(z, CELL, cen, NDIR)
flit, flost = ds.gather(dirs, cen, nor, fH, tris)
slit, _ = ds.gather(sky, cen, nor, fH, tris, cosine=True)
part = np.repeat([0, 1, 2, 3], 12)                                  # building, trunk, crown, half-buried box
share = [0.0, 0.0, 0.46, 0.5]
tg = ds.gather(dirs, ground, upn, gH, tris, part=part, share=share)[0]
tf = ds.gather(dirs, cen, nor, fH, tris, part=part, share=share)[0]
# two boxes in a row let through the product of their shares; one box counts once though the ray meets two of its sides
row = np.concatenate([box(0, 0, 0, 2, 2, 4), box(0, 6, 0, 2, 2, 4)])
one = ds.gather([(1, 180, 1)], np.array([[0, 1.0, 3]]), np.array([[0, 0, 1.0]]), flat[:, :1], row, part=np.repeat([0, 1], 12), share=[0.4, 0.5])[0][0]
both = ds.gather([(1, 180, 1)], np.array([[0, 1.0, -4]]), np.array([[0, 0, 1.0]]), flat[:, :1], row, part=np.repeat([0, 1], 12), share=[0.4, 0.5])[0][0]
assert (one, both) == (0.5, 0.2), (one, both)
print("light through one and through two crowns: as multiplied")
out = dict(about="DL Sun Analysis - shared vectors 002, objects, written by make_object_vectors.py; terrain as in vectors 001",
           lat=LAT, lon=LON, start_s=DAY0, end_s=DAY0 + 86400, step_s=STEP, steps_with_sun=len(dirs), tris=tris.ravel().tolist(),
           ground_lost=glost.astype(int).tolist(), face_horizon=np.round(fH.ravel(), 5).tolist(),
           part=part.tolist(), share=share, ground_lit_through=np.round(tg, 6).tolist(), face_lit_through=np.round(tf, 6).tolist(),
           face_lit=flit.astype(int).tolist(), face_lost=flost.astype(int).tolist(), face_sky=np.round(slit, 6).tolist())
f = HERE / "vectors - 002.json"
f.write_text(json.dumps(out), encoding="utf-8")
print(len(tris), "triangles,", len(dirs), "steps with sun, ground cells that lose sun:", int((glost > 0).sum()), "->", f.name, f.stat().st_size, "bytes")
