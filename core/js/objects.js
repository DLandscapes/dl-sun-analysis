// DL Sun Analysis - objects on the terrain: meshes of buildings, trees and other things that cast shadows and receive sun.
// Reproduces the object part of ../python/dlsun.py. Frame: x = metres east, y = metres up, z = metres south, from the
// terrain's north-west corner. A mesh is a Float32Array of 9 numbers a triangle.
//
// Direct sun reaches a receiver if the sun stands above the terrain's horizon there AND a ray towards the sun meets no
// solid triangle. Each part of the objects (a wall, one tree's crown) lets a share of the light through, 0 = solid; a ray
// loses that share once for each part it meets, however many of its leaves. A receiver is a terrain cell, or a face of a mesh: a face is asked on the side the sun is on, so the
// triangles' winding does not matter; the back of a closed solid stays dark because its own far side blocks the ray.

import { NET, behind, between, shadowAt, shadowNet } from "./far.js";
import { distances } from "./terrain.js";
import { sunPosition } from "./sun.js";

const RAD = Math.PI / 180;
const LIFT = 0.01;                                                          // metres a ray starts off its surface
const LEAF = 4;

/** Unit vector towards a direction of the sky. */
export function toward(elevation, azimuth) {
  const e = elevation * RAD, a = azimuth * RAD;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/** A tree of boxes over the triangles, so that a ray asks only the few near it: { box, link, tris, part, pass }.
 *  part: each triangle's part; pass: the share each part lets through, [with leaves, bare]. Without them all is solid. */
export function buildTree(tris, part = null, pass = [[0], [0]]) {
  const n = tris.length / 9, order = new Uint32Array(n), mid = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    for (let k = 0; k < 3; k++) mid[3 * i + k] = (tris[9 * i + k] + tris[9 * i + 3 + k] + tris[9 * i + 6 + k]) / 3;
  }
  const box = [], link = [];                                                // link: [first triangle, count] or [second child, 0]
  (function node(a, b) {
    const id = link.length / 2, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let j = a; j < b; j++) for (let v = 0; v < 9; v++) {
      const x = tris[9 * order[j] + v], k = v % 3;
      if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x;
    }
    box.push(...lo, ...hi); link.push(a, b - a);
    if (b - a <= LEAF) return;
    const size = hi.map((v, k) => v - lo[k]), k = size.indexOf(Math.max(...size)), m = (a + b) >> 1;
    order.subarray(a, b).sort((p, q) => mid[3 * p + k] - mid[3 * q + k]);
    link[2 * id + 1] = 0;
    node(a, m);
    link[2 * id] = link.length / 2;
    node(m, b);
  })(0, n);
  const sorted = new Float32Array(tris.length);
  order.forEach((t, i) => sorted.set(tris.subarray(9 * t, 9 * t + 9), 9 * i));
  return { box: Float64Array.from(box, (v, i) => (i % 6 < 3 ? v - 1e-4 : v + 1e-4)), link: Int32Array.from(link), tris: sorted,
           part: Uint32Array.from(order, (t) => (part ? part[t] : 0)), pass };
}

const stack = new Int32Array(128);
/** The nearest triangle a ray meets, { t, tri }, or null. */
export const meet = (tree, ...ray) => walk(tree, ...ray, null);
/** The share of the light that gets along a ray. season: 0 = with leaves, 1 = bare. */
export const through = (tree, ox, oy, oz, dx, dy, dz, season) => walk(tree, ox, oy, oz, dx, dy, dz, tree.pass[season]);
function walk({ box, link, tris, part }, ox, oy, oz, dx, dy, dz, pass) {
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let top = 0, best = Infinity, tri = -1, left = 1, met = null;                // met: the parts the light has come through
  stack[top++] = 0;
  while (top) {
    const id = stack[--top], b = 6 * id;
    // the part of the ray inside the box, one axis after the other
    let near = (box[b + (ix < 0 ? 3 : 0)] - ox) * ix, far = (box[b + (ix < 0 ? 0 : 3)] - ox) * ix;
    const y0 = (box[b + (iy < 0 ? 4 : 1)] - oy) * iy, y1 = (box[b + (iy < 0 ? 1 : 4)] - oy) * iy;
    if (near > y1 || y0 > far) continue;
    if (y0 > near) near = y0; if (y1 < far) far = y1;
    const z0 = (box[b + (iz < 0 ? 5 : 2)] - oz) * iz, z1 = (box[b + (iz < 0 ? 2 : 5)] - oz) * iz;
    if (near > z1 || z0 > far) continue;
    if (z0 > near) near = z0; if (z1 < far) far = z1;
    if (far < 0 || near > best) continue;
    const count = link[2 * id + 1];
    if (!count) { stack[top++] = link[2 * id]; stack[top++] = id + 1; continue; }
    for (let i = link[2 * id], end = i + count; i < end; i++) {             // Moeller and Trumbore's ray-triangle test
      const o = 9 * i, ax = tris[o], ay = tris[o + 1], az = tris[o + 2];
      const e1x = tris[o + 3] - ax, e1y = tris[o + 4] - ay, e1z = tris[o + 5] - az;
      const e2x = tris[o + 6] - ax, e2y = tris[o + 7] - ay, e2z = tris[o + 8] - az;
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (!(t > 0)) continue;
      if (pass) {
        const q = part[i];
        if (!pass[q]) return 0;
        if (met?.includes(q)) continue;
        (met ??= []).push(q); left *= pass[q];
      } else if (t < best) { best = t; tri = i; }
    }
  }
  if (pass) return left;
  return tri < 0 ? null : { t: best, tri };
}

