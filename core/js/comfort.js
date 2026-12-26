// DL Sun Analysis - thermal comfort: how warm a place feels. Reproduces ../python/dlcomfort.py, which names the sources.
// Felt temperature = the Universal Thermal Climate Index (UTCI). Coefficients as printed in pythermalcomfort (MIT License,
// Copyright (c) 2019 Federico Tartarini) and, the same, in ECMWF's thermofeel (Apache 2.0).
//
// A record holds real hours: every fifth day of ten years. A map is the mean of what each of those hours would feel like.

import { sunPosition } from "./sun.js";
import { clearSky, AIR } from "./energy.js";

const RAD = Math.PI / 180, SIGMA = 5.67e-8, WALL = 0.20, WARMTH = 0.95;     // what surroundings reflect; their emissivity
// reflects, emissivity, warming above the air by degree of the sun's greatest height, its start, hours after noon of the peak
// and the warmest it can get. Where each value comes from stands in the Python reference.
const likeAsphalt = (share, reflects) => [reflects, 0.95, 0.59 * share, -10.12 * share, 2, 99];
export const GROUND = {
  grass: [0.16, 0.94, 0.21, -3.38, 1, 99], planting: likeAsphalt(0.08, 0.16), soil: [0.25, 0.94, 0.33, -3.01, 1, 99], bark: likeAsphalt(0.76, 0.19), wood: likeAsphalt(0.60, 0.19),
  sand: likeAsphalt(0.28, 0.28), gravel: likeAsphalt(0.21, 0.65), paving: likeAsphalt(0.58, 0.35), brick: likeAsphalt(0.76, 0.30), dark: likeAsphalt(1.0, 0.18),
  cobbles: [0.20, 0.95, 0.37, -3.41, 1, 99], asphalt: [0.18, 0.95, 0.59, -10.12, 2, 99], turf: likeAsphalt(1.01, 0.08), water: [0.05, 0.98, 0, 0, 1, 99], snow: [0.80, 0.98, 0, 0, 1, 0],
};

// every product of air temperature, wind, radiant minus air temperature and vapour pressure (kPa) up to the sixth degree,
// the first changing fastest
const UTCI = [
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
  -2.24730961e-11, 1.17139133e-10, 6.62154879e-10, 4.0386326e-13, 1.95087203e-12, -4.73602469e-12, 5.12733497, -0.312788561,
  -0.0196701861, 0.00099969087, 9.51738512e-06, -4.66426341e-07, 0.548050612, -0.00330552823, -0.0016411944, -5.16670694e-06,
  9.52692432e-07, -0.0429223622, 0.00500845667, 1.00601257e-06, -1.81748644e-06, -0.00125813502, -0.000179330391,
  2.34994441e-06, 0.000129735808, 1.2906487e-06, -2.28558686e-06, -0.0369476348, 0.00162325322, -3.1427968e-05,
  2.59835559e-06, -4.77136523e-08, 0.0086420339, -0.000687405181, -9.13863872e-06, 5.15916806e-07, -3.59217476e-05,
  3.28696511e-05, -7.10542454e-07, -1.243823e-05, -7.385844e-09, 2.20609296e-07, -0.00073246918, -1.87381964e-05,
  4.80925239e-06, -8.7549204e-08, 2.7786293e-05, -5.06004592e-06, 1.14325367e-07, 2.53016723e-06, -1.72857035e-08,
  -3.95079398e-08, -3.59413173e-07, 7.04388046e-07, -1.89309167e-08, -4.79768731e-07, 7.96079978e-09, 1.62897058e-09,
  3.94367674e-08, -1.18566247e-09, 3.34678041e-10, -1.15606447e-10, -2.80626406, 0.548712484, -0.0039942841, -0.000954009191,
  1.93090978e-05, -0.308806365, 0.0116952364, 0.000495271903, -1.90710882e-05, 0.00210787756, -0.000698445738,
  2.30109073e-05, 0.00041785659, -1.27043871e-05, -3.04620472e-06, 0.0514507424, -0.00432510997, 8.99281156e-05,
  -7.14663943e-07, -0.000266016305, 0.000263789586, -7.01199003e-06, -0.000106823306, 3.61341136e-06, 2.29748967e-07,
  0.000304788893, -6.42070836e-05, 1.16257971e-06, 7.68023384e-06, -5.47446896e-07, -3.5993791e-08, -4.36497725e-06,
  1.68737969e-07, 2.67489271e-08, 3.23926897e-09, -0.0353874123, -0.22120119, 0.0155126038, -0.000263917279, 0.0453433455,
  -0.00432943862, 0.000145389826, 0.00021750861, -6.66724702e-05, 3.3321714e-05, -0.00226921615, 0.000380261982,
  -5.45314314e-09, -0.000796355448, 2.53458034e-05, -6.31223658e-06, 0.000302122035, -4.77403547e-06, 1.73825715e-06,
  -4.09087898e-07, 0.614155345, -0.0616755931, 0.00133374846, 0.00355375387, -0.000513027851, 0.000102449757, -0.00148526421,
  -4.11469183e-05, -6.80434415e-06, -9.77675906e-06, 0.0882773108, -0.00301859306, 0.00104452989, 0.000247090539,
  0.00148348065,
];

