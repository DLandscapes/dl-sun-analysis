// DL Sun Analysis - the page. The method is in ../../core/js (checked against the shared vectors); this file only
// loads a terrain, asks the core, and draws: the ground above, the chosen place's year below. The year band is also
// the time control. Nothing is uploaded: the terrain is read in this page.

import { grid, sunPosition } from "../../core/js/sun.js";
import { calendar } from "../../core/js/terrain.js";
import { liftOf, skyline } from "../../core/js/far.js";
import { buildTree, meet, split, horizonAt, gather, sunSteps, skySteps, calendarBehind, faces as normals, slopes } from "../../core/js/objects.js";
import { cloudShares, energySteps, level, most } from "../../core/js/energy.js";
import { readElevation } from "./geotiff.js";
import { readMesh } from "./meshfile.js";
import { writeGLB } from "./glb.js";
import { createMap } from "./mapframe.js";
import { getAround, getGreen, getGround, getThings, toLatLon, toMap } from "./sources.js";
import { findSpace, spaceCells } from "./space.js";
import { layGround } from "./ground.js";
import { build } from "./build.js";
import { toGeoJSON, fromGeoJSON } from "./areas.js";
import { feelAll } from "./feelers.js";
import { createCaster } from "../../core/js/caster.js";
import { drawAround } from "./around.js";
import { clockAt } from "../../core/js/clock.js";
import { createPool } from "./pool.js";
import { sunlight, winds, everyFifthDay } from "./weather.js";
import { windBox, blow, law, SIT } from "../../core/js/wind.js";
import { hourOfSun, moments } from "../../core/js/comfort.js";
import { monthWind, usualWind, calmSun, allSun } from "../../core/js/shelter.js";
import { zoneFromEPSG, fromUTM } from "./utm.js";
import { fromNational, americanZone } from "./national.js";
import { create3D } from "./view3d.js";

const N_DIR = 72, STEP = 600, MAX_CELLS = 4e6, MAX_TRIS = 6e5, MAX_FACES = 4e5;
const WHITE = [255, 255, 255];
const DARK = 51, TWILIGHT = 6;                 // night = 80 % black over the relief; twilight in degrees below the horizon
// The share of direct sun that a crown lets through, [with leaves, bare]. Measured under single street trees in Gothenburg:
// 1.3 to 5.3 % with leaves, 40.2 to 51.9 % without (Konarska et al. 2014, abstract); here 3 % and the middle of the second.
const PASS = { solid: [0, 0], leafy: [0.03, 0.46], evergreen: [0.03, 0.03] };
const $ = (id) => document.getElementById(id);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// The scale of the two sun maps, from no sun to all of it (chosen out of four, 2026-12-13): a colour for every
// whole percent. It starts at the night's own tone (DARK), so nothing on the map is darker than night.
const STOPS = ["#333333", "#27308f", "#8b2a9b", "#e0433a", "#f59a23", "#fff27a"].map(rgb);
const ramp = (stops) => Array.from({ length: 101 }, (_, p) => {
  const f = (p / 100) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return stops[i].map((v, k) => v + (f - i) * (stops[i + 1][k] - v));
});
// shadow, in the year band and in "Shadow now", in the scale's own colours: behind the terrain, behind an object, through a crown
const [BEHIND, BLOCKED, THROUGH] = [STOPS[1], STOPS[2], STOPS[4]];
const LUT = ramp(STOPS), AIRY = ramp(["#ffffff", "#b9e0d6", "#4fa79f", "#0f5c63", "#062f3a"].map(rgb));   // AIRY: the wind, still to strong
// the felt temperature's classes (UTCI): [from, name]; the colours run from class to class over -27 to 46 degrees
const CLASSES = [[-Infinity, "extreme cold stress"], [-40, "very strong cold stress"], [-27, "strong cold stress"], [-13, "moderate cold stress"], [0, "slight cold stress"], [9, "no heat or cold stress"],
                 [26, "moderate heat stress"], [32, "strong heat stress"], [38, "very strong heat stress"], [46, "extreme heat stress"]];
const classOf = (v) => CLASSES.findLastIndex(([from]) => v >= from), COLD = -27, HOT = 46;
const WARM = (() => {
  const at = [[-27, "#16245c"], [-13, "#3b6db3"], [0, "#93c1e2"], [9, "#dcefe4"], [17, "#a9d6a0"], [26, "#f7e58a"], [32, "#f2a23e"], [38, "#d6472c"], [46, "#701021"]].map(([t, c]) => [t, rgb(c)]);
  return Array.from({ length: 101 }, (_, p) => {
    const t = COLD + (p / 100) * (HOT - COLD), i = Math.min(at.length - 2, at.findLastIndex(([from]) => t >= from)), [[a, x], [b, y]] = [at[i], at[i + 1]];
    return x.map((v, k) => v + ((t - a) / (b - a)) * (y[k] - v));
  });
})();
// the kinds of ground: name, colour on the map, words that name it in a file
const KINDS = { grass: ["grass", "#b7cf9a", /grass|lawn|rasen|wiese/i], planting: ["low planting", "#7fa66a", /planting|groundcover|perennial/i], soil: ["bare soil", "#b59a78", /soil|erde/i], bark: ["bark mulch", "#8c6142", /bark|mulch/i],
                wood: ["wood deck", "#cda36f", /deck|boardwalk/i], sand: ["light sand", "#eedfb2", /sand(?!stone)/i], gravel: ["white gravel", "#e9e6df", /gravel|kies/i], paving: ["light paving", "#cfc9bd", /paving|pavers|sandstone/i],
                brick: ["red brick", "#b8664e", /brick|klinker/i], dark: ["dark grey paving", "#86868a", /basalt|granite/i], cobbles: ["cobbles", "#a39d94", /cobble|pflaster/i], asphalt: ["asphalt", "#55565a", /asphalt|tarmac/i],
                turf: ["artificial turf", "#4f9a55", /artificial|turf/i], water: ["water", "#8fbcd6", /water|wasser|pond/i], snow: ["snow", "#ffffff", /snow|schnee/i] };
const kindOptions = (chosen, value = (k) => k) => Object.entries(KINDS).map(([k, [name]]) => new Option(name, value(k), false, k === chosen));
const GUSTY = 1.5, UNKNOWN = [235, 235, 235];                               // the wind scale's right end: half as fast again as open ground

const S = { areas: [], kept: {}, terrain: null, H: null, sky: null, shade: null, mode: "now", unit: "hours", spot: null, objects: [], chosen: null, scene: null, got: null, t: 0, year: new Date().getUTCFullYear(),
            cal: null, view: { x: 0, y: 0, k: 1 } };
const lat = () => +$("lat").value, lon = () => +$("lon").value, tz = () => +$("tz").value;
const yearStart = () => Date.UTC(S.year, 0, 1) / 1000 - tz() * 3600;      // the local year's first midnight
const status = (text, warn = false) => {
  $("status").textContent = text; $("status").classList.toggle("warn", warn);
  if (warn) { $("p-terrain").open = true; foldMenu(false); }                // a warning is never left in a closed panel
};

// ---------------------------------------------------------------- loading
async function load(buf, name, position) {
  let dem;
  try { dem = readElevation(buf, { name }); } catch (e) { return status(`This file could not be read as a terrain: ${e.message}`, true); }
  return openTerrain(dem, name, position);
}
const setClock = () => { $("tz").value = clockAt(lat(), lon()); };
/** dem: as readElevation gives it, with `credit` for data that was fetched. Objects stay and are placed anew. */
async function openTerrain(dem, name, position) {
  if (!(dem.cell > 0)) return status("The file gives no cell size in metres.", true);
  const many = dem.nrows * dem.ncols, by = Math.ceil(Math.sqrt(many / MAX_CELLS));
  if (by > 1) dem = thinned(dem, by);
  const n = dem.nrows * dem.ncols;
  let low = Infinity, high = -Infinity;
  for (const v of dem.z) if (v === v) { if (v < low) low = v; if (v > high) high = v; }
  const z = Float32Array.from(dem.z, (v) => (v === v ? v : low));          // empty cells stand at the lowest height
  S.shade = null;                                                           // nothing is drawn until the horizon is there
  S.terrain = { z, rows: dem.nrows, cols: dem.ncols, cell: dem.cell, originX: dem.originX, originY: dem.originY, name, crs: position ? null : dem.crs, credit: dem.credit };   // a position given by hand: the file's own tag is wrong
  const zone = zoneFromEPSG(dem.crs) ?? americanZone(dem.crs), middle = [dem.originX + dem.ncols * dem.cell / 2, dem.originY - dem.nrows * dem.cell / 2];
  const p = zone ? fromUTM(...middle, zone.zone, zone.south) : fromNational(dem.crs, ...middle);
  let where = "";
  grid.turn = 0;
  if (p && !position) {                                                     // the map's top against true north: where 100 m up the map lead
    const north = toLatLon(dem.crs.trim().toUpperCase())(middle[0], middle[1] + 100);
    grid.turn = (Math.atan2((north.lon - p.lon) * Math.cos((p.lat * Math.PI) / 180), north.lat - p.lat) * 180) / Math.PI;
  }
  if (position) { $("lat").value = position[0]; $("lon").value = position[1]; }
  else if (p) {
    $("lat").value = p.lat.toFixed(4); $("lon").value = p.lon.toFixed(4);
  } else where = " Its position could not be read from the file: check latitude and longitude.";
  if (p || position) setClock();
  $("demInfo").textContent = `${name}: ${dem.ncols} x ${dem.nrows} cells of ${dem.cell} m, heights ${low.toFixed(1)} to ${high.toFixed(1)} m.` + (by > 1 ? ` The file has ${(many / 1e6).toFixed(0)} million cells; ${by} x ${by} of them were averaged into one to keep within 4 million.` : "") + (Math.abs(grid.turn) > 0.05 ? ` True north lies ${Math.abs(grid.turn).toFixed(1)}\u00b0 ${grid.turn > 0 ? "left" : "right"} of the map's top; the sun counts with it.` : "") + (dem.credit ? ` ${dem.credit}` : "");
  $("b-terrain").textContent = name;
  status("Working out the horizon of every cell ...");
  await new Promise((r) => setTimeout(r, 30));                              // let the line above appear first
  const t0 = performance.now();
  S.normals = slopes(S.terrain);
  caster ??= createCaster(N_DIR) ?? createPool(N_DIR);
  const sky = await caster.terrain(S.terrain, S.normals);
  setAround();
  if (!S.terrain.far) $("useFar").checked = false;                          // another place: asked for anew only when the person wants it
  S.shade = relief(S.terrain, sky); S.high = S.terrain.z.reduce((s, v) => s + v, 0) / n;   // the air is thinner over high ground
  S.v3?.setTerrain(S.terrain);
  S.spot = { ...onGround(defaultPlace(z, sky, low)), first: true };
  status(`Horizon ready in ${((performance.now() - t0) / 1000).toFixed(1)} s.${where}`, !!where);
  fit();
  S.drawing = null; keptAreas();
  for (const o of S.objects) locate(o);
  objectsChanged();
}

/** The land far around counts if it is wanted and here: it is kept for the place it was fetched for. */
const farKey = () => [lat(), lon(), grid.turn].join("|");
function setAround() {
  queueMicrotask(layers);
  S.terrain.far = $("useFar").checked && S.far?.key === farKey() ? { levels: S.far.levels, lift: liftOf(S.terrain, S.far.levels) } : null;
  S.got = S.working = S.felt = S.feeling = S.openSky = null; S.asked = ""; S.sent = undefined;
  $("farNote").textContent = S.terrain.far ? "Mountains out to 100 km count. Heights: Mapzen Terrain Tiles; the agencies behind them: github.com/tilezen/joerd/blob/master/docs/attribution.md" : "The heights come from the world's elevation tiles (Amazon); what goes out is which tiles, so about where the place is.";
}
/** The map of the land around, with the skyline of the chosen place; in orange where the sun goes behind it in the year. */
function showAround(ridge) {
  $("around").hidden = !S.terrain.far;
  if (!S.terrain.far) return;
  const low = new Float64Array(360).fill(Infinity);                         // the sun's lowest angle in each direction, every fifth day
  for (let d = 0; d < 365; d += 5) { const dirs = sunSteps(lat(), lon(), yearStart() + d * 86400, yearStart() + (d + 1) * 86400, 300); for (let i = 0; i < dirs.length; i += 3) { const k = Math.floor((((dirs[i + 1] % 360) + 360) % 360)); low[k] = Math.min(low[k], dirs[i]); } }
  const n = drawAround($("aroundMap"), S.terrain, ridge, low);
  $("aroundNote").textContent = `Orange: the mountains the sun goes behind at some time of the year, in ${n} of 360 directions.`;
}
async function askAround() {                                                // when the person wants them, or moves the place after that
  if ($("useFar").checked && S.far?.key !== farKey()) {
    const key = farKey();
    $("farNote").textContent = "Asking for the mountains around ...";
    try {
      const levels = await getAround(lat(), lon(), grid.turn);
      if (key !== farKey()) return;                                         // the place changed meanwhile and is asked for itself
      S.far = { key, levels };
    } catch (e) { $("useFar").checked = false; setAround(); $("farNote").textContent = `The mountains around could not be fetched: ${e.message}.`; return placeChanged(); }
  }
  setAround(); placeChanged();
}

