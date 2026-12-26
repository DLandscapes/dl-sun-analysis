// THE SUITE of the browser core. node tests/selftest.mjs  (from code/core/js)
// The browser modules must reproduce the shared vectors written by the Python reference.

import { readFileSync } from "node:fs";
import { sunPosition } from "../sun.js";
import { horizon, skyView, calendar } from "../terrain.js";
import { buildTree, meet, split, faces, horizonAt, gather, sunSteps, skySteps, calendarBehind, slopes } from "../objects.js";
import { between, liftOf, shadowAt, shadowNet } from "../far.js";
import { clearSky, cloudShares, energySteps, most } from "../energy.js";
import { clockAt } from "../clock.js";
import { vapour, feltIn, groundRise, groundSeen, radiantIn, keepHours, moments, feel } from "../comfort.js";

const V = JSON.parse(readFileSync(new URL("../../vectors/vectors - 001.json", import.meta.url), "utf8"));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`); if (!ok) failed++; };
const maxDiff = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0);
const azDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// sun position
let dEl = 0, dAz = 0, dGeo = 0;
for (const [t, lat, lon, el, az, geo] of V.sun.rows) {
  const s = sunPosition(t, lat, lon);
  dEl = Math.max(dEl, Math.abs(s.elevation - el)); dGeo = Math.max(dGeo, Math.abs(s.geometric - geo));
  if (Math.abs(geo) < 89) dAz = Math.max(dAz, azDiff(s.azimuth, az));
}
check(`sun position, ${V.sun.rows.length} rows`, Math.max(dEl, dAz, dGeo) <= V.sun.tolerance_deg, `largest difference ${Math.max(dEl, dAz, dGeo).toExponential(1)} deg`);

// terrain
const T = V.terrain, n = T.rows * T.cols, z = new Float64Array(n);
for (let r = 0; r < T.rows; r++) for (let c = 0; c < T.cols; c++) z[r * T.cols + c] = 20 * Math.exp(-((c - 12) ** 2 + (r - 10) ** 2) / 40) + 0.3 * c + 5 * Math.sin(r / 3);
const H = horizon({ z, rows: T.rows, cols: T.cols, cell: T.cell }, T.n_dir);
let dH = 0;
T.horizon.forEach((row, k) => { dH = Math.max(dH, maxDiff(row, H.subarray(k * n, (k + 1) * n))); });
check("terrain horizon", dH <= T.tolerance_deg, `largest difference ${dH.toExponential(1)} deg`);
check("sky view", maxDiff(T.sky_view, skyView(H, T.n_dir, n)) <= 1e-5);
const L = T.lit, day = sunSteps(L.lat, L.lon, L.start_s, L.end_s, L.step_s), up = day.length / 3, lit = gather(day, { p: new Float32Array(3 * n), n: null, H }, T.n_dir, null).lit;
// a cell whose horizon lies within the tolerance of the sun's height may flip: allow one step in a few cells
const flips = L.share.filter((x, i) => Math.abs(x - (100 * lit[i]) / up) > L.tolerance_percent).length;
check("sun hours of one day", up === L.up && flips <= n * 0.002, `steps with sun ${up}, cells that differ ${flips}`);
const K = T.calendar, cal = calendar(H, T.n_dir, n, K.cell, L.lat, L.lon, K.year_start_s, K.days, K.step_s);
const same = [...K.values].filter((ch, i) => +ch === cal[i]).length;
check("sun calendar of one place", K.values.length - same <= 2, `${K.values.length - same} of ${K.values.length} steps differ`);

// objects
const O = JSON.parse(readFileSync(new URL("../../vectors/vectors - 002.json", import.meta.url), "utf8"));
const tris = Float32Array.from(O.tris), tree = buildTree(tris), own = faces(tris);
const differ = (a, b) => a.filter((x, i) => x !== b[i]).length;
const ground = new Float32Array(n * 3).map((_, i) => [((Math.floor(i / 3) % T.cols) + 0.5) * T.cell, z[Math.floor(i / 3)], (Math.floor(i / 3 / T.cols) + 0.5) * T.cell][i % 3]);
const dirs = sunSteps(O.lat, O.lon, O.start_s, O.end_s, O.step_s);
const g = gather(dirs, { p: ground, n: null, H }, T.n_dir, tree);
check("ground behind objects", dirs.length / 3 === O.steps_with_sun && differ(O.ground_lost, g.lost) <= n * 0.002, `${differ(O.ground_lost, g.lost)} of ${n} cells differ`);
const fH = horizonAt({ z, rows: T.rows, cols: T.cols, cell: T.cell }, own.p, T.n_dir);
check("terrain horizon at faces", maxDiff(O.face_horizon, fH) <= 1e-2, `largest difference ${maxDiff(O.face_horizon, fH).toExponential(1)} deg`);
const f = gather(dirs, { ...own, H: fH }, T.n_dir, tree);
check("sun on faces", differ(O.face_lit, f.lit) + differ(O.face_lost, f.lost) === 0, `${O.face_lit.length} faces`);
check("open sky on faces", maxDiff(O.face_sky, gather(skySteps(), { ...own, H: fH }, T.n_dir, tree, true).lit) <= 1e-4);
const cut = split(tris, 1, 1e5), area = (t) => { let s = 0; for (let i = 0; i < t.length; i += 9) { const e = [0, 1, 2].map((k) => t[i + 3 + k] - t[i + k]), h = [0, 1, 2].map((k) => t[i + 6 + k] - t[i + k]); s += Math.hypot(e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]) / 2; } return s; };
check("cutting faces keeps their area", Math.abs(area(cut.tris) / area(tris) - 1) < 1e-4, `${tris.length / 9} -> ${cut.tris.length / 9} faces`);
let off = 0;                                                                // the tree of boxes against asking every triangle
for (let i = 0; i < 5000; i++) {
  const q = [80 * Math.random(), 30 * Math.random(), 60 * Math.random()], d = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
  let near = Infinity;
  for (let k = 0; k < tris.length; k += 9) near = Math.min(near, meet({ box: new Float64Array([-1e9, -1e9, -1e9, 1e9, 1e9, 1e9]), link: new Int32Array([0, 1]), tris: tris.subarray(k, k + 9), part: [0] }, ...q, ...d)?.t ?? Infinity);
  if (Math.abs((meet(tree, ...q, ...d)?.t ?? Infinity) - near) > 1e-6) off++;
}
check("nearest triangle", off === 0, "5000 random rays");
const i0 = O.ground_lost.indexOf(Math.max(...O.ground_lost)), y0 = O.start_s;
const c1 = calendar(H, T.n_dir, n, i0, O.lat, O.lon, y0, 1, O.step_s), c2 = calendarBehind(c1, tree, ground.subarray(3 * i0, 3 * i0 + 3), null, O.lat, O.lon, y0, O.step_s).cal;
check("calendar behind objects", c2.filter((v) => v === 3).length === O.ground_lost[i0], `${O.ground_lost[i0]} steps behind an object`);

const leafy = buildTree(tris, O.part, [O.share, O.share.map(() => 0)]);
const tg = gather(dirs, { p: ground, n: null, H }, T.n_dir, leafy), tf = gather(dirs, { ...own, H: fH }, T.n_dir, leafy);
const offT = O.ground_lit_through.filter((x, i) => Math.abs(x - tg.lit[i]) > 1e-4).length;
check("light through crowns, ground", offT <= n * 0.002, `${offT} of ${n} cells differ`);
check("light through crowns, faces", maxDiff(O.face_lit_through, tf.lit) <= 1e-4);
check("the bare season has its own shares", differ(g.lost, gather(dirs, { p: ground, n: null, H }, T.n_dir, leafy, false, 1).lost) === 0);

// energy
const E = JSON.parse(readFileSync(new URL("../../vectors/vectors - 003.json", import.meta.url), "utf8"));
const dSky = Math.max(...E.clear_sky.rows.map(([t, e, a, l, beam, sky]) => { const s = clearSky(t, e, a, l); return Math.max(Math.abs(s.beam - beam), Math.abs(s.sky - sky)); }));
check("clear sky", dSky <= 1e-6, `largest difference ${dSky.toExponential(1)} W/m2`);
const rel = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0);
const eg = gather(E.dirs, { p: ground, n: slopes({ z, rows: T.rows, cols: T.cols, cell: T.cell }), H, oneSided: true }, T.n_dir, tree, true).lit;
const ef = gather(E.dirs, { ...own, H: fH }, T.n_dir, tree, true).lit;
const offE = E.ground.filter((x, i) => Math.abs(x - eg[i]) > 1e-4).length;
check("energy on ground", offE <= n * 0.002, `${offE} of ${n} cells differ, most ${Math.max(...E.ground).toFixed(2)} kWh/m2`);
check("energy on faces", rel(E.face, ef) <= 1e-4, `largest difference ${rel(E.face, ef).toExponential(1)} kWh/m2`);
check("no surface gets more than the most possible", Math.max(...eg, ...ef) <= most(E.dirs) * 1.005, `${Math.max(...eg, ...ef).toFixed(2)} of ${most(E.dirs).toFixed(2)} kWh/m2`);
const south = energySteps(-40, 0, [O.start_s], 1800, 0, "clean"), north = energySteps(40, 0, [O.start_s], 1800, 0, "clean");
check("near the equinox both halves of the globe get alike", Math.abs(most(south) / most(north) - 1) < 0.05, `${most(south).toFixed(2)} and ${most(north).toFixed(2)} kWh/m2`);

const cs = cloudShares(E.clouds, O.lat, O.lon, E.clouds.altitude, "clean");
check("clouds' shares", Math.max(rel(E.clouds.beam, cs.beam), rel(E.clouds.sky, cs.sky)) <= 1e-6);
// a year on open level ground must bring the record's own energy (light from 7 to 17 h only: at 20 degrees north the sun is up then all year)
const real = { direct: Array.from({ length: 288 }, (_, i) => Math.max(0, 400 * Math.sin(((i % 24) - 6) / 11 * Math.PI))), diffuse: Array.from({ length: 288 }, (_, i) => Math.max(0, 100 * Math.sin(((i % 24) - 6) / 11 * Math.PI))) };
const year = energySteps(20, 0, Array.from({ length: 365 }, (_, d) => Date.UTC(2025, 0, 1 + d) / 1000), 600, 0, "clean", 1, cloudShares(real, 20, 0, 0, "clean"));
const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], want = days.reduce((s, d, k) => s + d * real.direct.slice(24 * k, 24 * k + 24).reduce((a, v, j) => a + v + real.diffuse[24 * k + j], 0), 0) / 1000;
const gotYear = gather(year, { p: new Float32Array(3), n: null, H: new Float32Array(4) }, 4, null, true).lit[0];
check("a cloudy year brings the record's energy", Math.abs(gotYear / want - 1) < 0.01, `${gotYear.toFixed(0)} and ${want.toFixed(0)} kWh/m2`);

// land outside the terrain
const F = JSON.parse(readFileSync(new URL("../../vectors/vectors - 006.json", import.meta.url), "utf8")), [fw, fh] = F.size;
const land = (x, y) => 400 * Math.exp(-((x - 900) ** 2 + (y + 500) ** 2) / 4e5) + 2500 * Math.exp(-((x + 9000) ** 2 + (y - 4000) ** 2) / 8e6) + 30 * Math.sin(x / 150) * Math.cos(y / 210) + 40;
const levels = F.cells.map((cell) => ({ cell, n: F.n, z: Float64Array.from({ length: F.n ** 2 }, (_, i) => land(((i % F.n) - F.n / 2 + 0.5) * cell, (Math.floor(i / F.n) - F.n / 2 + 0.5) * cell)) }));
const site = { rows: fh / 10, cols: fw / 10, cell: 10, far: { levels, lift: F.lift } }, dFar = Math.max(...F.rows.map(([x, y, el, az, want]) => Math.abs(shadowAt(site, x + fw / 2, y + fh / 2, el, az) - want)));
check("a distant mountain's shadow", dFar <= F.tolerance_m, `${F.rows.length} rows, largest difference ${dFar.toExponential(1)} m`);
site.z = Float32Array.from({ length: site.rows * site.cols }, (_, i) => land(((i % site.cols) + 0.5) * 10 - fw / 2, (Math.floor(i / site.cols) + 0.5) * 10 - fh / 2) + 300);
check("far land lifted to the terrain", Math.abs(liftOf(site, levels) - 300) < 1, `${liftOf(site, levels).toFixed(2)} of 300 m`);
const low = [8, 287, 1], net = shadowNet(site, low[0], low[1]), spot = [155, 85], tops = [between(net, site, ...spot), shadowAt(site, ...spot, low[0], low[1])];
const two = { p: Float32Array.of(155, tops[1] - 5, 85, 155, tops[1] + 5, 85), n: null, H: new Float32Array(2 * 4), T: site };
check("its top parts shade from sun", Math.abs(tops[0] - tops[1]) < 1 && gather(low, two, 4, null).lit.join() === "0,1", `net ${tops[0].toFixed(1)}, sight line ${tops[1].toFixed(1)} m`);

// comfort
const B = JSON.parse(readFileSync(new URL("../../vectors/vectors - 005.json", import.meta.url), "utf8"));
let worst = 0;
for (const [ground, other, ta, td, cloud, beam, diffuse, el, sun, sky, wind, high, hour, half, clearness, part, lit, litOther, rise, tr, felt] of B.rows) {
  const e = vapour(td), [r, r2] = [ground, other].map((k) => groundRise(k, high, hour, half, clearness)), q = radiantIn({ ta, e, cloud, beam, diffuse, el }, [ground, other], [r, r2])(sun, sky, [part, lit, 1 - part, litOther], 0);
  worst = Math.max(worst, Math.abs(r - rise), Math.abs(q - tr), Math.abs(feltIn(ta, e)(wind, q) - felt));
}
check("felt and radiant temperature", worst <= B.tolerance, `${B.rows.length} rows, largest difference ${worst.toExponential(1)} degrees`);
check("the ground seen", maxDiff(B.view.seen, groundSeen(B.view.kind, B.view.sun, B.view, 3)) <= 1e-6);
const border = groundSeen(Array.from({ length: 900 }, (_, i) => +(i % 30 >= 15)), new Float32Array(900).fill(1), { rows: 30, cols: 30, cell: 0.2 }, 2), atBorder = (border[4 * (15 * 30 + 14)] + border[4 * (15 * 30 + 15)]) / 2;
check("at a border half of each", Math.abs(atBorder - 0.5) < 0.01, atBorder.toFixed(3));
// ten made-up years of one unchanging hour must come back as that hour; sun warms, wind and shade cool, height cools
const many = 24 * 400, flat = (v) => Array(many).fill(v), kept = keepHours(2016, 100, { air: flat(15), dew: flat(8), cloud: flat(30), wind: flat(4), from: flat(225), direct: flat(300), diffuse: flat(120) });
const at12 = (height) => moments(kept, 5, 12, 47.3, 11.4, height), m12 = at12(100), wide = Array.from({ length: 8 }, () => Float32Array.of(1, 1, 0.2, NaN));
const lone = feel(m12, ["grass"], Float32Array.of(1, 1, 1, 0, 1, 1, 1, 1), Float32Array.of(1, 0, 1, 1), Float32Array.of(1, 1, 1, 1), wide).mean;
check("a month's hours", m12.length === 6 && m12[0].ta === 15 && m12[0].from === 5 && Math.abs(at12(1100)[0].ta - 8.5) < 1e-9 && lone[2] > lone[0] + 2 && lone[0] > lone[1] + 2 && Number.isNaN(lone[3]), `sun ${lone[0].toFixed(1)}, shade ${lone[1].toFixed(1)}, sun and shelter ${lone[2].toFixed(1)} degrees in air of 15`);

const clocks = [[45.92, 6.87, 1], [69.65, 18.96, 1], [38.72, -9.14, 0], [28.61, 77.21, 5.5], [32.78, -96.8, -6], [-45.03, 168.66, 12], [0, -150, -10]].filter(([la, lo, want]) => clockAt(la, lo) !== want);
check("the clock of a place", !clocks.length, clocks.join(" / ") || "7 places");

console.log(failed ? `${failed} check(s) FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
