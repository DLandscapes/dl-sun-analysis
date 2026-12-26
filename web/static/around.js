// DL Sun Analysis - a map of the land around (core/js/far.js): what counts, out to 100 km, and the mountains that make the skyline
// of the chosen place. Distance from the terrain's middle grows on a log scale, so that near ridges and far ones both show.

import { height } from "../../core/js/far.js";

let shaded = null;                                                          // the land around as last drawn: it does not change with the place
const NEAR = 300, FAR = 100000, RINGS = [1000, 3000, 10000, 30000, 100000], SUN = "#c8641e", INK = "#26241f";

/** canvas: square. T: the terrain with T.far. ridge: the chosen place's skyline (far.js skyline). sun[k]: the sun's lowest angle in the year in map direction k
 *  (degrees, n = sun.length; Infinity where it never stands). Returns how many directions the mountains take sun in. */
export function drawAround(canvas, T, ridge, sun) {
  const size = canvas.width, g = canvas.getContext("2d"), mid = size / 2, inner = size * 0.06, outer = size * 0.47;
  const at = (d) => inner + ((outer - inner) * Math.log(Math.max(d, NEAR) / NEAR)) / Math.log(FAR / NEAR);   // metres -> pixels from the middle
  const { levels } = T.far, w = (T.cols * T.cell) / 2, h = (T.rows * T.cell) / 2;
  if (shaded?.levels !== levels || shaded.img.width !== size) shaded = { levels, img: shade(size, levels, w, h, inner, outer) };
  g.putImageData(shaded.img, 0, 0);
  g.font = `${Math.round(size / 30)}px "Quattrocento Sans", sans-serif`; g.textAlign = "left"; g.lineWidth = 1;
  g.strokeStyle = "rgba(38,36,31,0.35)"; g.fillStyle = INK;
  for (const d of RINGS) { g.beginPath(); g.arc(mid, mid, at(d), 0, 2 * Math.PI); g.stroke(); if (d !== 3000 && d !== 30000) g.fillText(`${d / 1000} km`, mid + at(d) * 0.71 + 4, mid + at(d) * 0.71 + 4); }
  g.textAlign = "center"; g.fillText("N", mid, size * 0.025 + 8);
  let taking = 0;
  ridge.forEach((p, k) => {
    if (p.x === undefined) return;
    const x = p.x - w, y = p.y - h, d = Math.hypot(x, y), r = at(d), hides = sun[k] < p.angle;
    taking += hides;
    g.fillStyle = hides ? SUN : INK; g.beginPath(); g.arc(mid + (r * x) / d, mid + (r * y) / d, hides ? 2.5 : 1.5, 0, 2 * Math.PI); g.fill();
  });
  return taking;
}

function shade(size, levels, w, h, inner, outer) {                          // darker where higher, from the lowest land to the highest
  const mid = size / 2, land = levels.at(-1).z.filter((v) => v > 0), low = land.reduce((m, v) => Math.min(m, v), Infinity), top = land.reduce((m, v) => Math.max(m, v), low + 1);
  const img = new ImageData(size, size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i + 0.5 - mid, v = j + 0.5 - mid, r = Math.hypot(u, v), o = 4 * (j * size + i), d = NEAR * (FAR / NEAR) ** ((r - inner) / (outer - inner)), x = (d * u) / r, y = (d * v) / r;
    const l = r < outer && (Math.abs(x) > w || Math.abs(y) > h) && levels.find((l) => Math.max(Math.abs(x), Math.abs(y)) < (l.n / 2 - 1) * l.cell), z = l ? height(l, x, y) : 0;
    img.data.fill(z > 0 ? 225 - 165 * Math.sqrt(Math.min(1, (z - low) / (top - low))) : 255, o, o + 3); img.data[o + 3] = 255;   // white: sea, and this terrain itself
  }
  return img;
}
