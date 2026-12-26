// DL Sun Analysis - shares the work of comfort.js among the processor's cores: each helper takes a band of the terrain, with
// the 5 m beyond its edges that people in it can see.
let helpers = null, last = Promise.resolve();                                // one question after the other

/** As `feel` in comfort.js with the ground seen from groundSeen: { mean, easy } for every cell.
 *  ground: { kinds, of } - the names of the kinds and each cell's number among them. */
export const feelAll = (...ask) => (last = last.catch(() => {}).then(() => share(...ask)));
async function share(states, { kinds, of }, sun, sky, winds, { rows, cols, cell }) {
  helpers ??= Array.from({ length: Math.max(1, Math.min(16, (navigator.hardwareConcurrency || 4) - 1)) }, () => new Worker(new URL("./feelworker.js", import.meta.url), { type: "module" }));
  const out = { mean: new Float32Array(rows * cols).fill(NaN), easy: new Float32Array(rows * cols).fill(NaN) }, pad = Math.ceil(5 / cell) + 1;
  // bands of equal work: only cells with a known wind count
  const known = Array.from({ length: rows }, (_, r) => { let n = 0; for (let i = r * cols; i < (r + 1) * cols; i++) if (winds[0][i] === winds[0][i]) n++; return n; }), all = known.reduce((s, v) => s + v, 0), cuts = [0];
  for (let r = 0, sum = 0; r < rows; r++) { sum += known[r]; if (cuts.length < helpers.length && sum >= (cuts.length * all) / helpers.length) cuts.push(r + 1); }
  cuts.push(rows);
  await Promise.all(cuts.slice(1).map((to, k) => {
    const from = cuts[k], a = Math.max(0, from - pad), b = Math.min(rows, to + pad), band = (v) => v.slice(a * cols, b * cols);
    return to === from ? null : new Promise((done, fail) => {
      helpers[k].onmessage = ({ data }) => { out.mean.set(data.mean, from * cols); out.easy.set(data.easy, from * cols); done(); };
      helpers[k].onerror = fail;
      helpers[k].postMessage({ states, kinds, of: band(of), sun: band(sun), sky: band(sky), winds: winds.map(band), rows: b - a, cols, cell, first: from - a, last: to - a });
    });
  }));
  return out;
}
