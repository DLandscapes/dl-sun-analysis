// DL Sun Analysis - for browsers whose graphics card cannot cast the rays (core/js/caster.js): the same two steps on the
// processor. It shares the rays among helpers (worker.js), one for each processor core but one. Receiver i belongs
// to helper i % helpers, so that each has a fair part of the busy places.

import { horizon, skyView } from "../../core/js/terrain.js";

const STEP = 40;                                                            // directions a helper is asked for at a time

export function createPool(nDir) {
  const W = Math.max(1, Math.min(20, (navigator.hardwareConcurrency || 4) - 1));
  const helpers = Array.from({ length: W }, () => {
    const w = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    let last = Promise.resolve();                                           // one question at a time, in order
    return (message) => (last = last.then(() => new Promise((done, fail) => {
      w.onmessage = (e) => done(e.data); w.onerror = fail;
      w.postMessage(message);
    })));
  });
  const part = (a, k, size, rows = 1) => {                                  // helper k's part of `rows` lists of receivers
    const n = a.length / size / rows, m = Math.ceil((n - k) / W), out = new Float32Array(m * size * rows);
    for (let r = 0; r < rows; r++) for (let i = 0; i < m; i++) for (let j = 0; j < size; j++) out[(r * m + i) * size + j] = a[(r * n + k + i * W) * size + j];
    return out;
  };
  let turn = 0, cells = 0, faceCount = 0, ready, T, ground;

  /** Take a terrain, with its normals from slopes(). Returns the share of the sky each cell sees, objects not counted. */
  async function terrain(next, n) {
    const { z, rows, cols, cell } = T = next; cells = rows * cols;
    ground = { n, H: horizon(T, nDir), p: Float32Array.from({ length: 3 * cells }, (_, j) => { const i = Math.floor(j / 3), k = j % 3; return k === 1 ? z[i] : ((k ? Math.floor(i / cols) : i % cols) + 0.5) * cell; }) };
    return skyView(ground.H, nDir, cells);
  }
  /** Take the objects: the tree of boxes or null, the faces { p, n } */
  function objects(tree, faces) {
    const { p, n, H } = ground;
    turn++; faceCount = faces.p.length / 3;
    ready = Promise.all(helpers.map((ask, k) => ask({ terrain: T, nDir, tree, ground: { p: part(p, k, 3), n: part(n, k, 3), oneSided: true, H: part(H, k, 1, nDir) },
                                                      faces: { p: part(faces.p, k, 3), n: part(faces.n, k, 3) } })));
  }

  /** lists: [{ dirs, season }]. Sums of `gather` over all receivers: { gain, ground } = lit and lost on the ground, { lit, lost } on faces - or null if a later call took over. */
  async function run(lists, kind, progress) {              // kind: { cosine, energy, near (see worker.js) }
    const me = ++turn, out = { gain: new Float32Array(cells), ground: new Float32Array(cells), lit: new Float32Array(faceCount), lost: new Float32Array(faceCount) };
    await ready;
    const batches = [];
    for (const { dirs, season } of lists) for (let j = 0; j < dirs.length; j += 3 * STEP) batches.push({ dirs: dirs.slice(j, j + 3 * STEP), season, ...kind });
    let done = 0;
    await Promise.all(helpers.map(async (ask, k) => {
      for (const batch of batches) {
        if (me !== turn) return;
        const got = await ask(batch);
        for (const key in out) got[key].forEach((v, i) => { out[key][k + i * W] += v; });
        progress(++done / (batches.length * W));
      }
    }));
    return me === turn ? out : null;
  }
  return { terrain, objects, run, stop: () => { turn++; } };
}
