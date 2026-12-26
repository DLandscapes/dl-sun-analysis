"""DL Sun Analysis - the reference of the method (numpy). The browser modules in ..\\js reproduce it; the
shared vectors in ..\\vectors hold both to the same numbers.

Sun position: the equations of NOAA's solar calculator (after Meeus, Astronomical Algorithms), with NOAA's
refraction correction. Terrain: rows run north to south (row 0 is the north edge), columns west to east.
Angles in degrees, azimuth from north clockwise, time as seconds since 1970-01-01 00:00 universal time."""
import numpy as np

RAD = np.pi / 180


def sun_position(unix_s, lat, lon):
    """Returns (apparent elevation, azimuth, elevation without refraction)."""
    t = np.asarray(unix_s, float)
    jc = (t / 86400 + 2440587.5 - 2451545) / 36525
    l0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360
    m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
    e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
    c = (np.sin(m * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) + np.sin(2 * m * RAD) * (0.019993 - 0.000101 * jc)
         + np.sin(3 * m * RAD) * 0.000289)
    om = (125.04 - 1934.136 * jc) * RAD
    lam = (l0 + c - 0.00569 - 0.00478 * np.sin(om)) * RAD
    eps = (23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60 + 0.00256 * np.cos(om)) * RAD
    dec = np.arcsin(np.sin(eps) * np.sin(lam))
    y = np.tan(eps / 2) ** 2
    eot = 4 / RAD * (y * np.sin(2 * l0 * RAD) - 2 * e * np.sin(m * RAD) + 4 * e * y * np.sin(m * RAD) * np.cos(2 * l0 * RAD)
                     - 0.5 * y * y * np.sin(4 * l0 * RAD) - 1.25 * e * e * np.sin(2 * m * RAD))
    ha = (((t % 86400) / 60 + eot + 4 * lon) % 1440 / 4 - 180) * RAD
    la = lat * RAD
    el = np.arcsin(np.clip(np.sin(la) * np.sin(dec) + np.cos(la) * np.cos(dec) * np.cos(ha), -1, 1)) / RAD
    az = (np.arctan2(np.sin(ha), np.cos(ha) * np.sin(la) - np.tan(dec) * np.cos(la)) / RAD + 180) % 360
    return el + refraction(el), az, el


def refraction(el):
    """NOAA's correction (degrees) for standard pressure and temperature."""
    el = np.asarray(el, float)
    tn = np.tan(np.clip(el, -89.9, 89.9) * RAD)
    return np.where(el > 85, 0.0,
           np.where(el > 5, 58.1 / tn - 0.07 / tn ** 3 + 0.000086 / tn ** 5,
           np.where(el > -0.575, 1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711))), -20.772 / tn))) / 3600


def distances(rows, cols):
    """Ray-march steps in cells: every cell to 20, then growing by 8 % a step, to the terrain's diagonal."""
    d = np.unique(np.floor(np.concatenate([np.arange(1, 21), 20 * 1.08 ** np.arange(1, 200)]) + 0.5).astype(int))
    return d[d < np.hypot(rows, cols)]


def horizon(z, cell, n_dir=72):
    """Horizon angle (degrees, 0 or more) of every cell in n_dir directions, from the terrain itself."""
    z = np.asarray(z, float)
    R, C = z.shape
    H = np.zeros((n_dir, R, C), np.float32)
    for k in range(n_dir):
        a = k * 2 * np.pi / n_dir
        best = np.zeros((R, C))
        for d in distances(R, C):
            dr, dc = -int(np.floor(d * np.cos(a) + 0.5)), int(np.floor(d * np.sin(a) + 0.5))
            r0, r1, c0, c1 = max(0, -dr), min(R, R - dr), max(0, -dc), min(C, C - dc)
            if r0 < r1 and c0 < c1:
                np.maximum(best[r0:r1, c0:c1], (z[r0 + dr:r1 + dr, c0 + dc:c1 + dc] - z[r0:r1, c0:c1]) / (d * cell),
                           out=best[r0:r1, c0:c1])
        H[k] = np.arctan(best) / RAD
    return H


def horizon_toward(H, az):
    """The horizon towards azimuth az, between the two nearest directions."""
    n = H.shape[0]
    f = (az % 360) / (360 / n)
    i = int(np.floor(f)) % n
    return (1 - (f - np.floor(f))) * H[i] + (f - np.floor(f)) * H[(i + 1) % n]


def sky_view(H):
    """Share of the sky seen from every cell (1 = all of it)."""
    return 1 - (np.sin(H * RAD) ** 2).mean(0)


def lit_share(H, lat, lon, start_s, end_s, step_s):
    """Percent of the steps with the sun above the flat horizon in which each cell has direct sun; and that step count."""
    lit, up = np.zeros(H.shape[1:]), 0
    for t in np.arange(start_s, end_s, step_s):
        el, az, _ = sun_position(t + step_s / 2, lat, lon)
        if el > 0:
            up += 1
            lit += el > horizon_toward(H, float(az))
    return 100 * lit / max(up, 1), up


