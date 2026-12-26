// The graphics card's rays against objects.js and terrain.js, on the shared vectors' terrain and objects. In a browser.
import { createCaster } from "../caster.js";
import { horizon, skyView } from "../terrain.js";
import { buildTree, faces, gather, horizonAt, skySteps, slopes, sunSteps } from "../objects.js";

const read = async (name) => (await fetch(new URL(`../../vectors/${name}.json`, import.meta.url))).json();
export async function compare() {
  const { terrain: T } = await read("vectors - 001"), O = await read("vectors - 002"), n = T.rows * T.cols, z = new Float32Array(n);
  for (let r = 0; r < T.rows; r++) for (let c = 0; c < T.cols; c++) z[r * T.cols + c] = 20 * Math.exp(-((c - 12) ** 2 + (r - 10) ** 2) / 40) + 0.3 * c + 5 * Math.sin(r / 3);
  const ground = { z, rows: T.rows, cols: T.cols, cell: T.cell }, H = horizon(ground, 72), up = slopes(ground), p = Float32Array.from({ length: 3 * n }, (_, j) => { const i = Math.floor(j / 3); return [((i % T.cols) + 0.5) * T.cell, z[i], (Math.floor(i / T.cols) + 0.5) * T.cell][j % 3]; });
  const tris = Float32Array.from(O.tris), m = tris.length / 9, part = Uint32Array.from({ length: m }, (_, i) => Math.floor(i / 4)), share = Array.from({ length: Math.ceil(m / 4) }, (_, i) => [0, 0.3, 0.6][i % 3]);
  const tree = buildTree(tris, part, [share, share.map((v) => v / 2)]), own = faces(tris), fH = horizonAt(ground, own.p, 72), caster = createCaster(72), out = [], open = {};
  const say = (name, ok, text) => out.push(`${ok ? "ok  " : "FAIL"} ${name} ${text}`), off = (a, b, by) => { let worst = 0, bad = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d; if (d > by) bad++; } return [worst, bad / a.length]; };
  const sky = await caster.terrain(ground, up), [s] = off(sky, skyView(H, 72, n), 1);
  say("sky share of the terrain", s < 1e-3, `largest difference ${s.toExponential(1)}`);
  caster.objects(tree, own);
  // a ridge 600 m to the south-west, a hill to the south-east: their shadows' edges cross the terrain
  const around = { lift: 0, levels: [{ n: 128, cell: 20, z: Float32Array.from({ length: 16384 }, (_, i) => { const x = ((i % 128) - 63.5) * 20, y = (Math.floor(i / 128) - 63.5) * 20; return 220 * Math.exp(-(((x - y + 900) / 160) ** 2)) * (1 + 0.5 * Math.sin((x + y) / 90)) + 150 * Math.exp(-((x - 500) ** 2 + (y - 500) ** 2) / 2e4); }) }] };
  const sun = sunSteps(O.lat, O.lon, O.start_s, O.end_s, O.step_s);
  // a ray that just touches an edge, or a horizon within the card's 0.01 degrees, may fall the other way: few cells, one step each
  for (const [name, dirs, season, cosine, energy, far = null] of [["sun of a day, leaves", sun, 0, false, false], ["energy, bare", sun, 1, true, true], ["open sky", skySteps(), 0, true, false], ["sun of a day, mountains around", sun, 0, false, false, around], ["open sky, mountains around", skySteps(), 0, true, false, around]]) {
    ground.far = far;
    const got = await caster.run([{ dirs, season }], { cosine, energy }), g = gather(dirs, { p, n: energy ? up : null, H, oneSided: energy, T: ground }, 72, tree, cosine, season), f = gather(dirs, { ...own, H: fH, T: ground }, 72, tree, cosine, season);
    const plain = open[dirs === sun] ??= got.gain;                          // the same light without mountains
    if (far) { const less = got.gain.filter((v, i) => plain[i] - v > 0.02).length, kinds = new Set(got.gain.map((v) => Math.round(50 * v))).size; say(`${name}: they take light`, less > 0 && kinds > 1, `from ${less} of ${n} cells, ${kinds} different amounts left`); }
    for (const [what, a, b] of [["ground reached", got.gain, g.lit], ["ground lost", got.ground, g.lost], ["faces reached", got.lit, f.lit], ["faces lost", got.lost, f.lost]]) {
      const by = cosine && !energy ? 2e-3 : 0.02, [worst, bad] = off(a, b, by);
      say(`${name}: ${what}`, bad <= 0.01, `${(100 * bad).toFixed(2)} % of the places differ by more than ${by}, at most ${worst.toFixed(3)}`);
    }
  }
  return out.join("\n");
}