function thinned(dem, by) {                                                 // each new cell = the mean of by x by cells that have a height
  const nrows = Math.floor(dem.nrows / by), ncols = Math.floor(dem.ncols / by), z = new Float32Array(nrows * ncols);
  for (let r = 0; r < nrows; r++) for (let c = 0; c < ncols; c++) {
    let sum = 0, count = 0;
    for (let a = 0; a < by; a++) for (let b = 0; b < by; b++) { const v = dem.z[(r * by + a) * dem.ncols + c * by + b]; if (v === v) { sum += v; count++; } }
    z[r * ncols + c] = count ? sum / count : NaN;
  }
  return { ...dem, z, nrows, ncols, cell: dem.cell * by };
}

function onGround(cell) {                                                   // a place on the ground: the middle of a cell
  const { z, cols, cell: m } = S.terrain;
  return { cell, n: null, p: [((cell % cols) + 0.5) * m, z[cell], (Math.floor(cell / cols) + 0.5) * m] };
}
function cellAt(x, z) {                                                     // metres east and south -> cell, or -1 outside
  const { rows, cols, cell } = S.terrain, c = Math.floor(x / cell), r = Math.floor(z / cell);
  return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
}

function defaultPlace(z, sky, low) {                                        // a place with little sky: 15th percentile on land
  const land = [];
  for (let i = 0; i < z.length; i++) if (z[i] > low + 2) land.push(i);
  if (!land.length) return z.length >> 1;
  land.sort((a, b) => sky[a] - sky[b]);
  return land[Math.floor(land.length * 0.15)];
}

function relight(facing) {                                                  // facing = cosine of the angle to the light
  const hs = Math.max(0, facing), flat = Math.SQRT1_2;
  return hs > flat ? (0.18 * (hs - flat)) / (1 - flat) : (-0.12 * (flat - hs)) / flat;
}
function relief({ z, rows, cols, cell }, sky) {
  // Ambient occlusion from the share of sky each cell sees (up to 30 % darker, gamma 1.2), then light from the
  // north-west, 45 degrees up: up to 18 % lighter towards it, up to 12 % darker away from it.
  const out = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    const dx = (z[r * cols + Math.min(c + 1, cols - 1)] - z[r * cols + Math.max(c - 1, 0)]) / (2 * cell);
    const dy = (z[Math.max(r - 1, 0) * cols + c] - z[Math.min(r + 1, rows - 1) * cols + c]) / (2 * cell);
    const light = relight((0.5 * dx - 0.5 * dy + Math.SQRT1_2) / Math.hypot(dx, dy, 1));
    const ao = 1 - 0.30 * Math.pow(Math.min(1, Math.max(0, (1 - sky[i]) / 0.5)), 1 / 1.2);
    out[i] = Math.min(1, ao * (1 + light));
  }
  return out;
}

// ---------------------------------------------------------------- the ground
function fit() {
  const c = $("map"), { rows, cols } = S.terrain, left = menuRoom();
  const w = c.clientWidth - left - 24, h = c.clientHeight - 24, k = Math.min(w / cols, h / rows);
  S.fitK = k; S.fitted = true;
  S.view = { k, x: left + 12 + (w - cols * k) / 2, y: 12 + (h - rows * k) / 2 };
}

function drawMap() {
  if (!S.terrain) return;
  const { rows, cols } = S.terrain, n = rows * cols, img = new ImageData(cols, rows), d = img.data;
  const sun = sunPosition(S.t, lat(), lon()), scene = active(), got = ["wind", "feel", "ground"].includes(S.mode) ? null : rays();   // got: null until the first answer
  let ground, face;                                                         // a cell's, a face's colour before the relief
  if (S.mode === "now") {
    // night is an 80 % black layer over the relief; from 6 degrees below the horizon it fades into the day's colours
    const day = Math.min(1, Math.max(0, (sun.elevation + TWILIGHT) / TWILIGHT)), up = sun.elevation > 0;
    const [sunny, blocked, behind] = [WHITE, BLOCKED, BEHIND].map((c) => c.map((v) => DARK + day * (v - DARK)));
    const part = (q) => (q === 0 ? sunny : sunny.map((v, k) => v + q * (blocked[k] - v)));   // q = the share an object takes
    const shown = (lit, lost) => (up && lit + lost ? part(lost / (lit + lost)) : behind);   // neither: the terrain is in the way
    ground = (i) => shown(got.gain[i], got.ground[i]);
    face = (i) => shown(got.lit[i], got.lost[i]);
  } else if (S.mode === "sky") {                                            // with objects from no sky at all: a wall sees half at most
    const from = scene ? 0 : 0.5, grey = (v) => { const g = 255 * Math.min(1, Math.max(0, (v - from) / (1 - from))); return [g, g, g]; };
    ground = (i) => grey(got.gain[i]);
    face = (i) => grey(got.lit[i]);
  } else if (energy()) {                                                    // from nothing to what a surface turned the best way gets
    const scale = (v) => LUT[got.top ? Math.min(100, Math.round((100 * v) / got.top)) : 0];
    ground = (i) => scale(got.gain[i]);
    face = (i) => scale(got.lit[i]);
  } else if (S.mode === "ground") {
    const { kinds, of } = groundKinds(), colours = kinds.map((k) => rgb(KINDS[k][1]));
    ground = (i) => colours[of[i]];
    face = () => UNKNOWN;
  } else if (airy()) {                                                      // the wind is told for the ground only
    const map = airMap(got), { lut = S.mode === "wind" ? AIRY : LUT, low = 0 } = map ?? {};
    ground = (i) => (map && map.v[i] === map.v[i] ? lut[Math.min(100, Math.max(0, Math.round((100 * (map.v[i] - low)) / (map.top - low))))] : UNKNOWN);
    face = () => UNKNOWN;
  } else {
    const scale = (v) => LUT[got.up ? Math.min(100, Math.round((100 * v) / got.up)) : 0];   // the sun does not rise: the night's tone
    ground = (i) => scale(got.gain[i]);
    face = (i) => scale(got.lit[i]);
  }
  if (!got && !airy() && S.mode !== "ground") ground = face = () => UNKNOWN;
  const paint = new Uint8Array(scene ? scene.shade.length * 9 : 0), flat = S.mode === "sky";   // the faces: 3 corners of 3 bytes
  if (scene) for (let i = 0; i < scene.shade.length; i++) {
    const c = face(i), s = flat ? 1 : scene.shade[i];
    for (let k = 0; k < 9; k++) paint[9 * i + k] = c[k % 3] * s;
  }
  const top = scene && !S.three ? scene.top : null;                         // in the plan an object hides the ground under it
  for (let i = 0; i < n; i++) {
    if (top && top[i] >= 0) { const o = 9 * top[i]; d[4 * i] = paint[o]; d[4 * i + 1] = paint[o + 1]; d[4 * i + 2] = paint[o + 2]; } else {
      const c = ground(i), s = flat ? 1 : S.shade[i];
      d[4 * i] = c[0] * s; d[4 * i + 1] = c[1] * s; d[4 * i + 2] = c[2] * s;
    }
    d[4 * i + 3] = 255;
  }
  const off = new OffscreenCanvas(cols, rows);
  off.getContext("2d").putImageData(img, 0, 0);
  if (S.three) return S.v3.draw(off, S.spot.p, sun, paint);                 // the same picture, draped on the terrain
  S.picture = off;
  showMap();
}

/** The plan as it was last worked out, at the present zoom, with the lines on it. */
function showMap() {
  if (!S.terrain || S.three || !S.picture) return;
  const { rows, cols } = S.terrain, off = S.picture, scene = active(), sun = sunPosition(S.t, lat(), lon());
  const c = $("map"), dpr = devicePixelRatio || 1;
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = S.view.k < 1;
  g.drawImage(off, S.view.x, S.view.y, cols * S.view.k, rows * S.view.k);
  g.strokeStyle = "#ddd8cf"; g.strokeRect(S.view.x, S.view.y, cols * S.view.k, rows * S.view.k);
  if (scene) {                                                              // the objects' outline, so that a sunlit roof shows
    const { x, y, k } = S.view;
    g.save(); g.translate(x, y); g.scale(k, k);
    g.strokeStyle = "#26241f"; g.lineWidth = 1 / k; g.stroke(scene.outline);
    g.restore();
  }
  if (S.space?.terrain === S.terrain && !S.space.off) { const { x, y, k } = S.view; g.save(); g.translate(x, y); g.scale(k, k); g.strokeStyle = "#c8641e"; g.lineWidth = 2.5 / k; g.stroke(S.space.outline); g.restore(); }
  for (const ring of S.mode === "ground" || S.mode === "feel" || S.drawing ? [...S.areas.flatMap((a) => a.rings), ...(S.drawing ? [S.drawing] : [])] : []) {   // the drawn areas
    const at = ([x, z]) => [S.view.x + (x / S.terrain.cell) * S.view.k, S.view.y + (z / S.terrain.cell) * S.view.k];
    g.beginPath(); ring.forEach((q) => g.lineTo(...at(q))); if (ring !== S.drawing) g.closePath();
    g.strokeStyle = ring === S.drawing ? "#e0218a" : "#26241f"; g.lineWidth = ring === S.drawing ? 2 : 1; g.stroke();
    if (ring === S.drawing) { g.fillStyle = "#e0218a"; for (const q of ring) { const [x, y] = at(q); g.fillRect(x - 3, y - 3, 6, 6); } }
  }
  const px = S.view.x + (S.spot.p[0] / S.terrain.cell) * S.view.k, py = S.view.y + (S.spot.p[2] / S.terrain.cell) * S.view.k;
  if (S.mode === "wind" && $("windFrom").value) {                           // an arrow that comes with the wind to the place
    const a = (+$("windFrom").value * Math.PI) / 180, to = (r, turn) => [px + r * Math.sin(a + turn), py - r * Math.cos(a + turn)];
    g.strokeStyle = "#0f5c63"; g.lineWidth = 2; g.beginPath(); g.moveTo(...to(52, 0)); g.lineTo(...to(9, 0)); g.moveTo(...to(18, 0.35)); g.lineTo(...to(9, 0)); g.lineTo(...to(18, -0.35)); g.stroke();
  } else if (sun.elevation > 0 && S.mode !== "wind") {                      // a short line from the place towards the sun
    const a = (sun.azimuth * Math.PI) / 180;
    g.strokeStyle = "#e0218a"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, py); g.lineTo(px + 34 * Math.sin(a), py - 34 * Math.cos(a)); g.stroke();
  }
  g.fillStyle = "#fff"; g.strokeStyle = "#26241f"; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, 5, 0, 7); g.fill(); g.stroke();
}

// ---------------------------------------------------------------- what the ground is made of
/** { kinds: the names that occur, of: their number in that list for every cell }: the open ground, then the flat parts of files
 *  that were named ground, then the drawn areas, the later over the earlier. Kept until something changes. */
