// DL Sun Analysis - the form of a roof out of a surface model. A simple form - flat, one slope, gable or hip along the house's long axis - is fitted to the
// measured heights; a house that none fits keeps the measured heights. The outline is cut into triangles; then the place where they are furthest from those
// heights becomes a new corner, again and again, until none is further than STEP (greedy insertion after Garland and Heckbert).

import { triangles } from "./meshfile.js";

const STEP = 0.5, CORNERS = 60, RIM = 1.5, FIT = 0.8, SIMPLER = 0.1;   // a roof form counts within FIT m (root mean square, chosen on Lucerne's old town and Zurich); a simpler one wins within SIMPLER m                                  // metres; new corners inside a house at most; metres at the outline where cells mix with what is beside

/** ring: an outline with its holes joined in (x, y). cells: [[x, y, height]] of the surface inside it; none for a flat roof at `flat`. cell: their size.
 *  Returns { v: corners [x, y, height], t: triangles of corner numbers, running the way the ring does }. */
export function roofOf(ring, cells, cell, flat) {
  const v = [], t = new Map(), edges = new Map(), number = new Map(), way = Math.sign(ring.reduce((s, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return s + x * b - a * y; }, 0)) || 1;
  const turn = (a, b, c) => way * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const corner = (x, y, h) => { const k = `${x},${y}`; if (!number.has(k)) number.set(k, v.push([x, y, h]) - 1); return number.get(k); };
  let count = 0;
  const key = (a, b) => a * 65536 + b, of = (a, b) => edges.get(key(a, b));
  const add = (a, b, c) => { const id = count++; t.set(id, [a, b, c]); for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(key(p, q), id); return id; };
  const drop = (id) => { const [a, b, c] = t.get(id); for (const [p, q] of [[a, b], [b, c], [c, a]]) if (of(p, q) === id) edges.delete(key(p, q)); t.delete(id); };
  const third = (id, a, b) => t.get(id).find((p) => p !== a && p !== b);

  const seen = cells.length && measured(ring, cells, cell), height = seen ? fitted(seen) ?? seen : () => flat, step = height.form ? 0.05 : STEP;
  for (const f of triangles(ring.map((p) => [p[0], p[1], 0]))) { const n = f.map(([x, y]) => corner(x, y, height(x, y))), s = turn(...n.map((i) => v[i])); if (Math.abs(s) > 1e-6) add(...(s > 0 ? n : [n[0], n[2], n[1]])); }
  if (!cells.length) return { v, t: [...t.values()] };

  /** Turns the edge between two triangles where that makes them less pointed (Delaunay); edges of the outline stay. */
  const settle = (a, b, fresh) => {
    const one = of(a, b), two = of(b, a);
    if (one === undefined || two === undefined) return;
    const c = third(one, a, b), d = third(two, a, b), [A, B, C] = [a, b, c].map((i) => [v[i][0] - v[d][0], v[i][1] - v[d][1]]), q = ([x, y]) => x * x + y * y;
    if (way * (q(A) * (B[0] * C[1] - C[0] * B[1]) - q(B) * (A[0] * C[1] - C[0] * A[1]) + q(C) * (A[0] * B[1] - B[0] * A[1])) <= 1e-9 || turn(v[c], v[a], v[d]) <= 1e-9 || turn(v[d], v[b], v[c]) <= 1e-9) return;
    drop(one); drop(two); fresh.delete(one); fresh.delete(two);
    fresh.add(add(c, a, d)); fresh.add(add(d, b, c));
    settle(a, d, fresh); settle(d, b, fresh); settle(b, c, fresh); settle(c, a, fresh);
  };
  // along the outline: a corner wherever the roof's edge bends, as under a gable
  for (const [a, b] of [...edges].filter(([k]) => !edges.has((k % 65536) * 65536 + Math.floor(k / 65536))).map(([k]) => [Math.floor(k / 65536), k % 65536])) {
    const bend = (i, j) => {
      const [p, q] = [v[i], v[j]], n = Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / cell); let worst = step, best = null;
      for (let k = 1; k < n; k++) { const x = p[0] + (k / n) * (q[0] - p[0]), y = p[1] + (k / n) * (q[1] - p[1]), h = height(x, y), d = Math.abs(h - p[2] - (k / n) * (q[2] - p[2])); if (d > worst) { worst = d; best = [x, y, h]; } }
      if (!best) return;
      const id = of(i, j), c = third(id, i, j), m = corner(...best), fresh = new Set();
      drop(id); fresh.add(add(i, m, c)); fresh.add(add(m, j, c)); settle(j, c, fresh); settle(c, i, fresh); settle(m, c, fresh);
      bend(i, m); bend(m, j);
    };
    bend(a, b);
  }
  // inside: the cell furthest from its triangle, until all are near
  const lies = new Map(), share = (ids, list) => {
    for (const id of ids) lies.set(id, { list: [], far: 0, at: null });
    for (const p of list) for (const id of ids) {
      const [a, b, c] = t.get(id).map((i) => v[i]), u = turn(b, c, p), w = turn(c, a, p), s = turn(a, b, p);
      if (u < 0 || w < 0 || s < 0) continue;
      const d = Math.abs(p[2] - (u * a[2] + w * b[2] + s * c[2]) / (u + w + s)), l = lies.get(id);
      l.list.push(p); if (d > l.far && Math.min(u, w, s) > 0.02) { l.far = d; l.at = p; }
      break;
    }
  };
  share([...t.keys()], height.cells);
  for (let n = 0; n < CORNERS; n++) {
    let id = -1, far = step;
    for (const [k, l] of lies) if (l.far > far) { far = l.far; id = k; }
    if (id < 0) break;
    const before = new Set(t.keys()), [a, b, c] = t.get(id), m = corner(...lies.get(id).at), fresh = new Set();
    drop(id); for (const [p, q] of [[a, b], [b, c], [c, a]]) fresh.add(add(p, q, m));
    settle(a, b, fresh); settle(b, c, fresh); settle(c, a, fresh);
    const list = []; for (const k of before) if (!t.has(k)) { list.push(...(lies.get(k)?.list ?? [])); lies.delete(k); }
    share([...fresh], list);
  }
  return { v, t: [...t.values()] };
}

