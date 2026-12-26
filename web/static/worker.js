// DL Sun Analysis - one of several helpers that send the rays. Each holds its share of the ground cells and faces.
import { horizonAt, gather } from "../../core/js/objects.js";

let S;
onmessage = ({ data }) => {
  if (data.terrain) {
    S = data;
    S.faces.H = horizonAt(S.terrain, S.faces.p, S.nDir); S.faces.T = S.ground.T = S.terrain;
    return postMessage(null);
  }
  if (data.near) {                                                          // level ground in a circle [x, z, radius] only, no faces
    const [x, z, r] = data.near, { p, H } = S.ground, all = p.length / 3, none = new Float32Array();
    if (S.near !== data.near.join()) {
      S.near = data.near.join();
      S.cells = Uint32Array.from({ length: all }, (_, i) => i).filter((i) => Math.hypot(p[3 * i] - x, p[3 * i + 2] - z) < r);
      const m = S.cells.length;
      S.round = { T: S.terrain, p: Float32Array.from({ length: 3 * m }, (_, j) => p[3 * S.cells[Math.floor(j / 3)] + (j % 3)]), n: null, H: Float32Array.from({ length: S.nDir * m }, (_, j) => H[Math.floor(j / m) * all + S.cells[j % m]]) };
    }
    const lit = gather(data.dirs, S.round, S.nDir, S.tree, data.cosine, data.season).lit, gain = new Float32Array(all);
    S.cells.forEach((i, j) => { gain[i] = lit[j]; });
    return postMessage({ gain, ground: none, lit: none, lost: none });
  }
  // energy falls on the ground's slope; hours and open sky are told for level ground
  const g = gather(data.dirs, data.energy ? S.ground : { ...S.ground, n: null, oneSided: false }, S.nDir, S.tree, data.cosine, data.season);
  const f = gather(data.dirs, S.faces, S.nDir, S.tree, data.cosine, data.season);
  postMessage({ gain: g.lit, ground: g.lost, lit: f.lit, lost: f.lost });
};
