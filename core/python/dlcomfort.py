"""DL Sun Analysis - the reference of thermal comfort: how warm a place feels (numpy). js/comfort.js reproduces it.

Felt temperature = the Universal Thermal Climate Index (UTCI), by the polynomial of Broede et al. (2012), coefficients as printed
in two open libraries that agree in all 210 terms: pythermalcomfort (MIT) and ECMWF's thermofeel (Apache 2.0), read 2026-12-13.
Radiant temperature after Di Napoli et al. (2020), with the share of sky and sun at the place. Ground temperatures after
Lindberg et al. (2016), table 1, and Loveday et al. (2019), table 3. Clear sky's warmth after Prata (1996), clouds mixed in as black at air temperature."""
import numpy as np

SIGMA, WALL, WARMTH = 5.67e-8, 0.20, 0.95                # Stefan and Boltzmann; what surroundings reflect; their emissivity
# reflects, emissivity, warming above the air by degree of the sun's greatest height, its start, hours after noon of the peak
# and the warmest it can get. Reflected light, where not from SOLWEIG's table (which also has bare soil): turf and light paving
# Yaghoobian et al. 2010; white gravel and brick Lawrence Berkeley Laboratory 31721; wood, sand, dark paving Faradiba et al. 2026;
# planting as grass and bark as wood are assumptions. Snow: never warmer than 0 degrees; reflects 0.75 to 0.98 in a Vermont winter.


def like_asphalt(share, reflects, emits=0.95):
    return reflects, emits, 0.59 * share, -10.12 * share, 2, 99


GROUND = {"grass": (0.16, 0.94, 0.21, -3.38, 1, 99), "planting": like_asphalt(0.08, 0.16), "soil": (0.25, 0.94, 0.33, -3.01, 1, 99), "bark": like_asphalt(0.76, 0.19),
          "wood": like_asphalt(0.60, 0.19), "sand": like_asphalt(0.28, 0.28), "gravel": like_asphalt(0.21, 0.65), "paving": like_asphalt(0.58, 0.35),
          "brick": like_asphalt(0.76, 0.30), "dark": like_asphalt(1.0, 0.18), "cobbles": (0.20, 0.95, 0.37, -3.41, 1, 99), "asphalt": (0.18, 0.95, 0.59, -10.12, 2, 99),
          "turf": like_asphalt(1.01, 0.08), "water": (0.05, 0.98, 0, 0, 1, 99), "snow": (0.80, 0.98, 0, 0, 1, 0)}