function groundKinds() {
  if (S.ground) return S.ground;
  const { rows, cols, cell } = S.terrain, kinds = [$("feelGround").value], of = new Uint8Array(rows * cols);
  const number = (k) => (kinds.includes(k) ? kinds.indexOf(k) : kinds.push(k) - 1);
  for (const [kind, tris] of $("useObjects").checked ? S.sheets : []) { const k = number(kind); covered(tris, (id) => { of[id] = k; }); }
  layGround(S.terrain, S.areasOff ? [] : S.areas, S.town?.terrain === S.terrain && !S.streetsOff ? S.town : null, (kind) => number(kind), of);
  return (S.ground = { id: Math.random(), kinds, of });
}
function groundChanged() {
  S.ground = null; groundPanel();
  if (!S.terrain) return;
  rememberAreas(); render();
}
function rememberAreas() {
  try { localStorage.setItem(areaKey(), JSON.stringify({ open: $("feelGround").value, areas: S.areas })); } catch { $("groundNote").textContent = "This browser does not keep the areas: save them as a file."; }
}
const areaKey = () => { const { name, rows, cols, cell, originX, originY } = S.terrain; return ["dl-sunanalysis.areas", name, cols, rows, cell, originX, originY].join("|"); };
function keptAreas() {                                                      // what was drawn on this same terrain before
  let had = null;
  try { had = JSON.parse(localStorage.getItem(areaKey())); } catch { /* no storage: none */ }
  S.areas = had?.areas.filter((a) => a.kind in KINDS) ?? [];
  if (had?.open in KINDS) $("feelGround").value = had.open;
}
function saveAreas() {
  const link = document.createElement("a"), name = `${S.terrain.name.replace(/\.tiff?$/i, "").replace(/[\\/:*?"<>|]/g, "")} - ground areas.geojson`;
  link.href = URL.createObjectURL(new Blob([toGeoJSON(S.areas, S.terrain, (k) => KINDS[k][0], $("feelGround").value)], { type: "application/geo+json" }));
  link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  $("groundNote").textContent = `Saved as "${name}" in the browser's download folder.`;
}
async function openAreas(file) {
  $("p-ground").open = true; foldMenu(false);
  try {
    const { areas, outside, unnamed, open } = fromGeoJSON(await file.text(), S.terrain, (p) => (p.material in KINDS ? p.material : sheet(Object.values(p).join(" "))), "asphalt");
    const same = (a, b) => a.length === b.length && a.every((r, i) => r.length === b[i].length && r.every((q, j) => q.every((v, k) => Math.abs(v - b[i][j][k]) < 0.01)));
    const fresh = areas.filter((a) => !S.areas.some((b) => same(a.rings, b.rings)));
    S.areas.push(...fresh);
    const turn = open in KINDS && open !== $("feelGround").value;
    if (turn) $("feelGround").value = open;
    if (fresh.length) document.querySelector('[data-mode="ground"]').click();
    const many = (n, text) => (n ? ` ${n} ${text}.` : "");
    $("groundNote").textContent = `${file.name}: ${fresh.length} area${fresh.length === 1 ? "" : "s"} added.` + many(areas.length - fresh.length, "already there") + many(outside, "not on this terrain (the file must use the terrain's map coordinates)") + many(unnamed, "without a known material, set to asphalt") + (turn ? ` Open ground: ${KINDS[open][0]}.` : "");
    if (fresh.length || turn) groundChanged();
  } catch (e) { $("groundNote").textContent = `${file.name} could not be read as areas: ${e.message}.`; }
}
function groundPanel() {
  layers();
  const list = S.areas.length + S.sheets.length;
  $("b-ground").textContent = KINDS[$("feelGround").value][0] + (list ? ` and ${list} more` : "");
  $("areaList").replaceChildren(...S.areas.map((a) => {
    const row = document.createElement("div"), key = document.createElement("i"), pick = document.createElement("select"), drop = document.createElement("button");
    key.style.background = KINDS[a.kind][1]; pick.append(...kindOptions(a.kind)); pick.setAttribute("aria-label", "What this area is made of");
    pick.onchange = () => { a.kind = pick.value; groundChanged(); };
    drop.textContent = "\u00d7"; drop.title = "Take this area out"; drop.onclick = () => { S.areas = S.areas.filter((b) => b !== a); groundChanged(); };
    row.append(key, pick, drop);
    return row;
  }));
  $("saveAreas").disabled = !S.areas.length;
  $("drawArea").classList.toggle("on", !!S.drawing);
  $("drawArea").textContent = S.drawing ? "Click its corners, double-click to close" : "Draw an area";
}
function draw(on) {                                                         // begin, or give up, an area
  S.drawing = on ? [] : null;
  if (on) { placing(false); if (S.three) document.querySelector('[data-view="plan"]').click(); if (S.mode !== "feel") document.querySelector('[data-mode="ground"]').click(); }
  groundPanel(); if (S.terrain) drawMap();
}
function closeArea() {
  const ring = S.drawing.filter(([x, z], i, all) => !i || Math.hypot(x - all[i - 1][0], z - all[i - 1][1]) > S.terrain.cell / 10);   // a double-click sets its corner twice
  S.drawing = null;
  if (ring.length > 2) S.areas.push({ kind: S.areas.at(-1)?.kind ?? "asphalt", rings: [ring] });
  groundChanged();
}

// ---------------------------------------------------------------- the wind
const airy = () => S.mode === "wind" || S.mode === "calm" || S.mode === "feel";
const month = () => new Date((S.t + tz() * 3600) * 1000).getUTCMonth();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthDays = () => everyFifth().filter((d) => new Date((d + tz() * 3600) * 1000).getUTCMonth() === month());
const needed = () => (S.mode === "wind" && $("windFrom").value ? [+$("windFrom").value] : [0, 1, 2, 3, 4, 5, 6, 7].map((d) => 45 * d));
const windKey = (from) => `${from}|${active()?.leafy ? bare(S.t) : 0}`;     // without trees the season does not matter
const windRecord = () => (S.winds?.key === `${lat()}|${lon()}` ? S.winds : null);
/** The wind maps that the present map needs, or null if one is still to be worked out. */
function windMaps() {
  const maps = needed().map((d) => S.wind?.maps.get(windKey(d)));
  return S.wind?.scene === active() && maps.every(Boolean) ? maps : null;
}
function airMap(got) {                                                      // { v: a value a cell, low, top: the scale's ends, lut: its colours }
  const maps = windMaps(), w = windRecord(), m = month();
  if (!maps) return null;
  if (S.mode === "feel") return hoursRecord() && feltMap(maps);
  if (maps.length === 1) return { v: maps[0], top: GUSTY };
  if (!w) return null;
  if (S.mode === "wind") return { v: kept("usual", () => usualWind(w, m, maps)), top: GUSTY };
  if (!got) return null;
  const { gain, up } = got, long = up / 4 / monthDays().length;             // long: hours from sunrise to sunset
  if (!up) return { v: gain, top: 1 };
  const calm = kept("calm", () => calmSun(w, m, maps, +$("calm").value)), hours = long * DAYS[m] * 10;   // of daylight in the record's ten months
  const v = calm.map((c, i) => ((gain[i] / up) * long * c) / hours);
  return { v, top: (long * allSun(w, m)) / hours };
}
const DAYS = [31, 28.2, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function kept(name, make) {                                                 // the last answer of a kind, while nothing it rests on has changed
  const key = [month(), lat(), lon(), $("calm").value, S.wind?.id, bare(S.t)].join("|"), have = S.kept[name];
  return (have?.key === key ? have : (S.kept[name] = { key, value: make() })).value;
}
function windArea() {                                                       // the round piece of ground to blow over
  const { z, rows, cols, cell } = S.terrain, scene = active(), t = scene?.tree.tris, lo = [Infinity, Infinity, Infinity], hi = lo.map((v) => -v);
  if (t) for (let i = 0; i < t.length; i++) { const k = i % 3; if (t[i] < lo[k]) lo[k] = t[i]; if (t[i] > hi[k]) hi[k] = t[i]; }
  const which = $("windArea").value;
  const around = (cells) => {                                               // the circle around some cells
    const [x0, z0, x1, z1] = cells.reduce(([a, b, c, d], i) => { const x = i % cols, y = Math.floor(i / cols); return [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)]; }, [Infinity, Infinity, 0, 0]), mid = [(x0 + x1 + 1) / 2, (z0 + z1 + 1) / 2];
    return [mid.map((v) => v * cell), (cells.reduce((m, i) => Math.max(m, Math.hypot((i % cols) + 0.5 - mid[0], Math.floor(i / cols) + 0.5 - mid[1])), 0) + 1) * cell];
  };
  const [at, radius] = which === "all" ? [[(cols * cell) / 2, (rows * cell) / 2], Math.hypot(cols, rows) * cell / 2]
    : which === "place" ? [[S.spot.p[0], S.spot.p[2]], 50] : which === "space" ? around(S.space.cells) : [[(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2], Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2 + 20];
  let tall = 3;                                                             // the highest object near the piece, over its own ground
  if (t) for (let i = 0; i < t.length; i += 3) if (Math.hypot(t[i] - at[0], t[i + 2] - at[1]) < radius + 50) tall = Math.max(tall, t[i + 1] - (z[cellAt(t[i], t[i + 2])] ?? Infinity));
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < rows * cols; i++) if (Math.hypot(((i % cols) + 0.5) * cell - at[0], (Math.floor(i / cols) + 0.5) * cell - at[1]) < radius + 3 * tall) { if (z[i] < low) low = z[i]; if (z[i] > high) high = z[i]; }
  if (low > high) low = high = 0;
  return { at, radius, tall, low, high };
}
const hoursRecord = () => (S.hours?.key === `${lat()}|${lon()}` ? S.hours : null);
/** How warm it feels, or how many hours from 8 to 20 are comfortable; the last answer of the same kind until the new one is ready. */
function feltMap(maps) {
  const what = $("feelWhat").value, ground = groundKinds(), m = month(), local = Math.floor((((S.t + tz() * 3600) % 86400) + 86400) % 86400 / 3600), scene = active();
  const key = [what, ground.id, m, what === "hour" && local, lat(), lon(), tz(), S.wind.id, bare(S.t)].join("|"), mine = (f) => f?.scene === scene && f.what === what;
  if (S.felt?.key !== key && !S.feeling) workFeel({ key, what, ground, m, scene, maps, locals: what === "hour" ? [local] : [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], season: bare(S.t) });
  return mine(S.felt) ? S.felt : null;
}
async function workFeel(ask) {
  const me = (S.feeling = ask), { maps, locals, m, scene, season, ground } = ask, at = [lat(), lon()], record = hoursRecord(), out = new Float32Array(maps[0].length), airs = [];
  const gone = () => { if (S.feeling === me) { S.feeling = null; busy(""); } };
  if (S.sent !== scene) send(scene);
  const near = S.wind.near, ray = async (dirs, cosine, progress = () => {}) => (await caster.run([{ dirs, season }], { cosine, energy: false, near }, progress))?.gain;
  if (S.openSky?.scene !== scene || S.openSky.season !== season || S.openSky.near !== near) {
    const v = await ray(skySteps(), true, (f) => { if (S.feeling === me) busy(`Working out how much sky each place sees: ${Math.round(100 * f)} %`); });
    if (!v) return gone();
    S.openSky = { scene, season, near, v };
  }
  for (const [k, local] of locals.entries()) {                              // the shadows are those of the month's 15th
    if (locals.length > 1) busy(`Working out the comfort: ${Math.round((100 * k) / locals.length)} %`);
    const hour = Math.round(local - tz() + 48) % 24, sun = await ray(hourOfSun(Date.UTC(S.year, m, 15, hour) / 1000, ...at).dirs, false);
    if (!sun || S.feeling !== me) return gone();
    const states = moments(record, m, hour, ...at, S.high), f = await feelAll(states, ground, sun, S.openSky.v, maps, S.terrain);
    if (S.feeling !== me) return gone();
    airs.push(states.reduce((s, x) => s + x.ta, 0) / states.length);
    for (let i = 0; i < out.length; i++) out[i] += ask.what === "hour" ? f.mean[i] : f.easy[i];
    me.days = states.length; me.sun = sun;
  }
  gone();
  S.felt = { ...ask, v: out, air: airs.reduce((s, x) => s + x, 0) / airs.length, ...(ask.what === "hour" ? { low: COLD, top: HOT, lut: WARM } : { top: 12 }) };
  render();
}
const calmGot = () => (S.got?.mode === "calm" && S.got.scene === active() ? S.got : null);
const askWinds = async () => {
  const key = `${lat()}|${lon()}`;
  if (S.mode === "feel") { if (!hoursRecord()) S.hours = { key, ...await everyFifthDay(lat(), lon()) }; return; }
  if (!windRecord()) S.winds = { key, ...await winds(lat(), lon()) };
};
async function workWind() {
  if (S.blowing) { S.blowing = null; return legend(); }                     // the same button stops it
  const me = (S.blowing = {}), scene = active(), season = bare(S.t), go = () => S.blowing === me, id = [$("windArea").value, $("windCells").value, $("windArea").value === "place" && S.spot.p].join("|");
  if (S.wind?.scene !== scene || S.wind.area !== id) S.wind = { scene, area: id, maps: new Map() };
  const wind = S.wind, todo = needed().filter((d) => !wind.maps.has(windKey(d))), keys = todo.map(windKey);
  S.windNote = ""; legend();
  try {
    if (needed().length > 1) { busy("Asking Open-Meteo for ten years of weather ..."); await askWinds(); }
    const area = windArea(), t0 = performance.now();
    wind.near = [...area.at, area.radius + 6];                              // a person sees the ground 5 m beyond
    for (let i = 0; i < todo.length && go(); i++) {
      const box = windBox({ ...area, from: todo[i] - grid.turn }, +$("windCells").value);
      wind.cell = box.cell;
      const say = (f) => { const all = (i + f) / todo.length, left = ((performance.now() - t0) / 1000) * (1 / all - 1); if (go()) busy(`Blowing from ${$("windFrom").querySelector(`[value="${todo[i]}"]`).textContent}: ${Math.round(100 * all)} %${all > 0.1 ? `, about ${left < 90 ? `${Math.ceil(left / 5) * 5} s` : `${Math.round(left / 60)} min`} left` : ""}`); };
      const map = await blow(box, S.terrain, scene?.tree ?? null, season, say, go);
      if (map) wind.maps.set(keys[i], map);
    }
    wind.id = Math.random();
  } catch (e) { S.windNote = `The wind could not be worked out: ${e.message}.`; }
  if (S.blowing === me) S.blowing = null;
  if (!S.blowing) busy("");
  render();
}
const percent = (v) => `${Math.round(100 * v)} %`;
function windHere() {                                                       // the chosen place in words
  const maps = airy() && !S.spot.n && windMaps(), w = windRecord(), cell = S.spot.cell, m = month();
  if (!maps || maps[0][cell] !== maps[0][cell]) return "";
  if (S.mode === "feel") {
    const f = hoursRecord() && feltMap(maps);
    if (!f || f.v[cell] !== f.v[cell]) return "";                           // the last answer may not reach the place
    return f.what === "easy" ? `<b>${f.v[cell].toFixed(1)} of the 12 hours</b> from 8 to 20 are without heat or cold stress in ${MONTHS[f.m]} (air ${f.air.toFixed(0)} &deg;C on average).`
      : `From ${f.locals[0]} to ${f.locals[0] + 1} in ${MONTHS[f.m]} it feels like <b>${f.v[cell].toFixed(1)} &deg;C</b> on average: ${CLASSES[classOf(f.v[cell])][1]}. The air has ${f.air.toFixed(0)} &deg;C.`;
  }
  if (maps.length === 1) return `Wind from ${$("windFrom").selectedOptions[0].textContent}: <b>${percent(maps[0][cell])}</b> of its speed over open ground.`;
  if (!w) return "";
  const usual = kept("usual", () => usualWind(w, m, maps))[cell], mean = monthWind(w, m).mean * law(SIT);
  return `Wind in ${MONTHS[m]}: <b>${percent(usual)}</b> of open ground, ${(usual * mean).toFixed(1)} m/s on average where people sit (open ground ${mean.toFixed(1)} m/s).`
    + (S.mode === "calm" && airMap(calmGot()) ? `<br>Sun with weak wind: <b>${airMap(calmGot()).v[cell].toFixed(1)} h</b> a day.` : "");
}

