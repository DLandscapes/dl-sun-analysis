// DL Sun Analysis - the sun's energy under a cloudless sky. Reproduces the energy part of ../python/dlsun.py.
// Model: Ineichen and Perez (2002), Solar Energy 73, 151-157, in the form pvlib-python gives it (clearsky.py, BSD-3-Clause).

import { sunPosition } from "./sun.js";
import { skySteps, toward } from "./objects.js";

const RAD = Math.PI / 180;
/** Linke's haze value by month, northern half of the globe: the table of the GRASS r.sun manual (there: mountains, rural, city). */
export const AIR = {
  clean: [1.5, 1.6, 1.8, 1.9, 2.0, 2.3, 2.3, 2.3, 2.1, 1.8, 1.6, 1.5],
  average: [2.1, 2.2, 2.5, 2.9, 3.2, 3.4, 3.5, 3.3, 2.9, 2.6, 2.3, 2.2],
  hazy: [3.1, 3.2, 3.5, 4.0, 4.2, 4.3, 4.4, 4.3, 4.0, 3.6, 3.3, 3.1],
};

/** W/m2: beam = sun on a face turned to it, sky = light of the whole sky on level ground. elevation = apparent height. */
export function clearSky(unixS, elevation, altitude, linke) {
  if (elevation <= 0) return { beam: 0, sky: 0 };
  const el = Math.max(elevation, 0.01), s = Math.sin(el * RAD), day = unixS / 86400 + 2440587.5 - 2451545;
  const top = 1361 * (1 + 0.033 * Math.cos((2 * Math.PI * (day + 1)) / 365.25));
  const air = (1 / (s + 0.50572 * (6.07995 + el) ** -1.6364)) * ((100 * ((44331.514 - altitude) / 11880.516) ** (1 / 0.1902632)) / 101325);
  const f1 = Math.exp(-altitude / 8000), f2 = Math.exp(-altitude / 1250);
  const level = (5.09e-5 * altitude + 0.868) * top * s * Math.exp(-(3.92e-5 * altitude + 0.0387) * air * (f1 + f2 * (linke - 1)));
  const beam = Math.min((0.664 + 0.163 / f1) * top * Math.exp(-0.09 * air * (linke - 1)), (level * (1 - (0.1 - 0.2 * Math.exp(-linke)) / (0.1 + 0.882 / f1))) / s);
  return { beam, sky: level - beam * s };
}

const haze = (air, month, lat) => AIR[air][(month + (lat < 0 ? 6 : 0)) % 12];

/** The share of the cloudless sun that came through in one hour: direct = the record's mean on level ground (W/m2). */
export function sunShare(direct, hourStartS, lat, lon, altitude) {
  let clear = 0;
  for (const t of [600, 1800, 3000].map((v) => hourStartS + v)) {
    const { elevation } = sunPosition(t, lat, lon);
    clear += (clearSky(t, elevation, altitude, haze("clean", new Date(t * 1000).getUTCMonth(), lat)).beam * Math.sin(Math.max(elevation, 0) * RAD)) / 3;
  }
  return clear > 0 ? Math.min(1, direct / clear) : 0;
}

/** What real clouds leave of the cloudless sky, for each month and hour of universal time: { beam, sky }, 288 shares each
 *  [month * 24 + hour]. direct, diffuse: the weather record's means on level ground (W/m2), in the same order. The shares
 *  bring the cloudless year to the record's own totals. An hour too dark to tell takes its month's share. */
export function cloudShares({ direct, diffuse }, lat, lon, altitude, air) {
  const clear = { beam: new Float64Array(288), sky: new Float64Array(288) }, count = new Float64Array(288);
  for (let t = Date.UTC(2025, 0, 1) / 1000 + 300, end = t + 365 * 86400; t < end; t += 600) {
    const at = new Date(t * 1000), month = at.getUTCMonth(), i = month * 24 + at.getUTCHours(), { elevation } = sunPosition(t, lat, lon);
    const w = clearSky(t, elevation, altitude, haze(air, month, lat));
    clear.beam[i] += w.beam * Math.sin(elevation * RAD); clear.sky[i] += w.sky; count[i]++;
  }
  const share = (real, model) => Array.from(real, (v, i) => {
    if (model[i] / count[i] >= 5) return v / (model[i] / count[i]);
    const m = i - (i % 24);
    let a = 0, b = 0;
    for (let h = m; h < m + 24; h++) { a += real[h]; b += model[h] / count[h]; }
    return b > 0 ? a / b : 0;
  });
  return { beam: share(direct, clear.beam), sky: share(diffuse, clear.sky) };
}

/** The energy of some days (their first seconds in `starts`) as directions for `gather`, in kWh/m2: the sun's positions,
 *  then the light of the sky, spread evenly over it. share = how many days each of them stands for. clouds: from
 *  cloudShares, or null for a cloudless sky. */
export function energySteps(lat, lon, starts, stepS, altitude, air, share = 1, clouds = null) {
  const out = [];
  let sky = 0;
  for (const start of starts) for (let t = start + stepS / 2; t < start + 86400; t += stepS) {
    const { elevation, azimuth } = sunPosition(t, lat, lon);
    if (elevation <= 0) continue;
    const at = new Date(t * 1000), month = at.getUTCMonth(), i = month * 24 + at.getUTCHours();
    const w = clearSky(t, elevation, altitude, haze(air, month, lat)), k = (share * stepS) / 3.6e6;
    out.push(elevation, azimuth, w.beam * k * (clouds ? clouds.beam[i] : 1));
    sky += w.sky * k * (clouds ? clouds.sky[i] : 1);
  }
  skySteps().forEach((v, i) => out.push(i % 3 === 2 ? v * sky : v));
  return out;
}

/** What open level ground gets from these directions: the light that the surroundings throw back comes from it.
 *  A share of it reaches a receiver as rho x level x (1 - the sky it sees, weighted by the angle). */
export const level = (dirs) => { let sum = 0; for (let j = 0; j < dirs.length; j += 3) sum += dirs[j + 2] * Math.sin(dirs[j] * RAD); return sum; };

/** The most that a surface turned the best way, with nothing in front of it, gets from these directions. */
export function most(dirs) {
  let best = 0;
  for (let tilt = 0; tilt <= 90; tilt += 5) for (let az = 0; az < 360; az += 10) {
    const [x, y, z] = toward(90 - tilt, az);
    let sum = 0;
    for (let j = 0; j < dirs.length; j += 3) {
      const d = toward(dirs[j], dirs[j + 1]);
      sum += dirs[j + 2] * Math.max(0, x * d[0] + y * d[1] + z * d[2]);
    }
    if (sum > best) best = sum;
    if (!tilt) break;                                                       // level is level, whichever way
  }
  return best;
}