# every product of air temperature, wind, radiant minus air temperature and vapour pressure (kPa) up to the sixth degree,
# the first changing fastest
UTCI = [
    0.607562052, -0.0227712343, 0.000806470249, -0.000154271372, -3.24651735e-06, 7.32602852e-08, 1.35959073e-09, -2.2583652,
    0.0880326035, 0.00216844454, -1.53347087e-05, -5.72983704e-07, -2.55090145e-09, -0.751269505, -0.00408350271,
    -5.21670675e-05, 1.94544667e-06, 1.14099531e-08, 0.158137256, -6.57263143e-05, 2.22697524e-07, -4.16117031e-08,
    -0.0127762753, 9.66891875e-06, 2.52785852e-09, 0.000456306672, -1.74202546e-07, -5.91491269e-06, 0.398374029,
    0.000183945314, -0.00017375451, -7.60781159e-07, 3.77830287e-08, 5.43079673e-10, -0.0200518269, 0.000892859837,
    3.45433048e-06, -3.77925774e-07, -1.69699377e-09, 0.000169992415, -4.99204314e-05, 2.47417178e-07, 1.07596466e-08,
    8.49242932e-05, 1.35191328e-06, -6.21531254e-09, -4.99410301e-06, -1.89489258e-08, 8.15300114e-08, 0.00075504309,
    -5.65095215e-05, -4.52166564e-07, 2.46688878e-08, 2.42674348e-10, 0.00015454725, 5.2411097e-06, -8.75874982e-08,
    -1.50743064e-09, -1.56236307e-05, -1.33895614e-07, 2.49709824e-09, 6.51711721e-07, 1.94960053e-09, -1.00361113e-08,
    -1.21206673e-05, -2.1820366e-07, 7.51269482e-09, 9.79063848e-11, 1.25006734e-06, -1.81584736e-09, -3.52197671e-10,
    -3.3651463e-08, 1.35908359e-10, 4.1703262e-10, -1.30369025e-09, 4.13908461e-10, 9.22652254e-12, -5.08220384e-09,
    -2.24730961e-11, 1.17139133e-10, 6.62154879e-10, 4.0386326e-13, 1.95087203e-12, -4.73602469e-12, 5.12733497,
    -0.312788561, -0.0196701861, 0.00099969087, 9.51738512e-06, -4.66426341e-07, 0.548050612, -0.00330552823, -0.0016411944,
    -5.16670694e-06, 9.52692432e-07, -0.0429223622, 0.00500845667, 1.00601257e-06, -1.81748644e-06, -0.00125813502,
    -0.000179330391, 2.34994441e-06, 0.000129735808, 1.2906487e-06, -2.28558686e-06, -0.0369476348, 0.00162325322,
    -3.1427968e-05, 2.59835559e-06, -4.77136523e-08, 0.0086420339, -0.000687405181, -9.13863872e-06, 5.15916806e-07,
    -3.59217476e-05, 3.28696511e-05, -7.10542454e-07, -1.243823e-05, -7.385844e-09, 2.20609296e-07, -0.00073246918,
    -1.87381964e-05, 4.80925239e-06, -8.7549204e-08, 2.7786293e-05, -5.06004592e-06, 1.14325367e-07, 2.53016723e-06,
    -1.72857035e-08, -3.95079398e-08, -3.59413173e-07, 7.04388046e-07, -1.89309167e-08, -4.79768731e-07, 7.96079978e-09,
    1.62897058e-09, 3.94367674e-08, -1.18566247e-09, 3.34678041e-10, -1.15606447e-10, -2.80626406, 0.548712484,
    -0.0039942841, -0.000954009191, 1.93090978e-05, -0.308806365, 0.0116952364, 0.000495271903, -1.90710882e-05,
    0.00210787756, -0.000698445738, 2.30109073e-05, 0.00041785659, -1.27043871e-05, -3.04620472e-06, 0.0514507424,
    -0.00432510997, 8.99281156e-05, -7.14663943e-07, -0.000266016305, 0.000263789586, -7.01199003e-06, -0.000106823306,
    3.61341136e-06, 2.29748967e-07, 0.000304788893, -6.42070836e-05, 1.16257971e-06, 7.68023384e-06, -5.47446896e-07,
    -3.5993791e-08, -4.36497725e-06, 1.68737969e-07, 2.67489271e-08, 3.23926897e-09, -0.0353874123, -0.22120119,
    0.0155126038, -0.000263917279, 0.0453433455, -0.00432943862, 0.000145389826, 0.00021750861, -6.66724702e-05,
    3.3321714e-05, -0.00226921615, 0.000380261982, -5.45314314e-09, -0.000796355448, 2.53458034e-05, -6.31223658e-06,
    0.000302122035, -4.77403547e-06, 1.73825715e-06, -4.09087898e-07, 0.614155345, -0.0616755931, 0.00133374846,
    0.00355375387, -0.000513027851, 0.000102449757, -0.00148526421, -4.11469183e-05, -6.80434415e-06, -9.77675906e-06,
    0.0882773108, -0.00301859306, 0.00104452989, 0.000247090539, 0.00148348065,
]
POWERS = [(t, v, d, p) for p in range(7) for d in range(7 - p) for v in range(7 - p - d) for t in range(7 - p - d - v)]


def vapour(td):
    """Vapour pressure (hPa) of air with this dew point (Hardy 1998)."""
    k = np.asarray(td, float) + 273.15
    g = [-2836.5744, -6028.076559, 19.54263612, -0.02737830188, 1.6261698e-5, 7.0229056e-10, -1.8680009e-13]
    return 0.01 * np.exp(2.7150305 * np.log(k) + sum(c * k ** (i - 2) for i, c in enumerate(g)))