/** Vapour pressure (hPa) of air with this dew point. */
export function vapour(td) {
  const k = td + 273.15, g = [-2836.5744, -6028.076559, 19.54263612, -0.02737830188, 1.6261698e-5, 7.0229056e-10, -1.8680009e-13];
  return 0.01 * Math.exp(g.reduce((s, c, i) => s + c * k ** (i - 2), 2.7150305 * Math.log(k)));
}

/** The felt temperature for one air temperature and vapour pressure: a function of wind (m/s at 10 m) and radiant temperature.
 *  Wind is kept within 0.5 and 17 m/s, the range the index was made for. */
export function feltIn(ta, e) {
  const p = e / 10, c = [];                                                 // c[d][v]: what is left when air and vapour are fixed
  let i = 0;
  for (let a = 0; a < 7; a++) for (let d = 0; d < 7 - a; d++) for (let v = 0; v < 7 - a - d; v++) {
    let s = 0;
    for (let t = 0; t < 7 - a - d - v; t++) s += UTCI[i++] * ta ** t;
    (c[d] ??= [])[v] = (c[d][v] ?? 0) + s * p ** a;
  }
  return (wind, radiant) => {
    const v = Math.min(17, Math.max(0.5, wind)), x = Math.min(70, Math.max(-30, radiant - ta));
    let out = 0;
    for (let d = 6; d >= 0; d--) { let s = 0; for (let b = 6 - d; b >= 0; b--) s = s * v + c[d][b]; out = out * x + s; }
    return ta + out;
  };
}

/** Long-wave radiation from the whole sky (W/m2). cloud = 0 to 1. */
export function skyWarmth(ta, e, cloud) {
  const k = ta + 273.15, w = (46.5 * e) / k;
  return (cloud + (1 - cloud) * (1 - (1 + w) * Math.exp(-Math.sqrt(1.2 + 3 * w)))) * SIGMA * k ** 4;
}

/** How much warmer than the air sunlit ground is. high: the sun's greatest height that day; hour: from solar noon; half: hours
 *  from sunrise to noon; clearness: the share of the cloudless light that arrives. */
export function groundRise(ground, high, hour, half, clearness) {
  const [, , slope, start, peak] = GROUND[ground];
  if (Math.abs(hour) > half) return 0;
  return Math.max(0, slope * high + start) * Math.max(0, Math.sin((((hour + half) / (peak + half)) * Math.PI) / 2)) * clearness;
}

/** What a person at each cell sees when looking down: for each of `count` kinds its share of the view and the part of it in the
 *  sun, [share, lit, share, lit, ...] cell after cell. kind: a number a cell; sun: its share of direct sun. Cells where
 *  skip(i) holds are left out. Beyond the terrain's edge the ground goes on as at the cell itself. */