/** The meshes as receivers: triangles cut until no edge is longer than `size` metres (a larger size, if there would be
 *  more than `max`): { tris, p: centres, n: normals, size }. */
export function split(tris, size, max) {
  const full = 9 * Math.max(max, tris.length / 9);
  for (;; size *= 1.4) {
    const out = [], todo = [];
    for (let i = 0; i < tris.length && out.length <= full; i += 9) {
      todo.push(tris.subarray(i, i + 9));
      while (todo.length && out.length <= full) {
        const t = todo.pop(), l = [0, 1, 2].map((k) => { const a = 3 * k, b = 3 * ((k + 1) % 3); return Math.hypot(t[a] - t[b], t[a + 1] - t[b + 1], t[a + 2] - t[b + 2]); });
        const k = l.indexOf(Math.max(...l));
        if (l[k] <= size) { out.push(...t); continue; }
        const A = t.slice(3 * k, 3 * k + 3), B = t.slice(3 * ((k + 1) % 3), 3 * ((k + 1) % 3) + 3), C = t.slice(3 * ((k + 2) % 3), 3 * ((k + 2) % 3) + 3);
        const M = A.map((v, j) => (v + B[j]) / 2);
        todo.push([...A, ...M, ...C], [...M, ...B, ...C]);
      }
    }
    if (out.length <= full) return { tris: Float32Array.from(out), size, ...faces(out) };
  }
}
/** Centre and normal of every triangle. */
export function faces(t) {
  const m = t.length / 9, p = new Float32Array(3 * m), n = new Float32Array(3 * m);
  for (let i = 0; i < m; i++) {
    const o = 9 * i, e = [0, 1, 2].map((k) => t[o + 3 + k] - t[o + k]), f = [0, 1, 2].map((k) => t[o + 6 + k] - t[o + k]);
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...c) || 1;
    for (let k = 0; k < 3; k++) { p[3 * i + k] = (t[o + k] + t[o + 3 + k] + t[o + 6 + k]) / 3; n[3 * i + k] = c[k] / l; }
  }
  return { p, n };
}

/** The ground's normals, one a cell, from its neighbours' heights. */
export function slopes({ z, rows, cols, cell }) {
  const n = new Float32Array(3 * rows * cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const w = Math.max(c - 1, 0), e = Math.min(c + 1, cols - 1), o = Math.max(r - 1, 0), s = Math.min(r + 1, rows - 1);
    const dx = (z[r * cols + e] - z[r * cols + w]) / ((e - w) * cell), dz = (z[s * cols + c] - z[o * cols + c]) / ((s - o) * cell), l = Math.hypot(dx, dz, 1);
    n.set([-dx / l, 1 / l, -dz / l], 3 * (r * cols + c));
  }
  return n;
}

/** The terrain's horizon (degrees) at points above it: Float32Array [dir * points + point]. 90 = under the ground. */
export function horizonAt({ z, rows, cols, cell }, p, nDir = 72) {
  const m = p.length / 3, H = new Float32Array(nDir * m), dist = distances(rows, cols);
  let high = -Infinity;
  for (const v of z) if (v > high) high = v;
  for (let k = 0; k < nDir; k++) {
    const a = (k * 2 * Math.PI) / nDir, dr = Int32Array.from(dist, (d) => -Math.floor(d * Math.cos(a) + 0.5)), dc = Int32Array.from(dist, (d) => Math.floor(d * Math.sin(a) + 0.5));
    for (let i = 0; i < m; i++) {
      const c = Math.floor(p[3 * i] / cell), r = Math.floor(p[3 * i + 2] / cell), y = p[3 * i + 1];
      if (r >= 0 && c >= 0 && r < rows && c < cols && y < z[r * cols + c]) { H[k * m + i] = 90; continue; }
      let best = 0;
      for (let j = 0; j < dr.length; j++) {
        const far = dist[j] * cell, rr = r + dr[j], cc = c + dc[j];
        if ((high - y) / far <= best) break;                                // nothing further out can stand higher
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const t = (z[rr * cols + cc] - y) / far;
        if (t > best) best = t;
      }
      H[k * m + i] = Math.atan(best) / RAD;
    }
  }
  return H;
}

