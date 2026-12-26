// DL Sun Analysis - houses, with the form of their roofs where it is measured (roofs.js), and trees as simple bodies, from outlines, points and the surface model. All in map coordinates, height up,
// one part per body, named so that a file that went through Blender can be read again: "house_0012 wall", "tree_0007 measured crown".

import { triangles } from "./meshfile.js";
import { roofOf } from "./roofs.js";
import { size } from "./sources.js";

// Metres, for what no surface model tells: a floor, small houses (sheds, garages) under so many m2, a house and a tree of which nothing is known.
// Higher values that suited Zurich and Berlin did worse in four other towns (2026-12-13).
const FLOOR = 3.2, SHED = [50, 4], HOUSE = 6, TREE = 8;
const MOST_TREES = 5000;

/** ground: the terrain { z, rows, cols, cell, originX, originY }; surface: heights with trees and roofs on the same cells, or null.
 *  Returns { mesh: { raw, parts, names } for the houses, the same for the trees, count: how each height was found }. */
export function build({ houses, trees }, ground, surface) {
  const { z, rows, cols, cell, originX, originY } = ground, at = (grid, x, y) => grid[Math.min(rows - 1, Math.max(0, Math.floor(y / cell))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x / cell)))];
  const count = { measured: 0, told: 0, floors: 0, guessed: 0, assumed: 0, registered: 0, derived: 0, left: 0 }, built = new Uint8Array(rows * cols);
  const start = () => ({ raw: [], parts: [], names: [] });
  const put = (m, name, tris) => { const k = m.names.push(name) - 1; for (const t of tris) { for (const [x, y, h] of t) m.raw.push(originX + x, originY - y, h); m.parts.push(k); } };
  const homes = start(), wood = start();

  const known = houses.map(({ pieces, height, guess, floors }) => {                // each house's height, and the ground under it
    const low = [], over = [], cells = pieces.map(() => []);
    pieces.forEach((rings, k) => within(rings, cell, rows, cols, (i) => { low.push(z[i]); built[i] = 1; if (!surface || surface[i] !== surface[i]) return; over.push(surface[i] - z[i]); if (surface[i] - z[i] > 2) cells[k].push([((i % cols) + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell, surface[i]]); }));
    for (const [x, y] of pieces.flatMap((p) => p[0])) low.push(at(z, x, y));
    const roof = over.length > 4 ? over.reduce((a, b) => a + b) / over.length : 0;
    low.sort((a, b) => a - b);
    return { low, cells: roof > 2 ? cells : [], tall: roof > 2 ? (count.measured++, roof) : height > 1 && !guess ? (count.told++, height) : floors > 0 ? (count.floors++, floors * FLOOR) : height > 1 ? (count.guessed++, height)
      : (count.assumed++, 0), shed: pieces.reduce((s, p) => s + size(p[0]), 0) < SHED[0] };
  });
  const told = known.map((k) => k.tall).filter(Boolean).sort((a, b) => a - b), usual = told[told.length >> 1] ?? HOUSE;   // for those of which nothing is known
  houses.forEach(({ pieces }, n) => {
    const { low, cells, tall, shed } = known[n], top = low[low.length >> 1] + (tall || (shed ? SHED[1] : usual)), foot = low[0] - 1, name = `house_${String(n + 1).padStart(4, "0")}`, walls = [], roofs = [];
    pieces.forEach((rings, k) => {                                          // the roof, a wall down from each of its outer edges, the floor
      const ring = bridged(rings), { v, t } = roofOf(ring, cells[k] ?? [], cell, top), twice = new Set(t.flatMap(([a, b, c]) => [`${a},${b}`, `${b},${c}`, `${c},${a}`])), down = ([x, y]) => [x, y, foot];
      for (const f of t) {
        roofs.push(f.map((i) => v[i]));
        f.forEach((a, i) => { const b = f[(i + 1) % 3], [p, q] = [v[a], v[b]]; if (!twice.has(`${b},${a}`)) walls.push([down(p), down(q), q], [down(p), q, p]); });
      }
      for (const f of triangles(ring.map((p) => [...p, foot]))) walls.push([...f].reverse());
    });
    put(homes, `${name} wall`, walls); put(homes, `${name} roof`, roofs);
  });

  const found = trees.map(([x, y]) => ({ x, y, from: "registered", h: 0, w: 0 }));
  if (surface) for (const t of crowns(surface.map((v, i) => (v === v && !built[i] ? v - z[i] : 0)), found)) if (found.length < MOST_TREES) found.push(t); else count.left++;
  found.forEach((t, n) => {
    count[t.from === "registered" ? "registered" : "derived"]++;
    // the crown's radius is measured, or else a rule of thumb from the height
    const h = t.h > 2 ? t.h : TREE, g = at(z, t.x, t.y), w = t.w > 0.8 ? t.w : 1 + 0.17 * h, name = `tree_${String(n + 1).padStart(4, "0")} ${t.from}`, stem = 0.12 + 0.012 * h;
    put(wood, `${name} crown`, BALL.map((f) => [0, 1, 2].map((k) => [t.x + w * f[k][0], t.y + w * f[k][1], g + h * (0.64 + 0.36 * f[k][2])])));
    put(wood, `${name} trunk`, POST.map((f) => f.map(([x, y, u]) => [t.x + stem * x, t.y + stem * y, g - 0.3 + u * (0.45 * h + 0.3)])));
  });
  const done = (m) => ({ raw: Float64Array.from(m.raw), parts: Uint32Array.from(m.parts), names: m.names });
  return { homes: done(homes), wood: done(wood), count, usual };

  /** The crowns in a raster of heights above the ground, as DL-TerrainSampleData finds them: each peak of the smoothed heights grows down
   *  its sides until it meets the next. A crown with registered trees in it gives them its height and width, shared by nearness; one
   *  without is a measured tree, unless it is a needle (pole, wire) or a small thing at a wall. Returns the measured ones. */
  function crowns(h, registered) {
    const n = rows * cols, soft = h.slice(), label = new Int32Array(n), side = [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1];
    for (let pass = 0; pass < Math.round(0.5 / cell) + 1; pass++) {          // smoothed over about half a metre
      const was = soft.slice();
      for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) { const i = r * cols + c; soft[i] = (4 * was[i] + 2 * (was[i - 1] + was[i + 1] + was[i - cols] + was[i + cols]) + was[i - cols - 1] + was[i - cols + 1] + was[i + cols - 1] + was[i + cols + 1]) / 16; }
    }
    const start = new Uint32Array(6002), level = (i) => 6000 - Math.min(6000, Math.round(soft[i] * 100)), open = (i) => h[i] >= 2;   // from the top down, in centimetres
    for (let i = 0; i < n; i++) if (open(i)) start[level(i) + 1]++;
    for (let k = 1; k < start.length; k++) start[k] += start[k - 1];
    const order = new Uint32Array(start[6001]), next = start.slice();
    for (let i = 0; i < n; i++) if (open(i)) order[next[level(i)]++] = i;
    const found = [null], reach = Math.max(1, Math.round(2 / cell));
    for (const i of order) {
      const r = Math.floor(i / cols), c = i % cols;
      if (!r || !c || r === rows - 1 || c === cols - 1) continue;
      let from = 0, best = -1;
      for (const d of side) if (label[i + d] && soft[i + d] > best) { best = soft[i + d]; from = label[i + d]; }
      if (from) {                                                           // a bump within 2 m of its crown's peak belongs to it
        label[i] = from;
        continue;
      }
      let near = 0;
      for (let a = -reach; a <= reach && !near; a++) for (let b = -reach; b <= reach; b++) { const k = r + a >= 0 && r + a < rows && c + b >= 0 && c + b < cols ? label[i + a * cols + b] : 0; if (k && Math.hypot(a, b) * cell <= 2) { near = k; break; } }
      label[i] = near || found.push({ x: (c + 0.5) * cell, y: (r + 0.5) * cell, from: "measured", h: 0, cells: 0, own: [] }) - 1;
    }
    const snap = Math.round(1.5 / cell);
    for (const t of registered) {                                           // a registered place lies up to 1.5 m beside its crown
      const r = Math.floor(t.y / cell), c = Math.floor(t.x / cell); let best = 9, k = 0;
      for (let a = -snap; a <= snap; a++) for (let b = -snap; b <= snap; b++) if (r + a >= 0 && r + a < rows && c + b >= 0 && c + b < cols && label[(r + a) * cols + c + b] && Math.hypot(a, b) < best) { best = Math.hypot(a, b); k = label[(r + a) * cols + c + b]; }
      if (k) found[k].own.push(Object.assign(t, { cells: 0 }));
    }
    for (let i = 0; i < n; i++) if (label[i]) {
      const f = found[label[i]], x = ((i % cols) + 0.5) * cell, y = (Math.floor(i / cols) + 0.5) * cell;
      const t = f.own.length ? f.own.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b)) : f;
      t.cells++; t.h = Math.max(t.h, h[i]);
    }
    for (const t of [...registered, ...found.slice(1)]) t.w = Math.sqrt(((t.cells ?? 0) * cell * cell) / Math.PI);
    const wall = Math.ceil(2.5 / cell), free = (t) => { const r = Math.floor(t.y / cell), c = Math.floor(t.x / cell); for (let a = -wall; a <= wall; a++) for (let b = -wall; b <= wall; b++) if (r + a >= 0 && r + a < rows && c + b >= 0 && c + b < cols && built[(r + a) * cols + c + b]) return false; return true; };
    return found.slice(1).filter((t) => !t.own.length && t.h >= 3 && t.h <= 60 && 2 * t.w >= Math.max(2, t.h / 5) && (t.w >= 2 || free(t))).sort((a, b) => b.h - a.h);
  }
}