// ---------------------------------------------------------------- the year of the chosen place (and the time control)
const STEPS = 86400 / STEP;
const energy = () => S.unit === "energy" && (S.mode === "day" || S.mode === "year");
const dayStart = () => yearStart() + Math.floor((S.t - yearStart()) / 86400) * 86400;
const everyFifth = () => Array.from({ length: 73 }, (_, k) => yearStart() + 5 * k * 86400);
// with clouds the weather record sets the energy, so the air setting no longer matters
const cloudKey = () => [lat(), lon(), S.high].join("|");
const cloudy = () => $("sky").value === "clouds" && S.clouds?.key === cloudKey();
const skyNow = () => (cloudy() ? ["clean", S.clouds.shares] : [$("air").value, null]);
const dayEnergy = () => { const [air, clouds] = skyNow(); return [{ dirs: energySteps(lat(), lon(), [dayStart()], STEP, S.high, air, 1, clouds), season: bare(S.t) }]; };
const yearEnergy = () => { const [air, clouds] = skyNow(); return bySeason((days) => energySteps(lat(), lon(), days, 900, S.high, air, 5, clouds)); };
// trees with leaves (0) or bare (1) at a time, by the months set in the Objects panel
function bare(t) {
  const m = new Date((t + tz() * 3600) * 1000).getUTCMonth(), from = +$("leafFrom").value, to = +$("leafTo").value;
  return (from <= to ? m >= from && m <= to : m >= from || m <= to) ? 0 : 1;
}
const bySeason = (dirsOf) => [0, 1].map((season) => ({ season, dirs: dirsOf(everyFifth().filter((d) => bare(d + 43200) === season)) }));
async function askClouds() {                                                // when the person chooses clouds, or moves the place after that
  if ($("sky").value !== "clouds" || cloudy()) return;
  const key = cloudKey();
  S.skyNote = "Asking Open-Meteo for ten years of sunlight ..."; legend();
  try {
    const w = await sunlight(lat(), lon());
    if (key !== cloudKey()) return;                                         // the place changed meanwhile and is asked for itself
    S.clouds = { key, years: w.years, shares: cloudShares(w, lat(), lon(), S.high, "clean") };
    S.skyNote = "";
  } catch (e) {
    $("sky").value = "clear"; S.skyNote = `No clouds: Open-Meteo could not be used (${e.message}).`;
  }
  placeChanged();
}
const kwh = (v) => v.toLocaleString("en", { maximumFractionDigits: v < 10 ? 1 : 0 });

function placeChanged() {
  const { p, n, cell } = S.spot, scene = active(), H = horizonAt(S.terrain, p, N_DIR);
  const ridge = S.terrain.far && skyline(S.terrain, p[0], p[2], p[1], 360);   // the land around, from this place
  const year = (ridge) => calendar(H, N_DIR, 1, 0, lat(), lon(), yearStart(), 365, STEP, ridge), direct = (cal) => cal.reduce((s, v) => s + (v === 2), 0) * STEP / 3600;
  S.cal = year(ridge);
  const taken = S.terrain.far && direct(year()) - direct(S.cal);            // hours behind the mountains around
  showAround(ridge);
  const behind = scene && calendarBehind(S.cal, scene.tree, p, n, lat(), lon(), yearStart(), STEP, bare);
  if (behind) S.cal = behind.cal;
  const sky = gather(skySteps(), { p, n, H, ridge }, N_DIR, scene?.tree, true).lit[0];
  const at = { p, n: n ?? S.normals.subarray(3 * cell, 3 * cell + 3), H, oneSided: !n, ridge };
  if ($("windArea").value === "place" && !n && [...S.wind?.maps.values() ?? []].some((m) => m[cell] !== m[cell])) S.wind = null;   // outside the last piece
  const seen = (season) => gather(skySteps(), at, N_DIR, scene?.tree, true, season).lit[0];
  S.energyAt = (lists) => lists.reduce((s, { dirs, season }) => s + gather(dirs, at, N_DIR, scene?.tree, true, season).lit[0] + (+$("bounce").value) * level(dirs) * (1 - seen(season)), 0);
  S.yearHere = S.energyAt(yearEnergy());
  askClouds();
  const hours = [0, 0, 0, 0, 0];
  let dark = 0, midnight = 0;
  for (let d = 0; d < 365; d++) {
    const day = S.cal.subarray(d * STEPS, (d + 1) * STEPS);
    for (const v of day) hours[v] += STEP / 3600;
    if (!day.includes(2) && !day.includes(4)) dark++;
    if (day[0]) midnight++;
  }
  const h = (v) => (Math.round(v) + 0).toLocaleString("en"), open = hours[2] + hours[3] + hours[4], sun = behind ? (behind.sun * STEP) / 3600 : open;
  $("placeInfo").innerHTML = `${n ? "On an object, " : ""}${p[0].toFixed(0)} m east, ${p[2].toFixed(0)} m south of the file's north-west corner, at ${p[1].toFixed(1)} m.`
    + `<br>Sees ${(100 * sky).toFixed(0)} % of the sky${scene?.leafy ? " when the trees have leaves" : ""}.`
    + `<br><b>Direct sun ${h(sun)} h</b> of the ${h(hours[1] + open)} h a year the sun is up.`
    + (taken === null ? "" : `<br>The mountains around take ${h(taken)} h of sun from it.`)
    + (scene ? `<br>${n ? "The object itself and the others" : "The objects"} take ${h(open - sun)} h of sun from it.` : "")
    + `<br>${dark} days without direct sun; sun up at midnight on ${midnight} days.`;
  $("b-place").textContent = `${h(sun)} h of sun a year`;
  render();
}

// ---------------------------------------------------------------- the objects
const active = () => ($("useObjects").checked ? S.scene : null);
let caster = null;                                                           // casts the rays: the graphics card, or the processor's cores

async function addObjects(files) {
  const bad = [];
  for (const f of files) {
    try {
      if (/\.glb$/i.test(f.name)) { await openScene(f); continue; }         // it may be a whole scene
      addMesh(f.name, readMesh(await f.arrayBuffer(), f.name));
    } catch (e) { bad.push(`${f.name} could not be added: ${e.message}.`); }
  }
  $("p-objects").open = true; foldMenu(false);
  objectsChanged();
  if (bad.length) $("objectInfo").textContent = bad.join(" ");
}
function addMesh(name, { raw, parts, names, extras }) {
  if (raw.length / 9 > MAX_TRIS) throw new Error(`it has ${(raw.length / 9).toLocaleString("en")} triangles, and this version takes up to ${MAX_TRIS.toLocaleString("en")}`);
  // parts alike in name but for their numbers are one kind; a file with very many kinds is treated as one
  let stems = names.map((x) => x.replace(/[\d._-]+/g, " ").replace(/\s+/g, " ").trim() || "all parts");
  if (new Set(stems).size > 40) stems = names.map((x) => x.replace(/\S*\d\S*/g, " ").replace(/\s+/g, " ").trim() || "all parts");   // names with numbers inside words
  if (new Set(stems).size > 40) stems = stems.map(() => "all parts");
  const corner = Object.values(extras ?? {}).find((x) => x.origin_E !== undefined);
  const o = { name, raw, parts, names, stems, corner: corner && [corner.origin_E, corner.origin_N], kinds: new Map(stems.map((x) => [x, { pass: guess(x), own: 20 }])) };
  locate(o); S.objects.push(o); S.chosen = o;
}

/** A first choice by the part's name, for the person to see and change. */
const sheet = (name) => Object.keys(KINDS).findLast((k) => KINDS[k][2].test(name));
const guess = (name) => (/^(ground|surface|paving)\b/i.test(name) && sheet(name) ? `ground ${sheet(name)}` : /trunk|stem|stamm/i.test(name) ? "solid" : /(^|[^s])tree|crown|lea[fv]|canopy|foliage|bush|shrub|baum|krone|blatt|laub/i.test(name) ? "leafy" : "solid");

/** A file in the terrain's own map coordinates stays where it is, whichever axis it calls up; any other is put on the
 *  ground at the chosen place. */
function locate(o) {
  const { originX, originY } = S.terrain;
  Object.assign(o, { turn: 0, scale: 1, fits: false });
  if (/\.(glb|blend)$/i.test(o.name)) {                                     // counted from a corner: the one it names, or the terrain's south-west
    const { rows, cell } = S.terrain, [e, n] = o.corner ?? [originX, originY - rows * cell];
    o.up = "Y";
    const [x, y, z] = pivot(o), at = cellAt(x + e - originX, z + originY - n);
    if (at >= 0 && (o.corner || Math.abs(y - S.terrain.z[at]) < 60)) { o.at = [x + e - originX, y, z + originY - n]; o.fits = true; return; }
  }
  for (o.up of ["Z", "Y"]) {
    const [x, y, z] = pivot(o);
    if (cellAt(x - originX, z + originY) < 0) continue;
    o.at = [x - originX, y, z + originY]; o.fits = true;
    return;
  }
  o.up = /\.(obj|glb|blend)$/i.test(o.name) ? "Y" : "Z";                                // a first guess; the formats do not say
  o.at = [...S.spot.p];
}
// the file's axes -> east, up, south
const turned = (o, i) => (o.up === "Z" ? [o.raw[i], o.raw[i + 2], -o.raw[i + 1]] : [o.raw[i], o.raw[i + 1], o.raw[i + 2]]);
function pivot(o) {                                                         // the middle of the object's lowest level
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < o.raw.length; i += 3) turned(o, i).forEach((v, k) => { if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; });
  return [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
}