def felt(ta, e, wind, radiant):
    """UTCI (degrees). wind at 10 m (m/s), kept within 0.5 and 17, the range the polynomial was made for."""
    v, d, p = np.clip(wind, 0.5, 17), np.clip(np.asarray(radiant) - ta, -30, 70), np.asarray(e) / 10
    return ta + sum(c * ta ** a * v ** b * d ** f * p ** g for c, (a, b, f, g) in zip(UTCI, POWERS))


def sky_warmth(ta, e, cloud):
    """Long-wave radiation from the whole sky (W/m2). cloud = 0 to 1."""
    k = ta + 273.15
    w = 46.5 * e / k
    clear = 1 - (1 + w) * np.exp(-np.sqrt(1.2 + 3 * w))
    return (cloud + (1 - cloud) * clear) * SIGMA * k ** 4


def ground_rise(ground, high, hour, half, clearness):
    """How much warmer than the air sunlit ground is. high: the sun's greatest height that day; hour: from solar noon;
    half: hours from sunrise to noon."""
    _, _, slope, start, peak, _ = GROUND[ground]
    phase = (hour + half) / (peak + half) * np.pi / 2
    return np.where(np.abs(hour) <= half, np.maximum(0, slope * high + start) * np.maximum(0, np.sin(phase)) * clearness, 0)


def radiant_of(down_long, up_long, down_short, up_short, beam, el):
    """Radiant temperature (degrees) of a standing person from the flows (W/m2); beam = the sun on a face turned to it."""
    area = 0.308 * np.cos(np.radians(el * (0.998 - el * el / 50000)))
    total = 0.5 * (down_long + up_long) + 0.7 / 0.97 * (0.5 * (down_short + up_short) + area * beam)
    return (total / SIGMA) ** 0.25 - 273.15


def ground_seen(kind, sun, cell, kinds, eye=1.1, reach=5.0):
    """What a person at every cell sees when looking down: for each kind its share of the view, and the part of it in the sun.
    kind, sun: (rows, columns). Returns (rows, columns, kinds, 2). Beyond the edge the ground goes on as at the cell itself."""
    R, C = kind.shape
    n = int(np.ceil(reach / cell))
    off = (np.arange(5) - 2) / 5                                     # each cell of the view is measured at 5 x 5 points
    out, whole = np.zeros((R, C, len(kinds), 2)), 0
    r, c = np.mgrid[:R, :C]
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            if np.hypot(i, j) * cell > reach and (i or j):
                continue
            w = (1 / (((i + off[:, None]) ** 2 + (j + off[None]) ** 2) * cell ** 2 + eye ** 2) ** 2).mean()
            whole += w
            inside = (r + i >= 0) & (r + i < R) & (c + j >= 0) & (c + j < C)
            rr, cc = np.where(inside, r + i, r), np.where(inside, c + j, c)
            for k, name in enumerate(kinds):
                here = w * (kind[rr, cc] == k)
                out[..., k, 0] += here
                out[..., k, 1] += here * sun[rr, cc]
    return out / whole


def radiant(ta, e, cloud, beam, diffuse, el, rise, sun, sky, ground):
    """sun, sky: the shares of direct sun and of the sky at the place. ground: {kind: (its share of the ground seen, the part
    in the sun)}; rise: {kind: how much warmer than the air it is in the sun}."""
    air = WARMTH * SIGMA * (ta + 273.15) ** 4
    direct, soft = sun * beam * np.sin(np.radians(el)), sky * diffuse
    down = soft + WALL * (1 - sky) * (direct + soft)
    long = sky * sky_warmth(ta, e, cloud) + (1 - sky) * air
    up_long = up_short = 0
    for kind, (share, lit) in ground.items():
        reflects, emits, *_, most = GROUND[kind]
        warm = lambda extra: SIGMA * (np.minimum(ta + extra, most) + 273.15) ** 4
        up_long = up_long + emits * ((share - lit) * warm(0) + lit * warm(rise[kind])) + (1 - emits) * share * long
        up_short = up_short + reflects * (lit * beam * np.sin(np.radians(el)) + share * down)
    return radiant_of(long, up_long, down, up_short, sun * beam, el)
