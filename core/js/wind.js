// DL Sun Analysis - the wind over a piece of ground: terrain, buildings and trees become a box of cells that flow.js blows
// through, once for each direction the wind can come from. The frame is that of objects.js (x east, y up, z south, metres).
// The answer is a share: the speed at sitting height beside the speed at the same height over open, level ground.

import { createFlow, SOLID, FAR, OUT } from "./flow.js";

const RAD = Math.PI / 180, KARMAN = 0.4;
export const ROUGH = 0.03;                                                  // metres: short grass, as weather records assume
export const SIT = 1.5, RECORD = 10;                                        // metres: where the answer is asked, where records measure
const LONGEST = 40;                                                         // metres: the mixing length grows no further
const TOP_SPEED = 0.12;                                                     // cells a step, at the box's top
const DRAG = 0.2;                                                           // of leaves, for each m2 of leaf
export const law = (z) => Math.log(z / ROUGH) / Math.log(RECORD / ROUGH);   // speed at a height as a share of that at 10 m

/** The box for wind from `from` (degrees) around `at` [x, z]: the round piece of ground of `radius` metres, with room for the wind
 *  to arrive and to settle. tall: the highest object's height; low, high: the ground's. At most `cells` cells, none under 0.5 m. */
export function windBox({ from, at, radius, tall, low, high }, cells) {
  const room = Math.max(3 * tall, 0.5 * (high - low), 20), up = radius + room, down = radius + 2 * room, side = radius + room, height = high - low + Math.max(room, 40);
  let cell = Math.max(0.5, Math.cbrt(((up + down) * 2 * side * height) / cells));
  const n = [(up + down) / cell, height / cell + 2, (2 * side) / cell].map(Math.ceil), a = from * RAD;
  const along = [-Math.sin(a), Math.cos(a)], across = [-along[1], along[0]];
  return { n, cell, radius, at, along, across, up, side, low: low - cell,
           place: (i, k) => [0, 1].map((q) => at[q] + along[q] * ((i + 0.5) * cell - up) + across[q] * ((k + 0.5) * cell - side)) };
}

/** Cells of the box: { medium (see flow.js), floor: the lowest layer of air over the ground in each column, or -1 under an object }.
 *  terrain as in terrain.js; its edge heights go on beyond it. tree: from objects.js, or null; season: 0 leaves, 1 bare. */