function objectsChanged() {                                                 // everything that follows from where the objects stand
  const on = S.objects.filter((o) => o.on !== false);                      // a layer switched off is left out
  let tris = new Float32Array(on.reduce((s, o) => s + o.raw.length, 0));
  let part = new Uint32Array(tris.length / 9), at = 0;
  const pass = [[], []], made = [];                                         // made: what a part is made of, if it is ground
  for (const o of on) {
    part.set(o.parts.map((q) => q + pass[0].length), at / 9);
    for (const x of o.stems) { const k = o.kinds.get(x), v = k.pass.startsWith("ground ") ? [0, 0] : PASS[k.pass] ?? [k.own / 100, k.own / 100]; pass[0].push(v[0]); pass[1].push(v[1]); made.push(k.pass.startsWith("ground ") ? k.pass.slice(7) : ""); }
    const [px, py, pz] = pivot(o), a = (o.turn * Math.PI) / 180, c = o.scale * Math.cos(a), s = o.scale * Math.sin(a);
    for (let i = 0; i < o.raw.length; i += 3) {
      const v = turned(o, i), x = v[0] - px, zz = v[2] - pz;
      tris[at++] = o.at[0] + x * c - zz * s; tris[at++] = o.at[1] + (v[1] - py) * o.scale; tris[at++] = o.at[2] + x * s + zz * c;
    }
  }
  S.all = { tris, part, names: on.flatMap((o) => o.names) };         // everything as it stands, for Blender
  const pick = (is) => { const list = []; part.forEach((q, i) => { if (is(q)) list.push(i); }); return [Float32Array.from({ length: 9 * list.length }, (_, j) => tris[9 * list[Math.floor(j / 9)] + (j % 9)]), Uint32Array.from(list, (i) => part[i])]; };
  S.sheets = [...new Set(made)].filter(Boolean).map((kind) => [kind, pick((q) => made[q] === kind)[0]]);   // ground casts no shadow and stops no wind
  if (S.sheets.length) [tris, part] = pick((q) => !made[q]);
  S.ground = null; groundPanel();
  S.scene = S.got = S.working = S.wind = S.blowing = S.felt = S.feeling = null; S.asked = ""; S.sent = undefined;
  if (tris.length) {
    // roofs and walls are cut into pieces that each show their own sun; crowns keep their own triangles
    const leafy = (q) => pass[0][q] > 0, [crowns] = pick(leafy), cut = split(pick((q) => !leafy(q))[0], Math.max(1, S.terrain.cell), MAX_FACES), whole = normals(crowns);
    const join = (a, b) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
    const faces = { size: cut.size, tris: join(cut.tris, crowns), p: join(cut.p, whole.p), n: join(cut.n, whole.n) };
    const shade = Float32Array.from({ length: faces.p.length / 3 }, (_, i) => {   // lit from the north-west, as the ground is
      const [x, y, zz] = faces.n.subarray(3 * i, 3 * i + 3);
      return Math.min(1, 1 + relight(-0.5 * x + Math.SQRT1_2 * y - 0.5 * zz));
    });
    S.scene = { tree: buildTree(tris, part, pass), leafy: pass.flat().some((v) => v > 0), faces, shade, top: fromAbove(faces.tris), solid: cut.p.length / 3 };   // solid: the faces before the crowns
    S.scene.outline = outlineOf(S.scene.top);
  }
  showObjects();
}
function showObjects() {
  const { p, n, cell, first } = S.spot, scene = active();
  S.ground = null;
  if (first && scene?.top[cell] >= 0) { let free = cell; while (scene.top[free] >= 0 && free + 1 < S.terrain.z.length) free++; S.spot = { ...onGround(free), first }; }   // the tool's own choice never lies under a roof
  if (n && !(scene && meet(scene.tree, ...p.map((v, k) => v + 0.05 * n[k]), ...n.map((v) => -v))?.t < 0.1))
    S.spot = onGround(Math.max(0, cellAt(p[0], p[2])));                     // the face the place was on is gone: the ground there
  const area = $("windArea"), begins = scene && area.options[0].disabled;   // with the first objects the wind starts around them
  area.options[0].disabled = !scene; area.options[1].disabled = S.space?.terrain !== S.terrain;
  if (begins || area.selectedOptions[0].disabled) area.value = scene ? "objects" : "all";
  S.v3?.setObjects(active()?.faces.tris ?? new Float32Array());
  objectPanel(); placeChanged();
}

function covered(t, put, { rows, cols, cell } = S.terrain) {                // every cell whose middle lies under or over a triangle: put(cell, height, triangle)
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.subarray(i, i + 9), det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(det) < 1e-9) continue;                                     // a wall has no area from above
    for (let r = Math.max(0, Math.ceil(Math.min(az, bz, cz) / cell - 0.5)); r < rows && (r + 0.5) * cell <= Math.max(az, bz, cz); r++)
      for (let c = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / cell - 0.5)); c < cols && (c + 0.5) * cell <= Math.max(ax, bx, cx); c++) {
        const x = (c + 0.5) * cell - ax, zz = (r + 0.5) * cell - az, u = (x * (cz - az) - (cx - ax) * zz) / det, v = ((bx - ax) * zz - x * (bz - az)) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        put(r * cols + c, ay + u * (by - ay) + v * (cy - ay), i / 9);
      }
  }
}
function fromAbove(t) {                                                     // the face seen from above, for each cell that has one
  const { z } = S.terrain, top = new Int32Array(z.length).fill(-1), height = z.slice();
  covered(t, (id, y, i) => { if (y > height[id]) { height[id] = y; top[id] = i; } });
  return top;
}
function outlineOf(top) {                                                   // between covered and open cells, in cells, long lines in one piece
  const { rows, cols } = S.terrain, path = new Path2D(), in_ = (r, c) => r >= 0 && c >= 0 && r < rows && c < cols && top[r * cols + c] >= 0;
  const trace = (lines, length, edge, put) => { for (let a = 0; a <= lines; a++) for (let b = 0, from = -1; b <= length; b++) { const here = b < length && edge(a, b); if (here && from < 0) from = b; if (!here && from >= 0) { put(a, from, b); from = -1; } } };
  trace(rows, cols, (r, c) => in_(r - 1, c) !== in_(r, c), (r, a, b) => { path.moveTo(a, r); path.lineTo(b, r); });
  trace(cols, rows, (c, r) => in_(r, c - 1) !== in_(r, c), (c, a, b) => { path.moveTo(c, a); path.lineTo(c, b); });
  return path;
}

const send = (scene) => { const none = new Float32Array(); caster.objects(scene?.tree ?? null, scene?.faces ?? { p: none, n: none }); S.sent = scene; };   // the objects that count
/** The light that the present map shows, from the caster, which redraws the map when it is ready; until then the last one
 *  of the same kind. A new moment waits for the one being worked on, so that dragging through time keeps drawing. */
function rays() {
  const scene = active(), power = energy(), mode = S.mode + (power ? " energy" : ""), day = dayStart();
  const key = [mode, lat(), lon(), { now: S.t, day, year: S.year, calm: month() }[S.mode], power && (cloudy() ? "clouds" : $("air").value), power && $("bounce").value, $("leafFrom").value, $("leafTo").value, S.mode !== "year" && bare(S.t)].join("|"), same = (x) => x?.mode === mode && x.scene === scene;
  if (S.got?.key !== key && S.asked !== key && !(S.asked && same(S.working))) {
    const kind = { mode, scene }, sun = sunPosition(S.t, lat(), lon());
    S.asked = key; S.working = kind;
    if (S.sent !== scene) send(scene);
    const today = (dirs) => [{ dirs, season: bare(S.t) }], lists = {
      now: () => today(sun.elevation > 0 ? [sun.elevation, sun.azimuth, 1] : []),
      day: () => today(sunSteps(lat(), lon(), day, day + 86400, STEP)),
      year: () => bySeason((days) => days.flatMap((d) => sunSteps(lat(), lon(), d, d + 86400, 900))),
      calm: () => today(monthDays().flatMap((d) => sunSteps(lat(), lon(), d, d + 86400, 900))),
      sky: () => today(skySteps()), "day energy": dayEnergy, "year energy": yearEnergy,
    }[mode]();
    caster.run(lists, { cosine: power || mode === "sky", energy: power }, (f) => { if (S.working === kind && mode !== "now") busy(`Working out ${power ? "the energy" : mode === "sky" ? "the open sky" : "the sun"}: ${Math.round(100 * f)} %`); }).then(async (r) => {
      if (S.working !== kind) return;
      if (r && power) await bounce(r, lists, kind);
      if (S.working !== kind) return;
      busy(""); S.asked = ""; S.working = null;
      if (r) { S.got = { ...r, ...kind, key, up: lists.reduce((s, x) => s + x.dirs.length / 3, 0), top: power && most(lists.flatMap((x) => x.dirs)) }; drawMap(); legend(); }
    });
  }
  return same(S.got) ? S.got : null;
}
/** Adds the light thrown back to an energy map: rho x open level ground's energy x the share of the surroundings each receiver sees.
 *  That share comes from the open sky by the angle, worked out once for the objects, the land around and the season. */
async function bounce(r, lists, kind) {
  const rho = +$("bounce").value, scene = active();
  if (!rho) return;
  if (S.seen?.scene !== scene || S.seen.far !== S.terrain.far) S.seen = { scene, far: S.terrain.far };
  for (const { dirs, season } of lists) {
    S.seen[season] ??= await caster.run([{ dirs: skySteps(), season }], { cosine: true, energy: true }, (f) => { if (S.working === kind) busy(`Working out the light thrown back: ${Math.round(100 * f)} %`); });
    const v = S.seen[season], g = rho * level(dirs);
    if (!v || S.working !== kind) { S.seen[season] = undefined; return; }
    for (let i = 0; i < r.gain.length; i++) r.gain[i] += g * (1 - v.gain[i]);
    for (let i = 0; i < r.lit.length; i++) r.lit[i] += g * (1 - v.lit[i]);
  }
}
const busy = (text) => { $("busy").textContent = text; $("busy").hidden = !text; };

function objectPanel() {
  layers();
  const some = S.objects.length, o = S.chosen;
  $("b-objects").textContent = some ? `${some} file${some > 1 ? "s" : ""}${$("useObjects").checked ? "" : ", not counted"}` : "none";
  $("objectControls").hidden = !some;
  $("objectInfo").textContent = !some ? "Buildings, trees or other meshes, in metres. They cast shadows and receive sun themselves."
    : `${(o.raw.length / 9).toLocaleString("en")} triangles. ${o.fits ? "Placed by its map coordinates." : "Its coordinates are not on this terrain: it was put at the chosen place."}`
      + (S.scene ? ` Sun is counted on pieces of up to ${S.scene.faces.size.toFixed(1)} m.` : "");
  $("objectList").replaceChildren(...S.objects.map((x) => {
    const row = document.createElement("div"), pick = document.createElement("button"), drop = document.createElement("button");
    pick.textContent = pick.title = x.name; pick.className = x === o ? "toggle on" : "toggle"; drop.textContent = "\u00d7"; drop.title = `Take ${x.name} out`;
    pick.onclick = () => { S.chosen = x; objectPanel(); };
    drop.onclick = () => { S.objects = S.objects.filter((y) => y !== x); if (S.chosen === x) S.chosen = S.objects[0]; objectsChanged(); };
    row.append(pick, drop);
    return row;
  }));
  $("leafNote").hidden = !S.scene?.leafy;
  $("leafRow").hidden = !S.objects.some((x) => [...x.kinds.values()].some((k) => k.pass === "leafy"));
  $("kinds").replaceChildren(...(some ? [...o.kinds] : []).map(([name, k]) => {
    const row = document.createElement("div"), label = document.createElement("span"), pick = document.createElement("select"), own = document.createElement("input");
    label.textContent = label.title = name;
    pick.title = "What this kind of part does to the light"; pick.setAttribute("aria-label", `Light through ${name}`);
    for (const [v, text] of [["solid", "solid"], ["leafy", "tree, drops leaves"], ["evergreen", "tree, evergreen"], ["own", "own value, %"]]) pick.add(new Option(text, v, false, v === k.pass));
    const under = document.createElement("optgroup"); under.label = "flat ground of"; under.append(...kindOptions(k.pass.slice(7), (g) => `ground ${g}`)); pick.append(under);
    Object.assign(own, { type: "number", min: 0, max: 100, value: k.own, hidden: k.pass !== "own", title: "Per cent of the light that gets through" });
    pick.onchange = () => { k.pass = pick.value; objectsChanged(); };
    own.onchange = () => { k.own = Math.min(100, Math.max(0, own.valueAsNumber || 0)); objectsChanged(); };
    row.append(label, pick, own);
    return row;
  }));
  if (some) for (const [id, v] of [["oX", o.at[0].toFixed(1)], ["oY", o.at[1].toFixed(1)], ["oZ", o.at[2].toFixed(1)], ["oTurn", o.turn], ["oScale", o.scale], ["oUp", o.up]]) $(id).value = v;
  placing(false);
}
const placing = (on) => { S.placing = on; $("placeObject").classList.toggle("on", on); };
function choose(hit) {                                                      // a click in either view: a corner, the object's place, or the place to look at
  if (S.drawing) { S.drawing.push([hit.point[0], hit.point[2]]); return showMap(); }
  if (S.placing) {
    S.chosen.at = [hit.point[0], S.terrain.z[cellAt(hit.point[0], hit.point[2])] ?? hit.point[1], hit.point[2]];
    return objectsChanged();
  }
  S.spot = hit.n ? { p: hit.point, n: hit.n } : onGround(hit.cell);
  placeChanged();
}

function drawCal() {
  const c = $("cal"), dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d");
  if (!S.cal) return;
  const img = new ImageData(365, STEPS), cols = [LUT[0], BEHIND, LUT[100], BLOCKED, THROUGH];   // the map's own night, shadow and sun
  for (let d = 0; d < 365; d++) for (let s = 0; s < STEPS; s++) {
    const [r, gg, b] = cols[S.cal[d * STEPS + s]], i = 4 * ((STEPS - 1 - s) * 365 + d);   // midnight at the bottom
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  const off = new OffscreenCanvas(365, STEPS);
  off.getContext("2d").putImageData(img, 0, 0);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(off, 0, 0, w, h);
  const local = S.t - yearStart(), x = (local / 86400 / 365) * w, y = h * (1 - (local % 86400) / 86400);
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.moveTo(0, y); g.lineTo(w, y);
  g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 3; g.stroke();      // a light edge, so it shows on the night
  g.strokeStyle = "#26241f"; g.lineWidth = 1; g.stroke();
  g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); g.stroke();
}

