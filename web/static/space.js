// DL Sun Analysis - a public space picked on the map: the smallest park, plaza, pedestrian area, playground, garden, recreation ground or dog park
// of Overture Maps that holds the point, else the nearest street within 25 m with its pieces of the same name within 300 m. What goes out: the tiles around the point.

import { overture, mercator, unmercator, clip } from "./sources.js";
import { holds } from "./ground.js";
import { readShapes } from "./tiles.js";

const MINOR = /^(footway|path|cycleway|service|track|steps|bridleway)$/;   // pavements and paths: only with a name
const AREAS = /^(park|plaza|pedestrian|playground|garden|recreation_ground|dog_park)$/, NEAR = 25, SAME = 300, SIDE = 20, TALL = 30, MOST = 3000;
const metres = (lat) => 40075016.7 * Math.cos((lat * Math.PI) / 180);       // of one unit of the web map's square, at that latitude

async function shapes(theme, layer, u, v) {                                 // the 3 x 3 tiles around a point, in units of the whole map
  const a = await overture(theme), Z = a.maxZoom, n = 2 ** Z, X = Math.floor(u * n), Y = Math.floor(v * n), out = [];
  for (let x = X - 1; x <= X + 1; x++) for (let y = Y - 1; y <= Y + 1; y++) {
    const bytes = await a.tile(Z, x, y);
    if (bytes) for (const s of readShapes(bytes)[layer] ?? [])                // an area is cut at the tile's edge, a line keeps its points inside
      out.push({ ...s, rings: s.rings.map((r) => (s.type === 3 ? clip(r, 0, 0, 1, 1) : r.filter(([p, q]) => p >= 0 && q >= 0 && p <= 1 && q <= 1)).map(([p, q]) => [(x + p) / n, (y + q) / n])).filter((r) => r.length > 1) });
  }
  return out;
}
const signed = (r) => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2;
function toSegment([x, y], [a, b], [p, q]) {                                 // the nearest point of a segment
  const dx = p - a, dy = q - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
  return [a + t * dx, b + t * dy];
}
const far = (line, at) => Math.min(...line.slice(1).map((q, i) => Math.hypot(...toSegment(at, line[i], q).map((v, k) => v - at[k]))));

/** { name, kind, rings or lines (lat, lon), frame: { lat, lon, width, height } as the map's frame, margin } or null. */
export async function findSpace(lat, lon) {
  const at = mercator(lat, lon), m = metres(lat), latLon = (r) => r.map(([u, v]) => { const p = unmercator(u, v); return [p.lat, p.lon]; });
  const areas = (await shapes("base", "land_use", ...at)).filter((s) => s.type === 3 && AREAS.test(s.values.class));
  const pieces = (s) => areas.filter((x) => x.values.id === s.values.id);
  const hit = areas.filter((s) => holds(s.rings, at)).sort((a, b) => Math.abs(signed(a.rings[0])) - Math.abs(signed(b.rings[0])))[0];
  let space;
  if (hit) space = { name: hit.values["@name"] ?? "", kind: { pedestrian: "pedestrian area", recreation_ground: "recreation ground", dog_park: "dog park" }[hit.values.class] ?? hit.values.class, rings: pieces(hit).map((s) => s.rings.map(latLon)) };
  else {
    const roads = (await shapes("transportation", "segment", ...at)).filter((s) => s.type === 2 && s.values.subtype === "road" && (s.values["@name"] || !MINOR.test(s.values.class)));
    const best = roads.map((s) => ({ s, d: Math.min(...s.rings.map((r) => far(r, at))) * m })).sort((a, b) => a.d - b.d)[0];
    if (!best || best.d > NEAR) return null;
    const name = best.s.values["@name"], same = name ? roads.filter((s) => s.values["@name"] === name && Math.min(...s.rings.map((r) => far(r, at))) * m < SAME) : [best.s];
    space = { name: name ?? "", kind: "street", lines: same.flatMap((s) => s.rings.map(latLon)) };
  }
  const all = (space.rings?.flat(2) ?? space.lines.flat()), lats = all.map((p) => p[0]), lons = all.map((p) => p[1]);
  const [s, n, w, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)], mid = [(s + n) / 2, (w + e) / 2];
  const width = (e - w) * metres(mid[0]) / 360 + (space.lines ? 2 * SIDE : 0), height = (n - s) * 111320 + (space.lines ? 2 * SIDE : 0);
  const low = Math.max(5, 90 - Math.abs(mid[0]) - 23.44), margin = Math.max(60, Math.min(TALL / Math.tan((low * Math.PI) / 180), (MOST - Math.max(width, height)) / 2));
  if (Math.max(width, height) + 2 * margin > MOST + 1e-6 || margin < 0) return { ...space, frame: null, margin: 0 };
  return { ...space, margin, frame: { lat: mid[0], lon: mid[1], width: Math.round(width + 2 * margin), height: Math.round(height + 2 * margin) } };
}

/** The space's cells on the terrain: Uint32Array. local(lat, lon) -> [x, z] metres from the corner; top: the cell's roof (>= 0) or -1. An area keeps its open cells;
 *  a street is what lies open between the houses, at most 20 m to each side of its middle line. */
export function spaceCells(space, { rows, cols, cell }, local, top) {
  const out = [], open = (i) => !(top?.[i] >= 0), centre = (i) => [((i % cols) + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell];
  if (space.rings) {
    const polys = space.rings.map((rings) => rings.map((r) => r.map((p) => local(...p))));
    for (let i = 0; i < rows * cols; i++) if (open(i) && polys.some((rings) => holds(rings, centre(i)))) out.push(i);
  } else {
    const lines = space.lines.map((l) => l.map((p) => local(...p)));
    for (let i = 0; i < rows * cols; i++) {
      if (!open(i)) continue;
      const c = centre(i);
      let best = null, d = Infinity;
      for (const l of lines) for (let k = 1; k < l.length; k++) { const q = toSegment(c, l[k - 1], l[k]), e = Math.hypot(q[0] - c[0], q[1] - c[1]); if (e < d) { d = e; best = q; } }
      if (d > SIDE) continue;
      let free = true;
      for (let t = cell / 2; free && t < d; t += cell / 2) { const x = best[0] + ((c[0] - best[0]) * t) / d, z = best[1] + ((c[1] - best[1]) * t) / d, j = Math.floor(z / cell) * cols + Math.floor(x / cell); free = x < 0 || z < 0 || x >= cols * cell || z >= rows * cell || open(j); }
      if (free) out.push(i);
    }
  }
  return Uint32Array.from(out);
}