export function groundSeen(kind, sun, { rows, cols, cell }, count, skip = () => false) {
  const EYE = 1.1, REACH = 5, n = Math.ceil(REACH / cell), view = [], out = new Float32Array(2 * count * kind.length);
  let whole = 0;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    if (Math.hypot(i, j) * cell > REACH && (i || j)) continue;
    let w = 0;                                                              // each cell of the view is measured at 5 x 5 points
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) w += 1 / (((i + a / 5) ** 2 + (j + b / 5) ** 2) * cell * cell + EYE * EYE) ** 2 / 25;
    view.push([i, j, w]); whole += w;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const o = r * cols + c;
    if (skip(o)) continue;
    for (const [i, j, w] of view) {
      const q = r + i >= 0 && r + i < rows && c + j >= 0 && c + j < cols ? o + i * cols + j : o, at = 2 * (o * count + kind[q]);
      out[at] += w / whole; out[at + 1] += (w / whole) * sun[q];
    }
  }
  return out;
}

/** Radiant temperature (degrees) of a standing person under one sky and over some kinds of ground: a function of the shares of
 *  sun and sky at the place and of the ground seen from it (from groundSeen, beginning at `at`). rises: how much warmer than the
 *  air each kind is in the sun. beam = the sun on a face turned to it (W/m2), el = its height. */
export function radiantIn({ ta, e, cloud, beam, diffuse, el }, kinds, rises) {
  const air = WARMTH * SIGMA * (ta + 273.15) ** 4, above = skyWarmth(ta, e, cloud), s = Math.sin(el * RAD);
  const area = 0.308 * Math.cos(RAD * el * (0.998 - (el * el) / 50000));
  const K = kinds.length, warm = (extra, most) => SIGMA * (Math.min(ta + extra, most) + 273.15) ** 4;
  const reflects = kinds.map((k) => GROUND[k][0]), emits = kinds.map((k) => GROUND[k][1]), shaded = kinds.map((k, i) => emits[i] * warm(0, GROUND[k][5])), sunlit = kinds.map((k, i) => emits[i] * warm(rises[i], GROUND[k][5]));
  return (sun, sky, seen, at) => {
    const direct = sun * beam * s, soft = sky * diffuse, down = soft + WALL * (1 - sky) * (direct + soft), long = sky * above + (1 - sky) * air;
    let up = 0, back = 0;                                                   // the ground's warmth, and the light it throws back
    for (let k = 0; k < K; k++) {
      const share = seen[at + 2 * k], lit = seen[at + 2 * k + 1];
      if (!share) continue;
      up += (share - lit) * shaded[k] + lit * sunlit[k] + (1 - emits[k]) * share * long;
      back += reflects[k] * (lit * beam * s + share * down);
    }
    const total = 0.5 * (long + up) + (0.7 / 0.97) * (0.5 * (down + back) + area * sun * beam);
    return Math.sqrt(Math.sqrt(total / SIGMA)) - 273.15;
  };
}

const EVERY = 5, LAPSE = 0.0065;                                            // days; degrees the air cools by the metre upwards
/** Every fifth day of a record from 1 January of `first`, as whole numbers: { first, height, hours: [tenths of a degree, of dew
 *  point, per cent of cloud, tenths of m/s, direction 0-7, direct and diffuse W/m2], each hour after hour }. Every list: one
 *  value an hour; light is the mean of the hour before its stamp, the rest are moments, so two of them are averaged. */
export function keepHours(first, height, { air, dew, cloud, wind, from, direct, diffuse }) {
  const hours = [[], [], [], [], [], [], []];
  for (let d = 0; 24 * d + 24 < air.length; d += EVERY) for (let h = 0; h < 24; h++) {
    const j = 24 * d + h, mean = (list, by) => Math.round(((list[j] + list[j + 1]) / 2) * by);
    [mean(air, 10), mean(dew, 10), mean(cloud, 1), mean(wind, 10), Math.round(from[j + 1] / 45) % 8, Math.round(direct[j + 1]), Math.round(diffuse[j + 1])].forEach((v, k) => hours[k].push(v));
  }
  return { first, height, hours };
}