function readout() {
  if (!S.terrain) return;
  const sun = sunPosition(S.t, lat(), lon()), d = new Date((S.t + tz() * 3600) * 1000);
  const when = d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    + ", " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  const step = Math.min(S.cal.length - 1, Math.max(0, Math.floor((S.t - yearStart()) / STEP)));
  const here = ["the sun is down", "the sun is up, behind the terrain", "direct sun", "the sun is up, behind an object", "some sun, through a tree"][S.cal[step]];
  $("readout").innerHTML = `<b>${when}</b> &nbsp; `
    + (sun.elevation > 0 ? `sun ${sun.elevation.toFixed(1)}&deg; high, towards ${((sun.azimuth + grid.turn + 360) % 360).toFixed(0)}&deg;` : `sun ${(-sun.elevation).toFixed(1)}&deg; below the horizon`)
    + ` &nbsp; at the chosen place: <b>${here}</b>`;
}

function strip(lut) {
  const css = lut.filter((_, p) => p % 5 === 0).map((c, k) => `rgb(${c.map(Math.round)}) ${k * 5}%`).join(",");
  return `<i class="bar" style="background:linear-gradient(90deg,${css})"></i>`;
}
function feltLegend({ v }) {                                                // the classes that occur on the map
  let low = Infinity, high = -Infinity;
  for (const x of v) { if (x < low) low = x; if (x > high) high = x; }
  return `${low.toFixed(0)} to ${high.toFixed(0)} &deg;C on this map` + CLASSES.slice(classOf(low), classOf(high) + 1).map(([from, name]) => {
    const i = CLASSES.findIndex(([f]) => f === from), to = CLASSES[i + 1]?.[0], c = (t) => WARM[Math.min(100, Math.max(0, Math.round((100 * (t - COLD)) / (HOT - COLD))))].map(Math.round);
    return `<span style="flex-basis:100%"><i style="width:34px;background:linear-gradient(90deg,rgb(${c(Math.max(from, -40))}),rgb(${c(to ?? 50)}))"></i>${i === 0 ? "under -40" : to === undefined ? "over 46" : `${from} to ${to}`} &deg;C, ${name}</span>`;
  }).join("");
}
const bar = (of) => `none${strip(LUT)}all ${of}`;                           // the scale, none to all

function legend() {
  spaceNote();
  $("unitRow").hidden = S.mode !== "day" && S.mode !== "year"; $("skyRow").hidden = !energy(); $("airRow").hidden = !energy() || cloudy(); $("bounceRow").hidden = !energy();
  $("skyNote").innerHTML = S.skyNote || (cloudy() ? `Mean of ${S.clouds.years}, ERA5. <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), averaged here.`
    : "For clouds the tool asks Open-Meteo. Only the position is sent, rounded to 0.1 degrees.");
  $("placeEnergy").innerHTML = `Energy ${cloudy() ? "with average clouds" : "under a cloudless sky"}: ${kwh(S.energyAt(dayEnergy()))} kWh/m&sup2; on this day, <b>${kwh(S.yearHere)} kWh/m&sup2;</b> in the year.`;
  $("b-map").textContent = document.querySelector("[data-mode].on").textContent + (energy() ? (cloudy() ? ", energy with clouds" : ", energy") : "");
  const sw = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`, w = windRecord();
  $("windRow").hidden = !airy(); $("calmRow").hidden = S.mode !== "calm"; $("windFrom").parentElement.hidden = S.mode !== "wind"; $("feelRow").hidden = S.mode !== "feel";
  $("placeWind").innerHTML = windHere(); $("placeWind").hidden = !$("placeWind").innerHTML;
  if (airy()) {
    const weather = S.mode === "feel" ? hoursRecord() : w, blown = windMaps(), ready = blown && (needed().length === 1 || weather), map = ready && S.mode !== "wind" && airMap(calmGot()), count = needed().length;
    $("blow").hidden = !!ready && !S.blowing;
    $("blow").textContent = S.blowing ? "Stop" : blown ? "Ask for the weather record" : `Work out the wind (${count === 1 ? "one direction" : "eight directions"})`;
    $("windNote").innerHTML = S.windNote || (ready ? `Speed at 1.5 m above the ground, in cells of ${S.wind.cell.toFixed(1)} m: ${S.wind.cell > 3 ? "too coarse for single houses and streets. Read it as an overview, or choose a smaller area" : "smaller things are lost"}.` : "The wind is worked out on this computer's graphics card. ")
      + (count === 1 ? "" : weather ? ` ${S.mode === "feel" ? "Every fifth day" : "Winds and sun"} of ${weather.years}, ERA5. <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), averaged here.`
        : "For the usual weather the tool asks Open-Meteo. Only the position is sent, rounded to 0.1 degrees.");
    $("legend").innerHTML = !ready ? "" : map && map.what === "hour" ? feltLegend(map) + sw(`rgb(${UNKNOWN})`, "not worked out")
      : map && map.what === "easy" ? `0${strip(LUT)}12 of 12 hours<span>hours from 8 to 20 that feel like 9 to 26 &deg;C</span>` + sw(`rgb(${UNKNOWN})`, "not worked out") : S.mode === "wind" ? `still${strip(AIRY)}${percent(GUSTY)}<span>100 % = as over open, level ground</span>` + sw(`rgb(${UNKNOWN})`, "not worked out")
      : map ? `0${strip(LUT)}${map.top.toFixed(1)} h a day<span>right end: all the sun of an average ${MONTHS[month()]}; a hazy hour counts in part</span>` + sw(`rgb(${UNKNOWN})`, "not worked out") : "";
    return;
  }
  if (energy()) {
    const top = S.got?.mode === `${S.mode} energy` ? `${kwh(S.got.top)} kWh/m&sup2;` : "...";
    $("legend").innerHTML = S.got?.top === 0 ? sw("#333", "the sun does not rise on this day") : bar("").replace("none", "0").replace(/all $/, top) + "<span>right end: an open surface at the best angle</span>";
    return;
  }
  $("legend").innerHTML = {
    now: sw("#fff", "direct sun") + sw(`rgb(${BEHIND})`, "in the terrain's shadow") + (active() ? sw(`rgb(${BLOCKED})`, `in an object's shadow${active().leafy ? ", paler through trees" : ""}`) : "") + sw("#333", "night"),
    day: !S.got || S.got.up ? bar("of that day's sun time") : sw("#333", "the sun does not rise on this day"),
    year: bar("of the year's sun time"),
    ground: S.mode === "ground" ? groundKinds().kinds.map((k) => sw(KINDS[k][1], KINDS[k][0])).join("") : "",
    sky: sw("#fff", "open sky") + (active() ? sw("#808080", "half the sky") + sw("#000", "no sky") : sw("#000", "half the sky or less")),
  }[S.mode];
}

function render() { if (!S.shade) return; drawMap(); drawCal(); readout(); legend(); }

// ---------------------------------------------------------------- controls
function setTime(ev) {
  const r = $("cal").getBoundingClientRect();
  const day = Math.min(364, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * 365)));
  const sec = Math.min(86399, Math.max(0, (1 - (ev.clientY - r.top) / r.height) * 86400));
  S.t = yearStart() + day * 86400 + Math.round(sec / STEP) * STEP;
  render();
}
$("cal").addEventListener("pointerdown", (e) => { if (!S.cal) return; $("cal").setPointerCapture(e.pointerId); setTime(e); });
$("cal").addEventListener("pointermove", (e) => { if (S.cal && e.buttons) setTime(e); });
$("cal").addEventListener("keydown", (e) => {
  const step = { ArrowLeft: -86400, ArrowRight: 86400, ArrowUp: STEP, ArrowDown: -STEP }[e.key];
  if (!step || !S.cal) return;
  e.preventDefault();
  S.t = Math.min(yearStart() + 365 * 86400 - STEP, Math.max(yearStart(), S.t + step));
  render();
});
// The plan view moves as the other DL tools' plan views do: the wheel zooms at the cursor, a drag pans,
// a double-click shows the whole terrain again; a click that is not a drag chooses the place.
function zoomPlan(factor, mx, my) {
  const k = Math.min(S.fitK * 50, Math.max(S.fitK * 0.2, S.view.k * factor)), f = k / S.view.k;
  S.fitted = false;
  S.view = { k, x: mx - (mx - S.view.x) * f, y: my - (my - S.view.y) * f };
  showMap();
}
let press = null;
$("map").addEventListener("wheel", (e) => {
  if (!S.terrain) return;
  e.preventDefault();
  const r = $("map").getBoundingClientRect();
  zoomPlan(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
$("map").addEventListener("pointerdown", (e) => {
  if (!S.terrain) return;
  try { $("map").setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
  press = { x: e.clientX, y: e.clientY, vx: S.view.x, vy: S.view.y };
});
$("map").addEventListener("pointermove", (e) => {
  if (!press || !e.buttons) return;
  S.fitted = false;
  S.view.x = press.vx + e.clientX - press.x; S.view.y = press.vy + e.clientY - press.y;
  showMap();
});
$("map").addEventListener("pointerup", (e) => {
  const click = press && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6;
  press = null;
  if (!click) return;
  const r = $("map").getBoundingClientRect(), { rows, cols } = S.terrain;
  const c = Math.floor((e.clientX - r.left - S.view.x) / S.view.k), row = Math.floor((e.clientY - r.top - S.view.y) / S.view.k);
  if (c < 0 || row < 0 || c >= cols || row >= rows) return;
  const cell = row * cols + c, scene = active(), face = scene?.top[cell] ?? -1;
  if (S.drawing) return choose({ point: [((e.clientX - r.left - S.view.x) / S.view.k) * S.terrain.cell, 0, ((e.clientY - r.top - S.view.y) / S.view.k) * S.terrain.cell] });
  if (face < 0) return choose({ cell, point: onGround(cell).p });
  const n = [...scene.faces.n.subarray(3 * face, 3 * face + 3)];
  choose({ point: [...scene.faces.p.subarray(3 * face, 3 * face + 3)], n: n[1] < 0 ? n.map((v) => -v) : n });
});
$("map").addEventListener("dblclick", () => { if (S.drawing) closeArea(); else if (S.terrain) { fit(); showMap(); } });
$("zIn").addEventListener("click", () => zoomBy(1.3));
$("zOut").addEventListener("click", () => zoomBy(1 / 1.3));
$("zFit").addEventListener("click", () => { if (!S.terrain) return; if (S.three) S.v3.fit(); else { fit(); showMap(); } });
function zoomBy(f) {
  if (!S.terrain) return;
  if (S.three) return S.v3.zoom(1 / f);
  zoomPlan(f, $("map").clientWidth / 2, $("map").clientHeight / 2);
}
for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => {
  if (!S.terrain) return;
  S.mode = b.dataset.mode;
  if (S.working) { caster.stop(); S.working = null; S.asked = ""; busy(""); }   // the last map's work is not wanted any more
  document.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b));
  render();
});
for (const b of document.querySelectorAll("[data-unit]")) b.addEventListener("click", () => {
  S.unit = b.dataset.unit;
  document.querySelectorAll("[data-unit]").forEach((x) => x.classList.toggle("on", x === b));
  render();
});
for (const id of ["air", "bounce"]) $(id).addEventListener("change", placeChanged);
$("blow").addEventListener("click", workWind);
$("feelGround").append(...kindOptions("grass"));
$("feelGround").addEventListener("change", groundChanged);
$("saveAreas").addEventListener("click", saveAreas);
$("openAreas").addEventListener("click", () => { if (S.terrain) $("areaFile").click(); });
$("areaFile").addEventListener("change", async () => { const f = $("areaFile").files[0]; if (f) await openAreas(f); $("areaFile").value = ""; });
$("drawArea").addEventListener("click", () => { if (S.terrain) draw(!S.drawing); });
for (const id of ["windFrom", "calm", "feelWhat"]) $(id).addEventListener("change", render);
for (const id of ["windArea", "windCells"]) $(id).addEventListener("change", () => { S.wind = S.blowing = null; render(); });
for (const id of ["leafFrom", "leafTo"]) $(id).addEventListener("change", placeChanged);
$("sky").addEventListener("change", () => { S.skyNote = ""; placeChanged(); });
for (const id of ["lat", "lon", "tz"]) $(id).addEventListener("change", () => {
  if (id !== "tz") setClock();
  if (!S.terrain) return;
  S.t = Math.min(yearStart() + 365 * 86400 - STEP, Math.max(yearStart(), S.t));
  askAround();
});
$("useFar").addEventListener("change", () => { if (S.terrain) askAround(); });
S.v3 = create3D($("map3d"), choose, (e, d) => {
  const scene = active(), hit = scene && meet(scene.tree, ...e, ...d);
  if (!hit) return null;
  const n = normals(scene.tree.tris.subarray(9 * hit.tri, 9 * hit.tri + 9)).n, away = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0;
  return { t: hit.t, n: Array.from(n, (v) => (away ? -v : v)) };            // the normal on the side that is looked at
});
if (!S.v3) document.querySelector('[data-view="3d"]').disabled = true;       // no WebGL 2 in this browser
for (const b of document.querySelectorAll("[data-view]")) b.addEventListener("click", () => {
  S.three = b.dataset.view === "3d";
  document.querySelectorAll("[data-view]").forEach((x) => x.classList.toggle("on", x === b));
  $("map").hidden = S.three; $("map3d").hidden = !S.three;
  if (S.terrain) render();
});
$("open").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async () => { const f = $("file").files[0]; if (f) load(await f.arrayBuffer(), f.name); });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files], meshes = files.filter((f) => /\.(obj|stl|glb)$/i.test(f.name)), scene = files.find((f) => /\.blend$/i.test(f.name)), areas = files.filter((f) => /\.(geo)?json$/i.test(f.name)), f = files.find((x) => !meshes.includes(x) && !areas.includes(x) && x !== scene);
  if (scene) return openScene(scene);
  if (f) await load(await f.arrayBuffer(), f.name);
  if (meshes.length && S.terrain) await addObjects(meshes);
  if (S.terrain) for (const a of areas) await openAreas(a);
});
$("addObjects").addEventListener("click", () => { if (S.terrain) $("objectFile").click(); });
$("objectFile").addEventListener("change", async () => { await addObjects([...$("objectFile").files]); $("objectFile").value = ""; });
$("sampleObjects").addEventListener("click", async () => {
  if (!S.terrain) return;
  addObjects(await Promise.all(["buildings", "trees"].map(async (k) => { const name = `Schlosspark Ambras - ${k}.glb`; return new File([await (await fetch(`sample/${name}`)).arrayBuffer()], name); })));
});
$("useObjects").addEventListener("change", showObjects);
$("placeObject").addEventListener("click", () => placing(!S.placing));
for (const [id, set] of Object.entries({ oX: (o, v) => { o.at[0] = v; }, oY: (o, v) => { o.at[1] = v; }, oZ: (o, v) => { o.at[2] = v; },
                                         oTurn: (o, v) => { o.turn = v; }, oScale: (o, v) => { if (v > 0) o.scale = v; } }))
  $(id).addEventListener("change", () => { if (Number.isFinite($(id).valueAsNumber)) set(S.chosen, $(id).valueAsNumber); objectsChanged(); });