/** Every cell with its middle in an area (outline and holes). */
function within(rings, cell, rows, cols, put) {
  const y = rings[0].map((p) => p[1]), x = rings[0].map((p) => p[0]);
  for (let r = Math.max(0, Math.floor(Math.min(...y) / cell)); r < rows && r * cell <= Math.max(...y); r++) for (let c = Math.max(0, Math.floor(Math.min(...x) / cell)); c < cols && c * cell <= Math.max(...x); c++) {
    const X = (c + 0.5) * cell, Y = (r + 0.5) * cell;
    let inside = false;
    for (const ring of rings) ring.forEach(([xa, ya], i) => { const [xb, yb] = ring.at(i - 1); if (ya > Y !== yb > Y && X < ((xb - xa) * (Y - ya)) / (yb - ya) + xa) inside = !inside; });
    if (inside) put(r * cols + c);
  }
}
/** Outlines one way round, holes the other, so that all walls face outwards. */
function turned(ring, outline) {
  const s = ring.reduce((t, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return t + x * b - a * y; }, 0);
  return (s < 0) === outline ? ring : [...ring].reverse();
}
/** An area with holes as one ring: each hole is joined to the outline by a cut at their nearest corners. */
function bridged(rings) {
  let out = turned(rings[0], true);
  for (const hole of rings.slice(1).filter((r) => size(r) > 1)) {
    const r = turned(hole, false); let best = [0, 0, Infinity];
    out.forEach((p, i) => r.forEach((q, j) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < best[2]) best = [i, j, d]; }));
    out = [...out.slice(0, best[0] + 1), ...r.slice(best[1]), ...r.slice(0, best[1] + 1), ...out.slice(best[0])];
  }
  return out;
}
const BALL = (() => {                                                       // an icosahedron: 20 faces, as high and as wide as the crown
  const p = (1 + Math.sqrt(5)) / 2, v = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map((q) => q.map((x) => x / p));
  return [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map((f) => f.map((i) => v[i]).reverse());   // south counts down the map: turned round
})();
const POST = [0, 1, 2, 3, 4].flatMap((i) => { const [a, b] = [i, i + 1].map((k) => [Math.cos((k * 2 * Math.PI) / 5), -Math.sin((k * 2 * Math.PI) / 5)]); return [[[...a, 0], [...b, 0], [...b, 1]], [[...a, 0], [...b, 1], [...a, 1]]]; });
