// DL Sun Analysis - open data for a place chosen on the map. Everything is asked for directly from its publisher, by this page, and
// only when the person has drawn a frame and pressed the button, or asked for the mountains around. What goes out is the frame, or the tiles around a place.
//
// Ground and surface: national services where there is one, else the world's elevation tiles. Houses, single trees, water and lawns:
// Overture Maps, read out of its tile archive (tiles.js). Tree crowns and house heights are measured from surface minus ground where a
// surface model exists, and are marked so.

import { readElevation } from "./geotiff.js";
import { fromUTM } from "./utm.js";
import { fromNational } from "./national.js";
import { openTiles, readShapes } from "./tiles.js";
import { greenOf, holds, sums } from "./ground.js";

const ask = async (url) => { const r = await fetch(url, { referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(`${new URL(url).host} answered with ${r.status}`); return r; };
/** Where plants grow, from an open aerial photo of the frame: see greenOf in ground.js. */
export async function getGreen({ z, ncols, nrows, cell, originX, originY, crs }, surface, { url, infrared }, say) {
  say("Asking for an aerial photo, to tell gardens from yards ...");
  const W = ncols * cell, H = nrows * cell, fine = Math.max(0.5, Math.max(W, H) / 2000), cols = Math.round(W / fine), rows = Math.round(H / fine);
  const picture = await createImageBitmap(await (await ask(url(crs, [originX, originY - H, originX + W, originY], cols, rows))).blob()), g = new OffscreenCanvas(cols, rows).getContext("2d");
  g.drawImage(picture, 0, 0);
  const tall = (r, c) => { const i = Math.min(nrows - 1, Math.floor(((r + 0.5) * fine) / cell)) * ncols + Math.min(ncols - 1, Math.floor(((c + 0.5) * fine) / cell)); return surface && surface[i] - z[i] > 1.5; };
  return { cell: fine, cols, in: greenOf(g.getImageData(0, 0, cols, rows).data, cols, rows, fine, infrared, tall) };
}
const utm = (lon) => Math.floor((lon + 180) / 6) + 1;
const wcs = (url, coverage) => async (crs, [w, s, e, n], cols, rows) => readElevation(await (await ask(`${url}?service=WCS&version=1.0.0&request=GetCoverage&coverage=${coverage(crs)}&crs=${crs}&bbox=${w},${s},${e},${n}&width=${cols}&height=${rows}&format=GeoTIFF`)).arrayBuffer());

/** Where the ground comes from: box [west, south, east, north] in degrees, the finest cell, the map system for a place, ground and
 *  surface (crs, bbox, cols, rows) -> { z, ... } or null without a surface, credit. The first that covers the place and answers is used. */
const wms = (url, layer) => (crs, box, w, h) => `${url}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=${layer}&STYLES=&FORMAT=image/png&SRS=${crs}&BBOX=${box}&WIDTH=${w}&HEIGHT=${h}`;
const PLACES = [
  { name: "Tirol", box: [10.08, 46.62, 13.03, 47.79], finest: 0.5, crs: (lon) => (lon < 11.765 ? "EPSG:31254" : "EPSG:31255"), credit: "Datenquelle: Land Tirol - data.tirol.gv.at (CC BY 4.0)",
    ground: wcs("https://gis.tirol.gv.at/arcgis/services/Service_Public/terrain/MapServer/WCSServer", (c) => (c === "EPSG:31254" ? 7 : 9)), photo: { infrared: true, url: wms("https://gis.tirol.gv.at/arcgis/services/Service_Public/orthofoto/MapServer/WMSServer", "Image_Aktuell_CIR") }, surface: wcs("https://gis.tirol.gv.at/arcgis/services/Service_Public/terrain/MapServer/WCSServer", (c) => (c === "EPSG:31254" ? 8 : 10)) },
  { name: "Switzerland", box: [5.95, 45.81, 10.5, 47.82], finest: 0.5, crs: () => "EPSG:2056", credit: "© swisstopo", ground: swiss("ch.swisstopo.swissalti3d"), photo: { url: wms("https://wms.geo.admin.ch/", "ch.swisstopo.swissimage-product") }, surface: swiss("ch.swisstopo.swisssurface3d-raster") },
  { name: "Netherlands", box: [3.3, 50.7, 7.3, 53.6], finest: 0.5, crs: () => "EPSG:28992", credit: "AHN, Rijkswaterstaat (CC0); aerial photo: Beeldmateriaal.nl (CC BY 4.0)", photo: { infrared: true, url: wms("https://service.pdok.nl/hwh/luchtfotocir/wms/v1_0", "Actueel_ortho25IR") }, ground: dutch("dtm_05m"), surface: dutch("dsm_05m") },
  { name: "Norway", box: [4, 57.8, 31.5, 71.4], finest: 1, crs: (lon) => `EPSG:258${lon < 12 ? 32 : lon < 22 ? 33 : 35}`, credit: "© Kartverket (CC BY 4.0)",
    ground: (crs, ...q) => wcs(`https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-${crs.slice(5)}`, (c) => `nhm_dtm_topo_${c.slice(5)}`)(crs, ...q), surface: (crs, ...q) => wcs(`https://wcs.geonorge.no/skwms1/wcs.hoyde-dom-nhm-${crs.slice(5)}`, (c) => `nhm_dom_topo_${c.slice(5)}`)(crs, ...q) },
  { name: "United States", box: [-125, 24.4, -66.9, 49.4], finest: 1, crs: (lon) => `EPSG:${26900 + utm(lon)}`, credit: "Map services and data available from U.S. Geological Survey, National Geospatial Program",
    ground: async (crs, b, cols, rows) => readElevation(await (await ask(`https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=${b}&bboxSR=${crs.slice(5)}&imageSR=${crs.slice(5)}&size=${cols},${rows}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`)).arrayBuffer()), surface: null },
  { name: "the world's elevation tiles, about 10 to 30 m", box: [-180, -85, 180, 85], finest: 1, crs: (lon, lat) => `EPSG:${(lat < 0 ? 32700 : 32600) + utm(lon)}`, credit: "Mapzen Terrain Tiles; the agencies behind them: github.com/tilezen/joerd/blob/master/docs/attribution.md", ground: world, surface: null },
];

function dutch(coverage) {
  return async (crs, [w, s, e, n], cols) => readElevation(await (await ask(`https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${coverage}&subset=x(${w},${e})&subset=y(${s},${n})&scaleFactor=${(0.5 * cols) / (e - w)}&format=image/tiff`)).arrayBuffer());
}
/** swisstopo's files of one square kilometre, the newest of each, put together. */
function swiss(collection) {
  return async (crs, [w, s, e, n], cols, rows) => {
    const cell = (e - w) / cols, [a, b] = [fromNational(crs, w, s), fromNational(crs, e, n)], out = new Float32Array(cols * rows).fill(NaN), newest = new Map();
    const list = await (await ask(`https://data.geo.admin.ch/api/stac/v0.9/collections/${collection}/items?bbox=${[a.lon, a.lat, b.lon, b.lat].map((v) => v.toFixed(5))}&limit=100`)).json();
    for (const f of list.features) { const [, year, square] = /_(\d{4})_(\d{4}-\d{4})/.exec(f.id); if (!(newest.get(square)?.year >= year)) newest.set(square, { year, assets: Object.entries(f.assets) }); }
    for (const [square, { assets }] of newest) {
      const [x, y] = square.split("-").map((v) => 1000 * v);
      if (x >= e || x + 1000 <= w || y >= n || y + 1000 <= s) continue;     // touches the frame only in degrees
      const fit = assets.filter(([k]) => k.endsWith(".tif")).sort((p, q) => Math.abs(p[1]["eo:gsd"] - cell) - Math.abs(q[1]["eo:gsd"] - cell))[0][1];
      const t = readElevation(await (await ask(fit.href)).arrayBuffer());
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = Math.floor((w + (c + 0.5) * cell - t.originX) / t.cell), j = Math.floor((t.originY - n + (r + 0.5) * cell) / t.cell);
        if (i >= 0 && j >= 0 && i < t.ncols && j < t.nrows) out[r * cols + c] = t.z[j * t.ncols + i];
      }
    }
    return { z: out };
  };
}
/** The world's tiles: heights in the colours of pictures, smoothed between their points. place(column, row) -> { lat, lon } of a cell's middle. */
async function tiled(place, cols, rows, Z) {
  const seen = new Map(), N = 256 * 2 ** Z;
  const tile = async (x, y) => {
    const bitmap = await createImageBitmap(await (await ask(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const g = new OffscreenCanvas(256, 256).getContext("2d"); g.drawImage(bitmap, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data;
    return Float32Array.from({ length: 65536 }, (_, i) => d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768);
  };
  const uv = (c, r) => { const p = place(c, r), [u, v] = mercator(p.lat, p.lon); return [u * N - 0.5, v * N - 0.5]; };
  const edge = [0, 0.25, 0.5, 0.75, 1].flatMap((f) => [uv(f * cols, 0), uv(f * cols, rows), uv(0, f * rows), uv(cols, f * rows)]), [x0, y0] = [0, 1].map((k) => Math.floor((Math.min(...edge.map((q) => q[k])) - 1) / 256)), [x1, y1] = [0, 1].map((k) => Math.floor((Math.max(...edge.map((q) => q[k])) + 2) / 256));
  const all = Array.from({ length: (x1 - x0 + 1) * (y1 - y0 + 1) }, (_, i) => [x0 + (i % (x1 - x0 + 1)), y0 + Math.floor(i / (x1 - x0 + 1))]);
  for (let i = 0; i < all.length; i += 16) await Promise.all(all.slice(i, i + 16).map(async ([x, y]) => { seen.set(`${x},${y}`, await tile(x, y).catch(async () => { await new Promise((r) => setTimeout(r, 1500)); return tile(x, y); })); }));   // 16 at a time; once more after a pause
  const at = (x, y) => seen.get(`${x >> 8},${y >> 8}`)?.[(y & 255) * 256 + (x & 255)] ?? NaN, z = new Float32Array(cols * rows), PART = 32;
  for (let r = 0; r < rows; r++) for (let from = 0; from < cols; from += PART) {   // over a short piece of a line the map bends so little that its ends are enough
    const [a, b] = uv(from, r), [c, d] = uv(from + PART, r);
    for (let i = from; i < Math.min(cols, from + PART); i++) { const f = (i - from) / PART, x = a + f * (c - a), y = b + f * (d - b), X = Math.floor(x), Y = Math.floor(y), p = x - X, q = y - Y; z[r * cols + i] = (1 - q) * ((1 - p) * at(X, Y) + p * at(X + 1, Y)) + q * ((1 - p) * at(X, Y + 1) + p * at(X + 1, Y + 1)); }
  }
  return z;
}
async function world(crs, [w, , , n], cols, rows, cell) {
  const place = toLatLon(crs);
  return { z: await tiled((c, r) => place(w + (c + 0.5) * cell, n - (r + 0.5) * cell), cols, rows, 14) };
}
/** The land around a place out to 100 km, for far.js: squares of growing cells, each twice as coarse as the last. turn: the map's top
 *  against true north. Cells of 6.5 to 208 m; the last two squares reach 40 and 100 km. Each is read from the coarsest tiles that are still finer. */
export async function getAround(lat, lon, turn) {
  const RAD = Math.PI / 180, R = 6371000, la = lat * RAD, e2 = 0.00669438, k = 1 - e2 * Math.sin(la) ** 2, N = 6378137 / Math.sqrt(k), M = (N * (1 - e2)) / k;   // the earth's two radii here
  const levels = [0, 1, 2, 3, 4, 5].map((k) => { const cell = 6.5 * 2 ** k, Z = Math.min(14, Math.ceil(Math.log2((40075017 * Math.cos(la)) / 256 / cell))); return { Z, cell, n: k < 4 ? 512 : 2 * Math.ceil((k < 5 ? 40000 : 100000) / cell) }; });
  return Promise.all(levels.map(async ({ Z, cell, n }) => {
    const z = await tiled((c, r) => {                                       // a distance and a direction from the middle, over the round earth
      const x = (c + 0.5 - n / 2) * cell, y = (n / 2 - r - 0.5) * cell, d = Math.hypot(x, y) / R, a = Math.atan2(x, y) + turn * RAD, s = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(a));
      return { lat: lat + ((s - la) * R) / M / RAD, lon: lon + (Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(s)) * R) / N / RAD };
    }, n, n, Z);
    return { z: z.map((v) => (v > 0 ? v : 0)), n, cell };                   // the sea's ground is of no use
  }));
}

/** Degrees -> the web map's square, 0 to 1 from the west and from the north. */
export const mercator = (lat, lon) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2];
export const unmercator = (u, v) => ({ lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI, lon: 360 * u - 180 });

/** Map coordinates -> { lat, lon } for any system used here. */
export function toLatLon(crs) {
  const c = +crs.slice(5), zone = c > 32700 ? c - 32700 : c > 32600 ? c - 32600 : c > 26900 && c < 26930 ? c - 26900 : c > 25800 && c < 25840 ? c - 25800 : 0;
  return zone ? (x, y) => fromUTM(x, y, zone, c > 32700) : (x, y) => fromNational(crs, x, y);
}
/** The way back, for places near (x0, y0): found by steps, so that no system needs a second formula. */
export function toMap(crs, x0, y0) {
  const back = toLatLon(crs);
  return (lat, lon) => {
    let x = x0, y = y0;
    for (let i = 0; i < 8; i++) {
      const p = back(x, y), e = back(x + 10, y), n = back(x, y + 10), a = (e.lon - p.lon) / 10, b = (n.lon - p.lon) / 10, c = (e.lat - p.lat) / 10, d = (n.lat - p.lat) / 10, k = a * d - b * c, u = lon - p.lon, v = lat - p.lat;
      const dx = (d * u - b * v) / k, dy = (a * v - c * u) / k;
      x += dx; y += dy;
      if (Math.abs(dx) + Math.abs(dy) < 1e-3) break;
    }
    return [x, y];
  };
}
/** A first guess for toMap: the middle of each system's country or zone. */
const GUESS = (crs, lat) => ({ "EPSG:31254": [80000, 235000], "EPSG:31255": [-70000, 230000], "EPSG:2056": [2650000, 1200000], "EPSG:28992": [155000, 463000] }[crs] ?? [500000, lat < 0 ? 1e7 + lat * 111000 : lat * 111000]);

/** The ground of a frame { lat, lon (its middle), width, height (metres) }: { dem: as readElevation gives it, surface: Float32Array or null,
 *  source, credit }. say(text) tells what is going on. */
export async function getGround({ lat, lon, width, height }, say) {
  const missed = [];
  for (const p of PLACES) {
    const [w, s, e, n] = p.box;
    if (lon < w || lon > e || lat < s || lat > n) continue;
    say(`Asking for the ground: ${p.name} ...`);
    try {
      const crs = p.crs(lon, lat), [mx, my] = toMap(crs, ...GUESS(crs, lat))(lat, lon), cell = [0.5, 1, 2, 5].find((c) => c >= p.finest && (width * height) / c / c <= 2.3e6) ?? 5;
      const cols = Math.round(width / cell), rows = Math.round(height / cell), west = Math.round(mx - width / 2), north = Math.round(my + height / 2), box = [west, north - rows * cell, west + cols * cell, north];
      const take = async (get) => { const t = await get(crs, box, cols, rows, cell); if (t.z.length !== cols * rows) throw new Error(`it sent ${t.ncols} x ${t.nrows} cells, not ${cols} x ${rows}`); return Float32Array.from(t.z, (v) => (v < -500 || v > 9000 ? NaN : v)); };
      const z = await take(p.ground), known = z.reduce((c, v) => c + (v === v && v !== 0), 0);   // outside its country a service sends zeros
      if (known < 0.05 * z.length) throw new Error("it has no heights here");
      let surface = null;
      if (p.surface) { say(`Asking for the surface with trees and roofs: ${p.name} ...`); try { surface = await take(p.surface); } catch (err) { missed.push(`surface of ${p.name}: ${err.message}`); } }
      return { dem: { z: filled(z, cols, rows), nrows: rows, ncols: cols, cell, originX: west, originY: north, crs }, surface, photo: p.photo, source: p.name, credit: p.credit, missed };
    } catch (err) { missed.push(`${p.name}: ${err.message}`); }
  }
  throw new Error(missed.join("; ") || "no source covers this place");
}
/** Holes (water, houses cut out of the ground) take the mean of what lies around them, ring after ring. */
function filled(z, cols, rows) {
  let open = [];
  for (let i = 0; i < z.length; i++) if (z[i] !== z[i]) open.push(i);
  while (open.length) {
    const found = [], still = [];
    for (const i of open) {
      const r = Math.floor(i / cols), c = i % cols; let sum = 0, n = 0;
      for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (r + a >= 0 && r + a < rows && c + b >= 0 && c + b < cols) { const v = z[(r + a) * cols + c + b]; if (v === v) { sum += v; n++; } }
      if (n) found.push([i, sum / n]); else still.push(i);
    }
    if (!found.length) break;
    for (const [i, v] of found) z[i] = v;
    open = still;
  }
  return z;
}

const BUCKET = "https://overturemaps-extras-us-west-2.s3.amazonaws.com/", archives = {};
let release = null;
/** One of Overture's tile archives (buildings, base, transportation), of its newest release. */
export async function overture(theme) {
  release ??= [...(await (await ask(`${BUCKET}?list-type=2&prefix=tiles/&delimiter=/`)).text()).matchAll(/<Prefix>tiles\/(\d[^/<]+)\//g)].map((m) => m[1]).sort().at(-1);
  return (archives[theme] ??= openTiles(`${BUCKET}tiles/${release}/${theme}.pmtiles`));
}
// The ground's kind by the surface the map tells. Overture keeps asphalt under "paved": a paved street counts as asphalt.
const SURFACE = { paved: "asphalt", asphalt: "asphalt", paving_stones: "paving", concrete: "paving", sett: "cobbles", cobblestone: "cobbles", gravel: "soil", dirt: "soil", unpaved: "soil", ground: "soil", wood: "wood", artificial_turf: "turf", grass: "grass" };
// Usual widths in metres where the map tells none (assumed), kerb to kerb for streets
const WIDE = { motorway: 20, trunk: 14, primary: 12, secondary: 10, tertiary: 8, residential: 6, unclassified: 6, living_street: 5.5, service: 4, pedestrian: 5, track: 3, cycleway: 2.5, footway: 2, steps: 2, path: 1.5, bridleway: 1.5 };
/** The value that holds for the longest stretch of a street: rules as the map gives them, [{ value, between: [from, to] }]. */
const mostly = (rules) => { try { const r = JSON.parse(rules), long = ({ between: b }) => (b ? b[1] - b[0] : 1); return r.length ? r.reduce((a, b) => (long(b) > long(a) ? b : a)).value : undefined; } catch { return undefined; } };
const under = (v) => { try { return JSON.parse(v.level_rules ?? "[]").some((r) => r.value < 0) || /is_tunnel/.test(v.road_flags ?? ""); } catch { return false; } };

/** Houses, trees, water and lawns of a terrain from Overture: { houses: [{ id, rings in metres east and south of the corner, height or 0, floors or 0 }],
 *  trees: [[x, z]], areas: [{ kind, rings }], streets: [{ kind, width, line }], dense: where houses stand densely, release }. */
export async function getThings({ ncols, nrows, cell, originX, originY, crs }, say) {
  say("Asking Overture Maps for houses and trees ...");
  const W = ncols * cell, H = nrows * cell, back = toLatLon(crs), map = toMap(crs, originX + W / 2, originY - H / 2), inside = ([x, z]) => x > 0 && z > 0 && x < W && z < H;
  const ends = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, z]) => { const p = back(originX + x, originY - z); return mercator(p.lat, p.lon); });
  const out = { houses: new Map(), trees: [], areas: [], streets: [], release };
  for (const theme of ["buildings", "base", "transportation"]) {
    const archive = await overture(theme), Z = archive.maxZoom, n = 2 ** Z, [x0, x1, y0, y1] = [0, 1].flatMap((k) => [Math.floor(Math.min(...ends.map((q) => q[k])) * n), Math.floor(Math.max(...ends.map((q) => q[k])) * n)]);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const bytes = await archive.tile(Z, x, y);
      if (!bytes) continue;
      const s = readShapes(bytes), local = ([u, v]) => { const p = unmercator((x + u) / n, (y + v) / n), [e, f] = map(p.lat, p.lon); return [e - originX, originY - f]; };
      for (const b of s.building ?? []) {
        if (b.type !== 3 || b.values.is_underground) continue;
        for (const rings of areasOf(b.rings)) {                             // a house on the edge of two tiles comes in two pieces that fit
          const cut = rings.map((r) => clip(r, 0, 0, 1, 1).map(local)).filter((r) => r.length > 2);
          if (!cut.length || !cut[0].some(inside)) continue;
          const id = b.values.id ?? `${x}-${y}-${out.houses.size}`, h = out.houses.get(id) ?? { id, pieces: [], height: b.values.height ?? 0, guess: /Microsoft/.test(b.values.sources), floors: b.values.num_floors ?? 0 };
          h.pieces.push(cut); out.houses.set(id, h);
        }
      }
      for (const t of s.segment ?? []) {
        const v = t.values;
        if (t.type !== 2 || v.subtype !== "road" || under(v)) continue;
        const kind = SURFACE[mostly(v.road_surface)] ?? (/^(path|track|bridleway)$/.test(v.class) ? "soil" : "asphalt");
        const width = +mostly(v.width_rules) || WIDE[v.class] || 5;
        for (const r of t.rings) { const line = r.map(local), [x, z] = [0, 1].map((k) => line.map((q) => q[k])); if (Math.max(...x) > -width && Math.min(...x) < W + width && Math.max(...z) > -width && Math.min(...z) < H + width) out.streets.push({ kind, width, line }); }
      }
      for (const t of s.land ?? []) if (t.type === 1 && t.values.subtype === "tree") for (const r of t.rings) for (const q of r) if (q[0] >= 0 && q[1] >= 0 && q[0] < 1 && q[1] < 1) { const p = local(q); if (inside(p)) out.trees.push(p); }
      for (const a of [...(s.land_use ?? []), ...(s.water ?? []), ...(s.infrastructure ?? []).filter((i) => i.values.class === "parking")]) {
        const { subtype, class: c } = a.values, kind = (s.water ?? []).includes(a) ? (a.type === 3 ? "water" : null) : /^(grass|meadow|park|pitch|cemetery|garden|recreation_ground|golf_course|grassland)$/.test(c) ? "grass" : /^(plaza|pedestrian)$/.test(c) ? SURFACE[a.values.surface] ?? "paving" : c === "parking" ? SURFACE[a.values.surface] ?? "asphalt" : subtype === "agriculture" ? "soil" : null;
        if (!kind || a.type !== 3) continue;
        for (const rings of areasOf(a.rings)) { const cut = rings.map((r) => clip(clip(r, 0, 0, 1, 1).map(local), 0, 0, W, H)).filter((r) => r.length > 2); if (cut.length && size(cut[0]) > 25) out.areas.push({ kind, rings: cut }); }
      }
    }
  }
  const rank = ["soil", "grass", "turf", "asphalt", "wood", "cobbles", "paving", "water"];                        // what lies over what, where they overlap
  out.areas.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind) || size(b.rings[0]) - size(a.rings[0]));
  out.streets.sort((a, b) => a.width - b.width);                            // where they cross, the wide one shows
  out.houses = [...out.houses.values()];
  out.dense = dense([...out.houses.flatMap((h) => h.pieces), ...out.areas.filter((a) => /^(asphalt|cobbles|paving)$/.test(a.kind)).map((a) => a.rings)], W, H);
  return out;
}
/** Where houses and paved squares take at least 30 % of the land within 40 m, in cells of 5 m: { cell, cols, in: Uint8Array }. Unnamed ground there is taken as sealed. */
function dense(outlines, W, H) {
  const cell = 5, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell), built = new Uint8Array(cols * rows);
  for (const rings of outlines) {
    const [x, z] = [0, 1].map((k) => rings[0].map((q) => q[k]));
    for (let r = Math.max(0, Math.floor(Math.min(...z) / cell)); r < rows && r * cell < Math.max(...z); r++) for (let c = Math.max(0, Math.floor(Math.min(...x) / cell)); c < cols && c * cell < Math.max(...x); c++) if (holds(rings, [(c + 0.5) * cell, (r + 0.5) * cell])) built[r * cols + c] = 1;
  }
  const near = sums(built, cols, rows);
  return { cell, cols, in: built.map((_, i) => { const [sum, n] = near(i, 8); return sum >= 0.3 * n; }) };
}
const signed = (r) => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2;
export const size = (r) => Math.abs(signed(r));
/** A tile's rings -> areas, each an outline and its holes: an outline runs one way round, holes the other. */
function areasOf(rings) {
  const out = [];
  for (const r of rings) if (signed(r) > 0 || !out.length) out.push([r]); else out.at(-1).push(r);
  return out;
}
/** What is left of a ring inside a box (Sutherland and Hodgman). */
export function clip(ring, x0, y0, x1, y1) {
  for (const [k, at, keep] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [];
    ring.forEach((p, i) => {
      const q = ring.at(i - 1), a = keep * (q[k] - at) >= 0, b = keep * (p[k] - at) >= 0;
      if (a !== b) { const f = (at - q[k]) / (p[k] - q[k]); out.push([q[0] + f * (p[0] - q[0]), q[1] + f * (p[1] - q[1])]); }
      if (b) out.push(p);
    });
    ring = out;
  }
  return ring;
}