$("oUp").addEventListener("change", () => { S.chosen.up = $("oUp").value; objectsChanged(); });
addEventListener("resize", () => { S.fitted = true; layout(); });

// ---------------------------------------------------------------- explanations, shown or hidden; this browser remembers which
const explain = (on) => { document.body.classList.toggle("explaining", on); $("explain").classList.toggle("on", on); localStorage.setItem("dlsun-explain", on ? "1" : ""); };
explain(!!localStorage.getItem("dlsun-explain"));
$("explain").addEventListener("click", () => explain(!document.body.classList.contains("explaining")));

// ---------------------------------------------------------------- a place from the map
let world = null, framed = null, picked = null;
$("choose").addEventListener("click", () => {
  $("chooser").hidden = false;
  world ??= createMap($("world"), (frame, text) => { framed = frame; $("takePlace").disabled = !frame; $("drawFrame").classList.toggle("on", !!world?.drawing); $("frameNote").textContent = text || "Drag over the area you want, up to 3000 m a side."; }, pickAt);
  if (!framed) world.go(lat(), lon(), 14); else world.show();
});
$("leaveMap").addEventListener("click", () => { $("chooser").hidden = true; });
$("drawFrame").addEventListener("click", () => { picked = null; world.draw(!world.drawing); $("drawFrame").classList.toggle("on", world.drawing); $("pickSpace").classList.remove("on"); });
$("pickSpace").addEventListener("click", () => { world.pick(!world.picking); $("pickSpace").classList.toggle("on", world.picking); $("drawFrame").classList.remove("on"); if (world.picking) $("frameNote").textContent = "Click into a park or square, or onto a street."; });
async function pickAt(la, lo) {
  const say = (text) => { $("frameNote").textContent = text; };
  say("Looking for a park, square or street here ..."); $("takePlace").disabled = true; picked = null;
  try { picked = await findSpace(la, lo); } catch (e) { picked = null; return say(`Overture Maps could not be asked: ${e.message}.`); }
  if (!picked) { world.space([], [], null); return say("No park, square or street here: click into one or onto a street, or draw a frame."); }
  world.space(picked.rings?.flat() ?? [], picked.lines ?? [], picked.frame);
  const what = `${picked.name || `A ${picked.kind}`}${picked.name ? ` (${picked.kind})` : ""}`;
  say(picked.frame ? `${what}: the frame takes ${Math.round(picked.margin)} m around it, for the shadow of a 30 m house at the year's lowest noon sun; ${picked.frame.width} x ${picked.frame.height} m. Then "Get this place". Spaces: \u00a9 OpenStreetMap contributors, Overture Maps Foundation.` : `${what} is larger than the tool takes: draw a frame over a part of it.`);
}
const find = async () => { const name = $("placeName").value.trim(); $("findPlace").disabled = true; setTimeout(() => { $("findPlace").disabled = false; }, 1100); if (name && !await world.search(name).catch(() => false)) $("frameNote").textContent = `"${name}" was not found.`; };
$("findPlace").addEventListener("click", find);
$("placeName").addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") $("findPlace").click(); });
$("takePlace").addEventListener("click", async () => {
  const frame = framed, say = (text) => { $("frameNote").textContent = text; };
  $("takePlace").disabled = true;
  try {
    const { dem, surface, photo, source, credit, missed } = await getGround(frame, say);
    let things = { houses: [], trees: [], areas: [] }, lost = missed;
    try { things = await getThings(dem, say); } catch (e) { lost = [...missed, `houses and trees: ${e.message}`]; }
    let green = null;
    if (photo) try { green = await getGreen(dem, surface, photo, say); } catch (e) { lost = [...lost, `aerial photo: ${e.message}`]; }
    say("Building the houses and trees ...");
    await new Promise((r) => setTimeout(r, 30));
    const made = build(things, { ...dem, rows: dem.nrows, cols: dem.ncols }, surface), n = made.count;
    S.objects = []; S.chosen = null;
    await openTerrain({ ...dem, credit: `Ground: ${source}. ${credit}. Houses, trees, lawns and water: \u00a9 OpenStreetMap contributors, Overture Maps Foundation (ODbL).` }, `Place ${frame.lat.toFixed(4)}, ${frame.lon.toFixed(4)}`);
    for (const [name, mesh] of [["houses", made.homes], ["trees", made.wood]]) if (mesh.raw.length) addMesh(name, mesh);
    if (!S.areas.length) { S.areas = things.areas.slice(-60).map((a) => ({ ...a, map: true })); rememberAreas(); }
    S.town = { terrain: S.terrain, streets: things.streets, dense: things.dense, green };
    objectsChanged();
    say("Asking for the mountains around ...");
    $("useFar").checked = true; await askAround();
    if (picked?.frame) takeSpace(picked); else S.space = null;
    document.querySelector('[data-mode="ground"]').click();                 // first the data, as layers; the sun when the person asks
    $("chooser").hidden = true; $("p-layers").open = true; foldMenu(false);
    $("objectInfo").textContent = `${things.houses.length} houses: roof measured for ${n.measured}; the others are blocks with a height told by the map for ${n.told}, by floors for ${n.floors}, estimated from pictures (Microsoft) for ${n.guessed}, assumed for ${n.assumed} (${made.usual.toFixed(0)} m as the others here, 4 m if under 50 m\u00b2). `
      + `${n.registered + n.derived} trees: ${n.registered} from the map, ${n.derived} measured from the surface model${n.left ? `; the ${n.left} lowest were left out` : ""}.${n.registered && !surface ? " Without a surface model every tree is assumed to be 8 m high, and houses can be several metres off." : ""}`;
    if (lost.length) status(`Not everything could be fetched: ${lost.join("; ")}.`, true);
  } catch (e) { say(`This place could not be fetched: ${e.message}.`); }
  $("takePlace").disabled = !framed;
});

/** The picked space on the terrain: its open cells, its outline in the plan, the chosen place at its middle, and the year's sun. */
function takeSpace(space) {
  const t = S.terrain, W = t.cols * t.cell, H = t.rows * t.cell, to = toMap(t.crs, t.originX + W / 2, t.originY - H / 2), roofs = active() && Int32Array.from(active().top, (f) => (f < active().solid ? f : -1));   // houses, not crowns, take ground from a space
  const cells = spaceCells(space, t, (la, lo) => { const [e, n] = to(la, lo); return [e - t.originX, t.originY - n]; }, roofs);
  if (!cells.length) { S.space = null; return status("The space has no open cell on this terrain.", true); }
  const mask = new Int32Array(t.rows * t.cols).fill(-1); for (const i of cells) mask[i] = 0;
  const [x, z] = [0, 1].map((k) => cells.reduce((s, i) => s + (k ? Math.floor(i / t.cols) : i % t.cols), 0) / cells.length);
  const middle = cells.reduce((b, i) => (Math.hypot((i % t.cols) - x, Math.floor(i / t.cols) - z) < Math.hypot((b % t.cols) - x, Math.floor(b / t.cols) - z) ? i : b), cells[0]);
  S.space = { ...space, cells, terrain: t, outline: outlineOf(mask) };
  $("windArea").options[1].disabled = false; $("windArea").value = "space";
  S.spot = onGround(middle); placeChanged();
  layers();
}
/** What the map shows over the picked space: its area, the mean, least and most. */
function spaceNote() {
  const s = S.space?.terrain === S.terrain && !S.space.off ? S.space : null;
  if (!s) return void ($("spaceNote").innerHTML = "");
  const got = S.got?.scene === active() && S.got.mode === S.mode + (energy() ? " energy" : "") ? S.got : null, air = airy() && airMap(S.mode === "calm" ? calmGot() : null);
  const [v, unit] = airy() ? (air ? [(i) => (S.mode === "wind" ? 100 * air.v[i] : air.v[i]), S.mode === "wind" ? " % of the open wind" : S.mode === "calm" ? " h a day of sun and weak wind" : $("feelWhat").value === "hour" ? " &deg;C felt" : " of 12 hours comfortable"] : [])
    : !got || S.mode === "ground" ? [] : energy() ? [(i) => got.gain[i], " kWh/m&sup2;"] : S.mode === "sky" ? [(i) => 100 * got.gain[i], " % of the sky"]
    : got.up ? [(i) => (100 * got.gain[i]) / got.up, S.mode === "now" ? " % in the sun" : " % of the sun time"] : [];
  let sum = 0, n = 0, low = Infinity, high = -Infinity;
  if (v) for (const i of s.cells) { const x = v(i); if (x === x) { sum += x; n++; low = Math.min(low, x); high = Math.max(high, x); } }
  const f = (x) => x.toLocaleString("en", { maximumFractionDigits: 1 }), area = Math.round(s.cells.length * S.terrain.cell ** 2).toLocaleString("en");
  $("spaceNote").innerHTML = `<b>${s.name || `The ${s.kind}`}</b>${s.name ? `, ${s.kind}` : ""}, ${area} m&sup2;${s.lines ? " open between the houses, up to 20 m from its middle" : ""}` + (n ? `: mean ${f(sum / n)}${unit}, from ${f(low)} to ${f(high)}.` : ".");
}

/** Everything loaded, as layers to switch on and off: the terrain, each object file, the ground areas, the mountains around, the picked space. */
function layers() {
  if (!S.terrain) return;
  const row = (name, about, on, flip) => {
    const label = document.createElement("label"), box = document.createElement("input"), text = document.createElement("span");
    label.className = "check"; box.type = "checkbox"; box.checked = on; box.disabled = !flip; text.textContent = `${name}${about ? `: ${about}` : ""}`;
    if (flip) box.onchange = () => { flip(box.checked); layers(); };
    label.append(box, " ", text);
    return label;
  };
  const list = [row("Terrain", `${S.terrain.cols} x ${S.terrain.rows} cells of ${S.terrain.cell} m`, true, null),
    ...S.objects.map((o) => row(o.name, `${(o.raw.length / 9).toLocaleString("en")} triangles`, o.on !== false, (v) => { o.on = v; objectsChanged(); }))];
  if (S.areas.length) list.push(row("Ground areas", `${S.areas.length}, lawns, water, paving`, !S.areasOff, (v) => { S.areasOff = !v; S.ground = null; render(); }));
  if (S.town?.terrain === S.terrain) list.push(row("Streets and yards", `${S.town.streets.length} pieces of street and path; unnamed ground between dense houses ${S.town.green ? "is garden or asphalt by an aerial photo" : "counts as asphalt"}`, !S.streetsOff, (v) => { S.streetsOff = !v; S.ground = null; render(); }));
  if (S.far?.key === farKey() || $("useFar").checked) list.push(row("Mountains around", "out to 100 km", $("useFar").checked, (v) => { $("useFar").checked = v; $("useFar").dispatchEvent(new Event("change")); }));
  if (S.space?.terrain === S.terrain) list.push(row(S.space.name || `The ${S.space.kind}`, `${S.space.kind}, its outline and figures`, !S.space.off, (v) => { S.space.off = !v; render(); }));
  $("layerList").replaceChildren(...list);
  $("b-layers").textContent = `${list.filter((l) => l.querySelector("input").checked).length} of ${list.length} on`;
}
$("runSun").addEventListener("click", () => document.querySelector('[data-mode="year"]').click());

