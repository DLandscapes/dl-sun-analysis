// DL Sun Analysis - the clock of a place: hours ahead of universal time, without summer time. Nothing is asked for over the internet.
import { KINDS, ROWS } from "./clocktable.js";

const rows = ROWS.split("\n"), W = 7200;
/** From the table of the world's land; at open sea and in Antarctica by longitude. */
export function clockAt(lat, lon) {
  const row = rows[Math.min(rows.length - 1, Math.max(0, Math.floor((90 - lat) * 20)))], col = Math.floor((((lon + 180) % 360) + 360) % 360 * 20) % W;
  let end = 0;
  for (const run of row.split(" ")) {
    const n = parseInt(run, 36);
    end += Math.floor(n / KINDS.length);
    if (col < end) return KINDS[n % KINDS.length] ?? Math.round(lon / 15);
  }
}
