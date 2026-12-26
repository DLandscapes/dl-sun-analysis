// DL Sun Analysis - terrain horizon, sky view and the sun calendar of one place.
// Reproduces ../python/dlsun.py. A terrain is { z: Float32Array | Float64Array (row 0 = north edge), rows, cols, cell }.

import { sunPosition } from "./sun.js";
import { behind } from "./far.js";

const RAD = Math.PI / 180;

/** Ray-march steps in cells: every cell to 20, then growing by 8 % a step, to the terrain's diagonal. */
export function distances(rows, cols) {
  const max = Math.hypot(rows, cols), set = new Set();
  for (let d = 1; d <= 20; d++) set.add(d);
  for (let k = 1; k < 200; k++) set.add(Math.floor(20 * 1.08 ** k + 0.5));
  return [...set].filter((d) => d < max).sort((a, b) => a - b);
}

/** Horizon angle (degrees, 0 or more) of every cell in nDir directions: Float32Array [dir * rows * cols + cell]. */
export function horizon({ z, rows, cols, cell }, nDir = 72) {
  const n = rows * cols, H = new Float32Array(nDir * n), best = new Float64Array(n), dist = distances(rows, cols);
  for (let k = 0; k < nDir; k++) {
    const a = (k * 2 * Math.PI) / nDir;
    best.fill(0);
    for (const d of dist) {
      const dr = -Math.floor(d * Math.cos(a) + 0.5), dc = Math.floor(d * Math.sin(a) + 0.5);
      const r0 = Math.max(0, -dr), r1 = Math.min(rows, rows - dr), c0 = Math.max(0, -dc), c1 = Math.min(cols, cols - dc);
      const inv = 1 / (d * cell), off = dr * cols + dc;
      for (let r = r0; r < r1; r++) {
        for (let i = r * cols + c0, end = r * cols + c1; i < end; i++) {
          const t = (z[i + off] - z[i]) * inv;
          if (t > best[i]) best[i] = t;
        }
      }
    }
    for (let i = 0; i < n; i++) H[k * n + i] = Math.atan(best[i]) / RAD;
  }
  return H;
}

/** The two directions around azimuth az and the weight of the second. */
function around(az, nDir) {
  const f = ((((az % 360) + 360) % 360) / 360) * nDir, i = Math.floor(f) % nDir;
  return [i, (i + 1) % nDir, f - Math.floor(f)];
}

/** Share of the sky seen from every cell (1 = all of it). */
export function skyView(H, nDir, n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < nDir; k++) s += Math.sin(H[k * n + i] * RAD) ** 2;
    out[i] = 1 - s / nDir;
  }
  return out;
}

/** One cell through the year: 0 sun down, 1 sun up but behind the terrain, 2 direct sun. Uint8Array [day * steps + step].
 *  ridge: the skyline of the land outside the terrain (far.js skyline), if it counts. */
export function calendar(H, nDir, n, index, lat, lon, yearStartS, days, stepS, ridge) {
  const steps = 86400 / stepS, out = new Uint8Array(days * steps);
  for (let d = 0; d < days; d++) {
    for (let s = 0; s < steps; s++) {
      const { elevation, azimuth } = sunPosition(yearStartS + d * 86400 + (s + 0.5) * stepS, lat, lon);
      if (elevation <= 0) continue;
      const [a, b, w] = around(azimuth, nDir);
      out[d * steps + s] = elevation > (1 - w) * H[a * n + index] + w * H[b * n + index] && !(ridge && behind(ridge, elevation, azimuth)) ? 2 : 1;
    }
  }
  return out;
}