/** A simple roof form fitted to the measured cells, in the house's own axes (u along its longest side, v across): flat, one plane, a gable with its ridge
 *  along either side, or a hip. Fitted twice: the second time without the cells far off the first (chimneys, dormers, crowns), at least 70 % kept.
 *  The nearest by root mean square over the kept cells, a simpler one within SIMPLER of it. (x, y) -> its height, with `cells` on it and `form` naming it;
 *  null when even the nearest is more than FIT off, or the house has too few cells. */
function fitted(height) {
  const list = height.cells, n = list.length;
  if (n < 12) return null;
  const [X, Y] = [0, 1].map((k) => list.reduce((s, p) => s + p[k], 0) / n);
  let a = 0, b = 0, c = 0;
  for (const [x, y] of list) { a += (x - X) ** 2; b += (x - X) * (y - Y); c += (y - Y) ** 2; }
  const turn = 0.5 * Math.atan2(2 * b, a - c), co = Math.cos(turn), si = Math.sin(turn), uv = (x, y) => [(x - X) * co + (y - Y) * si, -(x - X) * si + (y - Y) * co];
  const U = list.map(([x, y]) => uv(x, y)), [u0, u1, v0, v1] = [0, 1].flatMap((k) => [Math.min(...U.map((q) => q[k])), Math.max(...U.map((q) => q[k]))]);
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, forms = [["flat", 0, () => [1]], ["one plane", 1, (u, v) => [1, u, v]]];
  for (let k = 0; k <= 8; k++) for (const along of [0, 1]) {               // a ridge along either side, anywhere in its middle 40 %, its two sides with slopes of their own
    const [lo, hi] = along ? [v0, v1] : [u0, u1], r = lo + (hi - lo) * (0.3 + 0.4 * k / 8), d = (u, v) => (along ? v : u) - r;
    forms.push(["gable", 1, (u, v) => [1, Math.min(0, d(u, v)), Math.max(0, d(u, v))]]);
  }
  for (let k = 0; k <= 4; k++) { const run = (k / 4) * Math.max(0, (u1 - u0 - (v1 - v0)) / 2); forms.push(["hip", 2, (u, v) => [1, Math.max(Math.abs(v - vm), Math.abs(u - um) - run)]]); }
  let best = null;
  const solve = (rows, keep) => {                                           // least squares over the kept cells
    const m = rows[0].length, A = Array.from({ length: m }, () => new Float64Array(m + 1));
    rows.forEach((r, i) => { if (keep[i]) for (let j = 0; j < m; j++) { for (let k = 0; k < m; k++) A[j][k] += r[j] * r[k]; A[j][m] += r[j] * list[i][2]; } });
    for (let j = 0; j < m; j++) { const q = A[j][j]; if (Math.abs(q) < 1e-9) return null; for (let k = 0; k < m; k++) if (k !== j) { const f = A[k][j] / q; for (let l = j; l <= m; l++) A[k][l] -= f * A[j][l]; } }
    return A.map((r, j) => r[m] / r[j]);
  };
  for (const [name, rank, base] of forms) {
    const rows = U.map(([u, v]) => base(u, v)), off = (w) => rows.map((r, i) => r.reduce((s, x, j) => s + x * w[j], 0) - list[i][2]);
    let w = solve(rows, rows.map(() => true));
    if (!w) continue;
    const first = off(w).map(Math.abs), mid = [...first].sort((x, y) => x - y)[Math.floor(n / 2)], keep = first.map((d) => d <= Math.max(0.3, 2.5 * mid));   // chimneys, dormers, crowns over the roof drop out
    if (keep.filter(Boolean).length < 0.7 * n || !(w = solve(rows, keep))) continue;
    if ((name === "hip" && w[1] > 0) || (name === "gable" && (w[1] < 0 || w[2] > 0))) continue;   // a ridge must lie high, else it is a trough
    const d = off(w), rms = Math.sqrt(d.reduce((s, x, i) => s + (keep[i] ? x * x : 0), 0) / keep.filter(Boolean).length);
    if (!best || rms < best.rms - (rank < best.rank ? -SIMPLER : rank > best.rank ? SIMPLER : 0)) best = { name, rank, rms, at: (x, y) => base(...uv(x, y)).reduce((s, v, j) => s + v * w[j], 0) };
  }
  if (!best || best.rms > FIT) return null;
  return Object.assign(best.at, { form: best.name, cells: list.map(([x, y]) => [x, y, best.at(x, y)]) });
}

