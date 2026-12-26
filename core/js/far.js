// DL Sun Analysis - the land outside the terrain: mountains that take the sun from it. Reproduces far_shadow in ../python/dlsun.py.
//
// far = { levels: [{ z, n, cell }] from fine to coarse, each n x n cells around the terrain's middle (row 0 = north), lift: metres to
// add so that they fit the terrain }. It belongs to a terrain as terrain.far.
//
// For one direction of the sun the far land throws a shadow whose top is a height at each place: below it the sun is gone. That height
// changes slowly over the terrain, so it is worked out on a net of NET x NET places and filled in between.

const RAD = Math.PI / 180;
export const STEP = 1.012, CURVE = (1 - 0.13) / (2 * 6371000);   // the earth falls away, less the usual bending of light
export const NET = 17;

/** The middle of the difference between the terrain and the far land over it; sea and empty cells left out. */
export function liftOf({ z, rows, cols, cell }, levels) {
  const d = [], by = Math.max(1, Math.floor(Math.sqrt(z.length / 4000)));
  for (let r = 0; r < rows; r += by) for (let c = 0; c < cols; c += by) {
    const h = height(levels[0], (c + 0.5 - cols / 2) * cell, (r + 0.5 - rows / 2) * cell);
    if (h > 0.5) d.push(z[r * cols + c] - h);
  }
  return d.sort((a, b) => a - b)[d.length >> 1] ?? 0;
}

export function height({ z, n, cell }, x, y) {                                     // x, y: metres east and south of the middle
  const c = x / cell + n / 2 - 0.5, r = y / cell + n / 2 - 0.5, i = Math.floor(c), j = Math.floor(r), p = c - i, q = r - j, k = j * n + i;
  return (1 - q) * ((1 - p) * z[k] + p * z[k + 1]) + q * ((1 - p) * z[k + n] + p * z[k + n + 1]);
}

/** The height of the far land's shadow at a place (metres east and south of the terrain's north-west corner), sun at el, az. */
export function shadowAt({ rows, cols, cell, far }, px, py, el, az) {
  const w = (cols * cell) / 2, h = (rows * cell) / 2, x = px - w, y = py - h, dx = Math.sin(az * RAD), dy = -Math.cos(az * RAD), rise = Math.tan(el * RAD), { levels, lift } = far;
  const leave = (a, b) => Math.max(0, Math.min(dx ? (Math.sign(dx) * a - x) / dx : Infinity, dy ? (Math.sign(dy) * b - y) / dy : Infinity));   // how far to the edge of a x b around the middle
  let best = -Infinity, s = leave(w, h) + levels[0].cell;
  for (const level of levels) {
    const reach = (level.n / 2 - 1) * level.cell, end = leave(reach, reach);
    if (s >= end) continue;
    level.high ??= level.z.reduce((m, v) => Math.max(m, v), -Infinity);
    for (; s < end && level.high + lift - s * rise > best; s = Math.max(s * STEP, s + level.cell / 2))   // until nothing further out in this square stands high enough
      best = Math.max(best, height(level, x + s * dx, y + s * dy) + lift - s * rise - s * s * CURVE);
    s = end;
  }
  return best;
}

/** The shadow's height on the net, row by row from the north-west corner to the south-east one. */
export function shadowNet(T, el, az) {
  const out = new Float32Array(NET * NET), W = T.cols * T.cell, H = T.rows * T.cell;
  for (let r = 0; r < NET; r++) for (let c = 0; c < NET; c++) out[r * NET + c] = shadowAt(T, (c * W) / (NET - 1), (r * H) / (NET - 1), el, az);
  return out;
}

/** The net's height at a place. */
export function between(net, { rows, cols, cell }, x, y) {
  const c = Math.min(NET - 1.001, Math.max(0, (x / (cols * cell)) * (NET - 1))), r = Math.min(NET - 1.001, Math.max(0, (y / (rows * cell)) * (NET - 1))), i = Math.floor(c), j = Math.floor(r), p = c - i, q = r - j, k = j * NET + i;
  return (1 - q) * ((1 - p) * net[k] + p * net[k + 1]) + q * ((1 - p) * net[k + NET] + p * net[k + NET + 1]);
}

/** Whether the sun at el, az stands behind a skyline from skyline() (any number of directions), filled in between two of them. */
export function behind(ridge, el, az) {
  const f = ((((az % 360) + 360) % 360) / 360) * ridge.length, a = Math.floor(f) % ridge.length, w = f - Math.floor(f);
  return el < (1 - w) * ridge[a].angle + w * ridge[(a + 1) % ridge.length].angle;
}

/** The far land's skyline from a place at height pz: for each of `n` directions from map north, the highest angle (degrees) and
 *  where the mountain that makes it stands (metres east and south of the north-west corner). Its sight lines are shadowAt's. */
export function skyline({ rows, cols, cell, far }, px, py, pz, n = 360) {
  const w = (cols * cell) / 2, h = (rows * cell) / 2, x = px - w, y = py - h, { levels, lift } = far, out = [];
  for (let k = 0; k < n; k++) {
    const dx = Math.sin((2 * Math.PI * k) / n), dy = -Math.cos((2 * Math.PI * k) / n);
    const leave = (a, b) => Math.max(0, Math.min(dx ? (Math.sign(dx) * a - x) / dx : Infinity, dy ? (Math.sign(dy) * b - y) / dy : Infinity));
    let best = { angle: -90 }, s = leave(w, h) + levels[0].cell;
    for (const level of levels) {
      const reach = (level.n / 2 - 1) * level.cell, end = leave(reach, reach);
      for (; s < end; s = Math.max(s * STEP, s + level.cell / 2)) {
        const angle = Math.atan((height(level, x + s * dx, y + s * dy) + lift - pz - s * s * CURVE) / s) / RAD;
        if (angle > best.angle) best = { angle, x: px + s * dx, y: py + s * dy, s };
      }
      s = Math.max(s, end);
    }
    out.push(best);
  }
  return out;
}