export function windCells(box, terrain, tree, season = 0) {
  const { n: [nx, ny, nz], cell, along, across, at, up, side, low } = box, flat = nx * nz, all = flat * ny;
  const solid = new Uint8Array(all), leaf = new Float32Array(all), ground = new Int32Array(flat);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const [x, z] = box.place(Math.min(i, nx - 2), k), c = Math.min(terrain.cols - 1, Math.max(0, Math.floor(x / terrain.cell))), r = Math.min(terrain.rows - 1, Math.max(0, Math.floor(z / terrain.cell)));
    const j = Math.max(1, Math.round((terrain.z[r * terrain.cols + c] - low) / cell));
    ground[k * nx + i] = j;
    for (let q = 0; q < j; q++) solid[(q * nz + k) * nx + i] = 1;
  }
  if (tree) {
    things();
    for (let k = 0; k < nz; k++) for (const i of [nx - 2, nx - 1]) for (let j = ground[k * nx + i]; j < ny; j++) solid[(j * nz + k) * nx + i] = 0;   // nothing stands where the air leaves
  }
  const open = law(box.n[1] * cell), medium = new Float32Array(4 * all), floor = new Int32Array(flat).fill(-1), far = distance(solid, box.n);
  const wall = Math.log((0.5 * cell) / ROUGH);
  for (let j = 0, o = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++, o++) {
    const g = ground[k * nx + i], edge = i === 0 || k === 0 || k === nz - 1 || j === ny - 1;
    if (solid[o]) medium[4 * o] = SOLID;
    else {
      if (j === g) floor[k * nx + i] = j;
      const l = Math.min(KARMAN * far[o], LONGEST / cell);
      medium[4 * o] = edge ? FAR : i === nx - 1 ? OUT : l * l;
      medium[4 * o + 1] = far[o] < 0.75 ? wall : 0;
      medium[4 * o + 2] = DRAG * leaf[o] * cell;
    }
    medium[4 * o + 3] = (TOP_SPEED / open) * law(Math.max(0.5, j - g + 0.5) * cell);   // under a roof too: it dies down there
  }
  return { medium, floor, record: TOP_SPEED / open };                       // record: the speed at 10 m over open ground

  function things() {
    const { tris, part, pass } = tree, hits = new Map();                    // part -> column -> heights where its surface is crossed
    const cellOf = (x, y, z) => { const a = x - at[0], b = z - at[1]; return [(a * along[0] + b * along[1] + up) / cell - 0.5, (y - low) / cell - 0.5, (a * across[0] + b * across[1] + side) / cell - 0.5]; };
    const each = new Map();
    for (let t = 0; t < part.length; t++) {
      const p = [0, 3, 6].map((q) => cellOf(...tris.subarray(9 * t + q, 9 * t + q + 3))), [A, B, D] = p, q = part[t];
      if (!hits.has(q)) { hits.set(q, new Map()); each.set(q, []); }
      each.get(q).push(p);
      const det = (B[0] - A[0]) * (D[2] - A[2]) - (D[0] - A[0]) * (B[2] - A[2]), of = hits.get(q);
      if (Math.abs(det) < 1e-9) continue;
      const J = 1.234e-4, K = 2.345e-4;                                     // a hair beside the middle, so that no edge is met twice
      for (let k = Math.max(0, Math.ceil(Math.min(A[2], B[2], D[2]) - K)); k < nz && k + K <= Math.max(A[2], B[2], D[2]); k++)
        for (let i = Math.max(0, Math.ceil(Math.min(A[0], B[0], D[0]) - J)); i < nx && i + J <= Math.max(A[0], B[0], D[0]); i++) {
          const x = i + J - A[0], z = k + K - A[2], u = (x * (D[2] - A[2]) - (D[0] - A[0]) * z) / det, v = ((B[0] - A[0]) * z - x * (B[2] - A[2])) / det;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const c = k * nx + i;
          if (!of.has(c)) of.set(c, []);
          of.get(c).push(A[1] + u * (B[1] - A[1]) + v * (D[1] - A[1]));
        }
    }
    for (const [q, of] of hits) {
      const through = pass[season][q];
      for (const y of of.values()) y.sort((a, b) => a - b);
      if (through > 0) {                                                    // a crown: from the light it takes follows its leaf area
        let deep = 0;
        for (const y of of.values()) deep += Math.max(1, y.at(-1) - y[0]) * cell;
        const area = -Math.log(Math.min(0.999, Math.max(0.005, through))) / (0.5 * (deep / Math.max(1, of.size)));
        for (const [c, y] of of) fill(c, y[0], Math.max(y.at(-1), y[0] + 1), (o) => { leaf[o] = Math.max(leaf[o], area); });
        continue;
      }
      let filled = 0;
      for (const [c, y] of of) {
        if (y.length % 2) y.unshift(-1);                                    // no floor in the file: solid down to the ground
        for (let a = 0; a < y.length; a += 2) filled += fill(c, y[a], y[a + 1], (o) => { solid[o] = 1; });
      }
      let volume = 0;                                                       // in cells; a thin wall or a sheet falls between the middles of cells
      const own = each.get(q), [ox, oy, oz] = own[0][0];
      for (const [A, B, D] of own) { const [a, b, d] = [A, B, D].map((v) => [v[0] - ox, v[1] - oy, v[2] - oz]); volume += (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6; }
      if (filled && filled > 0.5 * Math.abs(volume)) continue;
      for (const [A, B, D] of own) {                                        // then every cell its surface runs through
        const s = Math.ceil(2 * Math.max(...[[A, B], [B, D], [D, A]].map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])))) || 1;
        for (let a = 0; a <= s; a++) for (let b = 0; a + b <= s; b++) {
          const [i, j, k] = [0, 1, 2].map((e) => Math.round(A[e] + (a / s) * (B[e] - A[e]) + (b / s) * (D[e] - A[e])));
          if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) solid[(j * nz + k) * nx + i] = 1;
        }
      }
    }
  }
  function fill(c, from, to, put) {                                         // the cells of column c with their middle between two heights
    const i = c % nx, k = Math.floor(c / nx);
    let count = 0;
    for (let j = Math.max(0, Math.ceil(from)); j < ny && j <= to; j++, count++) put((j * nz + k) * nx + i);
    return count;
  }
}