def calendar(h_point, lat, lon, year_start_s, days, step_s):
    """One place through the year: 0 sun down, 1 sun up but behind the terrain, 2 direct sun. Shape (days, steps a day).
    h_point: that place's horizon in every direction."""
    n = len(h_point)
    t = year_start_s + np.arange(days)[:, None] * 86400 + (np.arange(86400 // step_s)[None, :] + 0.5) * step_s
    el, az, _ = sun_position(t, lat, lon)
    f = az / (360 / n)
    i = np.floor(f).astype(int) % n
    hor = (1 - (f - np.floor(f))) * h_point[i] + (f - np.floor(f)) * h_point[(i + 1) % n]
    return np.where(el <= 0, 0, np.where(el > hor, 2, 1)).astype(np.uint8)


def far_shadow(levels, lift, size, x, y, el, az):
    """The height of the far land's shadow at places x, y (metres east and south of the middle of a terrain of size = (width, height)):
    under it the sun at el, az is behind a distant mountain. levels: [(z, cell)] from fine to coarse, square, around the same middle;
    lift: metres to add to them. The line starts one cell outside the terrain, grows by 1.2 % a step (half a cell at least), and
    the earth falls away by its curve less 0.13 of it, the usual bending of light."""
    dx, dy, out = np.sin(az * RAD), -np.cos(az * RAD), np.full(len(x), -np.inf)
    for i, (px, py) in enumerate(zip(x, y)):
        def leave(a, b):
            return max(0, min((np.sign(dx) * a - px) / dx if dx else np.inf, (np.sign(dy) * b - py) / dy if dy else np.inf))
        s = leave(size[0] / 2, size[1] / 2) + levels[0][1]
        for z, cell in levels:
            n = len(z)
            end = leave(*[(n / 2 - 1) * cell] * 2)
            if s >= end:
                continue
            while s < end:
                c, r = (px + s * dx) / cell + n / 2 - 0.5, (py + s * dy) / cell + n / 2 - 0.5
                a, b = int(c), int(r)
                p, q = c - a, r - b
                h = (1 - q) * ((1 - p) * z[b, a] + p * z[b, a + 1]) + q * ((1 - p) * z[b + 1, a] + p * z[b + 1, a + 1])
                out[i] = max(out[i], h + lift - s * np.tan(el * RAD) - s * s * (1 - 0.13) / (2 * 6371000))
                s = max(s * 1.012, s + cell / 2)
            s = end
    return out


# ---- objects on the terrain: meshes in parts that are solid or let a share of the light through. Frame: x = metres east, y = metres up, z = metres south, from the terrain's
# north-west corner. A mesh is an array (triangles, 3 corners, 3). Every ray asks every triangle: slow, plain, the reference.
LIFT = 0.01                                                         # metres a ray starts off its surface


def toward(el, az):
    e, a = el * RAD, az * RAD
    return np.array([np.sin(a) * np.cos(e), np.sin(e), -np.cos(a) * np.cos(e)])


def faces(tris):
    """Centre and normal of every triangle."""
    c = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    return tris.mean(1), c / np.linalg.norm(c, axis=1, keepdims=True)


def blocked(tris, p, d):
    """For every point p: does the ray towards d meet a triangle? (Moeller and Trumbore's test)"""
    e1, e2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
    q = np.cross(d, e2)
    det = (e1 * q).sum(1)
    ok = np.abs(det) > 1e-12
    e1, e2, q, det, a = e1[ok], e2[ok], q[ok], det[ok], tris[ok, 0]
    s = p[:, None] - a
    u = (s * q).sum(2) / det
    r = np.cross(s, e1)
    v = (r * d).sum(2) / det
    t = (r * e2).sum(2) / det
    return ((u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 0)).any(1)


def slopes(z, cell):
    """The ground's normals, one a cell, from its neighbours' heights (x = east, y = up, z = south)."""
    R, C = z.shape
    r, c = np.mgrid[0:R, 0:C]
    w, e, o, s = np.maximum(c - 1, 0), np.minimum(c + 1, C - 1), np.maximum(r - 1, 0), np.minimum(r + 1, R - 1)
    n = np.stack([-(z[r, e] - z[r, w]) / ((e - w) * cell), np.ones((R, C)), -(z[s, c] - z[o, c]) / ((s - o) * cell)], -1).reshape(-1, 3)
    return n / np.linalg.norm(n, axis=1, keepdims=True)


def horizon_at(z, cell, p, n_dir=72):
    """The terrain's horizon (degrees) at points above it, (directions, points). 90 = under the ground."""
    R, C = z.shape
    c, r = np.floor(p[:, 0] / cell).astype(int), np.floor(p[:, 2] / cell).astype(int)
    inside = lambda rr, cc: (rr >= 0) & (cc >= 0) & (rr < R) & (cc < C)
    at = lambda rr, cc: np.where(inside(rr, cc), z[np.clip(rr, 0, R - 1), np.clip(cc, 0, C - 1)], -np.inf)
    H = np.zeros((n_dir, len(p)))
    for k in range(n_dir):
        a = k * 2 * np.pi / n_dir
        for d in distances(R, C):
            dr, dc = -int(np.floor(d * np.cos(a) + 0.5)), int(np.floor(d * np.sin(a) + 0.5))
            H[k] = np.maximum(H[k], (at(r + dr, c + dc) - p[:, 1]) / (d * cell))
    H = np.arctan(H) / RAD
    H[:, p[:, 1] < at(r, c)] = 90
    return H


def gather(dirs, p, n, H, tris, cosine=False, one_sided=False, part=None, share=(0.0,)):
    """Adds up directions (elevation, azimuth, weight) over receivers with normals n and the terrain horizon H there:
    what reaches them (lit), and what clears the terrain but is taken by objects (lost). part: each triangle's part;
    share: what each part lets through, taken once for each part a ray meets."""
    part = np.zeros(len(tris), int) if part is None else np.asarray(part)
    lit, lost = np.zeros(len(p)), np.zeros(len(p))
    for el, az, w in dirs:
        d = toward(el, az)
        face = n @ d
        over = (el > horizon_toward(H, az)) & ((face if one_sided else np.abs(face)) > 1e-6)      # light along a face does not reach it
        start = p + np.where(face < 0, -LIFT, LIFT)[:, None] * n
        left = np.ones(len(p))
        for q in np.unique(part):
            left = np.where(blocked(tris[part == q], start, d), left * share[q], left)
        gain = w * np.abs(face) if cosine else w
        lit += gain * over * left
        lost += gain * over * (1 - left)
    return lit, lost


# ---- energy: a cloudless sky after Ineichen and Perez (2002), Solar Energy 73, 151-157, in the form pvlib-python gives it
# (clearsky.py, BSD-3-Clause, read 2026-12-13; the paper itself not read). linke = how hazy the air is (1 = clean and dry).
def clear_sky(unix_s, el, altitude, linke):
    """Sun on a face turned to it, and light of the whole sky on level ground (W/m2). el = the sun's apparent height."""
    el = np.asarray(el, float)
    s = np.sin(np.maximum(el, 0.01) * RAD)
    day = (np.asarray(unix_s, float) / 86400 + 2440587.5 - 2451545)
    top = 1361 * (1 + 0.033 * np.cos(2 * np.pi * (day + 1) / 365.25))                  # day 0 = 1 January 2000
    air = 1 / (s + 0.50572 * (6.07995 + np.maximum(el, 0.01)) ** -1.6364)               # Kasten and Young (1989)
    air *= 100 * ((44331.514 - altitude) / 11880.516) ** (1 / 0.1902632) / 101325
    f1, f2 = np.exp(-altitude / 8000), np.exp(-altitude / 1250)
    level = (5.09e-5 * altitude + 0.868) * top * s * np.exp(-(3.92e-5 * altitude + 0.0387) * air * (f1 + f2 * (linke - 1)))
    beam = np.minimum((0.664 + 0.163 / f1) * top * np.exp(-0.09 * air * (linke - 1)),
                      level * (1 - (0.1 - 0.2 * np.exp(-linke)) / (0.1 + 0.882 / f1)) / s)
    return np.where(el > 0, beam, 0), np.where(el > 0, level - beam * s, 0)


# Linke's haze value by month, northern half of the globe: the GRASS r.sun manual's row "mountains" (the tool's "clean" air)
CLEAN = np.array([1.5, 1.6, 1.8, 1.9, 2.0, 2.3, 2.3, 2.3, 2.1, 1.8, 1.6, 1.5])


def cloud_shares(direct, diffuse, lat, lon, altitude, linke=CLEAN):
    """What real clouds leave of the cloudless sky (beam, sky), each (12 months, 24 hours of universal time). direct, diffuse:
    a weather record's means on level ground (W/m2) in the same shape. An hour too dark to tell takes its month's share."""
    t = 1735689600 + 300 + 600.0 * np.arange(365 * 144)                                 # 2025, every ten minutes
    at = t.astype("datetime64[s]")
    month, hour = at.astype("datetime64[M]").astype(int) % 12, ((t // 3600) % 24).astype(int)
    el = sun_position(t, lat, lon)[0]
    beam, sky = clear_sky(t, el, altitude, linke[(month + (6 if lat < 0 else 0)) % 12])
    i = month * 24 + hour
    mean = lambda v: (np.bincount(i, v, 288) / np.bincount(i, minlength=288)).reshape(12, 24)
    out = []
    for real, model in ((np.asarray(direct, float), mean(beam * np.sin(el * RAD))), (np.asarray(diffuse, float), mean(sky))):
        whole = model.sum(1, keepdims=True)
        month_share = np.where(whole > 0, real.sum(1, keepdims=True) / np.maximum(whole, 1e-12), 0)
        out.append(np.where(model >= 5, real / np.maximum(model, 5), month_share))
    return out