// ---------------------------------------------------------------- to Blender and back
const COLOURS = { terrain: [0.55, 0.6, 0.46], wall: [0.82, 0.8, 0.76], roof: [0.62, 0.36, 0.28], crown: [0.23, 0.42, 0.18], trunk: [0.3, 0.21, 0.14], thing: [0.7, 0.7, 0.7] };
/** A terrain as corners and triangles, one corner every `step` cells, counted from its south-west corner (x east, y up, z south). */
function surfaceOf({ z, rows, cols, cell }, step) {
  const R = Math.floor((rows - 1) / step) + 1, C = Math.floor((cols - 1) / step) + 1, v = new Float32Array(3 * R * C), index = new Uint32Array(6 * (R - 1) * (C - 1));
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) v.set([(c * step + 0.5) * cell, z[r * step * cols + c * step], (r * step + 0.5 - rows) * cell], 3 * (r * C + c));
  for (let r = 0, k = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const a = r * C + c; for (const i of [a, a + C, a + 1, a + 1, a + C, a + C + 1]) index[k++] = i; }
  return { v, index };
}
const stepOf = ({ rows, cols }) => Math.ceil(Math.sqrt((rows * cols) / 1e6));   // at most a million corners go to Blender
/** The heights of a mesh over the cells of a terrain (tris: from its south-west corner); NaN beside it. */
function heightsOf(tris, t) {
  const out = new Float32Array(t.rows * t.cols).fill(NaN), H = t.rows * t.cell;
  covered(tris.map((v, i) => (i % 3 === 2 ? v + H : v)), (id, y) => { if (!(y <= out[id])) out[id] = y; }, t);
  return out;
}
/** The chosen day's sun for Blender, as text: { day, steps: [[minutes after local midnight, elevation, azimuth from the map's top], ...] } every 10 minutes it is up. */
const daySun = () => {
  const day = dayStart(), steps = [];
  for (let m = 0; m < 1440; m += 10) { const { elevation, azimuth } = sunPosition(day + 60 * m, lat(), lon()); if (elevation > 0) steps.push([m, +elevation.toFixed(3), +azimuth.toFixed(3)]); }
  return JSON.stringify({ day: new Date((day + tz() * 3600) * 1000).toISOString().slice(0, 10), clock: tz(), steps });
};
function sceneFile() {
  const t = S.terrain, H = t.rows * t.cell, { tris, part, names } = S.all, bodies = new Map();
  const about = { origin_E: t.originX, origin_N: t.originY - H, origin_H: 0, crs: t.crs ?? "", cell: t.cell, rows: t.rows, cols: t.cols, name: t.name, latitude: lat(), longitude: lon(), clock: tz(), credit: t.credit ?? "", sun: daySun() };
  const pieces = Array.from(names, () => []);
  part.forEach((q, i) => pieces[q].push(i));
  names.forEach((name, q) => {
    if (!pieces[q].length) return;
    const [, base, material] = /^(.*?)[\s_]+(wall|roof|crown|trunk)$/i.exec(name) ?? [null, name || "thing", "thing"], body = bodies.get(base) ?? { name: base, pieces: [] };
    body.pieces.push({ material: material.toLowerCase(), tris: Float32Array.from({ length: 9 * pieces[q].length }, (_, j) => tris[9 * pieces[q][Math.floor(j / 9)] + (j % 9)] - (j % 3 === 2 ? H : 0)) });
    bodies.set(base, body);
  });
  return writeGLB([{ name: "terrain", extras: about, pieces: [{ material: "terrain", ...surfaceOf(t, stepOf(t)) }] }, ...bodies.values()], COLOURS, about);
}
const tellBlender = (text) => { $("blendNote").textContent = text; };
const fileName = (end) => `${S.terrain.name.replace(/\.(tiff?|blend|glb)$/i, "").replace(/[\\/:*?"<>|]/g, "")}${end}`;
function keep(blob, name) {                                                 // into the browser's download folder
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
async function viaBlender(way, data) {
  const r = await fetch(`/blend/${way}`, { method: "POST", body: data });
  if (!r.ok) throw new Error(await r.text());
  return r.blob();
}
for (const [id, end] of [["toBlend", ".blend"], ["toGLB", ".glb"]]) $(id).addEventListener("click", async () => {
  if (!S.terrain) return;
  $(id).disabled = true; tellBlender(id === "toBlend" ? "Blender is writing the file in the background ..." : "Writing the file ...");
  await new Promise((r) => setTimeout(r, 30));
  try {
    const glb = sceneFile(), name = fileName(end);
    keep(id === "toBlend" ? await viaBlender("save", glb) : glb, name);
    tellBlender(`Saved as "${name}" in the browser's download folder. Change it in Blender, save it, and open it here.`);
  } catch (e) { tellBlender(`The file could not be written: ${e.message}.`); }
  $(id).disabled = false;
});
async function openScene(file) {
  $("p-blender").open = true; foldMenu(false); tellBlender(/\.blend$/i.test(file.name) ? "Blender is reading the file in the background ..." : "Reading the file ...");
  await new Promise((r) => setTimeout(r, 30));
  try {
    const buf = /\.blend$/i.test(file.name) ? await (await viaBlender("read", file)).arrayBuffer() : await file.arrayBuffer(), m = readMesh(buf, "scene.glb");
    const land = m.names.map((x) => /^terrain\b/i.test(x)), about = Object.values(m.extras).find((x) => x.rows && x.origin_E !== undefined), pick = (want) => { const list = []; m.parts.forEach((q, i) => { if (land[q] === want) list.push(i); }); const used = [...new Set(list.map((i) => m.parts[i]))], place = new Map(used.map((q, k) => [q, k])); return { raw: Float64Array.from({ length: 9 * list.length }, (_, j) => m.raw[9 * list[Math.floor(j / 9)] + (j % 9)]), parts: Uint32Array.from(list, (i) => place.get(m.parts[i])), names: used.map((q) => m.names[q]), extras: m.extras }; };
    const ground = pick(true).raw, things = pick(false);
    let news = ground.length && !about ? "Its terrain was left out: open that as a GeoTIFF. " : "";
    if (ground.length && about) {
      const t = S.terrain, same = t && t.rows === about.rows && t.cols === about.cols && Math.abs(t.originX - about.origin_E) < 0.01 && Math.abs(t.originY - about.rows * about.cell - about.origin_N) < 0.01;
      const base = same ? t : { rows: about.rows, cols: about.cols, cell: about.cell }, now = heightsOf(Float32Array.from(ground), base);
      let z = now, moved = 0;
      if (same) {                                                           // only what changed in Blender changes here: finer detail than went out stays
        const { v, index } = surfaceOf(t, stepOf(t)), was = heightsOf(Float32Array.from({ length: 3 * index.length }, (_, j) => v[3 * index[Math.floor(j / 3)] + (j % 3)]), t);
        z = t.z.slice();
        for (let i = 0; i < z.length; i++) { const d = now[i] - was[i]; if (Math.abs(d) > 0.02) { z[i] += d; moved++; } }
      }
      if (!same || moved) {
        S.objects = []; S.chosen = null;
        await openTerrain({ z, nrows: about.rows, ncols: about.cols, cell: about.cell, originX: about.origin_E, originY: about.origin_N + about.rows * about.cell, crs: about.crs || undefined, credit: about.credit }, about.name, about.crs ? undefined : [about.latitude, about.longitude]);
        if (!about.crs) $("tz").value = about.clock;
      }
      news = !same ? "The terrain came from the file. " : moved ? `The terrain changed on ${moved.toLocaleString("en")} cells. ` : "The terrain is unchanged. ";
      S.objects = []; S.chosen = null;
    } else if (!S.terrain) throw new Error("it holds no terrain from this tool; open a terrain first");
    if (things.raw.length) addMesh(file.name, things);
    objectsChanged();
    const bodies = new Set(things.names.map((x) => x.replace(/[\s_]+(wall|roof|crown|trunk)(\.\d+)?$/i, "")));
    tellBlender(`${file.name}: ${news}${about ? "" : "Added to what is there: "}${bodies.size.toLocaleString("en")} object${bodies.size === 1 ? "" : "s"}${about ? " are there now" : ""}.`);
  } catch (e) { tellBlender(`${file.name} could not be read: ${e.message}.`); }
}
$("fromBlend").addEventListener("click", () => $("blendFile").click());
$("blendFile").addEventListener("change", async () => { const f = $("blendFile").files[0]; if (f) await openScene(f); $("blendFile").value = ""; });
// only the server on this computer can run Blender; started without a window, it ends when no page has asked for 3 minutes
fetch("/blend").then((r) => { if (r.ok) setInterval(() => fetch("/alive").catch(() => {}), 60000); return r.ok ? r.text() : ""; }).catch(() => "").then((version) => {
  $("b-blender").textContent = version && /^\d/.test(version) ? `version ${version}` : "GLB only";
  if (!/^\d/.test(version)) { $("toBlend").hidden = true; $("blendFile").accept = ".glb"; }
});

// ---------------------------------------------------------------- the menu: folds away, moves by its header
function menuRoom() {                                                       // the width the menu takes from the map, if it stands at the left
  const r = $("sidebar").getBoundingClientRect();
  return innerWidth > 760 && r.width && r.left < 40 ? r.right + 16 : 0;
}
function layout() {                                                         // the band and an unmoved map use the room the menu leaves
  document.body.classList.toggle("wide", !menuRoom());
  if (!S.terrain) return;
  if (S.fitted) fit();
  render();                                                                 // also repaints the 3D view
}
function foldMenu(min) {
  if ($("sidebar").classList.contains("min") === min) return;
  $("sidebar").classList.toggle("min", min);
  $("fold").textContent = min ? "\u2630" : "\u229F";
  layout();
}
$("fold").addEventListener("click", () => foldMenu(!$("sidebar").classList.contains("min")));
addEventListener("keydown", (e) => {
  if (S.drawing && (e.key === "Escape" || e.key === "Enter")) { e.preventDefault(); return e.key === "Enter" ? closeArea() : draw(false); }
  if (e.key === "Escape" && !e.target.closest?.("input")) $("fold").click();
});
const head = document.querySelector("#sidebar header");
let grab = null;
head.addEventListener("pointerdown", (e) => {
  if (e.target.closest("a, button")) return;                               // the logo and the title are links; Explain is a button
  grab = { x: e.clientX - $("sidebar").offsetLeft, y: e.clientY - $("sidebar").offsetTop };
  $("sidebar").classList.add("dragging");
  try { head.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
});
head.addEventListener("pointermove", (e) => {
  if (!grab) return;
  $("sidebar").style.left = `${Math.max(4, Math.min(innerWidth - 60, e.clientX - grab.x))}px`;
  $("sidebar").style.top = `${Math.max(4, Math.min(innerHeight - 40, e.clientY - grab.y))}px`;
});
for (const end of ["pointerup", "pointercancel"]) head.addEventListener(end, () => {
  if (!grab) return;
  grab = null;
  $("sidebar").classList.remove("dragging");
  layout();
});
if (innerWidth <= 760) foldMenu(true);                                      // on a phone the map comes first

async function sample() {
  status("Loading the sample ...");
  const r = await fetch("sample/Schlosspark Ambras - ground - 0.5 m - 2020.tif");   // from DL-TerrainSampleData, sample 26
  if (!r.ok) return status("The sample file is not beside the page.", true);
  const dem = readElevation(await r.arrayBuffer(), { name: "Schlosspark Ambras" });
  await openTerrain({ ...dem, credit: "Datenquelle: Land Tirol - data.tirol.gv.at (CC BY 4.0)." }, "Sample: Schlosspark Ambras, Innsbruck");
}
$("sample").addEventListener("click", sample);
const now = () => { S.year = new Date(Date.now() + tz() * 3600e3).getUTCFullYear(); S.t = Math.floor(Date.now() / 1000 / STEP) * STEP; };
$("now").addEventListener("click", () => { if (!S.terrain) return; const y = S.year; now(); if (S.year !== y) placeChanged(); else render(); });
now();                                                                      // the tool opens at the present moment
$("choose").click();                                                        // the tool opens on the map, to find the site; the sample loads behind it
sample().then(() => {                                                       // at night the present moment is dark: the year's sun instead
  if (S.terrain && sunPosition(S.t, lat(), lon()).elevation <= 0) { document.querySelector('[data-mode="year"]').click(); status("The sun is down here now, so the tool opens on the year's sun. \"Shadow now\" shows the present moment."); }
});