/** The sun in the hour from t (seconds): its mean height while it is up, and the three directions [elevation, azimuth, weight, ...]. */
export function hourOfSun(t, lat, lon) {
  const up = [600, 1800, 3000].map((s) => sunPosition(t + s, lat, lon)).filter((p) => p.elevation > 0);
  const el = up.length ? Math.asin(up.reduce((s, p) => s + Math.sin(p.elevation * RAD), 0) / up.length) / RAD : 0;
  return { el, part: up.length / 3, dirs: up.flatMap((p) => [p.elevation, p.azimuth, 1 / up.length]) };
}

/** The record's hours of one month (0-11) and hour of universal time, ready for `feel`. height: the ground's, in metres. */
export function moments({ first, height: theirs, hours }, month, hour, lat, lon, height) {
  const out = [], warmer = LAPSE * (theirs - height), days = new Map();
  for (let d = 0, i = hour; i < hours[0].length; d += EVERY, i += 24) {
    const date = new Date(Date.UTC(first, 0, 1 + d));
    if (date.getUTCMonth() !== month) continue;
    const start = date.getTime() / 1000, t = start + 3600 * hour, key = date.getUTCDate();
    if (!days.has(key)) {                                                   // the same date's sun serves every year
      let high = -90, noon = 0, up = 0;
      for (let s = 0; s < 86400; s += 600) { const { elevation } = sunPosition(start + s, lat, lon); if (elevation > high) { high = elevation; noon = s / 3600; } if (elevation > 0) up++; }
      days.set(key, { high, half: up / 12, after: ((hour + 0.5 - noon + 36) % 24) - 12, sun: hourOfSun(t, lat, lon) });
    }
    const { high, half, after, sun } = days.get(key), [air, dew, cloud, wind, from, direct, diffuse] = hours.map((list) => list[i]);
    const ta = air / 10 + warmer, e = vapour(Math.min(dew / 10 + warmer, ta)), flat = Math.sin(sun.el * RAD);
    const clear = clearSky(t + 1800, sun.el, Math.max(0, height), AIR.clean[(month + (lat < 0 ? 6 : 0)) % 12]), whole = clear.beam * flat + clear.sky;
    const beam = sun.part ? Math.min(clear.beam, direct / sun.part / flat) : 0, clearness = whole ? Math.min(1, (direct + diffuse) / sun.part / whole) : 0;
    out.push({ ta, e, cloud: cloud / 100, wind: wind / 10, from, beam, diffuse: diffuse / (sun.part || 1), el: sun.el, high, after, half, clearness });
  }
  return out;
}

/** What these hours feel like on average, and the share of them without heat or cold stress (9 to 26 degrees), at every cell.
 *  kinds: the ground's, by name; seen: from groundSeen; sun, sky: the cells' shares of direct sun in that hour and of the sky;
 *  winds: 8 maps from wind.js (NaN = not known). */
export function feel(states, kinds, seen, sun, sky, winds) {
  const mean = new Float32Array(sky.length).fill(NaN), easy = mean.slice(), by = states.map((s) => ({ ...s, felt: feltIn(s.ta, s.e), radiant: radiantIn(s, kinds, kinds.map((k) => groundRise(k, s.high, s.after, s.half, s.clearness))) }));
  for (let i = 0; i < mean.length; i++) {
    if (winds[0][i] !== winds[0][i]) continue;
    let sum = 0, good = 0;
    for (const s of by) {
      const f = s.felt(s.wind * winds[s.from][i], s.radiant(sun[i], sky[i], seen, 2 * i * kinds.length));
      sum += f; if (f >= 9 && f <= 26) good++;
    }
    mean[i] = sum / by.length; easy[i] = good / by.length;
  }
  return { mean, easy };
}