/** Distance from each cell's middle to the nearest solid surface, in cells (two sweeps over the neighbours). */
function distance(solid, [nx, ny, nz]) {
  const d = Float32Array.from(solid, (v) => (v ? 0 : 1e6)), near = [];
  for (let j = -1; j <= 0; j++) for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) if (j < 0 || k < 0 || (k === 0 && i < 0)) near.push([i, j, k, Math.hypot(i, j, k)]);
  for (const s of [1, -1]) for (let J = 0; J < ny; J++) for (let K = 0; K < nz; K++) for (let I = 0; I < nx; I++) {
    const [i, j, k] = s > 0 ? [I, J, K] : [nx - 1 - I, ny - 1 - J, nz - 1 - K], o = (j * nz + k) * nx + i;
    let best = d[o];
    if (best) for (let q = 0; q < 13; q++) {
      const [a, b, c, w] = near[q], x = i + s * a, y = j + s * b, z = k + s * c;
      if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) { const v = d[(y * nz + z) * nx + x] + w; if (v < best) best = v; }
    }
    d[o] = best;
  }
  return d.map((v) => Math.max(0, v - 0.5));
}

let flow;
/** Blow through the box. Returns, for every cell of the terrain, the speed at sitting height as a share of that over open level
 *  ground (1 = the same); NaN outside the box's round piece and under objects. progress(0..1); go(): false stops it (then null). */
export async function blow(box, terrain, tree, season, progress = () => {}, go = () => true) {
  flow ??= createFlow();
  if (!flow) throw new Error("this browser or graphics card cannot calculate the wind (it needs WebGL 2 with 32-bit numbers)");
  const { n: [nx, , nz], cell, at, along, across, up, side } = box, { medium, floor, record } = windCells(box, terrain, tree, season);
  flow.set(box.n, medium);
  const places = new Float32Array(4 * nx * nz), h = SIT / cell - 0.5, ROUNDS = 16, LOOKS = 3, seen = [];
  floor.forEach((j, c) => places.set([c % nx, Math.max(j, 0) + Math.max(h, 0), Math.floor(c / nx), j < 0 ? 0 : h < 0 ? law(SIT) / law(0.5 * cell) : 1], 4 * c));
  // only the round piece counts: at the box's edge, where the air leaves over uneven ground, it may race
  const counts = floor.reduce((list, j, c) => { const [x, z] = box.place(c % nx, Math.floor(c / nx)); if (j >= 0 && Math.hypot(x - at[0], z - at[1]) < box.radius + 2 * cell) list.push(c); return list; }, []);
  const steps = Math.round(nx / TOP_SPEED / 4);                             // in a round the top air crosses a quarter of the box
  for (let r = 0; r < ROUNDS; r++) {
    await flow.run(steps, go);
    if (!go()) return null;
    const u = flow.at(places, nx, nz), last = seen.at(-1);
    seen.push(Float32Array.from(floor, (_, c) => Math.hypot(u[4 * c], u[4 * c + 1], u[4 * c + 2]) / (record * law(SIT))));
    const change = last ? counts.reduce((s, c) => s + Math.abs(seen.at(-1)[c] - last[c]), 0) / counts.length : 1;
    if (!counts.every((c) => seen.at(-1)[c] < 5)) { flow.clear(); throw new Error("the calculation did not settle; try the other detail or area"); }
    if (r > 4 && change < 0.002) break;                                     // it has settled
    progress(Math.max((r + 1) / ROUNDS, Math.min(1, 0.002 / change)));
  }
  flow.clear();
  const looks = seen.slice(-LOOKS), speed = looks[0].map((_, c) => looks.reduce((s, v) => s + v[c], 0) / looks.length);
  const out = new Float32Array(terrain.rows * terrain.cols).fill(NaN);
  for (let r = 0; r < terrain.rows; r++) for (let c = 0; c < terrain.cols; c++) {
    const a = (c + 0.5) * terrain.cell - at[0], b = (r + 0.5) * terrain.cell - at[1];
    if (a * a + b * b > box.radius ** 2) continue;
    const x = (a * along[0] + b * along[1] + up) / cell - 0.5, z = (a * across[0] + b * across[1] + side) / cell - 0.5, i = Math.floor(x), k = Math.floor(z);
    let sum = 0, weight = 0;
    for (const [p, q, w] of [[i, k, (1 - x + i) * (1 - z + k)], [i + 1, k, (x - i) * (1 - z + k)], [i, k + 1, (1 - x + i) * (z - k)], [i + 1, k + 1, (x - i) * (z - k)]])
      if (floor[q * nx + p] >= 0) { sum += w * speed[q * nx + p]; weight += w; }
    if (weight > 0) out[r * terrain.cols + c] = sum / weight;
  }
  return out;
}
