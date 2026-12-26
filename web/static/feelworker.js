// DL Sun Analysis - one helper of feelers.js: what a band of the terrain feels like.
import { feel, groundSeen } from "../../core/js/comfort.js";

onmessage = ({ data: { states, kinds, of, sun, sky, winds, rows, cols, cell, first, last } }) => {
  const own = (i) => i >= first * cols && i < last * cols && winds[0][i] === winds[0][i];   // the rest is only there to be seen
  winds[0] = winds[0].map((v, i) => (own(i) ? v : NaN));
  const f = feel(states, kinds, groundSeen(of, sun, { rows, cols, cell }, kinds.length, (i) => !own(i)), sun, sky, winds);
  postMessage({ mean: f.mean.slice(first * cols, last * cols), easy: f.easy.slice(first * cols, last * cols) });
};
