"""Write vectors - 005.json from the comfort reference: py -3.14 -B vectors/make_comfort_vectors.py (from code/core)."""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "python"))
from dlcomfort import GROUND, felt, ground_rise, ground_seen, radiant, vapour

r = np.random.default_rng(5)
rows = []
for _ in range(300):
    ta = float(r.uniform(-30, 40))
    td, cloud, beam, diffuse, el, sun, sky, wind = ta - float(r.uniform(0, 20)), *(float(r.uniform(*q)) for q in ((0, 1), (0, 900), (0, 300), (0, 65), (0, 1), (0, 1), (0, 20)))
    (a, b), part = [str(v) for v in r.choice(list(GROUND), 2, replace=False)], float(r.uniform(0, 1))
    lit_a, lit_b = part * float(r.uniform(0, 1)), (1 - part) * float(r.uniform(0, 1))
    high, half = float(r.uniform(0, 65)), float(r.uniform(2, 12))
    hour, clearness = float(r.uniform(-12, 12)), float(r.uniform(0, 1))
    e = vapour(td)
    rise = {k: float(ground_rise(k, high, hour, half, clearness)) for k in (a, b)}
    tr = float(radiant(ta, e, cloud, beam, diffuse, el, rise, sun, sky, {a: (part, lit_a), b: (1 - part, lit_b)}))
    rows.append([a, b, *(round(v, 12) for v in (ta, td, cloud, beam, diffuse, el, sun, sky, wind, high, hour, half, clearness, part, lit_a, lit_b, rise[a], tr, float(felt(ta, e, wind, tr))))])
assert abs(float(felt(25.0, vapour(25.0) * 0.5, 1, 25)) - 24.6) < 0.05
kind, light = r.integers(0, 3, (14, 17)), r.uniform(0, 1, (14, 17))
view = ground_seen(kind, light, 0.8, range(3))
assert np.allclose(view[..., 0].sum(-1), 1)
json.dump({"view": {"cell": 0.8, "kind": kind.ravel().tolist(), "sun": light.ravel().round(9).tolist(), "rows": 14, "cols": 17, "seen": view.ravel().round(9).tolist()},
           "columns": "ground other ta td cloud beam diffuse el sun sky wind high hour half clearness part lit lit_other | rise radiant felt", "tolerance": 1e-6, "rows": rows}, open(HERE / "vectors - 005.json", "w"))
print("ok:", len(rows), "rows; felt from", round(min(q[-1] for q in rows), 1), "to", round(max(q[-1] for q in rows), 1))