/** The measured roof: (x, y) -> its height at the outline, the slope of the cells near by carried on. Single odd cells (chimneys, wires) are smoothed away,
 *  with neighbours on both sides only, as others would lift the eaves; at the outline a jump is street, tree or neighbour and gets the slope from further in. */
function measured(ring, cells, cell) {
  const k = (x, y) => Math.floor(x / cell) * 1e5 + Math.floor(y / cell), map = (list) => new Map(list.map((p) => [k(p[0], p[1]), p])), raw = map(cells);
  const atRim = ([x, y]) => ring.some(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length], u = c - a, w = d - b, s = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * w) / (u * u + w * w || 1))); return Math.hypot(a + s * u - x, b + s * w - y) < RIM; });
  /** The height at (x, y) on the plane through the cells within `reach`, at most RIM from that of the nearest; undefined without any. */
  const carried = (from, x, y, reach) => {
    const near = []; let best = Infinity, n;
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) { const p = from.get(k(x, y) + i * 1e5 + j); if (p) { near.push(p); const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < best) { best = d; n = p; } } }
    if (!n) return undefined;
    const [X, Y, H] = [0, 1, 2].map((c) => near.reduce((s, p) => s + p[c], 0) / near.length); let a = 0, b = 0, c = 0, e = 0, f = 0;
    for (const p of near) { const u = p[0] - X, w = p[1] - Y, h = p[2] - H; a += u * u; b += u * w; c += w * w; e += u * h; f += w * h; }
    const q = a * c - b * b;
    return q < 1e-6 ? n[2] : Math.min(n[2] + RIM, Math.max(n[2] - RIM, H + ((c * e - b * f) * (x - X) + (a * f - b * e) * (y - Y)) / q));
  };
  const smooth = cells.map(([x, y, h]) => { const l = [h]; for (const d of [1, 1e5 - 1, 1e5, 1e5 + 1]) { const [p, q] = [raw.get(k(x, y) + d), raw.get(k(x, y) - d)]; if (p && q) l.push(p[2], q[2]); } l.sort((a, b) => a - b); return [x, y, l[l.length >> 1]]; });
  const rim = smooth.map(atRim), inner = map(smooth.filter((p, i) => !rim[i])), reach = Math.ceil((1.5 * RIM) / cell);
  smooth.forEach((p, i) => { if (!rim[i]) return; const h = carried(inner, p[0], p[1], reach); if (h !== undefined && Math.abs(p[2] - h) > RIM) p[2] = h; });
  const at = map(smooth), nearest = (x, y) => smooth.reduce((a, b) => ((a[0] - x) ** 2 + (a[1] - y) ** 2 <= (b[0] - x) ** 2 + (b[1] - y) ** 2 ? a : b))[2];
  return Object.assign((x, y) => carried(at, x, y, 2) ?? nearest(x, y), { cells: smooth });
}