/** Adds up directions of the sky over receivers. dirs: [elevation, azimuth, weight, ...]. receivers: { p, n or null for
 *  level ground, H: the terrain's horizon there, oneSided: true for ground given with its slope }. tree: the objects, or
 *  null. cosine = true weights each direction by its angle to the surface.
 *  T: the terrain, if land outside it (far.js) counts; for one receiver its skyline `ridge` (far.js skyline) can stand for it. season: 0 = trees with leaves, 1 = bare. Returns, per receiver, `lit` (what reaches it) and `lost` (what clears the
 *  terrain's horizon but is taken by objects). */
export function gather(dirs, { p, n, H, oneSided, T, ridge }, nDir, tree, cosine = false, season = 0) {
  const m = p.length / 3, lit = new Float32Array(m), lost = new Float32Array(m);
  for (let j = 0; j < dirs.length; j += 3) {
    const el = dirs[j], f = ((((dirs[j + 1] % 360) + 360) % 360) / 360) * nDir, a = (Math.floor(f) % nDir) * m, b = ((Math.floor(f) + 1) % nDir) * m;
    const w = f - Math.floor(f), [dx, dy, dz] = toward(el, dirs[j + 1]), net = T?.far && m > NET * NET && shadowNet(T, el, dirs[j + 1]);
    for (let i = 0; i < m; i++) {
      if (!(el > (1 - w) * H[a + i] + w * H[b + i])) continue;
      if (ridge ? behind(ridge, el, dirs[j + 1]) : T?.far && p[3 * i + 1] < (net ? between(net, T, p[3 * i], p[3 * i + 2]) : shadowAt(T, p[3 * i], p[3 * i + 2], el, dirs[j + 1]))) continue;   // in a distant mountain's shadow
      const nx = n ? n[3 * i] : 0, ny = n ? n[3 * i + 1] : 1, nz = n ? n[3 * i + 2] : 0, face = nx * dx + ny * dy + nz * dz;
      if (Math.abs(face) <= 1e-6 || (oneSided && face < 0)) continue;                                 // light along a face does not reach it
      const s = face < 0 ? -LIFT : LIFT, gain = cosine ? dirs[j + 2] * Math.abs(face) : dirs[j + 2];
      const q = tree ? through(tree, p[3 * i] + s * nx, p[3 * i + 1] + s * ny, p[3 * i + 2] + s * nz, dx, dy, dz, season) : 1;
      lit[i] += gain * q; lost[i] += gain * (1 - q);
    }
  }
  return { lit, lost };
}

/** The sun's positions between two times, as `gather` takes them (steps with the sun up, weight 1). */
export function sunSteps(lat, lon, startS, endS, stepS) {
  const out = [];
  for (let t = startS; t < endS; t += stepS) {
    const { elevation, azimuth } = sunPosition(t + stepS / 2, lat, lon);
    if (elevation > 0) out.push(elevation, azimuth, 1);
  }
  return out;
}

/** The whole sky in 9 bands of 36 directions; with cosine weighting an unobstructed level surface gathers 1. */
export function skySteps() {
  const out = [];
  for (let b = 0; b < 9; b++) for (let k = 0; k < 36; k++) out.push(10 * b + 5, 10 * k + 5, (Math.sin((10 * b + 10) * RAD) - Math.sin(10 * b * RAD)) / 18);
  return out;
}

/** One place's calendar (from terrain.js) with the objects: 2 (direct sun) becomes 3 where an object takes all of it and 4
 *  where some comes through. Also `sun`, the hours' worth of steps that arrive. season: time -> 0 with leaves, 1 bare. */
export function calendarBehind(cal, tree, p, n, lat, lon, yearStartS, stepS, season = () => 0) {
  let full = 0;
  const out = cal.slice(), up = n || [0, 1, 0];
  for (let i = 0; i < cal.length; i++) if (cal[i] === 2) {
    const at = yearStartS + (i + 0.5) * stepS, sun = sunPosition(at, lat, lon), d = toward(sun.elevation, sun.azimuth);
    const s = up[0] * d[0] + up[1] * d[1] + up[2] * d[2] < 0 ? -LIFT : LIFT;
    const q = through(tree, p[0] + s * up[0], p[1] + s * up[1], p[2] + s * up[2], ...d, season(at));
    full += q;
    if (q < 1) out[i] = q ? 4 : 3;
  }
  return { cal: out, sun: full };
}
