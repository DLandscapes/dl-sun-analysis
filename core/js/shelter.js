// DL Sun Analysis - what the usual winds of a month make of the wind maps of wind.js, and where they leave the sun in peace.
// A record is counted into 12 months x 8 directions x 60 speeds of half a metre a second, as hours: all of them, and those
// of sun, in which an hour counts by the share of the cloudless sun that came through. maps: 8 arrays, the wind from 0, 45, ... 315 degrees as a share of that over open ground (NaN = not known).

import { law, SIT } from "./wind.js";

const BIN = 0.5, BINS = 60, YEAR = 12 * 8 * BINS;
const TO_SIT = law(SIT);                                                    // from the record's 10 m to sitting height

/** speed (m/s at 10 m), from (degrees), sun (0-1) and month (0-11) of every hour -> { all, sun } in hours. */
export function countWinds(speed, from, share, month) {
  const all = Array(YEAR).fill(0), sun = Array(YEAR).fill(0);
  speed.forEach((v, i) => {
    if (v === null || from[i] === null || share[i] === null) return;
    const at = (month(i) * 8 + (Math.round(from[i] / 45) % 8)) * BINS + Math.min(BINS - 1, Math.floor(v / BIN));
    all[at]++; sun[at] += share[i];
  });
  return { all, sun: sun.map((v) => +v.toFixed(2)) };
}

/** A month's mean wind at 10 m over open ground, and how much of it comes from each direction (adds up to the mean). */
export function monthWind({ all }, month) {
  const by = Array(8).fill(0);
  let hours = 0;
  for (let d = 0; d < 8; d++) for (let b = 0; b < BINS; b++) { const h = all[(month * 8 + d) * BINS + b]; hours += h; by[d] += h * (b + 0.5) * BIN; }
  return { mean: by.reduce((s, v) => s + v, 0) / hours, by: by.map((v) => v / hours) };
}

/** The month's mean speed everywhere, as a share of that over open ground at the same height. */
export function usualWind(record, month, maps) {
  const { mean, by } = monthWind(record, month);
  return maps[0].map((_, i) => maps.reduce((s, m, d) => s + (by[d] / mean) * m[i], 0));
}

/** The hours of sun in the record's months in which the wind at sitting height stays under `limit` m/s, everywhere. */
export function calmSun({ sun }, month, maps, limit) {
  const sums = Array.from({ length: 8 }, (_, d) => {                        // hours of sun with the record's wind under b half-metres
    const s = [0];
    for (let b = 0; b < BINS; b++) s.push(s[b] + sun[(month * 8 + d) * BINS + b]);
    return s;
  });
  return maps[0].map((_, i) => maps.reduce((s, m, d) => {
    if (m[i] !== m[i]) return NaN;
    const f = Math.min(BINS, limit / (TO_SIT * Math.max(m[i], 1e-3)) / BIN), b = Math.min(BINS - 1, Math.floor(f));
    return s + sums[d][b] + (f - b) * (sums[d][b + 1] - sums[d][b]);
  }, 0));
}
/** All the hours of sun in the record's months. */
export const allSun = ({ sun }, month) => sun.slice(month * 8 * BINS, (month + 1) * 8 * BINS).reduce((s, v) => s + v, 0);
